/**
 * Meridian Desk — server helpers: Prisma includes, DTO serialization,
 * and image magic-byte validation.
 */
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import type { TradeDTO, TradeInput } from '../types'

export const tradeInclude = {
  tags: { include: { tag: true } },
  executions: { orderBy: { time: 'asc' as const } },
  attachments: { orderBy: { createdAt: 'asc' as const } },
  ruleChecks: { include: { rule: true } },
} satisfies Prisma.TradeInclude

type TradeWithRelations = Prisma.TradeGetPayload<{ include: typeof tradeInclude }>

export function serializeTrade(t: TradeWithRelations): TradeDTO {
  return {
    id: t.id,
    accountId: t.accountId,
    symbol: t.symbol,
    instrumentClass: t.instrumentClass as TradeDTO['instrumentClass'],
    side: t.side as TradeDTO['side'],
    quantity: t.quantity,
    multiplier: t.multiplier,
    tickSize: t.tickSize,
    pipSize: t.pipSize,
    entryPrice: t.entryPrice,
    exitPrice: t.exitPrice,
    stopLoss: t.stopLoss,
    takeProfit: t.takeProfit,
    entryTime: t.entryTime.toISOString(),
    exitTime: t.exitTime?.toISOString() ?? null,
    commission: t.commission,
    fees: t.fees,
    swap: t.swap,
    status: t.status as TradeDTO['status'],
    playbookId: t.playbookId,
    session: t.session,
    style: t.style,
    rating: t.rating,
    setup: t.setup,
    mistakes: safeJsonArray(t.mistakes),
    marketCondition: t.marketCondition,
    timeframe: t.timeframe,
    emotionPre: t.emotionPre,
    emotionDuring: t.emotionDuring,
    emotionPost: t.emotionPost,
    lessons: t.lessons,
    mistakesNext: t.mistakesNext,
    notes: t.notes,
    expiredOption: t.expiredOption,
    mae: t.mae,
    mfe: t.mfe,
    plannedRisk: t.plannedRisk,
    createdAt: t.createdAt.toISOString(),
    tags: t.tags.map((tt) => ({ id: tt.tag.id, name: tt.tag.name, color: tt.tag.color })),
    executions: t.executions.map((e) => ({
      id: e.id,
      tradeId: e.tradeId,
      time: e.time.toISOString(),
      side: e.side as 'BUY' | 'SELL',
      price: e.price,
      quantity: e.quantity,
      kind: e.kind as TradeDTO['executions'][number]['kind'],
      note: e.note,
    })),
    attachments: t.attachments.map((a) => ({
      id: a.id,
      tradeId: a.tradeId,
      name: a.name,
      mimeType: a.mimeType,
      size: a.size,
      data: a.data,
      createdAt: a.createdAt.toISOString(),
    })),
    ruleChecks: t.ruleChecks.map((c) => ({
      id: c.id,
      tradeId: c.tradeId,
      ruleId: c.ruleId,
      passed: c.passed,
      rule: c.rule ? { id: c.rule.id, category: c.rule.category, text: c.rule.text, playbookId: c.rule.playbookId } : undefined,
    })),
  }
}

