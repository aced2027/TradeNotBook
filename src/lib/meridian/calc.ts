/**
 * Meridian Desk — metrics engine.
 * All monetary / pip / tick / R math flows through decimal.js for exactness.
 */
import Decimal from 'decimal.js'
import type {
  DayStats,
  DisplayUnit,
  DurationBucket,
  MetricTrade,
  PnlMode,
  TradeDTO,
} from './types'
import { dayKeyInTz, zonedParts } from './time'

const D = (v: number | string | Decimal | null | undefined) => new Decimal(v ?? 0)

/* ------------------------------ enrichment -------------------------------- */

export function enrichTrade(t: TradeDTO, tz: string): MetricTrade {
  const dir = t.side === 'LONG' ? 1 : -1
  const costs = D(t.commission).plus(D(t.fees)).plus(D(t.swap)).toNumber()
  const gross =
    t.exitPrice != null
      ? D(t.exitPrice).minus(D(t.entryPrice)).times(dir).times(D(t.quantity)).times(D(t.multiplier)).toDecimalPlaces(2).toNumber()
      : 0
  const net = new Decimal(gross).minus(D(costs)).toDecimalPlaces(2).toNumber()

  const stopDist =
    t.stopLoss != null ? D(t.entryPrice).minus(D(t.stopLoss)).abs().toNumber() : null
  const riskAmount =
    t.plannedRisk && t.plannedRisk > 0
      ? t.plannedRisk
      : stopDist != null
        ? D(stopDist).times(D(t.quantity)).times(D(t.multiplier)).toDecimalPlaces(2).toNumber()
        : 0
  const rMultiple = riskAmount > 0 && t.exitPrice != null ? new Decimal(net).div(D(riskAmount)).toDecimalPlaces(2).toNumber() : null

  const priceMove = t.exitPrice != null ? D(t.exitPrice).minus(D(t.entryPrice)).times(dir).toNumber() : null
  const ticks = priceMove != null && t.tickSize > 0 ? D(priceMove).div(D(t.tickSize)).toDecimalPlaces(1).toNumber() : null
  const pips = priceMove != null && t.pipSize > 0 ? D(priceMove).div(D(t.pipSize)).toDecimalPlaces(1).toNumber() : null
  const points = priceMove != null ? D(priceMove).toDecimalPlaces(2).toNumber() : 0

  const holdMinutes =
    t.exitTime != null
      ? Math.max(0, Math.round((new Date(t.exitTime).getTime() - new Date(t.entryTime).getTime()) / 60000))
      : null

  const isWin = t.exitPrice == null ? null : net > 0 ? true : net < 0 ? false : null
  const outcome: MetricTrade['outcome'] =
    t.exitPrice == null ? 'open' : net > 0 ? 'win' : net < 0 ? 'loss' : 'be'

  const entry = new Date(t.entryTime)
  const parts = zonedParts(entry, tz)
  const qtyValue = D(t.quantity).times(D(t.multiplier)).toNumber()
  const returnPct =
    t.exitPrice != null && qtyValue > 0
      ? new Decimal(gross).div(D(qtyValue).times(D(t.entryPrice))).times(100).toDecimalPlaces(2).toNumber()
      : null

  return {
    ...t,
    costs,
    grossPnl: gross,
    netPnl: net,
    riskAmount,
    rMultiple,
    ticks,
    pips,
    points,
    holdMinutes,
    isWin,
    outcome,
    dayKey: dayKeyInTz(entry, tz),
    dayOfWeek: parts.weekday,
    hourOfDay: parts.hour,
    durationBucket: bucketOf(holdMinutes),
    returnPct,
  }
}

export function bucketOf(minutes: number | null): DurationBucket {
  if (minutes == null) return '4h+'
  if (minutes <= 15) return '0-15m'
  if (minutes <= 60) return '15-60m'
  if (minutes <= 240) return '1-4h'
  return '4h+'
}

/** Pick P&L respecting net/gross mode. */
export function pickPnl(t: MetricTrade, mode: PnlMode): number {
  return mode === 'net' ? t.netPnl : t.grossPnl
}

