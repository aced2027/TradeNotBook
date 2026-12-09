/**
 * LAYER 9 — Rate Limiting.
 *
 * Token-bucket limiter: allows short bursts while enforcing a steady
 * average rate (guide's recommended algorithm). Identity defaults to
 * the caller's IP for anonymous traffic. Rejects carry HTTP 429 with
 * Retry-After. In-memory store — for a multi-instance deployment the
 * guide says swap this for a shared store like Redis; the interface
 * stays identical.
 */

import type { RateLimitRuleInfo } from './types'

export interface RateLimitRule {
  /** stable rule name shown in the console */
  name: string
  /** bucket capacity = burst size */
  limit: number
  /** window in ms over which the bucket refills completely */
  windowMs: number
}

export interface RateLimitDecision {
  ok: boolean
  remaining: number
  retryAfterSec: number
}

interface Bucket {
  tokens: number
  updatedAt: number
}

interface RuleState {
  rule: RateLimitRule
  buckets: Map<string, Bucket>
  throttled: number
  lastSweep: number
}

const KEY = Symbol.for('meridian.layers.ratelimit')
const SWEEP_MS = 5 * 60_000

function state(): Map<string, RuleState> {
  const g = globalThis as Record<symbol, Map<string, RuleState> | undefined>
  if (!g[KEY]) g[KEY] = new Map()
  return g[KEY]
}

function ruleState(rule: RateLimitRule): RuleState {
  const s = state()
  let rs = s.get(rule.name)
  if (!rs) {
    rs = { rule, buckets: new Map(), throttled: 0, lastSweep: Date.now() }
    s.set(rule.name, rs)
  }
  return rs
}

/** Check (and consume) one token for `identity` under the rule. */
export function rateLimit(rule: RateLimitRule, identity: string): RateLimitDecision {
  const rs = ruleState(rule)
  const now = Date.now()
  const refillPerMs = rs.rule.limit / rs.rule.windowMs

  let b = rs.buckets.get(identity)
  if (!b) {
    b = { tokens: rs.rule.limit, updatedAt: now }
    rs.buckets.set(identity, b)
  } else {
    b.tokens = Math.min(rs.rule.limit, b.tokens + (now - b.updatedAt) * refillPerMs)
    b.updatedAt = now
  }

  if (b.tokens >= 1) {
    b.tokens -= 1
    sweep(rs, now)
    return { ok: true, remaining: Math.floor(b.tokens), retryAfterSec: 0 }
  }

  rs.throttled++
  const waitMs = Math.ceil((1 - b.tokens) / refillPerMs)
  sweep(rs, now)
  return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) }
}

function sweep(rs: RuleState, now: number): void {
  if (now - rs.lastSweep < SWEEP_MS) return
  rs.lastSweep = now
  // drop idle buckets that have fully refilled (they cost nothing to recreate)
  for (const [id, b] of rs.buckets) {
    const refillPerMs = rs.rule.limit / rs.rule.windowMs
    if (b.tokens + (now - b.updatedAt) * refillPerMs >= rs.rule.limit) {
      rs.buckets.delete(id)
    }
  }
}

export function rateLimitStats(): RateLimitRuleInfo[] {
  return [...state().values()].map((rs) => ({
    name: rs.rule.name,
    limit: rs.rule.limit,
    windowMs: rs.rule.windowMs,
    activeBuckets: rs.buckets.size,
    totalThrottled: rs.throttled,
  }))
}

/** Extract caller identity: user id header first (L4 hook), then IP. */
export function callerIdentity(req: Request): string {
  const user = req.headers.get('x-user-id')
  if (user) return `user:${user}`
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return `ip:${fwd.split(',')[0].trim()}`
  return 'ip:local'
}

/** Standard rules for this app (guide: combine short rate limits with quotas). */
export const RULES = {
  /** global ceiling for every /api route */
  global: { name: 'global-api', limit: 240, windowMs: 60_000 } satisfies RateLimitRule,
  /** every AI call costs money — tight per-caller burst */
  ai: { name: 'ai-review', limit: 6, windowMs: 60_000 } satisfies RateLimitRule,
  /** heavy ingest */
  import: { name: 'import', limit: 4, windowMs: 60_000 } satisfies RateLimitRule,
  /** backup uses VACUUM INTO — expensive */
  backup: { name: 'backup', limit: 2, windowMs: 10 * 60_000 } satisfies RateLimitRule,
  /** external upstream proxies */
  proxy: { name: 'upstream-proxy', limit: 30, windowMs: 60_000 } satisfies RateLimitRule,
} as const
