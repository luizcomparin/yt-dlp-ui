import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

// SQLite embutido no Node (node:sqlite) — sem módulo nativo para recompilar.
// Migrações são aplicadas em ordem, controladas por `PRAGMA user_version`.

const MIGRATIONS: string[] = [
  // 1: cache de playlists e vídeos (fase 2)
  `
  CREATE TABLE playlists (
    id          TEXT PRIMARY KEY,
    url         TEXT NOT NULL,
    title       TEXT NOT NULL,
    channel     TEXT,
    count       INTEGER,
    is_single   INTEGER NOT NULL DEFAULT 0,
    fetched_at  INTEGER NOT NULL
  );
  CREATE TABLE videos (
    id                  TEXT PRIMARY KEY,
    title               TEXT NOT NULL,
    channel             TEXT,
    duration            REAL,
    upload_date         TEXT,
    timestamp           INTEGER,
    availability        TEXT NOT NULL DEFAULT 'pending',
    availability_reason TEXT,
    size_bytes          INTEGER,
    size_is_estimate    INTEGER NOT NULL DEFAULT 1,
    best_format_json    TEXT,
    formats_json        TEXT,
    enriched_at         INTEGER,
    updated_at          INTEGER NOT NULL
  );
  CREATE TABLE playlist_items (
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    video_id    TEXT NOT NULL REFERENCES videos(id),
    idx         INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, video_id)
  );
  CREATE INDEX playlist_items_order ON playlist_items(playlist_id, idx);
  `,
  // 2: fila de download (fase 4)
  `
  CREATE TABLE jobs (
    id              TEXT PRIMARY KEY,
    video_id        TEXT NOT NULL,
    playlist_id     TEXT,
    url             TEXT NOT NULL,
    title           TEXT NOT NULL,
    position        INTEGER NOT NULL,
    format          TEXT NOT NULL,
    output_dir      TEXT NOT NULL,
    output_template TEXT NOT NULL,
    status          TEXT NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0,
    file_path       TEXT,
    temp_path       TEXT,
    error           TEXT,
    error_kind      TEXT,
    command         TEXT,
    created_at      INTEGER NOT NULL,
    started_at      INTEGER,
    finished_at     INTEGER
  );
  CREATE INDEX jobs_status_position ON jobs(status, position);
  CREATE INDEX jobs_video ON jobs(video_id);
  `,
  // 3: log de erros (fase 5) — histórico permanente, independente da fila
  `
  CREATE TABLE errors (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id      TEXT,
    video_id    TEXT NOT NULL,
    playlist_id TEXT,
    title       TEXT NOT NULL,
    url         TEXT NOT NULL,
    kind        TEXT NOT NULL,
    reason      TEXT NOT NULL,
    message     TEXT NOT NULL,
    command     TEXT,
    attempt     INTEGER NOT NULL,
    final       INTEGER NOT NULL,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX errors_created ON errors(created_at);
  `,
  // 4: onde cada vídeo foi salvo (fase 7: M3U e duplicadas) — sobrevive a "limpar concluídos"
  `
  CREATE TABLE downloads (
    video_id    TEXT NOT NULL,
    output_dir  TEXT NOT NULL,
    file_path   TEXT NOT NULL,
    title       TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (video_id, output_dir)
  );
  `,
  // 5: substituição de faixas indisponíveis por outro vídeo, mantendo a posição na playlist
  `
  CREATE TABLE replacements (
    playlist_id    TEXT NOT NULL,
    original_id    TEXT NOT NULL,
    replacement_id TEXT NOT NULL,
    created_at     INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, original_id)
  );
  `,
  // 6: vídeo além de áudio — formatos de vídeo, tipo do job e downloads separados por tipo
  `
  ALTER TABLE videos ADD COLUMN video_formats_json TEXT;
  ALTER TABLE jobs ADD COLUMN media TEXT NOT NULL DEFAULT 'audio';
  ALTER TABLE jobs ADD COLUMN container TEXT;
  CREATE TABLE downloads_new (
    video_id    TEXT NOT NULL,
    output_dir  TEXT NOT NULL,
    media       TEXT NOT NULL DEFAULT 'audio',
    file_path   TEXT NOT NULL,
    title       TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (video_id, output_dir, media)
  );
  INSERT INTO downloads_new (video_id, output_dir, media, file_path, title, created_at)
    SELECT video_id, output_dir, 'audio', file_path, title, created_at FROM downloads;
  DROP TABLE downloads;
  ALTER TABLE downloads_new RENAME TO downloads;
  `,
  // 7: miniatura guardada (data: URL) dos sites sem endereço fixo (Instagram, Facebook); NULL = a do YouTube, pelo id
  `
  ALTER TABLE videos ADD COLUMN thumbnail TEXT;
  `,
  // 8: em que formato cada arquivo foi baixado; um registro por extensão (arquivos de extensões diferentes convivem).
  // O formato dos downloads antigos vem do job, se ele ainda estiver na fila e tiver um format_id exato
  // ("137+ba…", "251"); os seletores genéricos começam com "b" ("bestaudio", "bv*…") e ficam NULL = não se sabe.
  `
  ALTER TABLE jobs ADD COLUMN format_id TEXT;
  ALTER TABLE jobs ADD COLUMN format_label TEXT;
  UPDATE jobs SET format_id = substr(format, 1, min(instr(format || '+', '+'), instr(format || '/', '/')) - 1)
    WHERE format NOT LIKE 'b%';
  CREATE TABLE downloads_new (
    video_id     TEXT NOT NULL,
    output_dir   TEXT NOT NULL,
    media        TEXT NOT NULL DEFAULT 'audio',
    ext          TEXT NOT NULL,
    file_path    TEXT NOT NULL,
    title        TEXT NOT NULL,
    format_id    TEXT,
    format_label TEXT,
    container    TEXT,
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (video_id, output_dir, media, ext)
  );
  INSERT INTO downloads_new (video_id, output_dir, media, ext, file_path, title, format_id, container, created_at)
    SELECT d.video_id, d.output_dir, d.media,
      lower(replace(d.file_path, rtrim(d.file_path, replace(d.file_path, '.', '')), '')),
      d.file_path, d.title, j.format_id, j.container, d.created_at
    FROM downloads d LEFT JOIN jobs j ON j.id = (
      SELECT id FROM jobs WHERE video_id = d.video_id AND output_dir = d.output_dir AND media = d.media AND status = 'done'
      ORDER BY finished_at DESC LIMIT 1);
  DROP TABLE downloads;
  ALTER TABLE downloads_new RENAME TO downloads;
  `
]

let db: DatabaseSync | null = null

export function openDb(file: string): DatabaseSync {
  if (db) return db
  mkdirSync(dirname(file), { recursive: true })
  db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  migrate(db)
  return db
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Banco não inicializado (chame openDb no startup).')
  return db
}

export function closeDb(): void {
  db?.close()
  db = null
}

/** `upTo`: só para testar uma migração a partir de um banco antigo. */
export function migrate(d: DatabaseSync, upTo = MIGRATIONS.length): void {
  const { user_version: current } = d.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = current; v < upTo; v++) {
    transaction(d, () => {
      d.exec(MIGRATIONS[v])
      d.exec(`PRAGMA user_version = ${v + 1}`)
    })
  }
}

export function transaction<T>(d: DatabaseSync, fn: () => T): T {
  d.exec('BEGIN')
  try {
    const result = fn()
    d.exec('COMMIT')
    return result
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
}
