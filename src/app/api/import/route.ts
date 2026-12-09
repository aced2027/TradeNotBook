import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash, randomUUID } from 'crypto'
import { db } from '@/lib/db'
import { lookupPreset } from '@/lib/meridian/instruments'
import { withApi } from '@/lib/layers/with-api'
import { RULES } from '@/lib/layers/ratelimit'

export const dynamic = 'force-dynamic'

const schema = z.object({
  accountId: z.string().min(1),
  mode: z.enum(['round-trip', 'raw-fills']),
  grouping: z.enum(['FIFO', 'LIFO']).default('FIFO'),
  rows: z.array(z.record(z.string(), z.string())).min(1).max(2000),
  mapping: z.object({
    symbol: z.string(),
    side: z.string(),
    quantity: z.string(),
    entryPrice: z.string(),
    exitPrice: z.string().optional(),
    entryTime: z.string(),
    exitTime: z.string().optional(),
    commission: z.string().optional(),
    stopLoss: z.string().optional(),
    takeProfit: z.string().optional(),
  }),
  templateName: z.string().optional(),
  saveTemplate: z.boolean().optional(),
})

function parseNum(v: string | undefined): number | null {
  if (v == null) return null
  const cleaned = v.replace(/[$,\s]/g, '')
  if (!cleaned || cleaned === '-') return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

function parseTime(v: string | undefined): Date | null {
  if (!v) return null
  const s = v.trim().replace(/\s+/g, ' ')
  // ISO / datetime-local
  let d = new Date(s)
  if (Number.isNaN(d.getTime())) d = new Date(s.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) d = new Date(s + 'Z')
  if (Number.isNaN(d.getTime())) d = new Date(s.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? null : d
}

function normalizeSide(v: string | undefined): 'LONG' | 'SHORT' | null {
  if (!v) return null
  const s = v.trim().toUpperCase()
  if (['LONG', 'BUY', 'B', 'BOT', 'BUY_TO_OPEN'].includes(s)) return 'LONG'
  if (['SHORT', 'SELL', 'S', 'SLD', 'SELL_TO_CLOSE'].includes(s)) return 'SHORT'
  return null
}

function normKey(v: string | undefined): string {
  return (v ?? '').trim().toUpperCase()
}

function sessionOfHour(date: Date, tz: string): string {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, hour: '2-digit' })
  const h = Number(fmt.format(date).replace(/\D/g, '')) || 0
  if (h < 4) return 'Overnight'
  if (h < 9) return 'Pre-Market'
  if (h < 10.5) return 'Open Drive'
  if (h < 12) return 'Morning'
  if (h < 14) return 'Midday'
  if (h < 15.5) return 'Afternoon'
  if (h < 17) return 'Close'
  return 'Overnight'
}

/** Trading style inferred from holding period: Scalp < 30m, Day < 8h, Swing < 7d, Position beyond. */
function styleOfHold(entryTime: Date, exitTime: Date | null, instrumentClass: string): string {
  if (!exitTime) return instrumentClass === 'crypto' ? 'Swing' : 'Day Trade'
  const mins = (exitTime.getTime() - entryTime.getTime()) / 60_000
  if (mins < 30) return 'Scalping'
  if (mins < 8 * 60) return 'Day Trade'
  if (mins < 7 * 24 * 60) return 'Swing'
  return 'Position'
}

interface Fill {
  symbol: string
  side: 'BUY' | 'SELL'
  price: number
  qty: number
  time: Date
  commission: number
  hash: string
}

