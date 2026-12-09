/**
 * Meridian Desk — dashboard-only derived series helpers.
 * Mentor Privacy Mode (display unit "%" or "R") masks every dollar figure:
 * these helpers produce the R-multiple substitutes the dashboard swaps in
 * for the dollar curves coming out of the calc engine.
 */
import { addDaysToKey } from '@/lib/meridian/time'
import { pickPnl } from '@/lib/meridian/calc'
import type { MetricTrade, PnlMode } from '@/lib/meridian/types'

export const r2 = (v: number): number => Math.round(v * 100) / 100

export interface DailyRPoint {
  dayKey: string
  r: number
  trades: number
  cum: number
}

/** Daily R-multiple series (closed trades with a defined risk unit), chronological. */
export function dailyRSeries(trades: MetricTrade[]): DailyRPoint[] {
  const map = new Map<string, { r: number; trades: number }>()
  for (const t of trades) {
    if (t.outcome === 'open' || t.rMultiple == null) continue
    const cur = map.get(t.dayKey) ?? { r: 0, trades: 0 }
    cur.r += t.rMultiple
    cur.trades += 1
    map.set(t.dayKey, cur)
  }
  const entries = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const out: DailyRPoint[] = []
  let cum = 0
  for (const [dayKey, v] of entries) {
    cum += v.r
    out.push({ dayKey, r: r2(v.r), trades: v.trades, cum: r2(cum) })
  }
  return out
}

export interface RCurvePoint {
  label: string
  cum: number
  drawdown: number
}

/** Per-trade cumulative R curve with drawdown tracking (privacy stand-in for equityCurve). */
export function rCurve(trades: MetricTrade[]): RCurvePoint[] {
  const sorted = trades
    .filter((t) => t.outcome !== 'open' && t.rMultiple != null)
    .sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
  const out: RCurvePoint[] = []
  let cum = 0
  let peak = 0
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i]
    cum += t.rMultiple ?? 0
    if (cum > peak) peak = cum
    out.push({ label: `#${i + 1} ${t.symbol}`, cum: r2(cum), drawdown: r2(cum - peak) })
  }
  return out
}

/** dayKey → aggregate P&L for one calendar day (R multiples when `useR`). */
export function dayValueMap(trades: MetricTrade[], mode: PnlMode, useR: boolean): Map<string, number> {
  const map = new Map<string, number>()
  for (const t of trades) {
    if (t.outcome === 'open') continue
    const v = useR ? t.rMultiple : pickPnl(t, mode)
    if (v == null) continue
    map.set(t.dayKey, r2((map.get(t.dayKey) ?? 0) + v))
  }
  return map
}

/** Mean percentage return per closed trade (used when the unit is "%"). */
export function avgReturnPct(trades: MetricTrade[]): number | null {
  const vals = trades
    .filter((t) => t.outcome !== 'open' && t.returnPct != null)
    .map((t) => t.returnPct as number)
  if (!vals.length) return null
  return r2(vals.reduce((a, b) => a + b, 0) / vals.length)
}

/** Consecutive trading days ending today (or yesterday if today has no fills yet). */
export function tradingDayStreak(dayKeys: Iterable<string>, todayKey: string, tz: string): number {
  const set = new Set(dayKeys)
  let cursor = set.has(todayKey) ? todayKey : addDaysToKey(todayKey, -1, tz)
  let streak = 0
  while (set.has(cursor)) {
    streak += 1
    cursor = addDaysToKey(cursor, -1, tz)
  }
  return streak
}
