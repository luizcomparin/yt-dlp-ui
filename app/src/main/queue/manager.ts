import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { IpcChannels, type DownloadedFormat, type EnqueueDownload, type EnqueueItem, type JobStatus, type QueueEvent, type QueueJob, type QueueState } from '@shared/ipc'
import { antiBlockArgs, backoffMs, PROFILES } from '@shared/antiblock'
import { defaultMediaFor, hasFormat, mediaKey, parseRule, planDownload, toEnqueue } from '@shared/media'
import { isPostVideo, siteOf, siteTemplate, type Site } from '@shared/sites'
import { broadcast } from '../events'
import { getSettings } from '../settings/store'
import { resolveToolPaths } from '../deps'
import { getDb } from '../db'
import { createLibrary } from '../db/library'
import { run, type RunHandle } from '../runner'
import { buildDownloadArgs, cookieArgs } from '../ytdlp/args'
import { formatCommand } from '../ytdlp/split-args'
import { parseLine } from '../ytdlp/parse'
import { createJobRepo, type JobRepo, type StoredJob } from './repo'
import { decideOutcome, numberedTemplate } from './policy'
import { archiveFileFor, placeRedownload, readArchiveIds, redownloadTemplate, removePartialFiles } from './files'
import { recordError } from '../errors'
import { downloadsOf, labelOldDownloads, recordDownload, storedFormatLabel } from '../library'
import { notifyCooldown, notifyQueueFinished, setTaskbarProgress } from '../system/notify'
import { splitVideoError } from '../ytdlp/errors'

// Fila de downloads (fase 4).
// - Memória (Map) é a fonte da verdade; o banco guarda o estado para sobreviver a reinícios.
// - Um processo yt-dlp por faixa: o erro de uma não afeta as outras.
// - Agendamento por `position` (ordem escolhida na UI), até `concurrency` do perfil anti-bloqueio.

type KillReason = 'pause' | 'requeue' | 'remove' | 'reformat'

const FLUSH_MS = 250
const STATUSES: JobStatus[] = ['queued', 'running', 'paused', 'done', 'skipped', 'error']

const jobs = new Map<string, StoredJob>()
const running = new Map<string, RunHandle>()
const killReasons = new Map<string, KillReason>()
/** Jobs aguardando retry: não podem ser agendados antes deste instante. */
const notBefore = new Map<string, number>()
/** Arquivos que cada job já escreveu nesta sessão (num vídeo, imagem e áudio são separados), para a limpeza. */
const tempFiles = new Map<string, Set<string>>()
let repo: JobRepo | null = null
let paused = false
let cooldownUntil: number | null = null
let cooldownReason: string | null = null
let backoffLevel = 0
let cooldownTimer: NodeJS.Timeout | null = null
let retryTimer: NodeJS.Timeout | null = null
let ticking = false
/** Estatísticas da "rodada" atual (do início da atividade até a fila esvaziar), para notificação e barra de tarefas. */
const round = { active: false, done: 0, skipped: 0, error: 0 }

// ---------- emissão de eventos (em lote) ----------

const dirty = new Set<string>()
let flushTimer: NodeJS.Timeout | null = null

const publicJob = (j: StoredJob): QueueJob => {
  const { outputTemplate: _t, tempPath: _p, ...rest } = j
  return rest
}

function state(): QueueState {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<JobStatus, number>
  for (const j of jobs.values()) counts[j.status]++
  return { paused, cooldownUntil, cooldownReason, concurrency: PROFILES[getSettings().antiBlock]?.concurrency ?? 1, counts }
}

const send = (e: QueueEvent): void => broadcast(IpcChannels.queueEvent, e)

function flush(): void {
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = null
  const changed = [...dirty].map((id) => jobs.get(id)).filter((j): j is StoredJob => !!j)
  dirty.clear()
  if (changed.length) send({ type: 'jobs', jobs: changed.map(publicJob) })
  const st = state()
  send({ type: 'state', state: st })
  trackRound(st)
}

/** Atualiza a barra de tarefas e notifica quando a fila esvazia (R15). */
function trackRound(st: QueueState): void {
  const pending = st.counts.queued + st.counts.running
  if (st.counts.running > 0) round.active = true
  const finished = round.done + round.skipped + round.error
  if (pending > 0 && round.active) {
    setTaskbarProgress(finished / (finished + pending), st.paused || !!st.cooldownUntil)
  } else if (pending === 0) {
    setTaskbarProgress(null)
    if (round.active && finished > 0) notifyQueueFinished(round.done, round.skipped, round.error)
    Object.assign(round, { active: false, done: 0, skipped: 0, error: 0 })
  }
}

