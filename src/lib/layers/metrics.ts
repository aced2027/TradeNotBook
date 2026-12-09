/**
 * LAYER 12 (metrics half) — request counters, error rate and latency
 * percentiles (p50/p95) per route, plus process uptime. Single-node
 * in-memory store kept on globalThis so hot reloads don't reset it.
 */

import type { RouteMetrics } from './types'

const P_MS = 60_000 // metrics window

interface RouteStat {
  count: number
  errors: number
  latencies: number[] // ms, bounded
  totalMs: number
  lastMs: number
  lastAt: number
}

interface MetricsState {
  startedAt: number
  inFlight: number
  total429: number
  routes: Map<string, RouteStat>
}

const KEY = Symbol.for('meridian.layers.metrics')
const MAX_LATENCIES = 200

function state(): MetricsState {
  const g = globalThis as Record<symbol, MetricsState | undefined>
  if (!g[KEY]) g[KEY] = { startedAt: Date.now(), inFlight: 0, total429: 0, routes: new Map() }
  return g[KEY]
}

export function beginRequest(): void {
  state().inFlight++
}

export function endRequest(route: string, status: number, latencyMs: number): void {
  const s = state()
  s.inFlight = Math.max(0, s.inFlight - 1)
  if (status === 429) s.total429++
  let r = s.routes.get(route)
  if (!r) {
    r = { count: 0, errors: 0, latencies: [], totalMs: 0, lastMs: 0, lastAt: 0 }
    s.routes.set(route, r)
  }
  r.count++
  r.totalMs += latencyMs
  r.lastMs = latencyMs
  r.lastAt = Date.now()
  if (status >= 500 || status === 429) r.errors++
  r.latencies.push(latencyMs)
  if (r.latencies.length > MAX_LATENCIES) r.latencies.shift()
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return Math.round(sorted[idx])
}

export function uptimeSec(): number {
  return Math.floor((Date.now() - state().startedAt) / 1000)
}

export function startedAtIso(): string {
  return new Date(state().startedAt).toISOString()
}

export function routeMetrics(): RouteMetrics[] {
  const s = state()
  return [...s.routes.entries()]
    .map(([route, r]) => {
      const sorted = [...r.latencies].sort((a, b) => a - b)
      return {
        route,
        count: r.count,
        errors: r.errors,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        avgMs: r.count ? Math.round(r.totalMs / r.count) : 0,
        lastMs: r.lastMs,
        lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null,
      }
    })
    .sort((a, b) => b.count - a.count)
}

export function overallMetrics() {
  const s = state()
  let total = 0
  let errors = 0
  let p50 = 0
  let p95 = 0
  const all: number[] = []
  for (const r of s.routes.values()) {
    total += r.count
    errors += r.errors
    all.push(...r.latencies)
  }
  all.sort((a, b) => a - b)
  if (all.length) {
    p50 = percentile(all, 50)
    p95 = percentile(all, 95)
  }
  return {
    total,
    errors,
    errorRate: total ? +(errors / total).toFixed(4) : 0,
    inFlight: s.inFlight,
    latency: { p50Ms: p50, p95Ms: p95 },
    total429: s.total429,
  }
}

export { P_MS }
