import { NextResponse } from 'next/server'
import { withApi } from '@/lib/layers/with-api'
import { createBackup, listBackups, pruneBackups, backupFilePath } from '@/lib/layers/backup'
import { RULES } from '@/lib/layers/ratelimit'
import type { BackupInfo } from '@/lib/layers/types'
import { log } from '@/lib/layers/logger'

export const dynamic = 'force-dynamic'

/**
 * LAYER 13 — create and list database backups (SQLite VACUUM INTO
 * snapshots). Download is served inline for manual off-site copies.
 */
export const GET = withApi({ route: 'GET /api/system/backups' }, async (req) => {
  const url = new URL(req.url)
  const download = url.searchParams.get('download')
  if (download) {
    const p = backupFilePath(download)
    if (!p) return NextResponse.json({ error: 'Backup file not found' }, { status: 404 })
    const { readFile } = await import('fs/promises')
    const buf = await readFile(p)
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="${download}"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  const rows = await listBackups()
  const backups: BackupInfo[] = rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    sizeBytes: r.sizeBytes,
    kind: (r.kind === 'scheduled' ? 'scheduled' : 'manual') as 'manual' | 'scheduled',
    createdAt: r.createdAt.toISOString(),
  }))
  return NextResponse.json({ backups }, { headers: { 'Cache-Control': 'no-store' } })
})

export const POST = withApi({ route: 'POST /api/system/backups', rule: RULES.backup }, async (_req, ctx) => {
  const { record } = await createBackup('manual')
  pruneBackups(10)
  ctx.log('info', `backup created: ${record.filename} (${record.sizeBytes} bytes)`)
  log('info', 'database backup created (VACUUM INTO snapshot)', {
    requestId: ctx.requestId,
    route: 'POST /api/system/backups',
    extra: { filename: record.filename, sizeBytes: record.sizeBytes },
  })
  const backup: BackupInfo = {
    id: record.id,
    filename: record.filename,
    sizeBytes: record.sizeBytes,
    kind: 'manual',
    createdAt: record.createdAt.toISOString(),
  }
  return NextResponse.json({ backup }, { status: 201 })
})
