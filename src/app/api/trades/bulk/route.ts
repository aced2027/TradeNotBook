import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'
import { RULES } from '@/lib/layers/ratelimit'

export const dynamic = 'force-dynamic'

const schema = z.object({
  action: z.enum(['assign-strategy', 'add-tag', 'remove-tag']),
  ids: z.array(z.string()).min(1),
  playbookId: z.string().nullable().optional(),
  tagId: z.string().optional(),
})

export const POST = withApi({ route: 'POST /api/trades/bulk', rule: RULES.import }, async (req) => {
  const parsed = schema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid bulk payload' }, { status: 400 })
  const { action, ids, playbookId, tagId } = parsed.data

  if (action === 'assign-strategy') {
    const r = await db.trade.updateMany({
      where: { id: { in: ids } },
      data: { playbookId: playbookId ?? null },
    })
    return NextResponse.json({ updated: r.count })
  }

  if (!tagId) return NextResponse.json({ error: 'tagId required' }, { status: 400 })
  const tag = await db.tag.findUnique({ where: { id: tagId } })
  if (!tag) return NextResponse.json({ error: 'Tag not found' }, { status: 404 })
  if (action === 'remove-tag') {
    const r = await db.tradeTag.deleteMany({ where: { tradeId: { in: ids }, tagId } })
    return NextResponse.json({ updated: r.count })
  }
  const existing = await db.tradeTag.findMany({ where: { tradeId: { in: ids }, tagId } })
  const existingTradeIds = new Set(existing.map((e) => e.tradeId))
  const toCreate = ids.filter((id) => !existingTradeIds.has(id)).map((tradeId) => ({ tradeId, tagId }))
  if (toCreate.length) await db.tradeTag.createMany({ data: toCreate })
  return NextResponse.json({ updated: toCreate.length })
})
