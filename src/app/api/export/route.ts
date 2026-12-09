import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { tradeInclude } from '@/lib/meridian/server/serialize'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

/** GET /api/export — Read-Only Review Bundle (full workspace JSON snapshot). */
export const GET = withApi({ route: 'GET /api/export' }, async (_req) => {
  const [accounts, trades, playbooks, tags, folders, notes, importTemplates, kv, batches] = await Promise.all([
    db.account.findMany(),
    db.trade.findMany({ include: tradeInclude, orderBy: { entryTime: 'asc' } }),
    db.playbook.findMany({ include: { rules: { orderBy: { sortOrder: 'asc' } } } }),
    db.tag.findMany(),
    db.notebookFolder.findMany(),
    db.notebookNote.findMany({ orderBy: { updatedAt: 'desc' } }),
    db.importTemplate.findMany(),
    db.workspaceKV.findUnique({ where: { key: 'settings' } }),
    db.workspaceKV.findMany({ where: { key: { startsWith: 'import-batch:' } } }),
  ])

  let settings: unknown = null
  try {
    settings = kv ? JSON.parse(kv.value) : null
  } catch {
    settings = null
  }

  // strip heavy base64 attachments (keep metadata) for a lean review bundle
  const leanTrades = trades.map((t) => ({
    ...t,
    attachments: t.attachments.map((a) => ({ id: a.id, name: a.name, mimeType: a.mimeType, size: a.size })),
    mistakes: (() => {
      try {
        return JSON.parse(t.mistakes)
      } catch {
        return []
      }
    })(),
  }))

  const bundle = {
    meta: {
      app: 'TradeNotBook',
      kind: 'read-only-review-bundle',
      generatedAt: new Date().toISOString(),
      schemaVersion: 1,
      counts: {
        accounts: accounts.length,
        trades: trades.length,
        playbooks: playbooks.length,
        notes: notes.length,
      },
    },
    settings,
    accounts,
    trades: leanTrades,
    playbooks,
    tags,
    notebook: { folders, notes },
    importTemplates,
    importBatches: batches.map((b) => ({ key: b.key, value: JSON.parse(b.value) })),
  }

  const filename = `meridian-desk-review-bundle-${new Date().toISOString().slice(0, 10)}.json`
  return new NextResponse(JSON.stringify(bundle, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
})
