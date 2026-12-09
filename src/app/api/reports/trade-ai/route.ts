import { NextResponse } from 'next/server'
import { z } from 'zod'
import fs from 'fs'
import path from 'path'
import ZAI from 'z-ai-web-dev-sdk'
import { db } from '@/lib/db'
import { tradeInclude } from '@/lib/meridian/server/serialize'
import type { AiTradeReport } from '@/lib/meridian/types'
import { withApi } from '@/lib/layers/with-api'
import { RULES } from '@/lib/layers/ratelimit'
import { TtlCache, versionedKey } from '@/lib/layers/cache'
import { recordAiUsage } from '@/lib/layers/usage'
import { log, shape } from '@/lib/layers/logger'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * AI Individual Trade Report — the app's money-burning endpoint, hardened
 * with the 13-layers framework:
 *
 *   L2  zod-validated input, correct 400/404/429/502 codes, system prompt
 *       stays server-side, generic error messages out (details to logs)
 *   L9  token-bucket rate limit (6/min per caller) + daily quota (50/day)
 *       checked against the AiUsageLog table before spending
 *   L10 versioned response cache — tradeId + trade.updatedAt + PROMPT_VERSION
 *       in the key, so editing the trade invalidates naturally; hit rate is
 *       tracked and visible in the System console
 *   L12 usage trace per call: model, chars in/out, latency, est. cost,
 *       request id — persisted to AiUsageLog
 *   L13 graceful degradation: if the provider fails, serve the last cached
 *       report for this trade with `stale: true` instead of an error
 */

const schema = z.object({ tradeId: z.string().min(1) })

/** Bump to invalidate every cached report after a prompt change (L10). */
const PROMPT_VERSION = 'trade-report-v1'
const CACHE_TTL_MS = 60 * 60 * 1000 // 1h — the report describes a fixed trade
const DAILY_QUOTA = 50

const reportCache = new TtlCache<AiTradeReport>('ai-trade-report', CACHE_TTL_MS)

function buildDossier(t: NonNullable<Awaited<ReturnType<typeof loadTrade>>>) {
  const dir = t.side === 'LONG' ? 1 : -1
  const gross = t.exitPrice != null ? (t.exitPrice - t.entryPrice) * dir * t.quantity * t.multiplier : null
  const net = gross != null ? gross - (t.commission + t.fees + t.swap) : null
  const risk = t.plannedRisk > 0 ? t.plannedRisk : t.stopLoss != null ? Math.abs(t.entryPrice - t.stopLoss) * t.quantity * t.multiplier : null
  const rMultiple = net != null && risk ? net / risk : null
  const holdMin = t.exitTime ? Math.round((t.exitTime.getTime() - t.entryTime.getTime()) / 60000) : null

  const checks = t.ruleChecks.map((c) => `- [${c.passed ? 'PASS' : 'FAIL'}] (${c.rule?.category ?? 'rule'}) ${c.rule?.text ?? ''}`)

  return [
    `TRADE RECORD #${t.id.slice(-6).toUpperCase()}`,
    `Account: ${t.accountId}`,
    `Instrument: ${t.symbol} (${t.instrumentClass}, multiplier ${t.multiplier}, tick ${t.tickSize})`,
    `Direction: ${t.side}, Quantity: ${t.quantity}`,
    `Entry: ${t.entryPrice} at ${t.entryTime.toISOString()} (session: ${t.session}, style: ${t.style || 'n/a'}, timeframe: ${t.timeframe || 'n/a'})`,
    `Exit: ${t.exitPrice ?? 'STILL OPEN'}${t.exitTime ? ` at ${t.exitTime.toISOString()}` : ''}`,
    `Stop loss: ${t.stopLoss ?? 'not recorded'} | Take profit: ${t.takeProfit ?? 'not recorded'}`,
    `Commissions/fees/swap: ${t.commission}/${t.fees}/${t.swap}`,
    `Gross P&L: ${gross != null ? gross.toFixed(2) : 'n/a (open)'} | Net P&L: ${net != null ? net.toFixed(2) : 'n/a (open)'} | R multiple: ${rMultiple != null ? rMultiple.toFixed(2) : 'n/a'}`,
    `Hold time: ${holdMin != null ? `${holdMin} minutes` : 'open'}`,
    `MAE (max adverse excursion, $): ${t.mae} | MFE (max favorable excursion, $): ${t.mfe}`,
    `Execution rating (1-5): ${t.rating}`,
    `Setup label: ${t.setup || 'n/a'} | Market condition: ${t.marketCondition || 'n/a'}`,
    `Emotions — pre: ${t.emotionPre || 'n/a'}, during: ${t.emotionDuring || 'n/a'}, post: ${t.emotionPost || 'n/a'}`,
    `Mistakes recorded: ${JSON.parse(t.mistakes || '[]').join('; ') || 'none'}`,
    `Tags: ${t.tags.map((x) => x.tag.name).join(', ') || 'none'}`,
    `Trader notes: ${t.notes || 'none'}`,
    `Lessons learned: ${t.lessons || 'none'}`,
    `Mistakes to avoid next time: ${t.mistakesNext || 'none'}`,
    `Executions ledger: ${t.executions.map((e) => `${e.kind} ${e.side} ${e.quantity} @ ${e.price} (${e.time.toISOString()})`).join(' | ') || 'n/a'}`,
    `Strategy rule checklist adherence: ${checks.length ? '\n' + checks.join('\n') : 'no playbook assigned'}`,
    `Chart screenshots attached: ${t.attachments.length} (${t.attachments.map((a) => a.name).join(', ') || 'none'})`,
  ].join('\n')
}