export function safeJsonArray(s: string): string[] {
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

/* ------------------------------ trade mutations ----------------------------- */

export async function createTradeFromInput(input: TradeInput) {
  const trade = await db.trade.create({
    data: {
      accountId: input.accountId,
      symbol: input.symbol,
      instrumentClass: input.instrumentClass,
      side: input.side,
      quantity: input.quantity,
      multiplier: input.multiplier,
      tickSize: input.tickSize,
      pipSize: input.pipSize,
      entryPrice: input.entryPrice,
      exitPrice: input.exitPrice,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
      entryTime: new Date(input.entryTime),
      exitTime: input.exitTime ? new Date(input.exitTime) : null,
      commission: input.commission ?? 0,
      fees: input.fees ?? 0,
      swap: input.swap ?? 0,
      status: input.status,
      playbookId: input.playbookId,
      session: input.session,
      style: input.style,
      rating: input.rating,
      setup: input.setup,
      mistakes: JSON.stringify(input.mistakes ?? []),
      marketCondition: input.marketCondition,
      timeframe: input.timeframe,
      emotionPre: input.emotionPre,
      emotionDuring: input.emotionDuring,
      emotionPost: input.emotionPost,
      lessons: input.lessons,
      mistakesNext: input.mistakesNext,
      notes: input.notes,
      expiredOption: input.expiredOption,
      mae: input.mae ?? 0,
      mfe: input.mfe ?? 0,
      plannedRisk: input.plannedRisk ?? 0,
      tags: {
        create: (input.tagIds ?? []).map((tagId) => ({ tagId })),
      },
      executions: {
        create: [
          {
            time: new Date(input.entryTime),
            side: input.side === 'LONG' ? 'BUY' : 'SELL',
            price: input.entryPrice,
            quantity: input.quantity,
            kind: 'ENTRY',
            note: 'Initial fill',
          },
          ...(input.exitPrice != null && input.exitTime
            ? [
                {
                  time: new Date(input.exitTime),
                  side: input.side === 'LONG' ? 'SELL' : 'BUY',
                  price: input.exitPrice,
                  quantity: input.quantity,
                  kind: 'EXIT' as const,
                  note: 'Exit fill',
                },
              ]
            : []),
        ],
      },
      attachments: {
        create: (input.attachments ?? []).slice(0, 5).map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
          data: a.data,
        })),
      },
    },
  })

  if (input.playbookId) {
    const rules = await db.playbookRule.findMany({ where: { playbookId: input.playbookId } })
    if (rules.length) {
      await db.tradeRuleCheck.createMany({
        data: rules.map((r) => ({ tradeId: trade.id, ruleId: r.id, passed: true })),
      })
    }
  }

  return trade
}