function touch(j: StoredJob, persist = false): void {
  dirty.add(j.id)
  if (persist) repo?.save(j)
  flushTimer ??= setTimeout(flush, FLUSH_MS)
}

// ---------- ciclo de vida ----------

/** Carrega a fila do banco. Jobs que estavam rodando voltam para a fila, que inicia pausada. */
export function initQueue(): void {
  repo = createJobRepo(getDb())
  const fixed: StoredJob[] = []
  for (const j of repo.loadAll()) {
    if (j.status === 'running') {
      j.status = 'queued'
      fixed.push(j)
    }
    // itens de antes da v0.13 não guardavam o rótulo do formato
    if (!isFinished(j) && j.formatId && !j.formatLabel) j.formatLabel = storedFormatLabel(j.videoId, j.formatId)
    jobs.set(j.id, j)
  }
  labelOldDownloads()
  if (fixed.length) repo.saveMany(fixed)
  // retomada após reinício é decisão do usuário
  paused = [...jobs.values()].some((j) => j.status === 'queued')
}

/** Ao fechar o app: interrompe downloads (o .part fica) e devolve-os à fila. */
export async function shutdownQueue(): Promise<void> {
  await Promise.all([...running.keys()].map((id) => kill(id, 'requeue')))
}

export function listQueue(): { jobs: QueueJob[]; state: QueueState } {
  return { jobs: [...jobs.values()].sort((a, b) => a.position - b.position).map(publicJob), state: state() }
}

// ---------- comandos ----------

type JobFormat = Pick<StoredJob, 'media' | 'format' | 'container' | 'formatId' | 'formatLabel'>
const jobFormat = (d: EnqueueDownload): JobFormat => ({ media: d.media, format: d.format, container: d.container, formatId: d.formatId, formatLabel: d.label })
const downloadedFormat = (j: JobFormat): DownloadedFormat => ({ media: j.media, formatId: j.formatId, label: j.formatLabel, container: j.container })
const isFinished = (j: StoredJob): boolean => j.status === 'done' || j.status === 'skipped'

/** Apaga os arquivos incompletos do job. */
async function removePartials(j: StoredJob): Promise<void> {
  const files = new Set(tempFiles.get(j.id))
  if (j.tempPath) files.add(j.tempPath)
  tempFiles.delete(j.id)
  j.tempPath = null
  await removePartialFiles(j.outputDir, files)
}

/**
 * Troca o formato de jobs não concluídos, mantendo a posição e o nome. O que já foi baixado no formato
 * antigo é descartado; o que está baixando recomeça.
 */
export async function setFormat(changes: Array<{ id: string; download: EnqueueDownload }>): Promise<number> {
  const cleanup: Array<Promise<void>> = []
  let changed = 0
  let restarting = false
  for (const { id, download } of changes) {
    const j = jobs.get(id)
    if (!j || isFinished(j)) continue
    if (j.status === 'running' && !running.has(id)) continue // já baixou, só falta registrar
    if (j.media === download.media && j.format === download.format && j.container === download.container) continue
    // o vídeo já tem outro item desse tipo esperando: os dois baixariam a mesma coisa
    if (j.media !== download.media && hasTwin(j, download.media)) continue
    Object.assign(j, jobFormat(download), { attempts: 0 })
    notBefore.delete(id)
    changed++
    if (running.has(id)) {
      restarting = true
      cleanup.push(kill(id, 'reformat')) // o término (ver `start`) limpa e devolve à fila
    } else {
      j.progress = null
      cleanup.push(removePartials(j))
    }
    touch(j, true)
  }
  await Promise.all(cleanup)
  if (changed) flush()
  // com um reinício em curso, quem chama o agendador é o término dele: chamar aqui daria a vaga ao próximo da fila
  if (!restarting) void tick()
  return changed
}

const hasTwin = (j: StoredJob, media: StoredJob['media']): boolean =>
  [...jobs.values()].some((o) => o !== j && !isFinished(o) && o.videoId === j.videoId && o.media === media && o.outputDir === j.outputDir)

/** Troca o formato de um job por uma regra, pelos formatos do vídeo no banco (sem eles, o seletor genérico). */
export async function setRule(id: string, choice: string): Promise<number> {
  const j = jobs.get(id)
  if (!j || !parseRule(choice)) return 0
  const track = createLibrary(getDb()).getTrack(j.videoId, 0)
  return setFormat([{ id, download: toEnqueue(planDownload(track, getSettings(), choice)) }])
}

