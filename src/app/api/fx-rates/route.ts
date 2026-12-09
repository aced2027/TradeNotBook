import { NextResponse } from 'next/server'
import { withApi } from '@/lib/layers/with-api'
import { RULES } from '@/lib/layers/ratelimit'

/**
 * TradeNotBook — Live FX rates proxy for the Lot Size Calculator.
 * Sources open.er-api.com (free, no key, ~160 currencies, daily refresh).
 * Cached in memory for 1 hour; falls back to an embedded snapshot when the
 * upstream is unreachable so the calculator keeps working offline.
 */

export const dynamic = 'force-dynamic'

const UPSTREAM = 'https://open.er-api.com/v6/latest/USD'
const CACHE_TTL_MS = 60 * 60 * 1000

/** Approximate late-2026 snapshot — only used when the live API fails. */
const FALLBACK: Record<string, number> = {
  USD: 1, EUR: 0.924, GBP: 0.771, INR: 93.1, JPY: 160.7, AUD: 1.53, CAD: 1.36,
  CHF: 0.852, SGD: 1.34, HKD: 7.78, SEK: 10.4, NOK: 10.9, DKK: 6.89, PLN: 3.98,
  MXN: 17.6, ZAR: 18.2, TRY: 38.5, CNH: 7.15, BRL: 5.8, NZD: 1.68,
}

let cache: { at: number; payload: object } | null = null

export const GET = withApi({ route: 'GET /api/fx-rates', rule: RULES.proxy }, async (req) => {
  const bypass = new URL(req.url).searchParams.get('fresh') === '1'
  const now = Date.now()

  if (!bypass && cache && now - cache.at < CACHE_TTL_MS) {
    return NextResponse.json(cache.payload, { headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const res = await fetch(UPSTREAM, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    })
    const data = (await res.json()) as {
      result?: string
      rates?: Record<string, number>
      time_last_update_utc?: string
    }
    if (!res.ok || data.result !== 'success' || !data.rates) {
      throw new Error(`upstream returned ${res.status}`)
    }
    const payload = {
      ok: true,
      live: true,
      base: 'USD',
      fetchedAt: new Date(now).toISOString(),
      updatedAt: data.time_last_update_utc ?? null,
      rates: data.rates,
    }
    cache = { at: now, payload }
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    if (cache) {
      return NextResponse.json(cache.payload, { headers: { 'Cache-Control': 'no-store' } })
    }
    return NextResponse.json(
      {
        ok: true,
        live: false,
        base: 'USD',
        fetchedAt: new Date(now).toISOString(),
        updatedAt: null,
        rates: FALLBACK,
        warning: 'Live FX rates unavailable — using approximate fallback rates.',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
})