/* -------------------------------- metrics ---------------------------------- */

export interface Metrics {
  netPnl: number
  grossPnl: number
  totalTrades: number
  closedTrades: number
  wins: number
  losses: number
  breakeven: number
  open: number
  winRate: number | null
  profitFactor: number | null
  grossProfit: number
  grossLoss: number
  avgWin: number | null
  avgLoss: number | null
  avgWinLossRatio: number | null
  expectancy: number | null
  avgR: number | null
  totalR: number
  totalCosts: number
  maxDrawdown: number
  maxRunup: number
  recoveryFactor: number | null
  bestTrade: number
  worstTrade: number
  avgHoldMinutes: number | null
  tradingDays: number
  bestDay: { dayKey: string; pnl: number } | null
  worstDay: { dayKey: string; pnl: number } | null
  greenDays: number
  redDays: number
  dayWinRate: number | null
  totalVolume: number
  avgRating: number | null
  ruleAdherence: number | null
  longTrades: number
  shortTrades: number
  longPnl: number
  shortPnl: number
  longWinRate: number | null
  shortWinRate: number | null
}

export function computeMetrics(trades: MetricTrade[], mode: PnlMode = 'net'): Metrics {
  const closed = trades.filter((t) => t.outcome !== 'open')
  const pnls = closed.map((t) => pickPnl(t, mode))
  const wins = pnls.filter((v) => v > 0)
  const losses = pnls.filter((v) => v < 0)
  const grossProfit = wins.reduce((a, b) => a + b, 0)
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0))
  const sum = pnls.reduce((a, b) => a + b, 0)
  const winRate = pnls.length ? (wins.length / pnls.length) * 100 : null
  const avgWin = wins.length ? grossProfit / wins.length : null
  const avgLoss = losses.length ? grossLoss / losses.length : null
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null
  const expectancy = pnls.length
    ? (winRate ?? 0) / 100 * (avgWin ?? 0) - (1 - (winRate ?? 0) / 100) * (avgLoss ?? 0)
    : null

  const rTrades = closed.filter((t) => t.rMultiple != null)
  const totalR = rTrades.reduce((a, t) => a + (t.rMultiple ?? 0), 0)
  const avgR = rTrades.length ? totalR / rTrades.length : null

  // day aggregation
  const dayMap = new Map<string, number>()
  for (const t of closed) {
    dayMap.set(t.dayKey, (dayMap.get(t.dayKey) ?? 0) + pickPnl(t, mode))
  }
  const dayEntries = [...dayMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  let cum = 0
  let peak = 0
  let maxDD = 0
  let maxRunup = 0
  let trough = 0
  for (const [, v] of dayEntries) {
    cum += v
    if (cum > peak) peak = cum
    if (cum - peak < maxDD) maxDD = cum - peak
    if (cum - trough > maxRunup) maxRunup = cum - trough
    if (cum < trough) trough = cum
  }
  const greenDays = dayEntries.filter(([, v]) => v > 0).length
  const redDays = dayEntries.filter(([, v]) => v < 0).length

  let bestDay: Metrics['bestDay'] = null
  let worstDay: Metrics['worstDay'] = null
  for (const [k, v] of dayEntries) {
    if (!bestDay || v > bestDay.pnl) bestDay = { dayKey: k, pnl: v }
    if (!worstDay || v < worstDay.pnl) worstDay = { dayKey: k, pnl: v }
  }

  const holds = closed.filter((t) => t.holdMinutes != null).map((t) => t.holdMinutes as number)
  const ratings = trades.map((t) => t.rating)
  const checks = trades.flatMap((t) => t.ruleChecks)
  const passedChecks = checks.filter((c) => c.passed).length

  const longs = closed.filter((t) => t.side === 'LONG')
  const shorts = closed.filter((t) => t.side === 'SHORT')

  return {
    netPnl: trades.reduce((a, t) => a + t.netPnl, 0),
    grossPnl: trades.reduce((a, t) => a + t.grossPnl, 0),
    totalTrades: trades.length,
    closedTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    breakeven: pnls.filter((v) => v === 0).length,
    open: trades.length - closed.length,
    winRate,
    profitFactor,
    grossProfit,
    grossLoss,
    avgWin,
    avgLoss,
    avgWinLossRatio: avgWin != null && avgLoss != null && avgLoss > 0 ? avgWin / avgLoss : null,
    expectancy,
    avgR,
    totalR,
    totalCosts: trades.reduce((a, t) => a + t.costs, 0),
    maxDrawdown: maxDD,
    maxRunup,
    recoveryFactor: maxDD !== 0 ? sum / Math.abs(maxDD) : null,
    bestTrade: pnls.length ? Math.max(...pnls) : 0,
    worstTrade: pnls.length ? Math.min(...pnls) : 0,
    avgHoldMinutes: holds.length ? Math.round(holds.reduce((a, b) => a + b, 0) / holds.length) : null,
    tradingDays: dayEntries.length,
    bestDay,
    worstDay,
    greenDays,
    redDays,
    dayWinRate: dayEntries.length ? (greenDays / dayEntries.length) * 100 : null,
    totalVolume: trades.reduce((a, t) => a + t.quantity * t.multiplier, 0),
    avgRating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    ruleAdherence: checks.length ? (passedChecks / checks.length) * 100 : null,
    longTrades: longs.length,
    shortTrades: shorts.length,
    longPnl: longs.reduce((a, t) => a + pickPnl(t, mode), 0),
    shortPnl: shorts.reduce((a, t) => a + pickPnl(t, mode), 0),
    longWinRate: longs.length ? (longs.filter((t) => t.netPnl > 0).length / longs.length) * 100 : null,
    shortWinRate: shorts.length ? (shorts.filter((t) => t.netPnl > 0).length / shorts.length) * 100 : null,
  }
}

