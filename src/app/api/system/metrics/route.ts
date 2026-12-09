import { NextResponse } from 'next/server'
import { withApi } from '@/lib/layers/with-api'
import { overallMetrics, routeMetrics, startedAtIso, uptimeSec } from '@/lib/layers/metrics'
import { rateLimitStats } from '@/lib/layers/ratelimit'
import { cacheStats } from '@/lib/layers/cache'
import { usageAggregate } from '@/lib/layers/usage'
import type { SystemMetrics } from '@/lib/layers/types'

export const dynamic = 'force-dynamic'

/**
 * LAYERS 9/10/12 — one snapshot of every live subsystem counter for the
 * System Ops console: request metrics, rate-limit buckets, cache hit
 * rates and AI usage/cost.
 */
export const GET = withApi({ route: 'GET /api/system/metrics' }, async () => {
  const overall = overallMetrics()
  const usage = await usageAggregate()
  const body: SystemMetrics = {
    uptimeSec: uptimeSec(),
    startedAt: startedAtIso(),
    version: process.env.APP_VERSION ?? '1.0.0',
    requests: {
      total: overall.total,
      errors: overall.errors,
      errorRate: overall.errorRate,
      inFlight: overall.inFlight,
    },
    latency: overall.latency,
    routes: routeMetrics(),
    rateLimits: rateLimitStats(),
    caches: cacheStats(),
    usage,
    throttled: { total429: overall.total429 },
  }
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })
})