export function addToQueue(items: EnqueueItem[]): { added: number; retried: number; updated: number; skippedDuplicates: number } {
  const s = getSettings()
  // o que baixar: o plano da UI ou, sem ele, o padrão das configurações (só pela regra, sem formatos)
  const planned = items.map((item) => ({ item, download: item.download ?? toEnqueue(planDownload(null, { ...s, mediaType: defaultMediaFor(item.videoId, s) })) }))
  // mesmo vídeo, mesmo tipo (áudio/vídeo) e mesma pasta = duplicata; áudio e vídeo do mesmo vídeo convivem
  const keyOf = (videoId: string, media: string): string => mediaKey(media === 'video' ? 'video' : 'audio', videoId)
  const sameDir = [...jobs.values()].filter((j) => j.outputDir === s.outputDir)
  const waiting = new Map(sameDir.filter((j) => j.status === 'queued' || j.status === 'paused').map((j) => [keyOf(j.videoId, j.media), j]))
  const active = new Set(
    sameDir.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused').map((j) => keyOf(j.videoId, j.media))
  )
  // vídeo que já falhou nesta pasta: re-tenta o job existente (mantém a posição) em vez de duplicar no fim
  const failed = new Map(sameDir.filter((j) => j.status === 'error').map((j) => [keyOf(j.videoId, j.media), j]))
  let retried = 0
  for (const { item, download } of planned) {
    const key = keyOf(item.videoId, download.media)
    const f = failed.get(key)
    if (f && !active.has(key)) {
      // re-tenta com o formato pedido agora (pode ter mudado desde a falha)
      if (f.format !== download.format || f.container !== download.container) void removePartials(f)
      Object.assign(f, jobFormat(download))
      retryJob(f.id)
      active.add(key)
      retried++
    }
  }
  // já espera na fila em outro formato (ex.: o padrão mudou depois): vale o pedido agora
  const outdated = planned.flatMap(({ item, download }) => {
    const j = waiting.get(keyOf(item.videoId, download.media))
    return j && (j.format !== download.format || j.container !== download.container) ? [{ id: j.id, download }] : []
  })
  if (outdated.length) void setFormat(outdated)
  const fresh = planned.filter(({ item, download }) => !active.has(keyOf(item.videoId, download.media)))
  let position = Math.max(0, ...[...jobs.values()].map((j) => j.position))
  const now = Date.now()
  const created: StoredJob[] = fresh.map(({ item, download }, i) => ({
    id: randomUUID(),
    videoId: item.videoId,
    playlistId: item.playlistId,
    url: item.url,
    title: item.title,
    position: ++position,
    ...jobFormat(download),
    status: 'queued',
    attempts: 0,
    progress: null,
    postprocessor: null,
    outputDir: s.outputDir,
    filePath: null,
    error: null,
    errorKind: null,
    command: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    // o nome é fixado no momento de enfileirar; o número vem da UI (posição na ordem escolhida) ou, sem ele, da ordem no lote
    outputTemplate: s.numberFiles
      ? numberedTemplate(s.outputTemplate, item.number ?? i + 1, item.numberTotal ?? fresh.length)
      : s.outputTemplate,
    tempPath: null
  }))
  repo?.saveMany(created)
  for (const j of created) {
    jobs.set(j.id, j)
    touch(j)
  }
  flush()
  void tick()
  return { added: created.length, retried, updated: outdated.length, skippedDuplicates: items.length - fresh.length - retried - outdated.length }
}

export async function pauseAll(): Promise<void> {
  paused = true
  await Promise.all([...running.keys()].map((id) => kill(id, 'requeue')))
  flush()
}

export function resumeAll(): void {
  paused = false
  clearCooldown() // retomar manualmente também encerra a espera anti-bloqueio
  flush()
  void tick()
}

export async function pauseJob(id: string): Promise<void> {
  const j = jobs.get(id)
  if (!j) return
  if (running.has(id)) await kill(id, 'pause')
  else if (j.status === 'queued') {
    j.status = 'paused'
    notBefore.delete(id)
    touch(j, true)
  }
}

export function resumeJob(id: string): void {
  const j = jobs.get(id)
  if (!j || j.status !== 'paused') return
  j.status = 'queued'
  touch(j, true)
  void tick()
}

