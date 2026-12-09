import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { createTradeFromInput, serializeTrade, tradeInclude, updateTradeFromInput, validateImageDataUrl } from '@/lib/meridian/server/serialize'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const attachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  data: z.string(),
})

const tradeInputSchema = z.object({
  id: z.string().optional(),
  accountId: z.string().min(1),
  symbol: z.string().min(1).max(40),
  instrumentClass: z.enum(['future', 'forex', 'equity', 'option', 'crypto']),
  side: z.enum(['LONG', 'SHORT']),
  quantity: z.number().positive(),
  multiplier: z.number().positive(),
  tickSize: z.number().positive(),
  pipSize: z.number().nonnegative(),
  entryPrice: z.number(),
  exitPrice: z.number().nullable(),
  stopLoss: z.number().nullable(),
  takeProfit: z.number().nullable(),
  entryTime: z.string(),
  exitTime: z.string().nullable(),
  commission: z.number(),
  fees: z.number(),
  swap: z.number(),
  status: z.enum(['OPEN', 'CLOSED', 'EXPIRED']),
  playbookId: z.string().nullable(),
  session: z.string(),
  style: z.string().default(''),
  rating: z.number().int().min(1).max(5),
  setup: z.string(),
  mistakes: z.array(z.string()),
  marketCondition: z.string(),
  timeframe: z.string(),
  emotionPre: z.string(),
  emotionDuring: z.string(),
  emotionPost: z.string(),
  lessons: z.string(),
  mistakesNext: z.string(),
  notes: z.string(),
  expiredOption: z.boolean(),
  mae: z.number(),
  mfe: z.number(),
  plannedRisk: z.number(),
  tagIds: z.array(z.string()),
  attachments: z.array(attachmentSchema).max(5),
})

export const GET = withApi({ route: 'GET /api/trades' }, async (_req) => {
  const rows = await db.trade.findMany({ include: tradeInclude, orderBy: { entryTime: 'desc' } })
  return NextResponse.json(rows.map(serializeTrade))
})

export const POST = withApi({ route: 'POST /api/trades' }, async (req) => {
  const body = await req.json()
  const parsed = tradeInputSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid trade payload', details: parsed.error.issues.slice(0, 6) }, { status: 400 })
  }
  const input = parsed.data

  // validate uploaded images (magic bytes) — seeded /seed/*.png paths are allowed
  for (const a of input.attachments) {
    if (a.data.startsWith('data:')) {
      const v = validateImageDataUrl(a.data)
      if (!v.ok) return NextResponse.json({ error: `Attachment "${a.name}": ${v.reason}` }, { status: 400 })
    }
  }
  if (input.attachments.length > 5) {
    return NextResponse.json({ error: 'Maximum 5 chart screenshots per trade' }, { status: 400 })
  }
  if (input.exitPrice != null && !input.exitTime) {
    return NextResponse.json({ error: 'Exit time required when exit price is set' }, { status: 400 })
  }
  if (input.exitTime && input.exitPrice == null && input.status === 'CLOSED') {
    return NextResponse.json({ error: 'Exit price required for a closed trade' }, { status: 400 })
  }

  if (input.id) {
    const updated = await updateTradeFromInput(input.id, input)
    return NextResponse.json(serializeTrade(updated!))
  }
  const created = await createTradeFromInput(input)
  const full = await db.trade.findUnique({ where: { id: created.id }, include: tradeInclude })
  return NextResponse.json(serializeTrade(full!))
})

export const DELETE = withApi({ route: 'DELETE /api/trades' }, async (req) => {
  const body = await req.json()
  const ids = z.array(z.string()).min(1).parse(body?.ids)
  const deleted = await db.trade.deleteMany({ where: { id: { in: ids } } })
  return NextResponse.json({ deleted: deleted.count })
})