export const POST = withApi({ route: 'POST /api/import', rule: RULES.import }, async (req, ctx) => {
  const parsed = schema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid import payload', details: parsed.error.issues.slice(0, 5) }, { status: 400 })
  const { accountId, mode, grouping, rows, mapping, templateName, saveTemplate } = parsed.data

  const account = await db.account.findUnique({ where: { id: accountId } })
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 })

  const settingsKv = await db.workspaceKV.findUnique({ where: { key: 'settings' } })
  let tz = 'America/New_York'
  try {
    tz = settingsKv ? JSON.parse(settingsKv.value).timezone : tz
  } catch { /* default */ }

  const hashOf = (symbol: string, side: string, price: number, qty: number, time: Date) =>
    createHash('sha256')
      .update(`${accountId}|${normKey(symbol)}|${normKey(side)}|${price}|${qty}|${time.toISOString()}`)
      .digest('hex')

  const mkTradeData = (symbol: string, side: 'LONG' | 'SHORT', qty: number, entryPrice: number, exitPrice: number | null, entryTime: Date, exitTime: Date | null, commission: number, stopLoss: number | null, takeProfit: number | null) => {
    const preset = lookupPreset(symbol)
    const status = exitPrice != null ? 'CLOSED' : 'OPEN'
    const plannedRisk = stopLoss != null ? Math.abs(entryPrice - stopLoss) * qty * (preset?.multiplier ?? 1) : 0
    return {
      accountId,
      symbol: symbol.toUpperCase(),
      instrumentClass: preset?.cls ?? 'equity',
      side,
      quantity: qty,
      multiplier: preset?.multiplier ?? 1,
      tickSize: preset?.tickSize ?? 0.01,
      pipSize: preset?.pipSize ?? 0,
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      entryTime,
      exitTime,
      commission,
      fees: 0,
      swap: 0,
      status,
      session: sessionOfHour(entryTime, tz),
      style: styleOfHold(entryTime, exitTime, preset?.cls ?? 'equity'),
      rating: 3,
      setup: 'Imported',
      mistakes: '[]',
      marketCondition: '',
      timeframe: '',
      emotionPre: '',
      emotionDuring: '',
      emotionPost: '',
      lessons: '',
      mistakesNext: '',
      notes: '',
      expiredOption: false,
      mae: 0,
      mfe: 0,
      plannedRisk,
    }
  }

  const createdIds: string[] = []
  let skipped = 0

  /* ---- dedupe helper ---- */
  const hashes = new Set<string>()
  const existingHashes = await db.execution.findMany({ where: { dedupeHash: { not: null } }, select: { dedupeHash: true } })
  for (const e of existingHashes) hashes.add(e.dedupeHash!)

  const isDuplicate = (h: string) => hashes.has(h)

  if (mode === 'round-trip') {
    for (const row of rows) {
      const symbol = row[mapping.symbol]
      const side = normalizeSide(row[mapping.side])
      const qty = parseNum(row[mapping.quantity])
      const entryPrice = parseNum(row[mapping.entryPrice])
      const exitPriceRaw = mapping.exitPrice ? parseNum(row[mapping.exitPrice]) : null
      const entryTime = parseTime(row[mapping.entryTime])
      const exitTime = mapping.exitTime ? parseTime(row[mapping.exitTime]) : null
      const commission = (mapping.commission ? parseNum(row[mapping.commission]) : 0) ?? 0
      const stopLoss = mapping.stopLoss ? parseNum(row[mapping.stopLoss]) : null
      const takeProfit = mapping.takeProfit ? parseNum(row[mapping.takeProfit]) : null

      if (!symbol || !side || qty == null || entryPrice == null || !entryTime) {
        skipped++
        continue
      }
      const hash = hashOf(symbol, side === 'LONG' ? 'BUY' : 'SELL', entryPrice, qty, entryTime)
      if (isDuplicate(hash)) {
        skipped++
        continue
      }
      hashes.add(hash)
      const trade = await db.trade.create({
        data: {
          ...mkTradeData(symbol, side, qty, entryPrice, exitPriceRaw, entryTime, exitTime, Math.abs(commission), stopLoss, takeProfit),
          executions: {
            create: [
              { time: entryTime, side: side === 'LONG' ? 'BUY' : 'SELL', price: entryPrice, quantity: qty, kind: 'ENTRY', note: 'Imported fill', dedupeHash: hash },
              ...(exitPriceRaw != null && exitTime
                ? [{ time: exitTime, side: side === 'LONG' ? 'SELL' : 'BUY', price: exitPriceRaw, quantity: qty, kind: 'EXIT' as const, note: 'Imported fill' }]
                : []),
            ],
          },
        },
      })
      createdIds.push(trade.id)
    }
  } else {
    /* ---- raw fills → FIFO/LIFO matching into round trips ---- */
    const fills: Fill[] = []
    for (const row of rows) {
      const symbol = row[mapping.symbol]
      const side = normalizeSide(row[mapping.side])
      const price = parseNum(row[mapping.entryPrice])
      const qty = parseNum(row[mapping.quantity])
      const time = parseTime(row[mapping.entryTime])
      const commission = Math.abs((mapping.commission ? parseNum(row[mapping.commission]) : 0) ?? 0)
      if (!symbol || !side || price == null || qty == null || !time) {
        skipped++
        continue
      }
      fills.push({ symbol: symbol.toUpperCase(), side: side === 'LONG' ? 'BUY' : 'SELL', price, qty, time, commission, hash: '' })
    }
    fills.sort((a, b) => a.time.getTime() - b.time.getTime())

    // per-symbol open lots queue
    const queues = new Map<string, { side: 'BUY' | 'SELL'; price: number; qty: number; time: Date; commission: number }[]>()

    for (const fill of fills) {
      fill.hash = hashOf(fill.symbol, fill.side, fill.price, fill.qty, fill.time)
      const queue = queues.get(fill.symbol) ?? []

      // close against opposite-side lots
      while (fill.qty > 0) {
        const openSide: 'BUY' | 'SELL' = fill.side === 'BUY' ? 'SELL' : 'BUY'
        const idx = queue.findIndex((q) => q.side === openSide && q.qty > 0)
        const oppositeQueue = queue.filter((q) => q.side === openSide && q.qty > 0)
        if (idx === -1 || oppositeQueue.length === 0) break

        const lotIdx = grouping === 'FIFO' ? queue.findIndex((q) => q.side === openSide && q.qty > 0) : findLastIndex(queue, (q) => q.side === openSide && q.qty > 0)
        const lot = queue[lotIdx]
        const matched = Math.min(lot.qty, fill.qty)

        const entryHash = hashOf(fill.symbol, lot.side, lot.price, matched, lot.time)
        if (!isDuplicate(entryHash)) {
          hashes.add(entryHash)
          const exitTime = fill.time
          const tradeSide = lot.side === 'BUY' ? 'LONG' : 'SHORT'
          const commission = Math.round((lot.commission + fill.commission) * 100) / 100
          const trade = await db.trade.create({
            data: {
              ...mkTradeData(fill.symbol, tradeSide, matched, lot.price, fill.price, lot.time, exitTime, commission, null, null),
              executions: {
                create: [
                  { time: lot.time, side: lot.side, price: lot.price, quantity: matched, kind: 'ENTRY', note: `Imported fill (${grouping})`, dedupeHash: entryHash },
                  { time: exitTime, side: fill.side, price: fill.price, quantity: matched, kind: 'EXIT', note: `Imported fill (${grouping})` },
                ],
              },
            },
          })
          createdIds.push(trade.id)
        } else {
          skipped++
        }

        lot.qty -= matched
        fill.qty -= matched
        if (lot.qty <= 0) queue.splice(lotIdx, 1)
      }

      if (fill.qty > 0) {
        queue.push({ side: fill.side, price: fill.price, qty: fill.qty, time: fill.time, commission: fill.commission })
      }
      queues.set(fill.symbol, queue)
    }

    // remaining open lots → open positions (salt the hash so a partial-close
    // remainder is never confused with the matched portion of the same fill)
    for (const [symbol, queue] of queues) {
      for (const lot of queue) {
        if (lot.qty <= 0) continue
        const entryHash = hashOf(symbol, lot.side, lot.price, lot.qty, lot.time) + '-open'
        if (isDuplicate(entryHash)) {
          skipped++
          continue
        }
        hashes.add(entryHash)
        const trade = await db.trade.create({
          data: {
            ...mkTradeData(symbol, lot.side === 'BUY' ? 'LONG' : 'SHORT', lot.qty, lot.price, null, lot.time, null, lot.commission, null, null),
            executions: {
              create: [{ time: lot.time, side: lot.side, price: lot.price, quantity: lot.qty, kind: 'ENTRY', note: 'Imported open fill', dedupeHash: entryHash }],
            },
          },
        })
        createdIds.push(trade.id)
      }
    }
  }

  /* ---- batch bookkeeping for undo ---- */
  const batchId = randomUUID()
  await db.workspaceKV.create({
    data: { key: `import-batch:${batchId}`, value: JSON.stringify({ tradeIds: createdIds, at: new Date().toISOString(), mode, grouping }) },
  })

  /* ---- optional template save ---- */
  if (saveTemplate && templateName) {
    const existing = await db.importTemplate.findFirst({ where: { name: templateName } })
    const mappingJson = JSON.stringify(mapping)
    if (existing) {
      await db.importTemplate.update({ where: { id: existing.id }, data: { mapping: mappingJson } })
    } else {
      await db.importTemplate.create({ data: { name: templateName, broker: account.broker, mapping: mappingJson } })
    }
  }

  ctx.log('info', `import finished: ${createdIds.length} created, ${skipped} skipped (${mode})`)
  return NextResponse.json({ imported: createdIds.length, skipped, batchId })
})

export const DELETE = withApi({ route: 'DELETE /api/import' }, async (req) => {
  const batchId = new URL(req.url).searchParams.get('batchId')
  if (!batchId) return NextResponse.json({ error: 'batchId required' }, { status: 400 })
  const kv = await db.workspaceKV.findUnique({ where: { key: `import-batch:${batchId}` } })
  if (!kv) return NextResponse.json({ error: 'Batch not found' }, { status: 404 })
  const { tradeIds } = JSON.parse(kv.value) as { tradeIds: string[] }
  const r = await db.trade.deleteMany({ where: { id: { in: tradeIds } } })
  await db.workspaceKV.delete({ where: { key: `import-batch:${batchId}` } })
  return NextResponse.json({ ok: true, deleted: r.count })
})

function findLastIndex<T>(arr: T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i
  return -1
}
