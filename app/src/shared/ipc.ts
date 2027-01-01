// Contrato de IPC compartilhado entre main, preload e renderer.
// Todo canal novo deve ser declarado aqui para manter os três lados tipados.
import type { AntiBlockProfile } from './antiblock'
import type { Site } from './sites'
export type { AntiBlockProfile }

export const IpcChannels = {
  appInfo: 'app:info',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  depsStatus: 'deps:status',
  depsInstall: 'deps:install',
  depsUpdateYtdlp: 'deps:update-ytdlp',
  dialogPickFolder: 'dialog:pick-folder',
  shellShowItem: 'shell:show-item',
  playlistLoad: 'playlist:load',
  playlistCancel: 'playlist:cancel',
  playlistSearch: 'playlist:search',
  playlistReplace: 'playlist:replace',
  playlistUnreplace: 'playlist:unreplace',
  queueList: 'queue:list',
  queueAdd: 'queue:add',
  queuePauseAll: 'queue:pause-all',
  queueResumeAll: 'queue:resume-all',
  queuePauseJob: 'queue:pause-job',
  queueResumeJob: 'queue:resume-job',
  queueRetryJob: 'queue:retry-job',
  queueRemoveJob: 'queue:remove-job',
  queueClear: 'queue:clear',
  queueSetFormat: 'queue:set-format',
  queueSetRule: 'queue:set-rule',
  queueClearFinished: 'queue:clear-finished',
  archiveIds: 'archive:ids',
  queueRetryFailed: 'queue:retry-failed',
  queueReplaceJob: 'queue:replace-job',
  errorsList: 'errors:list',
  errorsClear: 'errors:clear',
  dialogSaveText: 'dialog:save-text',
  shellOpenLogs: 'shell:open-logs',
  shellOpenExternal: 'shell:open-external',
  dialogPickFile: 'dialog:pick-file',
  consoleRun: 'console:run',
  consoleKill: 'console:kill',
  cookiesTest: 'cookies:test',
  cookiesSaved: 'cookies:saved',
  cookiesPaste: 'cookies:paste',
  cookiesRemove: 'cookies:remove',
  m3uWrite: 'm3u:write',
  folderInfo: 'library:folder-info',
  cdScanFolder: 'cd:scan-folder',
  cdResolvePlaylist: 'cd:resolve-playlist',
  cdStart: 'cd:start',
  cdCancel: 'cd:cancel',
  cdState: 'cd:state',
  shellOpenPath: 'shell:open-path',
  updateCheck: 'update:check',
  updateOpen: 'update:open',
  // eventos main → renderer
  depsProgress: 'deps:progress',
  playlistEvent: 'playlist:event',
  queueEvent: 'queue:event',
  errorsEvent: 'errors:event',
  consoleEvent: 'console:event',
  settingsChanged: 'settings:changed',
  clipboardUrl: 'clipboard:url',
  cdEvent: 'cd:event'
} as const

// ---------- app ----------

export interface AppInfo {
  name: string
  version: string
  electron: string
  node: string
  chrome: string
  platform: string
}

/** Resultado da verificação de versão nova (último release do GitHub). */
export type UpdateCheck =
  | { status: 'up-to-date'; current: string; latest?: string }
  | { status: 'available'; current: string; latest: string; publishedAt: string | null }
  | { status: 'error'; current: string; message: string }

// ---------- settings ----------

export type YtdlpChannel = 'stable' | 'nightly'

/** Preferência de formato de áudio (R1). Sempre sem recodificar. */
export type AudioPreference = 'best' | 'opus' | 'm4a'

/** O que baixar: só o áudio (padrão do app) ou o vídeo (com o melhor áudio original). */
export type MediaKind = 'audio' | 'video'

/** Qualidade máxima do vídeo (lado menor do quadro, como o YouTube rotula). É um teto: sem ela, vem a melhor abaixo. */
export type VideoQuality = 'best' | '2160' | '1440' | '1080' | '720' | '480' | '360'

/** Contêiner do vídeo final (`--merge-output-format`). */
export type VideoContainer = 'mp4' | 'mkv'