/* ------------------------------ curve builders ------------------------------ */

export interface CurvePoint {
  label: string
  pnl: number
  cum: number
  peak: number
  drawdown: number
}

/** Chronological cumulative P&L curve with drawdown tracking. */
export function equityCurve(trades: MetricTrade[], mode: PnlMode = 'net'): CurvePoint[] {
  const sorted = [...trades].sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
  let cum = 0
  let peak = 0
  return sorted.map((t, i) => {
    cum += pickPnl(t, mode)
    if (cum > peak) peak = cum
    return {
      label: `#${i + 1} ${t.symbol}`,
      pnl: pickPnl(t, mode),
      cum: round2(cum),
      peak: round2(peak),
      drawdown: round2(cum - peak),
    }
  })
}

/** Daily P&L series (only days with trades), chronological. */
export function dailyPnlSeries(trades: MetricTrade[], mode: PnlMode = 'net'): { dayKey: string; pnl: number; trades: number; cum: number }[] {
  const map = new Map<string, { pnl: number; trades: number }>()
  for (const t of trades) {
    if (t.outcome === 'open') continue
    const cur = map.get(t.dayKey) ?? { pnl: 0, trades: 0 }
    cur.pnl += pickPnl(t, mode)
    cur.trades += 1
    map.set(t.dayKey, cur)
  }
  let cum = 0
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([dayKey, v]) => {
      cum += v.pnl
      return { dayKey, pnl: round2(v.pnl), trades: v.trades, cum: round2(cum) }
    })
}

/** Account balance curve = starting balance + running net P&L per day. */
export function balanceCurve(trades: MetricTrade[], startingBalance: number): { dayKey: string; balance: number }[] {
  return dailyPnlSeries(trades, 'net').map((d) => ({ dayKey: d.dayKey, balance: round2(startingBalance + d.cum) }))
}

