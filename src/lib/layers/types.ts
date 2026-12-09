/**
 * TradeNotBook — 13 Layers shared types.
 *
 * The production framework applied to this app (guide: "13 layers of a
 * production AI app"). These types define the contracts between the
 * layers library, the system APIs and the System Ops console UI.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface StructuredLogEntry {
  id: number
  ts: string
  level: LogLevel
  requestId: string
  route: string
  method: string
  status: number | null
  latencyMs: number | null
  ip: string | null
  message: string
  extra?: Record<string, unknown>
}

export interface RouteMetrics {
  route: string
  count: number
  errors: number
  p50Ms: number
  p95Ms: number
  avgMs: number
  lastMs: number
  lastAt: string | null
}

export interface RateLimitRuleInfo {
  name: string
  limit: number
  windowMs: number
  activeBuckets: number
  totalThrottled: number
}

export interface CacheStatsInfo {
  name: string
  hits: number
  misses: number
  hitRate: number
  entries: number
  staleServes: number
}

export interface UsageAggregate {
  today: { calls: number; estCostUsd: number; avgLatencyMs: number; failures: number }
  total: { calls: number; estCostUsd: number }
  byRoute: { route: string; calls: number; estCostUsd: number; avgLatencyMs: number }[]
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down'
  db: 'ok' | 'down'
  uptimeSec: number
  version: string
  memoryMb: number
  checkedAt: string
}

export interface BackupInfo {
  id: string
  filename: string
  sizeBytes: number
  kind: 'manual' | 'scheduled'
  createdAt: string
}

export interface SystemMetrics {
  uptimeSec: number
  startedAt: string
  version: string
  requests: { total: number; errors: number; errorRate: number; inFlight: number }
  latency: { p50Ms: number; p95Ms: number }
  routes: RouteMetrics[]
  rateLimits: RateLimitRuleInfo[]
  caches: CacheStatsInfo[]
  usage: UsageAggregate
  throttled: { total429: number }
}

/** One card in the System Ops console describing a layer's implementation. */
export interface LayerCardInfo {
  n: number
  name: string
  question: string
  status: 'implemented' | 'partial' | 'planned'
  implemented: string[]
  live?: string
}
