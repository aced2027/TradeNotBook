import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { uptimeSec } from '@/lib/layers/metrics'
import type { HealthStatus } from '@/lib/layers/types'

export const dynamic = 'force-dynamic'

/**
 * LAYER 11 — health check for the load balancer / uptime monitor.
 * Liveness + readiness in one: process up, database reachable.
 */
export async function GET() {
  let dbOk: 'ok' | 'down' = 'down'
  try {
    await db.$queryRaw`SELECT 1`
    dbOk = 'ok'
  } catch {
    dbOk = 'down'
  }
  const mem = process.memoryUsage()
  const body: HealthStatus = {
    status: dbOk === 'ok' ? 'ok' : 'degraded',
    db: dbOk,
    uptimeSec: uptimeSec(),
    version: process.env.APP_VERSION ?? '1.0.0',
    memoryMb: Math.round(mem.rss / 1024 / 1024),
    checkedAt: new Date().toISOString(),
  }
  return NextResponse.json(body, {
    status: dbOk === 'ok' ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  })
}