export interface Settings {
  /** Pasta de destino dos downloads. */
  outputDir: string
  /** Template de nome do yt-dlp (`-o`). */
  outputTemplate: string
  /** Recorta a capa para quadrado (R3). */
  cropThumbnail: boolean
  /** Formato preferido: melhor disponível, opus ou m4a (R1). */
  audioFormat: AudioPreference
  /** Tipo padrão de download: áudio ou vídeo. */
  mediaType: MediaKind
  /** Qualidade máxima padrão do vídeo. */
  videoQuality: VideoQuality
  /** Contêiner do vídeo: mp4 (compatível) ou mkv. */
  videoContainer: VideoContainer
  /** Caminho customizado do ffmpeg (binário ou pasta). `null` = automático. */
  ffmpegPath: string | null
  /** Canal de atualização do yt-dlp. */
  ytdlpChannel: YtdlpChannel
  /** Argumentos extras anexados a todo comando do yt-dlp (R8). */
  extraArgs: string
  /** Perfil anti-bloqueio (R13): concorrência e pausas. */
  antiBlock: AntiBlockProfile
  /** `--limit-rate` (ex.: "2M"); vazio = sem limite. */
  limitRate: string
  /** Prefixa o nome com um número na ordem escolhida ("001 - Título"). */
  numberFiles: boolean
  /** Como numerar: 'batch' = 01, 02… dentro de cada lote baixado (padrão); 'position' = posição na playlist (coluna #). */
  numberMode: NumberMode
  /** Cookies do navegador (R12): '' = desligado. */
  cookiesBrowser: CookieBrowser | ''
  /** Perfil do navegador (opcional; vazio = padrão). */
  cookiesProfile: string
  /** Arquivo cookies.txt (formato Netscape). Usado se `cookiesBrowser` estiver vazio. */
  cookiesFile: string
  /** Sites com login colado: se o login sumir do arquivo, o site encerrou a sessão (mantido pelo app). */
  cookiesLogins: Site[]
  /** Presets de configurações de download salvos pelo usuário. */
  presets: Preset[]
  /** Gera a playlist .m3u8 automaticamente quando a fila termina (R10). */
  autoM3u: boolean
  /** Ao gerar o M3U, ajusta as datas (criação/modificação) dos arquivos na ordem da playlist. */
  orderFileDates: boolean
  /** Oferece carregar links copiados (R11). */
  clipboardWatch: boolean
  /** Adiciona os links copiados à lista sem perguntar; vale mesmo com `clipboardWatch` desligado. */
  clipboardAutoLoad: boolean
  /** Notificação do sistema ao terminar a fila ou pausar por bloqueio (R15). */
  notifyOnFinish: boolean
}

export type NumberMode = 'batch' | 'position'

export type CookieBrowser = 'firefox' | 'chrome' | 'edge' | 'brave' | 'opera' | 'vivaldi' | 'chromium' | 'safari'

/** Configurações que um preset guarda/aplica (pasta de destino e caminhos ficam de fora). */
export const PRESET_KEYS = [
  'audioFormat',
  'mediaType',
  'videoQuality',
  'videoContainer',
  'cropThumbnail',
  'outputTemplate',
  'numberFiles',
  'numberMode',
  'antiBlock',
  'limitRate',
  'extraArgs'
] as const satisfies ReadonlyArray<keyof Settings>

export type PresetValues = Pick<Settings, (typeof PRESET_KEYS)[number]>

export interface Preset {
  id: string
  name: string
  values: PresetValues
}

// ---------- deps ----------

export type DepName = 'yt-dlp' | 'ffmpeg' | 'deno'

export interface DepStatus {
  name: DepName
  installed: boolean
  /** O arquivo existe, mas não respondeu ao teste de versão (`error` diz o motivo provável). Conta como instalado. */
  unresponsive?: boolean
  path: string | null
  version: string | null
  /** managed = baixado pelo app; system = encontrado no PATH; custom = caminho configurado. */
  source: 'managed' | 'system' | 'custom' | null
  error?: string
}

export interface DepsProgress {
  name: DepName
  phase: 'downloading' | 'extracting' | 'done' | 'error'
  received?: number
  total?: number
  message?: string
}