export function retryJob(id: string): void {
  const j = jobs.get(id)
  if (!j || (j.status !== 'error' && j.status !== 'skipped')) return
  Object.assign(j, { status: 'queued', attempts: 0, error: null, errorKind: null, finishedAt: null })
  notBefore.delete(id)
  touch(j, true)
  void tick()
}

/**
 * Troca o vídeo de um job (faixa substituída), mantendo posição e nome de arquivo/numeração.
 * O formato volta para o padrão atual do mesmo tipo (uma escolha manual era de outro vídeo).
 */
export async function replaceJob(id: string, video: { videoId: string; url: string; title: string }): Promise<void> {
  const j = jobs.get(id)
  if (!j || j.status === 'done' || j.status === 'skipped') return
  if (running.has(id)) await kill(id, 'requeue')
  await removePartials(j) // .part do vídeo antigo
  Object.assign(j, {
    videoId: video.videoId,
    url: video.url,
    title: video.title,
    status: 'queued',
    attempts: 0,
    error: null,
    errorKind: null,
    finishedAt: null,
    progress: null,
    command: null,
    ...jobFormat(toEnqueue(planDownload(null, { ...getSettings(), mediaType: j.media })))
  })
  notBefore.delete(id)
  touch(j, true)
  flush()
  void tick()
}

export const removeJob = (id: string): Promise<void> => removeJobs([id])

/** Remove todos os jobs com esses status. Retorna quantos. */
export async function clearByStatus(statuses: JobStatus[]): Promise<number> {
  const ids = [...jobs.values()].filter((j) => statuses.includes(j.status)).map((j) => j.id)
  await removeJobs(ids)
  return ids.length
}

async function removeJobs(ids: string[]): Promise<void> {
  const gone = ids.map((id) => jobs.get(id)).filter((j): j is StoredJob => !!j)
  if (!gone.length) return
  // saem da fila antes de interromper os downloads: senão o agendador começaria outro (ou o mesmo) no lugar
  for (const j of gone) {
    jobs.delete(j.id)
    notBefore.delete(j.id)
  }
  repo?.remove(gone.map((j) => j.id))
  send({ type: 'removed', ids: gone.map((j) => j.id) })
  flush()
  await Promise.all(gone.map((j) => kill(j.id, 'remove')))
  await Promise.all(gone.filter((j) => !isFinished(j)).map(removePartials))
  void tick()
}

/** Recoloca na fila todos os jobs com erro (tentativas zeradas). */
export function retryFailed(): number {
  const failed = [...jobs.values()].filter((j) => j.status === 'error')
  failed.forEach((j) => retryJob(j.id))
  return failed.length
}

export function clearFinished(): void {
  const ids = [...jobs.values()].filter((j) => j.status === 'done' || j.status === 'skipped').map((j) => j.id)
  ids.forEach((id) => jobs.delete(id))
  repo?.remove(ids)
  send({ type: 'removed', ids })
  flush()
}

// ---------- agendamento ----------

function nextJob(): StoredJob | null {
  const now = Date.now()
  let best: StoredJob | null = null
  for (const j of jobs.values()) {
    if (j.status !== 'queued' || running.has(j.id)) continue
    if ((notBefore.get(j.id) ?? 0) > now) continue
    if (!best || j.position < best.position) best = j
  }
  return best
}

/** Inicia jobs até preencher a concorrência. Reentrante de forma segura. */
async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    while (!paused && !cooldownUntil) {
      const concurrency = PROFILES[getSettings().antiBlock]?.concurrency ?? 1
      if (running.size >= concurrency) break
      const j = nextJob()
      if (!j) break
      await start(j)
    }
  } finally {
    ticking = false
  }
  scheduleRetryWakeup()
}

/** Acorda o agendador quando o próximo job em espera de retry ficar disponível. */
function scheduleRetryWakeup(): void {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  const waits = [...notBefore.entries()].filter(([id]) => jobs.get(id)?.status === 'queued').map(([, t]) => t)
  if (!waits.length) return
  retryTimer = setTimeout(() => void tick(), Math.max(0, Math.min(...waits) - Date.now()) + 50)
}