/** Day stats for one calendar day. */
export function computeDayStats(dayKey: string, trades: MetricTrade[]): DayStats {
  const dayTrades = trades.filter((t) => t.dayKey === dayKey)
  const closed = dayTrades.filter((t) => t.outcome !== 'open')
  const net = dayTrades.reduce((a, t) => a + t.netPnl, 0)
  const gross = dayTrades.reduce((a, t) => a + t.grossPnl, 0)
  const wins = closed.filter((t) => t.netPnl > 0).length
  const losses = closed.filter((t) => t.netPnl < 0).length
  const gp = closed.filter((t) => t.netPnl > 0).reduce((a, t) => a + t.netPnl, 0)
  const gl = Math.abs(closed.filter((t) => t.netPnl < 0).reduce((a, t) => a + t.netPnl, 0))
  const setupMap = new Map<string, number>()
  for (const t of closed) {
    if (t.setup) setupMap.set(t.setup, (setupMap.get(t.setup) ?? 0) + t.netPnl)
  }
  let bestSetup: string | null = null
  let best = -Infinity
  for (const [k, v] of setupMap) {
    if (v > best) {
      best = v
      bestSetup = k
    }
  }
  return {
    dayKey,
    trades: dayTrades,
    netPnl: round2(net),
    grossPnl: round2(gross),
    wins,
    losses,
    commissions: round2(dayTrades.reduce((a, t) => a + t.costs, 0)),
    volume: dayTrades.reduce((a, t) => a + t.quantity * t.multiplier, 0),
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
    bestSetup,
  }
}

/* --------------------------- composite performance -------------------------- */

export interface CompositeScore {
  axes: { label: string; score: number; detail: string }[]
  overall: number
}

/**
 * 6-axis composite performance score (0-100 each):
 * Win% · Profit Factor · Avg Win/Loss · Recovery Factor · Max DD (inverted) · Consistency
 */
export function compositeScore(trades: MetricTrade[], mode: PnlMode = 'net'): CompositeScore {
  const m = computeMetrics(trades, mode)
  const closed = trades.filter((t) => t.outcome !== 'open')

  const winScore = clamp01(((m.winRate ?? 0) - 20) / 60) * 100
  const pfScore = clamp01(((m.profitFactor ?? 0) - 0.5) / 2) * 100
  const wlScore = clamp01(((m.avgWinLossRatio ?? 0) - 0.3) / 2.2) * 100
  const recovery = m.recoveryFactor ?? 0
  const recoveryScore = clamp01((recovery + 1) / 9) * 100
  const ddDollars = Math.abs(m.maxDrawdown)
  const grossProfit = m.grossProfit || 1
  const ddScore = clamp01(1 - ddDollars / (grossProfit * 0.75)) * 100

  // consistency: stdev of daily P&L relative to mean (lower relative variance = higher)
  const daily = dailyPnlSeries(trades, mode).map((d) => d.pnl)
  let consistencyScore = 0
  if (daily.length >= 3) {
    const mean = daily.reduce((a, b) => a + b, 0) / daily.length
    const sd = Math.sqrt(daily.reduce((a, b) => a + (b - mean) ** 2, 0) / daily.length)
    const cv = mean !== 0 ? sd / Math.abs(mean) : 2
    consistencyScore = clamp01(1.6 - cv) * 100
  }

  const axes = [
    { label: 'Win %', score: Math.round(winScore), detail: `${m.winRate != null ? m.winRate.toFixed(1) : '—'}% win rate` },
    { label: 'Profit Factor', score: Math.round(pfScore), detail: m.profitFactor != null ? `PF ${m.profitFactor === Infinity ? '∞' : m.profitFactor.toFixed(2)}` : 'No closed trades' },
    { label: 'Avg Win/Loss', score: Math.round(wlScore), detail: m.avgWinLossRatio != null ? `${m.avgWinLossRatio.toFixed(2)} : 1` : '—' },
    { label: 'Recovery Factor', score: Math.round(recoveryScore), detail: m.recoveryFactor != null ? m.recoveryFactor.toFixed(2) : '—' },
    { label: 'Max Drawdown', score: Math.round(ddScore), detail: `-${fmtCompact(ddDollars)}` },
    { label: 'Consistency', score: Math.round(consistencyScore), detail: `${daily.length} trading days` },
  ]
  const overall = Math.round(axes.reduce((a, x) => a + x.score, 0) / axes.length)
  void closed
  return { axes, overall }
}

/* ------------------------------ grouping utils ------------------------------ */

export interface GroupStat {
  key: string
  trades: number
  wins: number
  losses: number
  pnl: number
  winRate: number | null
  profitFactor: number | null
  avgR: number | null
}