async function loadTrade(tradeId: string) {
  return db.trade.findUnique({
    where: { id: tradeId },
    include: { ...tradeInclude, playbook: { include: { rules: true } } },
  })
}

/** Convert attachment data (public path or data URL) into a usable image URL for the model. */
function attachmentToImageUrl(data: string): string | null {
  if (data.startsWith('data:')) return data
  if (data.startsWith('/seed/')) {
    try {
      const file = path.join(process.cwd(), 'public', data.replace(/^\//, ''))
      const buf = fs.readFileSync(file)
      const ext = path.extname(file).toLowerCase()
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png'
      return `data:${mime};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  }
  return null
}

function extractJson(text: string): AiTradeReport | null {
  const cleaned = text.replace(/```json/gi, '```').split('```').map((s) => s.trim())
  for (const chunk of cleaned) {
    if (chunk.startsWith('{')) {
      try {
        const parsed = JSON.parse(chunk)
        if (parsed && parsed.scorecard) return normalizeReport(parsed)
      } catch {
        /* try next */
      }
    }
  }
  try {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(text.slice(start, end + 1))
      if (parsed && parsed.scorecard) return normalizeReport(parsed)
    }
  } catch {
    /* ignore */
  }
  return null
}

function normalizeReport(r: Record<string, unknown>): AiTradeReport {
  const sc = (r.scorecard ?? {}) as Record<string, unknown>
  const num = (v: unknown) => Math.max(0, Math.min(10, Number(v) || 0))
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 8) : [])
  return {
    headline: String(r.headline ?? 'Trade Review'),
    summary: String(r.summary ?? ''),
    scorecard: {
      planning: num(sc.planning),
      entryExecution: num(sc.entryExecution ?? sc.entry_execution),
      riskManagement: num(sc.riskManagement ?? sc.risk_management),
      tradeManagement: num(sc.tradeManagement ?? sc.trade_management),
      exitQuality: num(sc.exitQuality ?? sc.exit_quality),
      discipline: num(sc.discipline),
      overall: num(sc.overall),
    },
    strengths: arr(r.strengths),
    weaknesses: arr(r.weaknesses),
    improvementPlan: arr(r.improvementPlan ?? r.improvement_plan),
    groundedFacts: arr(r.groundedFacts ?? r.grounded_facts),
    riskFlags: arr(r.riskFlags ?? r.risk_flags),
  }
}

const SYSTEM_PROMPT = `You are the desk risk manager at a proprietary trading firm, producing an Individual Trade Performance Report for the trader's journal.

ABSOLUTE GROUNDING RULES:
- You may ONLY reference facts present in the provided TRADE RECORD and chart screenshots.
- NEVER invent indicators, news events, prices, statistics, or market context that are not in the record.
- If something is not recorded, say "not recorded" or omit it — do not speculate.
- All numbers you quote must come verbatim from the record.
- Before writing any claim, re-check it against the record. In particular: if the record shows a stop loss or take profit value, you must NOT claim it is missing; if it shows "not recorded", you must NOT claim one exists.
- Screenshots are the trader's own chart captures for this trade; you may describe what is visible on them.

Return STRICT JSON only (no markdown fences, no prose outside JSON) with exactly this shape:
{
  "headline": "one-line verdict of the trade (max 12 words)",
  "summary": "3-5 sentence performance review grounded in the record",
  "scorecard": { "planning": 0-10, "entryExecution": 0-10, "riskManagement": 0-10, "tradeManagement": 0-10, "exitQuality": 0-10, "discipline": 0-10, "overall": 0-10 },
  "strengths": ["2-4 evidence-based strengths"],
  "weaknesses": ["2-4 evidence-based weaknesses"],
  "improvementPlan": ["3-5 concrete, actionable improvements tied to the record"],
  "groundedFacts": ["4-6 bullet facts you verified from the record (with numbers)"],
  "riskFlags": ["any red flags: revenge patterns, sizing errors, missing stops, rule failures — empty array if none"]
}`

/** L9 quota: count of paid (non-cached) AI calls today. */
async function callsToday(): Promise<number> {
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  return db.aiUsageLog.count({
    where: { route: 'POST /api/reports/trade-ai', cached: false, createdAt: { gte: startOfDay } },
  })
}

