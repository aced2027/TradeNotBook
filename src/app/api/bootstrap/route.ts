import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { tradeInclude, serializeTrade, safeJsonArray } from '@/lib/meridian/server/serialize'
import type { BootstrapDTO } from '@/lib/meridian/types'
import type { Prisma } from '@prisma/client'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const DEFAULT_SETTINGS = {
  timezone: 'America/New_York',
  revengeTradeWindowMin: 30,
  maxTradesPerDay: 4,
  defaultAccountId: null as string | null,
  weeklyReviewDay: 'Sunday',
  checklist: [] as string[],
}

export const GET = withApi({ route: 'GET /api/bootstrap' }, async (_req) => {
  const [accounts, tradeRows, playbookRows, tags, folders, noteRows, importTemplateRows, kv] = await Promise.all([
    db.account.findMany({ orderBy: { createdAt: 'asc' } }),
    db.trade.findMany({ include: tradeInclude, orderBy: { entryTime: 'desc' } }),
    db.playbook.findMany({
      include: { rules: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    }),
    db.tag.findMany({ orderBy: { name: 'asc' } }),
    db.notebookFolder.findMany({ orderBy: { sortOrder: 'asc' } }),
    db.notebookNote.findMany({ orderBy: { updatedAt: 'desc' } }),
    db.importTemplate.findMany({ orderBy: { createdAt: 'desc' } }),
    db.workspaceKV.findUnique({ where: { key: 'settings' } }),
  ])

  let settings = DEFAULT_SETTINGS
  if (kv) {
    try {
      settings = { ...DEFAULT_SETTINGS, ...JSON.parse(kv.value) }
    } catch {
      /* keep defaults */
    }
  }

  const payload: BootstrapDTO = {
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      broker: a.broker,
      currency: a.currency,
      startingBalance: a.startingBalance,
      isActive: a.isActive,
      createdAt: a.createdAt.toISOString(),
    })),
    trades: tradeRows.map(serializeTrade),
    playbooks: playbookRows.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      setup: p.setup,
      instruments: p.instruments,
      timeframes: p.timeframes,
      sessions: p.sessions,
      riskPerTrade: p.riskPerTrade,
      category: p.category,
      isActive: p.isActive,
      createdAt: p.createdAt.toISOString(),
      rules: p.rules.map((r) => ({
        id: r.id,
        playbookId: r.playbookId,
        category: r.category,
        text: r.text,
        sortOrder: r.sortOrder,
      })),
    })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    folders: folders.map((f) => ({ id: f.id, name: f.name, icon: f.icon, sortOrder: f.sortOrder, isSystem: f.isSystem })),
    notes: noteRows.map((n) => ({
      id: n.id,
      folderId: n.folderId,
      title: n.title,
      contentHtml: n.contentHtml,
      plain: n.plain,
      kind: n.kind as 'note' | 'daily' | 'trade' | 'session' | 'recap',
      isFavorite: n.isFavorite,
      isTemplate: n.isTemplate,
      tradeId: n.tradeId,
      dayDate: n.dayDate,
      sessionLog: safeJsonArray(n.sessionLog).length
        ? (JSON.parse(n.sessionLog) as { t: string; text: string }[])
        : [],
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    })),
    importTemplates: importTemplateRows.map((t) => {
      let mapping: Record<string, string> = {}
      try {
        mapping = JSON.parse(t.mapping)
      } catch {
        mapping = {}
      }
      return { id: t.id, name: t.name, broker: t.broker, mapping, createdAt: t.createdAt.toISOString() }
    }),
    settings,
  }

  void ({} as Prisma.TradeInclude)
  return NextResponse.json(payload)
})
