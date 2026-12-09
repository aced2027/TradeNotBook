/**
 * LAYER 12 — Error Tracking & Logs.
 *
 * Structured JSON logging with a request id linking every entry of one
 * request, log levels, and a bounded in-memory ring buffer the System
 * Ops console can query. Sensitive fields are never logged — helpers
 * take lengths, not payloads.
 */

import type { LogLevel, StructuredLogEntry } from './types'

const RING_SIZE = 500
const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

interface LoggerState {
  ring: StructuredLogEntry[]
  nextId: number
  minLevel: LogLevel
}

const KEY = Symbol.for('meridian.layers.logger')

function state(): LoggerState {
  const g = globalThis as Record<symbol, LoggerState | undefined>
  if (!g[KEY]) g[KEY] = { ring: [], nextId: 1, minLevel: 'info' }
  return g[KEY]
}

export function newRequestId(): string {
  return (
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
  ).toUpperCase()
}

export function log(
  level: LogLevel,
  message: string,
  ctx: {
    requestId?: string
    route?: string
    method?: string
    status?: number | null
    latencyMs?: number | null
    ip?: string | null
    extra?: Record<string, unknown>
  } = {},
): void {
  const s = state()
  if (LEVELS[level] < LEVELS[s.minLevel]) return
  const entry: StructuredLogEntry = {
    id: s.nextId++,
    ts: new Date().toISOString(),
    level,
    requestId: ctx.requestId ?? '-',
    route: ctx.route ?? '-',
    method: ctx.method ?? '-',
    status: ctx.status ?? null,
    latencyMs: ctx.latencyMs ?? null,
    ip: ctx.ip ?? null,
    message,
    ...(ctx.extra ? { extra: ctx.extra } : {}),
  }
  s.ring.push(entry)
  if (s.ring.length > RING_SIZE) s.ring.splice(0, s.ring.length - RING_SIZE)

  // mirror to server console as one searchable JSON line
  const line = JSON.stringify({ ...entry })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

/** Redaction helper: log shapes/lengths of payloads instead of contents. */
export function shape(v: unknown): string {
  if (v == null) return String(v)
  if (typeof v === 'string') return `str(${v.length})`
  if (Array.isArray(v)) return `arr(${v.length})`
  if (typeof v === 'object') return `obj(${Object.keys(v as object).length})`
  return String(v)
}

export function recentLogs(opts: { level?: LogLevel; limit?: number } = {}): StructuredLogEntry[] {
  const s = state()
  let out = s.ring
  if (opts.level) out = out.filter((e) => LEVELS[e.level] >= LEVELS[opts.level!])
  const limit = Math.max(1, Math.min(opts.limit ?? 100, RING_SIZE))
  return out.slice(-limit).reverse()
}

export function setMinLevel(level: LogLevel): void {
  state().minLevel = level
}
