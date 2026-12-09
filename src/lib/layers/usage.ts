/**
 * LAYERS 3 + 12 — AI usage & cost tracking.
 *
 * The guide: "log tokens used per request per user in a usage table" —
 * that is the only way to know who is driving the bill. Every AI call in
 * this app writes an AiUsageLog row: route, model, input/output size,
 * latency, estimated cost, success and the request id linking it to the
 * structured logs.
 */

import { db } from '@/lib/db'

/**
 * Rough cost model for budget visibility (not billing). GLM-4.6V class
 * multimodal ≈ $0.60/M input chars-equivalent, $1.80/M output; text model
 * ≈ a third of that. Values are estimates and labelled as such.
 */
function estimateCostUsd(model: string, promptChars: number, completionChars: number): number {
  const multimodal = model.includes('v') || model.includes('4.6v')
  const perMIn = multimodal ? 0.6 : 0.2
  const perMOut = multimodal ? 1.8 : 0.6
  return +((promptChars / 1e6) * perMIn + (completionChars / 1e6) * perMOut).toFixed(6)
}

export async function recordAiUsage(input: {
  requestId: string
  route: string
  model: string
  promptChars: number
  completionChars: number
  latencyMs: number
  success: boolean
  errorKind?: string
  cached?: boolean
}): Promise<void> {
  const estCostUsd = input.cached ? 0 : estimateCostUsd(input.model, input.promptChars, input.completionChars)
  try {
    await db.aiUsageLog.create({
      data: {
        requestId: input.requestId,
        route: input.route,
        model: input.model,
        promptChars: input.promptChars,
        completionChars: input.completionChars,
        latencyMs: input.latencyMs,
        estCostUsd,
        success: input.success,
        errorKind: input.errorKind ?? null,
        cached: input.cached ?? false,
      },
    })
  } catch {
    /* usage logging must never break the request itself */
  }
}

export async function usageAggregate() {
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)

  const [todayRows, totalAgg, byRouteRaw] = await Promise.all([
    db.aiUsageLog.findMany({
      where: { createdAt: { gte: startOfDay } },
      select: { latencyMs: true, estCostUsd: true, success: true },
    }),
    db.aiUsageLog.aggregate({ _count: { _all: true }, _sum: { estCostUsd: true } }),
    db.aiUsageLog.groupBy({
      by: ['route'],
      _count: { _all: true },
      _sum: { estCostUsd: true },
      _avg: { latencyMs: true },
    }),
  ])

  const todayCalls = todayRows.length
  return {
    today: {
      calls: todayCalls,
      estCostUsd: +todayRows.reduce((s, r) => s + r.estCostUsd, 0).toFixed(4),
      avgLatencyMs: todayCalls ? Math.round(todayRows.reduce((s, r) => s + r.latencyMs, 0) / todayCalls) : 0,
      failures: todayRows.filter((r) => !r.success).length,
    },
    total: {
      calls: totalAgg._count._all,
      estCostUsd: +((totalAgg._sum.estCostUsd ?? 0)).toFixed(4),
    },
    byRoute: byRouteRaw
      .map((r) => ({
        route: r.route,
        calls: r._count._all,
        estCostUsd: +(r._sum.estCostUsd ?? 0).toFixed(4),
        avgLatencyMs: Math.round(r._avg.latencyMs ?? 0),
      }))
      .sort((a, b) => b.calls - a.calls),
  }
}