async function start(j: StoredJob): Promise<void> {
  const s = getSettings()

  // sincronização (R9): já está no archive da pasta → nem chama o yt-dlp, a não ser que esteja em outro formato
  const archivedBefore = (await readArchiveIds(j.outputDir, j.media)).includes(j.videoId)
  if (!canStart(j)) return
  const previous = archivedBefore ? downloadsOf(j.videoId, j.outputDir, j.media) : []
  if (archivedBefore && hasFormat(downloadedFormat(j), previous.map((p) => p.format))) {
    finish(j, { kind: 'skipped' })
    return
  }

  let tools
  try {
    tools = await resolveToolPaths()
    await mkdir(j.outputDir, { recursive: true })
  } catch (e) {
    if (!jobs.has(j.id)) return
    Object.assign(j, { status: 'error', error: (e as Error).message, errorKind: 'setup', finishedAt: Date.now() })
    touch(j, true)
    return
  }
  if (!canStart(j)) return

  const template = siteTemplate(j.videoId, j.outputTemplate)
  const args = buildDownloadArgs({
    url: j.url,
    // o título do yt-dlp não serve nos sites de posts (ver postTitle): grava o da lista
    title: isPostVideo(j.videoId) ? j.title : undefined,
    idFromDisplayId: siteOf(j.videoId) === 'twitter',
    format: j.format,
    media: j.media,
    container: j.container,
    outputDir: j.outputDir,
    outputTemplate: previous.length ? redownloadTemplate(template) : template,
    cropThumbnail: s.cropThumbnail,
    ffmpegLocation: tools.ffmpegDir,
    denoPath: tools.deno,
    // de novo em outro formato: o vídeo já está no archive, e com ele o yt-dlp pularia o download
    archiveFile: previous.length ? undefined : archiveFileFor(j.outputDir, j.media),
    appArgs: [...antiBlockArgs(s.antiBlock, true, s.limitRate), ...cookieArgs(s)],
    extraArgs: s.extraArgs
  })

  Object.assign(j, {
    status: 'running',
    startedAt: Date.now(),
    command: formatCommand(tools.ytdlp, args),
    progress: null,
    postprocessor: null,
    error: null,
    errorKind: null
  })
  notBefore.delete(j.id)
  touch(j, true)

  /** O formato deste download (o do job pode mudar no meio). */
  const started = downloadedFormat(j)
  let filePath: string | null = null
  let archived = false
  const errors: string[] = []
  const stderrTail: string[] = []

  const onLine = (stream: 'stdout' | 'stderr') => (line: string) => {
    const p = parseLine(line)
    switch (p.type) {
      case 'progress':
        j.progress = p.progress
        if (p.progress.filename && p.progress.filename !== j.tempPath) {
          j.tempPath = p.progress.filename
          tempFiles.set(j.id, (tempFiles.get(j.id) ?? new Set()).add(j.tempPath))
        }
        touch(j)
        return
      case 'postprocess':
        j.postprocessor = p.postprocessor
        touch(j)
        return
      case 'file':
        filePath = p.path
        return
      case 'archived':
        archived = true
        return
      case 'error':
        errors.push(p.message)
        break
    }
    if (stream === 'stderr') {
      stderrTail.push(line)
      if (stderrTail.length > 20) stderrTail.shift()
    }
  }

  const handle = run(tools.ytdlp, args, { onStdout: onLine('stdout'), onStderr: onLine('stderr') })
  running.set(j.id, handle)
  void handle.done.then(async ({ code, killed }) => {
    running.delete(j.id)
    const reason = killReasons.get(j.id)
    killReasons.delete(j.id)
    if (!jobs.has(j.id)) return // removido
    j.postprocessor = null
    if (reason === 'reformat') {
      // o formato mudou durante o download (mesmo que ele tenha acabado de terminar): recomeça do zero
      if (!killed && filePath && !previous.length) recordDownload(j.videoId, j.outputDir, started, filePath, j.title)
      await removePartials(j)
      if (!jobs.has(j.id)) return
      Object.assign(j, { status: 'queued', progress: null })
      touch(j, true)
    } else if (killed) {
      j.status = reason === 'pause' ? 'paused' : 'queued'
      j.progress = j.progress ? { ...j.progress, speed: null, eta: null } : null
      touch(j, true)
    } else {
      const outcome = decideOutcome({ code, filePath, archived, errors, stderrTail, attempts: j.attempts })
      if (outcome.kind === 'done' && outcome.filePath && previous.length) {
        outcome.filePath = await placeOver(j, outcome.filePath, previous.map((p) => p.filePath))
        if (!jobs.has(j.id)) return recordDownload(j.videoId, j.outputDir, started, outcome.filePath, j.title) // removido nesse meio-tempo
      }
      finish(j, outcome)
    }
    void tick()
  })
}