export const POST = withApi({ route: 'POST /api/reports/trade-ai', rule: RULES.ai }, async (req, ctx) => {
  // L2: validate before you spend
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'tradeId required' }, { status: 400 })

  const trade = await loadTrade(parsed.data.tradeId)
  if (!trade) return NextResponse.json({ error: 'Trade not found' }, { status: 404 })

  // L10: versioned cache hit? serve instantly, no spend
  const cacheKey = versionedKey(PROMPT_VERSION, trade.id, trade.updatedAt.getTime())
  const hit = reportCache.get(cacheKey)
  if (hit.hit) {
    ctx.log('info', `cache hit for trade report ${trade.id}`)
    return NextResponse.json({ ...hit.value, cached: true }, { headers: { 'X-Cache': 'HIT' } })
  }

  // L9: daily quota — the hard ceiling on the AI bill for this deployment
  const used = await callsToday()
  if (used >= DAILY_QUOTA) {
    ctx.log('warn', `daily AI quota reached (${used}/${DAILY_QUOTA})`)
    return NextResponse.json(
      { error: `Daily AI review limit reached (${DAILY_QUOTA}/day). Cached reports remain available — try again tomorrow.` },
      { status: 429, headers: { 'Retry-After': '3600' } },
    )
  }

  const dossier = buildDossier(trade)
  const imageUrls = trade.attachments
    .map((a) => attachmentToImageUrl(a.data))
    .filter((u): u is string => u != null)
    .slice(0, 5)

  const zai = await ZAI.create()
  const userText = `Analyze this trade for the Individual Trade Performance Report.\n\n${dossier}`
  const started = Date.now()

  let report: AiTradeReport | null = null
  let model = 'glm-4.6v'
  let completionChars = 0
  let failure: string | null = null

  // 1) multimodal attempt with chart screenshots
  if (imageUrls.length) {
    try {
      const completion = await zai.chat.completions.createVision({
        model: 'glm-4.6v',
        messages: [
          { role: 'assistant', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: userText },
              ...imageUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
            ],
          },
        ],
        thinking: { type: 'disabled' },
      })
      completionChars = completion.choices[0]?.message?.content?.length ?? 0
      report = extractJson(completion.choices[0]?.message?.content ?? '')
    } catch (e) {
      failure = `vision:${e instanceof Error ? e.name : 'error'}`
      ctx.log('warn', `vision attempt failed, falling back to text (${failure})`)
    }
  }

  // 2) text-only fallback / no screenshots
  if (!report) {
    model = 'glm-4.6'
    try {
      const completion = await zai.chat.completions.create({
        messages: [
          { role: 'assistant', content: SYSTEM_PROMPT },
          { role: 'user', content: userText },
        ],
        thinking: { type: 'disabled' },
      })
      completionChars = completion.choices[0]?.message?.content?.length ?? 0
      report = extractJson(completion.choices[0]?.message?.content ?? '')
    } catch (e) {
      failure = `text:${e instanceof Error ? e.name : 'error'}`
      ctx.log('warn', `text model attempt failed (${failure})`)
    }
  }

  const latencyMs = Date.now() - started

  // L12: usage trace — chars (never payloads), latency, est. cost, request id
  await recordAiUsage({
    requestId: ctx.requestId,
    route: 'POST /api/reports/trade-ai',
    model,
    promptChars: userText.length + SYSTEM_PROMPT.length,
    completionChars,
    latencyMs,
    success: report != null,
    errorKind: report ? undefined : (failure ?? 'unparseable'),
  })

  // L13: graceful degradation — provider down? serve the last good report
  if (!report) {
    const stale = reportCache.peekStale()
    if (stale) {
      ctx.log('warn', `serving stale cached report for trade ${trade.id} (age ${Math.round(stale.ageMs / 1000)}s)`)
      log('warn', 'AI provider failed — serving stale cached report (graceful degradation)', {
        requestId: ctx.requestId,
        route: 'POST /api/reports/trade-ai',
        status: 200,
        latencyMs,
        ip: ctx.ip,
        extra: { failure, staleAgeSec: Math.round(stale.ageMs / 1000), prompt: shape(userText) },
      })
      return NextResponse.json(
        { ...stale.value, stale: true, cached: true },
        { headers: { 'X-Cache': 'STALE' } },
      )
    }
    return NextResponse.json(
      { error: 'The AI service is unavailable right now. Please retry in a moment.' },
      { status: 502 },
    )
  }

  // L10: store under the versioned key — editing the trade changes updatedAt → new key
  reportCache.set(cacheKey, report)

  ctx.log('info', `trade report generated (model ${model}, ${latencyMs}ms, quota ${used + 1}/${DAILY_QUOTA})`)
  return NextResponse.json(report, { headers: { 'X-Cache': 'MISS' } })
})
