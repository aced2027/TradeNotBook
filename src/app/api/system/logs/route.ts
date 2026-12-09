import { NextResponse } from 'next/server'
import { withApi } from '@/lib/layers/with-api'
import { recentLogs } from '@/lib/layers/logger'
import type { LogLevel } from '@/lib/layers/types'

export const dynamic = 'force-dynamic'

/**
 * LAYER 12 — recent structured logs (ring buffer), filterable by level.
 */
export const GET = withApi({ route: 'GET /api/system/logs' }, async (req) => {
  const url = new URL(req.url)
  const levelParam = url.searchParams.get('level')
  const limitParam = Number(url.searchParams.get('limit') ?? '100')
  const level: LogLevel | undefined =
    levelParam === 'debug' || levelParam === 'info' || levelParam === 'warn' || levelParam === 'error'
      ? levelParam
      : undefined
  return NextResponse.json(
    { logs: recentLogs({ level, limit: Number.isFinite(limitParam) ? limitParam : 100 }) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
})