export async function updateTradeFromInput(id: string, input: TradeInput) {
  const existing = await db.trade.findUnique({ where: { id }, include: { tags: true, executions: true } })
  if (!existing) throw new Error('Trade not found')

  await db.trade.update({
    where: { id },
    data: {
      accountId: input.accountId,
      symbol: input.symbol,
      instrumentClass: input.instrumentClass,
      side: input.side,
      quantity: input.quantity,
      multiplier: input.multiplier,
      tickSize: input.tickSize,
      pipSize: input.pipSize,
      entryPrice: input.entryPrice,
      exitPrice: input.exitPrice,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
      entryTime: new Date(input.entryTime),
      exitTime: input.exitTime ? new Date(input.exitTime) : null,
      commission: input.commission ?? 0,
      fees: input.fees ?? 0,
      swap: input.swap ?? 0,
      status: input.status,
      playbookId: input.playbookId,
      session: input.session,
      style: input.style,
      rating: input.rating,
      setup: input.setup,
      mistakes: JSON.stringify(input.mistakes ?? []),
      marketCondition: input.marketCondition,
      timeframe: input.timeframe,
      emotionPre: input.emotionPre,
      emotionDuring: input.emotionDuring,
      emotionPost: input.emotionPost,
      lessons: input.lessons,
      mistakesNext: input.mistakesNext,
      notes: input.notes,
      expiredOption: input.expiredOption,
      mae: input.mae ?? 0,
      mfe: input.mfe ?? 0,
      plannedRisk: input.plannedRisk ?? 0,
    },
  })

  // tags: full replace
  await db.tradeTag.deleteMany({ where: { tradeId: id } })
  if (input.tagIds?.length) {
    await db.tradeTag.createMany({ data: input.tagIds.map((tagId) => ({ tradeId: id, tagId })) })
  }

  // attachments: keep existing (matched by data), add new
  const incoming = input.attachments ?? []
  const existingAtts = await db.tradeAttachment.findMany({ where: { tradeId: id } })
  const keepIds = new Set(
    incoming
      .map((a) => existingAtts.find((e) => e.data === a.data)?.id)
      .filter(Boolean) as string[],
  )
  await db.tradeAttachment.deleteMany({ where: { tradeId: id, id: { notIn: [...keepIds] } } })
  const newAtts = incoming.filter((a) => !existingAtts.some((e) => e.data === a.data)).slice(0, 5)
  if (newAtts.length) {
    await db.tradeAttachment.createMany({
      data: newAtts.map((a) => ({ tradeId: id, name: a.name, mimeType: a.mimeType, size: a.size, data: a.data })),
    })
  }

  // executions: rebuild ENTRY/EXIT from current values, preserve PARTIAL/STOP/TARGET
  const preserved = existing.executions.filter((e) => e.kind === 'PARTIAL' || e.kind === 'STOP' || e.kind === 'TARGET')
  await db.execution.deleteMany({ where: { tradeId: id } })
  await db.execution.createMany({
    data: [
      ...preserved.map((e) => ({
        tradeId: id,
        time: e.time,
        side: e.side,
        price: e.price,
        quantity: e.quantity,
        kind: e.kind,
        note: e.note,
      })),
      {
        tradeId: id,
        time: new Date(input.entryTime),
        side: input.side === 'LONG' ? 'BUY' : 'SELL',
        price: input.entryPrice,
        quantity: input.quantity,
        kind: 'ENTRY',
        note: 'Initial fill',
      },
      ...(input.exitPrice != null && input.exitTime
        ? [
            {
              tradeId: id,
              time: new Date(input.exitTime),
              side: input.side === 'LONG' ? 'SELL' : 'BUY',
              price: input.exitPrice,
              quantity: input.quantity,
              kind: 'EXIT',
              note: 'Exit fill',
            },
          ]
        : []),
    ],
  })

  // rule checks: replace if playbook changed
  if (existing.playbookId !== input.playbookId) {
    await db.tradeRuleCheck.deleteMany({ where: { tradeId: id } })
    if (input.playbookId) {
      const rules = await db.playbookRule.findMany({ where: { playbookId: input.playbookId } })
      if (rules.length) {
        await db.tradeRuleCheck.createMany({ data: rules.map((r) => ({ tradeId: id, ruleId: r.id, passed: true })) })
      }
    }
  }

  return db.trade.findUnique({ where: { id }, include: tradeInclude })
}

/* ---------------------------- image validation ------------------------------ */

const MAGIC: { mime: string; bytes: number[] }[] = [
  { mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
]

export function validateImageDataUrl(dataUrl: string): { ok: boolean; reason?: string } {
  const m = /^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/i.exec(dataUrl)
  if (!m) return { ok: false, reason: 'Only PNG, JPEG or WEBP data URLs accepted' }
  const claimed = m[1].toLowerCase()
  let buf: Buffer
  try {
    buf = Buffer.from(m[3], 'base64')
  } catch {
    return { ok: false, reason: 'Invalid base64 payload' }
  }
  if (buf.length > 4.5 * 1024 * 1024) return { ok: false, reason: 'Image exceeds 4.5 MB' }

  const isPng = MAGIC[0].bytes.every((b, i) => buf[i] === b)
  const isJpeg = MAGIC[1].bytes.every((b, i) => buf[i] === b)
  const isWebp = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'

  if (claimed === 'image/png' && !isPng) return { ok: false, reason: 'Content is not a real PNG' }
  if ((claimed === 'image/jpeg' || claimed === 'image/jpg') && !isJpeg) return { ok: false, reason: 'Content is not a real JPEG' }
  if (claimed === 'image/webp' && !isWebp) return { ok: false, reason: 'Content is not a real WEBP' }
  if (!isPng && !isJpeg && !isWebp) return { ok: false, reason: 'Unsupported image signature' }
  return { ok: true }
}
