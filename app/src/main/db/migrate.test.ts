import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { migrate } from './index'

it('migração 8: formato dos downloads antigos vem do job, quando é exato', () => {
  const db = new DatabaseSync(':memory:')
  migrate(db, 7)
  const job = db.prepare(`INSERT INTO jobs (id, video_id, url, title, position, format, media, container, output_dir, output_template, status, created_at, finished_at)
    VALUES (?, ?, '', '', 1, ?, ?, ?, 'D', '', 'done', 1, 1)`)
  const dl = db.prepare(`INSERT INTO downloads (video_id, output_dir, media, file_path, title, created_at) VALUES (?, 'D', ?, ?, '', 1)`)
  job.run('j1', 'v1', '136+ba[ext=m4a]/136+ba/bv*+ba', 'video', 'mp4')
  dl.run('v1', 'video', 'D:\\a.b\\Sr. X.MP4')
  job.run('j2', 'v2', 'bestaudio[ext=m4a]/bestaudio', 'audio', null)
  dl.run('v2', 'audio', 'D:\\x.m4a')
  job.run('j3', 'v3', '251', 'audio', null)
  dl.run('v3', 'audio', 'D:\\y.opus')
  dl.run('v4', 'audio', 'D:\\z.opus') // sem job
  job.run('j5', 'v5', '137/bv*+ba', 'video', 'mkv')
  migrate(db)
  const rows = db.prepare('SELECT video_id, ext, format_id, container FROM downloads ORDER BY video_id').all().map((r) => Object.values(r))
  expect(rows).toEqual([
    ['v1', 'mp4', '136', 'mp4'],
    ['v2', 'm4a', null, null],
    ['v3', 'opus', '251', null],
    ['v4', 'opus', null, null]
  ])
  expect(db.prepare("SELECT format_id FROM jobs WHERE id = 'j5'").get()).toMatchObject({ format_id: '137' })
})
