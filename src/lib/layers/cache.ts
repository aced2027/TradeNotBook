/**
 * LAYER 10 — Caching.
 *
 * TTL cache with the guide's rules built in:
 *  - every entry has a TTL
 *  - keys include a prompt/data version so invalidation is bumping the version
 *  - hit/miss stats are tracked (never assume the cache works — measure it)
 *  - `peekStale` enables Layer 13 graceful degradation: serve the last good
 *    answer with a stale flag when the provider is down.
 *
 * In-memory single-node store. On a serverless / multi-instance deployment
 * move the same interface onto Redis (Upstash) per the guide.
 */

import type { CacheStatsInfo } from './types'

interface Entry<T> {
  value: T
  expiresAt: number
  storedAt: number
}

interface CacheState {
  name: string
  entries: Map<string, Entry<unknown>>
  hits: number
  misses: number
  staleServes: number
}

const KEY = Symbol.for('meridian.layers.cache')
const SWEEP_MS = 60_000

function registry(): Map<string, CacheState> {
  const g = globalThis as Record<symbol, Map<string, CacheState> | undefined>
  if (!g[KEY]) g[KEY] = new Map()
  return g[KEY]
}

function cacheState(name: string): CacheState {
  const r = registry()
  let c = r.get(name)
  if (!c) {
    c = { name, entries: new Map(), hits: 0, misses: 0, staleServes: 0 }
    r.set(name, c)
  }
  return c
}

export class TtlCache<T> {
  private state: CacheState
  private ttlMs: number

  constructor(
    name: string,
    ttlMs: number,
  ) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new Error(`TtlCache(${name}): ttlMs must be a positive number (got ${ttlMs})`)
    }
    this.ttlMs = ttlMs
    this.state = cacheState(name)
  }

  get(key: string): { hit: true; value: T } | { hit: false } {
    const e = this.state.entries.get(key)
    if (e && e.expiresAt > Date.now()) {
      this.state.hits++
      return { hit: true, value: e.value as T }
    }
    this.state.misses++
    return { hit: false }
  }

  set(key: string, value: T): void {
    const now = Date.now()
    this.state.entries.set(key, { value, expiresAt: now + this.ttlMs, storedAt: now })
    this.sweep()
  }

  /** L13 graceful degradation: last known value even if expired. */
  peekStale(): { value: T; ageMs: number } | null {
    let newest: Entry<unknown> | null = null
    let newestKey = ''
    for (const [k, e] of this.state.entries) {
      if (!newest || e.storedAt > newest.storedAt) {
        newest = e
        newestKey = k
      }
    }
    if (!newest) return null
    this.state.staleServes++
    return { value: newest.value as T, ageMs: Date.now() - newest.storedAt }
  }

  delete(key: string): void {
    this.state.entries.delete(key)
  }

  clear(): void {
    this.state.entries.clear()
  }

  private sweep(): void {
    if (this.state.entries.size < 200) return
    const now = Date.now()
    for (const [k, e] of this.state.entries) {
      if (e.expiresAt < now) this.state.entries.delete(k)
    }
  }
}

export function cacheStats(): CacheStatsInfo[] {
  return [...registry().values()].map((c) => {
    const total = c.hits + c.misses
    return {
      name: c.name,
      hits: c.hits,
      misses: c.misses,
      hitRate: total ? +(c.hits / total).toFixed(3) : 0,
      entries: c.entries.size,
      staleServes: c.staleServes,
    }
  })
}

/**
 * Versioned cache key helper (guide: "include prompt and model version in
 * the cache key"). Bump the version to invalidate everything at once.
 */
export function versionedKey(version: string, ...parts: (string | number)[]): string {
  return `${version}:${parts.join('|')}`
}
