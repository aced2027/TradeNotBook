/**
 * LAYER 13 — Availability & Recovery (backups).
 *
 * SQLite backup via `VACUUM INTO`, which produces a consistent snapshot
 * even while the database is in use (unlike a raw file copy with WAL).
 * Every backup is recorded in the BackupRecord table so the console can
 * verify recency — per the guide, a backup nobody tested is not a backup,
 * so the console also exposes restore steps.
 */

import fs from 'fs'
import path from 'path'
import { db } from '@/lib/db'

const BACKUP_DIR = path.join(process.cwd(), 'db', 'backups')

export async function createBackup(kind: 'manual' | 'scheduled' = 'manual') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const filename = `tnb-backup-${stamp}.db`
  const target = path.join(BACKUP_DIR, filename)
  await db.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`)
  const size = fs.statSync(target).size
  const record = await db.backupRecord.create({
    data: { filename, sizeBytes: size, kind },
  })
  return { record, path: target }
}

export async function listBackups() {
  return db.backupRecord.findMany({ orderBy: { createdAt: 'desc' }, take: 25 })
}

export function backupFilePath(filename: string): string | null {
  const safe = path.basename(filename)
  const p = path.join(BACKUP_DIR, safe)
  return fs.existsSync(p) ? p : null
}

/** Prune: keep the newest N backup files on disk to avoid unbounded growth. */
export function pruneBackups(keep = 10): void {
  try {
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('tnb-backup-') && f.endsWith('.db'))
      .map((f) => ({ f, t: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
    for (const { f } of files.slice(keep)) {
      fs.rmSync(path.join(BACKUP_DIR, f), { force: true })
    }
  } catch {
    /* best effort */
  }
}