/** O job ainda pode começar? (Pode ter sido removido ou pausado enquanto `start` esperava o disco.) */
const canStart = (j: StoredJob): boolean => jobs.has(j.id) && j.status === 'queued' && !paused && !cooldownUntil

/** Põe o arquivo baixado de novo no lugar do antigo; se não der, fica com outro nome e a falha vai para o log. */
async function placeOver(j: StoredJob, file: string, previous: string[]): Promise<string> {
  try {
    const r = await placeRedownload(file, previous)
    if (r.locked) logFailure(j, `Arquivo não substituído: o antigo está em uso. O novo foi salvo como ${r.path}`, 'file', 1, false)
    return r.path
  } catch (e) {
    logFailure(j, `Arquivo não substituído: ${(e as Error).message}. O novo ficou como ${file}`, 'file', 1, false)
    return file
  }
}

/** Avisa a UI do que há na pasta para este vídeo (marca "baixada" e em que formato). */
const sendArchived = (j: StoredJob): void =>
  send({ type: 'archived', outputDir: j.outputDir, videoId: j.videoId, media: j.media, formats: downloadsOf(j.videoId, j.outputDir, j.media).map((d) => d.format) })

function finish(j: StoredJob, outcome: ReturnType<typeof decideOutcome>): void {
  const now = Date.now()
  switch (outcome.kind) {
    case 'done':
      Object.assign(j, { status: 'done', filePath: outcome.filePath, finishedAt: now })
      if (j.progress) j.progress = { ...j.progress, status: 'finished', speed: null, eta: null }
      tempFiles.delete(j.id)
      backoffLevel = 0 // um sucesso zera a escada de espera
      round.done++
      if (outcome.filePath) recordDownload(j.videoId, j.outputDir, downloadedFormat(j), outcome.filePath, j.title)
      sendArchived(j)
      break
    case 'skipped':
      Object.assign(j, { status: 'skipped', finishedAt: now, error: null })
      round.skipped++
      sendArchived(j)
      break
    case 'retry':
      logFailure(j, outcome.error, outcome.errorKind, j.attempts + 1, false)
      Object.assign(j, { status: 'queued', attempts: j.attempts + 1, error: outcome.error, errorKind: outcome.errorKind })
      notBefore.set(j.id, now + outcome.delayMs)
      break
    case 'rate-limit':
      // volta para a fila (sem contar tentativa) e pausa tudo por um tempo
      logFailure(j, outcome.error, 'rate-limit', j.attempts + 1, false)
      Object.assign(j, { status: 'queued', error: outcome.error, errorKind: 'rate-limit' })
      startCooldown(outcome.error, siteOf(j.videoId))
      break
    case 'error':
      logFailure(j, outcome.error, outcome.errorKind, j.attempts + 1, true)
      round.error++
      Object.assign(j, { status: 'error', attempts: j.attempts + 1, error: outcome.error, errorKind: outcome.errorKind, finishedAt: now })
      break
  }
  touch(j, true)
}

/** Registra a falha no log de erros (fase 5). A mensagem vem sem o prefixo "[site] <id>: ". */
function logFailure(j: StoredJob, error: string, kind: string, attempt: number, final: boolean): void {
  recordError({
    jobId: j.id,
    videoId: j.videoId,
    playlistId: j.playlistId,
    title: j.title,
    url: j.url,
    message: splitVideoError(error).message,
    kind,
    command: j.command,
    attempt,
    final
  })
}

// ---------- anti-bloqueio ----------

function startCooldown(reason: string, site: Site): void {
  if (cooldownUntil) return
  const wait = backoffMs(backoffLevel)
  backoffLevel++
  cooldownUntil = Date.now() + wait
  cooldownReason = reason
  notifyCooldown(Math.round(wait / 60_000), site)
  // para os outros downloads em andamento: insistir agrava o bloqueio
  for (const id of running.keys()) void kill(id, 'requeue')
  cooldownTimer = setTimeout(() => {
    clearCooldown()
    flush()
    void tick()
  }, wait)
  flush()
}

function clearCooldown(): void {
  if (cooldownTimer) clearTimeout(cooldownTimer)
  cooldownTimer = null
  cooldownUntil = null
  cooldownReason = null
}

async function kill(id: string, reason: KillReason): Promise<void> {
  const h = running.get(id)
  if (!h) return
  // trocar o formato exige limpar os parciais ao parar: uma pausa logo em seguida não pode apagar esse motivo
  if (killReasons.get(id) !== 'reformat') killReasons.set(id, reason)
  await h.kill()
  await h.done
}