export function groupStats(
  trades: MetricTrade[],
  keyFn: (t: MetricTrade) => string | null,
  mode: PnlMode = 'net',
): GroupStat[] {
  const map = new Map<string, MetricTrade[]>()
  for (const t of trades) {
    const k = keyFn(t)
    if (k == null || k === '') continue
    const arr = map.get(k) ?? []
    arr.push(t)
    map.set(k, arr)
  }
  return [...map.entries()]
    .map(([key, arr]) => {
      const closed = arr.filter((t) => t.outcome !== 'open')
      const wins = closed.filter((t) => pickPnl(t, mode) > 0)
      const losses = closed.filter((t) => pickPnl(t, mode) < 0)
      const gp = wins.reduce((a, t) => a + pickPnl(t, mode), 0)
      const gl = Math.abs(losses.reduce((a, t) => a + pickPnl(t, mode), 0))
      const rs = closed.filter((t) => t.rMultiple != null)
      return {
        key,
        trades: arr.length,
        wins: wins.length,
        losses: losses.length,
        pnl: round2(arr.reduce((a, t) => a + pickPnl(t, mode), 0)),
        winRate: closed.length ? (wins.length / closed.length) * 100 : null,
        profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
        avgR: rs.length ? rs.reduce((a, t) => a + (t.rMultiple ?? 0), 0) / rs.length : null,
      }
    })
    .sort((a, b) => b.pnl - a.pnl)
}

/* ------------------------------ misc helpers -------------------------------- */

export function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

export function fmtCompact(v: number): string {
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`
  return v.toFixed(0)
}

/** Convert a dollar P&L into the active display unit. Returns null when not convertible. */
export function pnlInUnit(
  dollarPnl: number,
  unit: DisplayUnit,
  ctx: { rMultiple?: number | null; riskAmount?: number; ticks?: number | null; pips?: number | null; points?: number | null },
): number | null {
  switch (unit) {
    case '$':
      return dollarPnl
    case 'R':
      return ctx.rMultiple ?? null
    case 'Ticks':
      return ctx.ticks ?? null
    case 'Pips':
      return ctx.pips ?? null
    case 'Pts':
      return ctx.points ?? null
    case '%':
      return null // handled by caller with a base
    default:
      return dollarPnl
  }
}

/** Synthetic-but-grounded OHLC candles around a trade's recorded prices (for replay). */
export function syntheticCandles(
  seed: string,
  entryPrice: number,
  exitPrice: number | null,
  from: Date,
  to: Date,
  vol: number,
  bars = 120,
): { time: string; open: number; high: number; low: number; close: number }[] {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  const rand = () => {
    h = (h * 1103515245 + 12345) & 0x7fffffff
    return h / 0x7fffffff - 0.5
  }
  const span = Math.max(to.getTime() - from.getTime(), 60_000)
  const step = span / bars
  const start = entryPrice * (1 - (exitPrice != null ? (exitPrice - entryPrice) * 0.25 : 0) / Math.max(entryPrice, 1))
  const end = exitPrice ?? entryPrice
  const out: { time: string; open: number; high: number; low: number; close: number }[] = []
  let price = start
  for (let i = 0; i < bars; i++) {
    const target = start + ((end - start) * i) / (bars - 1)
    const open = price
    const close = target + rand() * vol * 1.6
    const high = Math.max(open, close) + Math.abs(rand()) * vol
    const low = Math.min(open, close) - Math.abs(rand()) * vol
    out.push({
      time: new Date(from.getTime() + i * step).toISOString(),
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
    })
    price = close
  }
  // pin first/last close to recorded prices
  if (out.length) {
    out[0].open = round2(entryPrice)
    out[0].close = round2(entryPrice)
    if (exitPrice != null) {
      out[out.length - 1].close = round2(exitPrice)
      out[out.length - 1].open = round2(exitPrice)
      out[out.length - 1].high = round2(Math.max(exitPrice, out[out.length - 1].high))
      out[out.length - 1].low = round2(Math.min(exitPrice, out[out.length - 1].low))
    }
  }
  return out
}
