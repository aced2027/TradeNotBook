/**
 * LAYERS 2 / 4 / 9 / 12 — the API guard every route is wrapped with.
 *
 * Per the guide's "how a request travels" order:
 *   1. assign a request id (L12 — links every log line of one request)
 *   2. identify the caller (L4/L9 — user id header, else IP)
 *   3. rate limit before doing work (L9 — 429 + Retry-After on excess)
 *   4. run the handler with validated input (L2 — 400/404/403/429/5xx codes)
 *   5. measure latency, record metrics and one structured access log (L12)
 *   6. catch every error: generic message out, details to logs (L2/L12)
 */

import { NextResponse } from 'next/server'
import { log, newRequestId } from './logger'
import { beginRequest, endRequest } from './metrics'
import { callerIdentity, rateLimit, RULES, type RateLimitRule } from './ratelimit'

export interface ApiHandlerContext {
  requestId: string
  ip: string
  identity: string
  /** structured log attached to this request */
  log: (level: 'debug' | 'info' | 'warn' | 'error', message: string, extra?: Record<string, unknown>) => void
}

export interface WithApiOptions {
  /** route label used in logs/metrics, e.g. "POST /api/trades" */
  route: string
  /** extra rule on top of the global ceiling (e.g. RULES.ai) */
  rule?: RateLimitRule
}

const GENERIC_500 = 'Something went wrong on our side. The error was logged — please retry.'

export function withApi(
  opts: WithApiOptions,
  handler: (req: Request, ctx: ApiHandlerContext) => Promise<NextResponse | Response>,
): (req: Request) => Promise<NextResponse | Response> {
  return async (req: Request) => {
    const started = Date.now()
    const requestId = newRequestId()
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      req.headers.get('x-real-ip') ??
      'local'
    const identity = callerIdentity(req)
    const extraLogs: { level: 'debug' | 'info' | 'warn' | 'error'; message: string; extra?: Record<string, unknown> }[] = []

    const ctx: ApiHandlerContext = {
      requestId,
      ip,
      identity,
      log: (level, message, extra) => extraLogs.push({ level, message, extra }),
    }

    let res: NextResponse | Response
    let status: number

    // L9: global ceiling first
    const globalDecision = rateLimit(RULES.global, identity)
    if (!globalDecision.ok) {
      status = 429
      res = jsonError(429, 'Too many requests — slow down for a moment and retry.', {
        'Retry-After': String(globalDecision.retryAfterSec),
        'X-Request-Id': requestId,
      })
    } else if (opts.rule) {
      // L9: route-specific rule (AI, import, backup, …)
      const decision = rateLimit(opts.rule, identity)
      if (!decision.ok) {
        status = 429
        res = jsonError(
          429,
          opts.rule === RULES.ai
            ? 'AI review limit reached. Please wait a moment before requesting another review.'
            : 'Rate limit reached for this action. Please retry shortly.',
          { 'Retry-After': String(decision.retryAfterSec), 'X-Request-Id': requestId },
        )
      } else {
        ;[res, status] = await run(handler, req, ctx, opts.route, requestId, ip, started, extraLogs)
      }
    } else {
      ;[res, status] = await run(handler, req, ctx, opts.route, requestId, ip, started, extraLogs)
    }

    const latencyMs = Date.now() - started
    endRequest(opts.route, status, latencyMs)

    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'
    log(level, `${opts.route} → ${status}`, {
      requestId,
      route: opts.route,
      method: req.method,
      status,
      latencyMs,
      ip,
      extra: { identity, remaining: globalDecision.remaining, ...summarizeExtra(extraLogs) },
    })

    // expose the request id so users can quote it in bug reports (L12)
    try {
      res.headers.set('X-Request-Id', requestId)
    } catch {
      /* immutable response — skip */
    }
    return res
  }
}

async function run(
  handler: (req: Request, ctx: ApiHandlerContext) => Promise<NextResponse | Response>,
  req: Request,
  ctx: ApiHandlerContext,
  route: string,
  requestId: string,
  ip: string,
  started: number,
  extraLogs: { level: 'debug' | 'info' | 'warn' | 'error'; message: string; extra?: Record<string, unknown> }[],
): Promise<[NextResponse | Response, number]> {
  beginRequest()
  try {
    const res = await handler(req, ctx)
    // flush handler-emitted structured logs
    for (const l of extraLogs) log(l.level, l.message, { requestId, route, method: req.method, ip, extra: l.extra })
    const status = res.status ?? 200
    if (status >= 500) {
      log('error', `handler error response on ${route}`, {
        requestId, route, method: req.method, status, ip,
      })
    }
    return [res, status]
  } catch (e) {
    const latencyMs = Date.now() - started
    // L2: generic message to the user, full details only to logs (L12)
    log('error', `unhandled error on ${route}: ${e instanceof Error ? e.message : String(e)}`, {
      requestId,
      route,
      method: req.method,
      status: 500,
      latencyMs,
      ip,
      extra: { name: e instanceof Error ? e.name : 'Unknown', stack: e instanceof Error ? (e.stack ?? '').split('\n').slice(0, 4).join(' | ') : undefined },
    })
    for (const l of extraLogs) log(l.level, l.message, { requestId, route, method: req.method, ip, extra: l.extra })
    return [jsonError(500, GENERIC_500, { 'X-Request-Id': requestId }), 500]
  }
}

function summarizeExtra(extraLogs: { level: string; message: string; extra?: Record<string, unknown> }[]): Record<string, unknown> | undefined {
  if (!extraLogs.length) return undefined
  return { events: extraLogs.map((l) => ({ level: l.level, message: l.message })) }
}

export function jsonError(status: number, message: string, headers?: Record<string, string>): NextResponse {
  return NextResponse.json({ error: message }, { status, ...(headers ? { headers } : {}) })
}