// ---------- download / fila ----------

export interface DownloadProgress {
  status: 'downloading' | 'finished' | 'error'
  downloadedBytes: number
  totalBytes: number | null
  speed: number | null
  eta: number | null
  /** Caminho do arquivo em download (sem .part), para limpeza. */
  filename?: string | null
}

/**
 * - queued: aguardando vaga · running: em andamento · paused: pausado pelo usuário (não é agendado)
 * - done: concluído · skipped: já estava no histórico de downloads (archive) · error: falhou
 */
export type JobStatus = 'queued' | 'running' | 'paused' | 'done' | 'skipped' | 'error'

export interface QueueJob {
  id: string
  videoId: string
  playlistId: string | null
  url: string
  title: string
  /** Ordem global na fila (menor = antes). */
  position: number
  /** Áudio ou vídeo. */
  media: MediaKind
  /** Expressão `-f` do yt-dlp. */
  format: string
  container: VideoContainer | null
  /** Formato previsto (`DownloadPlan.formatId`) e o rótulo dele ("1080p · h264"); null = não se sabe. */
  formatId: string | null
  formatLabel: string | null
  status: JobStatus
  attempts: number
  progress: DownloadProgress | null
  /** Pós-processador em execução (ExtractAudio, EmbedThumbnail…). */
  postprocessor: string | null
  outputDir: string
  filePath: string | null
  error: string | null
  errorKind: string | null
  command: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

export interface QueueState {
  /** Pausa geral pelo usuário. */
  paused: boolean
  /** Pausa automática após bloqueio do YouTube (timestamp de retomada). */
  cooldownUntil: number | null
  cooldownReason: string | null
  concurrency: number
  counts: Record<JobStatus, number>
}

export interface EnqueueItem {
  videoId: string
  url: string
  title: string
  playlistId: string | null
  /** O que baixar (plano da UI: escolha da linha, regra ou padrão). `undefined` = padrão das configurações. */
  download?: EnqueueDownload
  /** Número do arquivo com "Numerar arquivos" (posição na ordem escolhida). `undefined` = posição no lote. */
  number?: number
  /** Total usado na largura do número (tamanho da playlist). */
  numberTotal?: number
}

export interface EnqueueDownload {
  media: MediaKind
  /** Expressão `-f`. */
  format: string
  container: VideoContainer | null
  /** Formato previsto e o rótulo dele; null = não se sabe (seletor genérico). */
  formatId: string | null
  label: string | null
}

/** Formato em que um vídeo foi baixado numa pasta. `formatId` null = não se sabe (downloads antigos). */
export interface DownloadedFormat {
  media: MediaKind
  formatId: string | null
  label: string | null
  container: VideoContainer | null
}

export type QueueEvent =
  /** Upsert de jobs (em lote). */
  | { type: 'jobs'; jobs: QueueJob[] }
  | { type: 'removed'; ids: string[] }
  | { type: 'state'; state: QueueState }
  /** Um vídeo foi gravado no archive (baixado) — para atualizar a marca "baixada". */
  | { type: 'archived'; outputDir: string; videoId: string; media: MediaKind; formats: DownloadedFormat[] }

// ---------- playlist ----------

/**
 * Disponibilidade de uma faixa (R6).
 * - pending: ainda não enriquecida (só dados da listagem flat)
 * - restricted: existe, mas exige login/idade/assinatura (pode funcionar com cookies)
 */
export type Availability = 'pending' | 'available' | 'private' | 'deleted' | 'restricted' | 'unavailable'

export interface AudioFormat {
  formatId: string
  ext: string
  acodec: string
  /** kbps */
  abr: number | null
  asr: number | null
  filesize: number | null
  filesizeIsEstimate: boolean
  note: string | null
  language: string | null
  /** Dynamic Range Compression (versões "-drc" do YouTube). */
  drc: boolean
  /**
   * Faixa no idioma original. Vídeos com dublagem automática trazem uma faixa de áudio por
   * idioma (ids "251-0", "251-1"…); só as originais entram na escolha automática.
   */
  original: boolean
}

/**
 * Formato só de vídeo (sem áudio) do YouTube. O download junta o vídeo com o melhor áudio original.
 * Formatos HLS (m3u8) e os que já vêm com áudio (ex.: 18, cujo áudio pode ser de uma dublagem) ficam de fora.
 */
export interface VideoFormat {
  formatId: string
  ext: string
  vcodec: string
  width: number | null
  height: number | null
  /** Qualidade nominal do YouTube ("1080p"): lado menor do quadro, vem do format_note. */
  quality: number | null
  fps: number | null
  /** kbps */
  tbr: number | null
  filesize: number | null
  filesizeIsEstimate: boolean
  /** 'SDR', 'HDR10'… */
  dynamicRange: string | null
}

export interface Track {
  /**
   * Identidade da linha na playlist (o vídeo ORIGINAL). Mantém posição, seleção e formato escolhido.
   * Igual a `videoId`, exceto quando a faixa foi substituída por outro vídeo.
   */
  rowId: string
  /** Vídeo que será baixado (o substituto, se houver). */
  videoId: string
  url: string
  /** Posição original na playlist (1-based). */
  index: number
  title: string
  channel: string | null
  duration: number | null
  thumbnail: string
  /** YYYYMMDD */
  uploadDate: string | null
  availability: Availability
  availabilityReason: string | null
  /** Tamanho do formato `bestaudio`. */
  sizeBytes: number | null
  sizeIsEstimate: boolean
  bestFormat: AudioFormat | null
  formats: AudioFormat[]
  /** Formatos de vídeo. `null` = enriquecido antes de o app guardar vídeo (precisa enriquecer de novo para baixar vídeo com qualidade escolhida). */
  videoFormats: VideoFormat[] | null
  enrichedAt: number | null
  /** Preenchido quando a faixa foi substituída: dados do vídeo original da playlist. */
  replacedFrom: ReplacedFrom | null
}

export interface ReplacedFrom {
  videoId: string
  title: string
  availability: Availability
  availabilityReason: string | null
}

/** Resultado da busca no YouTube para substituir uma faixa. */
export interface SearchResult {
  videoId: string
  url: string
  title: string
  channel: string | null
  duration: number | null
  thumbnail: string
}

export interface ReplaceRequest {
  playlistId: string
  /** rowId da faixa (vídeo original). */
  originalId: string
  /** Link ou id do vídeo substituto. */
  url: string
}

export interface PlaylistInfo {
  id: string
  url: string
  title: string
  channel: string | null
  count: number | null
  /** Link de um vídeo só (sem `list=`), tratado como playlist de 1 item. */
  isSingleVideo: boolean
}

export type PlaylistEvent =
  | { loadId: string; type: 'info'; playlist: PlaylistInfo }
  /** Upsert de faixas (por videoId). */
  | { loadId: string; type: 'tracks'; tracks: Track[] }
  /** Listagem flat terminou; `videoIds` é a lista final na ordem da playlist. */
  | { loadId: string; type: 'listed'; videoIds: string[] }
  | { loadId: string; type: 'enrich-progress'; done: number; total: number }
  | { loadId: string; type: 'enriched' }
  /**
   * `technical`: aviso bruto do yt-dlp (vai para "detalhes técnicos", recolhido).
   * `rateLimited`: o site bloqueou temporariamente; a UI segura os próximos links dele.
   */
  | { loadId: string; type: 'warning'; message: string; technical?: boolean; rateLimited?: boolean }
  /** `message`: texto curto para a UI; `detail`: texto bruto do yt-dlp (detalhes técnicos). */
  | { loadId: string; type: 'error'; message: string; detail?: string; rateLimited?: boolean }

export interface PlaylistLoadOptions {
  /** Ignora o cache e re-enriquece todas as faixas. */
  refresh?: boolean
  /**
   * Só o cache, sem consultar o YouTube (restaurar a sessão ao abrir o app).
   * Se o link não tiver nada no cache, carrega normalmente.
   */
  cacheOnly?: boolean
}

// ---------- log de erros (fase 5) ----------

/** Uma falha registrada (cada tentativa que falhou gera uma entrada). */
export interface ErrorEntry {
  id: number
  jobId: string | null
  videoId: string
  playlistId: string | null
  title: string
  url: string
  /** Tipo (classifyError): private, deleted, unavailable, network, rate-limit… */
  kind: string
  /** Motivo curto em português. */
  reason: string
  /** Mensagem original do yt-dlp. */
  message: string
  command: string | null
  /** Número da tentativa (1, 2, 3…). */
  attempt: number
  /** true = desistiu (job ficou em erro); false = vai tentar de novo / aguardou bloqueio. */
  final: boolean
  createdAt: number
}

export type ErrorsEvent = { type: 'added'; entry: ErrorEntry } | { type: 'cleared' }

// ---------- console (fase 6) ----------

export type ConsoleTool = 'yt-dlp' | 'ffmpeg' | 'ffprobe' | 'deno'

export interface ConsoleRunRequest {
  tool: ConsoleTool
  /** Argumentos como digitados (divididos como num shell). */
  args: string
  /** yt-dlp: inclui ffmpeg/deno/cookies/UTF-8 do app antes dos argumentos do usuário. */
  useAppArgs: boolean
}

export type ConsoleEvent =
  | { runId: string; type: 'start'; command: string; cwd: string }
  /** Linhas em lote (stdout/stderr). */
  | { runId: string; type: 'lines'; lines: Array<{ stream: 'stdout' | 'stderr'; text: string }> }
  | { runId: string; type: 'exit'; code: number | null; killed: boolean; ms: number }

export interface CookiesTestResult {
  ok: boolean
  message: string
}

/** Site com login nos cookies colados. */
export interface SavedCookieSite {
  site: Site
  /** Validade do login (timestamp); null = sem data, ou sessão encerrada pelo site (`expired`). */
  expires: number | null
  expired: boolean
}

export interface SavedCookies {
  /** Arquivo do app com os cookies colados; em uso quando é o `cookiesFile` das configurações. */
  file: string
  sites: SavedCookieSite[]
}

// ---------- extras (fase 7) ----------

/** O que já existe numa pasta de destino (sincronização e duplicadas, R9/R14). */
export interface FolderInfo {
  /** Vídeos nos download archives da pasta, como `mediaKey` (áudio: id; vídeo: "video:" + id). */
  archivedIds: string[]
  /** Formatos em que cada vídeo foi baixado nesta pasta (`mediaKey` → formatos). Ausente = não se sabe. */
  formats: Record<string, DownloadedFormat[]>
  /** Chaves de nome (shared/duplicates.mediaFileKey: áudio puro, vídeo com "video:") dos arquivos da pasta → nome do arquivo. */
  fileKeys: Record<string, string>
  /** Baixados pelo app em OUTRA pasta (`mediaKey` → pasta). */
  elsewhere: Record<string, string>
}

export interface M3uRequest {
  outputDir: string
  playlistTitle: string
  /** Faixas na ordem desejada (a ordem visível). */
  videoIds: string[]
}

export interface M3uResult {
  path: string | null
  written: number
  /** Arquivos cuja data foi ajustada para a ordem da playlist (0 se desligado). */
  dated: number
  /** Faixas pedidas cujo arquivo não foi encontrado na pasta. */
  missing: number
}

// ---------- exportar para CD / MP3 (F7) ----------

/** Faixa que pode ir para o CD: um arquivo de áudio já baixado (da playlist ou de uma pasta lida). */
export interface CdSourceTrack {
  /** Identidade estável: rowId da playlist ou caminho do arquivo (pasta). */
  key: string
  filePath: string
  title: string
  artist: string | null
  /** Duração lida do arquivo (ffprobe). */
  durationSec: number | null
  /** O arquivo tem capa embutida. */
  hasCover: boolean
  sizeBytes: number
  origin: 'playlist' | 'folder'
}

export interface CdScanResult {
  tracks: CdSourceTrack[]
  /** Arquivos de áudio que o ffprobe não conseguiu ler (corrompidos/incompletos). */
  unreadable: string[]
}

/** Item da playlist para localizar o arquivo baixado. */
export interface CdPlaylistItem {
  key: string
  videoId: string
  title: string
  channel: string | null
  duration: number | null
}

export type CdMp3Media = 'cd700' | 'cd650' | 'dvd'
export type CdAudioMedia = 'cd80' | 'cd74'

export interface CdExportOptions {
  /** Gerar CD de MP3 (320 kbps CBR). */
  mp3: boolean
  /** Gerar CD de áudio (WAV + .cue). */
  audio: boolean
  mp3Media: CdMp3Media
  audioMedia: CdAudioMedia
  /** O aparelho mostra nomes: grava tags (título/artista/álbum) e CD-Text. */
  showNames: boolean
  /** Capa no MP3: pequena (≤ 500 px) ou sem capa. */
  cover: 'small' | 'none'
  /** Volume uniforme (loudnorm em duas passagens). */
  normalize: boolean
}

export interface CdExportRequest {
  /** Pasta onde a pasta do export é criada. */
  baseDir: string
  /** Nome do export (pasta e álbum "<nome> CD1"). */
  name: string
  options: CdExportOptions
  tracks: CdSourceTrack[]
  /** Divisão em discos (chaves por disco), calculada pelo planejador. */
  plans: { mp3: string[][] | null; audio: string[][] | null }
}

export type CdItemStatus = 'queued' | 'running' | 'done' | 'error' | 'canceled'

/** Um arquivo de saída (um MP3 ou um WAV). */
export interface CdExportItem {
  id: string
  trackKey: string
  kind: 'mp3' | 'wav'
  disc: number
  trackNo: number
  title: string
  outPath: string
  status: CdItemStatus
  /** 0–100 */
  percent: number
  error: string | null
}

export interface CdExportState {
  running: boolean
  /** Pasta do export (criada ao iniciar). */
  outDir: string | null
  items: CdExportItem[]
  /** .cue gerados (CD de áudio). */
  cueFiles: string[]
  canceled: boolean
  startedAt: number | null
  finishedAt: number | null
}

export type CdEvent = { type: 'state'; state: CdExportState } | { type: 'items'; items: CdExportItem[] }

// ---------- API exposta pelo preload em `window.api` ----------

export interface RendererApi {
  getAppInfo(): Promise<AppInfo>
  update: {
    /** Consulta o último release no GitHub e compara com a versão instalada. */
    check(): Promise<UpdateCheck>
    /** Abre no navegador o arquivo da versão nova (instalador ou portátil) ou a página do release. */
    open(target: 'download' | 'page'): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
    /** Disparado a cada alteração (de qualquer origem). */
    onChanged(cb: (s: Settings) => void): () => void
  }
  deps: {
    status(): Promise<DepStatus[]>
    install(name: DepName): Promise<DepStatus>
    updateYtdlp(): Promise<{ output: string; status: DepStatus }>
    onProgress(cb: (p: DepsProgress) => void): () => void
  }
  dialog: {
    pickFolder(defaultPath?: string): Promise<string | null>
    pickFile(filterName: string, extensions: string[]): Promise<string | null>
    /** Abre "Salvar como" e grava o texto (UTF-8). Retorna o caminho ou null se cancelado. */
    saveText(defaultName: string, content: string, filterName: string, extensions: string[]): Promise<string | null>
  }
  shell: {
    showItem(path: string): Promise<void>
    /** Abre a pasta de logs (JSONL de erros). */
    openLogs(): Promise<void>
    /** Abre um link do YouTube no navegador padrão (só youtube.com / youtu.be). */
    openExternal(url: string): Promise<void>
    /** Abre uma pasta no Explorador (só pastas existentes). */
    openPath(path: string): Promise<void>
  }
  queue: {
    /** Snapshot inicial (jobs + estado). Depois, tudo chega por `onEvent`. */
    list(): Promise<{ jobs: QueueJob[]; state: QueueState }>
    /** Enfileira na ordem dada (a ordem visível da tabela). */
    /**
     * Enfileira na ordem dada. Vídeos com job em ERRO na mesma pasta são re-tentados no próprio job
     * (mantém a posição na fila) em vez de duplicados; os que já esperam em outro formato são atualizados.
     */
    add(items: EnqueueItem[]): Promise<{ added: number; retried: number; updated: number; skippedDuplicates: number }>
    /**
     * Troca o formato de jobs não concluídos, mantendo a posição. O que está baixando recomeça no formato novo.
     * Retorna quantos mudaram.
     */
    setFormat(changes: Array<{ id: string; download: EnqueueDownload }>): Promise<number>
    /** Aplica uma regra de formato ("rule:video:1080") a um job, pelos formatos guardados do vídeo (a playlist não precisa estar carregada). */
    setRule(id: string, choice: string): Promise<number>
    /** Troca o vídeo de um job (substituição), mantendo a posição na fila. */
    replaceJob(id: string, video: { videoId: string; url: string; title: string }): Promise<void>
    pauseAll(): Promise<void>
    resumeAll(): Promise<void>
    pauseJob(id: string): Promise<void>
    resumeJob(id: string): Promise<void>
    retryJob(id: string): Promise<void>
    /** Remove da fila; se incompleto, apaga .part e thumbnail. */
    removeJob(id: string): Promise<void>
    /** Remove todos os jobs com esses status (mesma limpeza do `removeJob`). Retorna quantos. */
    clear(statuses: JobStatus[]): Promise<number>
    clearFinished(): Promise<void>
    /** Recoloca na fila todos os jobs com erro. Retorna quantos. */
    retryFailed(): Promise<number>
    onEvent(cb: (e: QueueEvent) => void): () => void
  }
  console: {
    run(req: ConsoleRunRequest): Promise<{ runId: string }>
    kill(): Promise<void>
    onEvent(cb: (e: ConsoleEvent) => void): () => void
  }
  cookies: {
    /** Testa a configuração de cookies atual com uma extração simples. */
    test(): Promise<CookiesTestResult>
    saved(): Promise<SavedCookies>
    /** Guarda os cookies da área de transferência, somando aos dos outros sites. */
    paste(): Promise<CookiesTestResult>
    remove(site: Site): Promise<SavedCookies>
  }
  errors: {
    list(): Promise<ErrorEntry[]>
    clear(): Promise<void>
    onEvent(cb: (e: ErrorsEvent) => void): () => void
  }
  archive: {
    /** IDs de vídeos já baixados na pasta (download archive do yt-dlp). */
    ids(outputDir: string): Promise<string[]>
  }
  library: {
    /** Archive, arquivos de áudio e downloads em outras pastas, para marcar "baixada"/duplicada. */
    folderInfo(outputDir: string, videoIds: string[]): Promise<FolderInfo>
    /** Gera/sobrescreve <pasta>/<playlist>.m3u8 com as faixas encontradas, na ordem dada. */
    writeM3u(req: M3uRequest): Promise<M3uResult>
  }
  cd: {
    /** Lê os arquivos de áudio de uma pasta (independente da playlist). */
    scanFolder(dir: string, recursive: boolean): Promise<CdScanResult>
    /** Localiza os arquivos já baixados das faixas da playlist (na pasta de destino). */
    resolvePlaylist(outputDir: string, items: CdPlaylistItem[]): Promise<CdScanResult>
    /** Inicia a conversão/exportação. Retorna a pasta criada. */
    start(req: CdExportRequest): Promise<{ outDir: string }>
    cancel(): Promise<void>
    state(): Promise<CdExportState>
    onEvent(cb: (e: CdEvent) => void): () => void
  }
  clipboard: {
    /** Link do YouTube copiado (quando o monitor está ligado). */
    onUrl(cb: (url: string) => void): () => void
  }
  playlist: {
    load(url: string, opts?: PlaylistLoadOptions): Promise<{ loadId: string }>
    cancel(): Promise<void>
    /** Busca vídeos no YouTube (para substituir uma faixa indisponível). */
    search(query: string): Promise<SearchResult[]>
    /** Substitui a faixa pelo vídeo informado (validado antes). Retorna a linha atualizada. */
    replace(req: ReplaceRequest): Promise<Track>
    /** Desfaz a substituição. Retorna a linha original. */
    unreplace(playlistId: string, originalId: string): Promise<Track>
    onEvent(cb: (e: PlaylistEvent) => void): () => void
  }
}
