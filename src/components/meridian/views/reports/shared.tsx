'use client'

/**
 * Meridian Desk — Reports shared primitives.
 * Unit-aware aggregation formatting (Mentor Privacy Mode safe), day/week/month
 * bucketing, group-stat tables and small layout building blocks reused across
 * every Reports tab and sub-report.
 */

import { useMemo, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { pickPnl, round2 } from '@/lib/meridian/calc'
import {
  formatAggregatePnl,
  formatDuration,
  formatMoney,
  formatPct,
  formatSigned,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import { DAY_NAMES_SHORT, MONTH_NAMES, dayKeyLabel, parseDayKey } from '@/lib/meridian/time'
import { useJournal } from '@/lib/meridian/store'
import type { DisplayUnit, MetricTrade, PnlMode } from '@/lib/meridian/types'

/* --------------------------- unit-aware formatting -------------------------- */

export interface UnitFormat {
  unit: DisplayUnit
  mode: PnlMode
  privacy: boolean
  /** Aggregate P&L text from a dollar sum, optional R sum and trade count. */
  aggText: (dollar: number, rSum?: number | null, count?: number) => string
  /** Numeric value to feed charts for an aggregate (R when privacy mode). */
  aggValue: (dollar: number, rSum?: number | null) => number
  /** Chart axis / tooltip formatter for aggregate P&L values. */
  chartFmt: (v: number) => string
  /** Plain signed money formatter (non-privacy contexts). */
  money: (v: number | null | undefined, decimals?: number) => string
  /** Signed R formatter. */
  r: (v: number | null | undefined, decimals?: number) => string
}

export function useUnitFormat(): UnitFormat {
  const unit = useJournal((s) => s.unit)
  const mode = useJournal((s) => s.pnlMode)
  return useMemo(
    () => ({
      unit,
      mode,
      privacy: isPrivacyMode(unit),
      aggText: (dollar: number, rSum: number | null = null, count = 0) =>
        formatAggregatePnl(dollar, unit, { rTotal: rSum, tradeCount: count }),
      aggValue: (dollar: number, rSum: number | null = null) =>
        isPrivacyMode(unit) ? (rSum ?? 0) : dollar,
      chartFmt: (v: number) =>
        isPrivacyMode(unit) ? formatSigned(v, 1, 'R') : formatMoney(v, { sign: true }),
      money: (v: number | null | undefined, decimals = 2) =>
        v == null ? '—' : formatMoney(v, { sign: true, decimals }),
      r: (v: number | null | undefined, decimals = 2) => formatSigned(v, decimals, 'R'),
    }),
    [unit, mode],
  )
}

/** Display name lookup for playbooks. */
export function usePlaybookNames(): Map<string, string> {
  const playbooks = useJournal((s) => s.playbooks)
  return useMemo(() => new Map(playbooks.map((p) => [p.id, p.name])), [playbooks])
}

/* ------------------------------- layout bits -------------------------------- */

export function StatTile({
  label,
  value,
  sub,
  valueClass,
  className,
  title,
  big,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  valueClass?: string
  className?: string
  title?: string
  big?: boolean
}) {
  return (
    <div
      title={title}
      className={cn(
        'rounded-lg border border-border bg-card px-3 py-2.5 flex flex-col gap-1 min-w-0',
        className,
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground truncate">
        {label}
      </span>
      <span
        className={cn(
          'num font-bold tracking-tight truncate',
          big ? 'text-xl' : 'text-base',
          valueClass,
        )}
      >
        {value}
      </span>
      {sub != null && <span className="text-[10px] text-muted-foreground truncate">{sub}</span>}
    </div>
  )
}

export function KV({
  k,
  v,
  vClass,
  title,
}: {
  k: ReactNode
  v: ReactNode
  vClass?: string
  title?: string
}) {
  return (
    <div title={title} className="flex items-baseline justify-between gap-2 text-xs min-w-0">
      <span className="text-muted-foreground truncate">{k}</span>
      <span className={cn('num font-semibold shrink-0', vClass)}>{v}</span>
    </div>
  )
}

export function InsightCard({
  icon,
  title,
  tone = 'neutral',
  children,
  className,
}: {
  icon: ReactNode
  title: string
  tone?: 'pos' | 'neg' | 'neutral'
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-card p-3 sm:p-4 flex flex-col gap-2.5 min-w-0',
        className,
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={cn(
            'rounded-md border p-1.5 shrink-0',
            tone === 'pos' && 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500',
            tone === 'neg' && 'border-red-500/30 bg-red-500/10 text-red-500',
            tone === 'neutral' && 'border-border bg-muted/40 text-muted-foreground',
          )}
        >
          {icon}
        </span>
        <h4 className="font-display text-sm font-bold truncate">{title}</h4>
      </div>
      <div className="flex flex-col gap-2 min-w-0">{children}</div>
    </div>
  )
}

export function InsightEmpty({ note = 'Needs more data' }: { note?: string }) {
  return (
    <p className="text-xs italic text-muted-foreground">
      {note} — log more trades to unlock this insight.
    </p>
  )
}

/* ------------------------------- grouping ----------------------------------- */

export interface RowStat {
  key: string
  trades: number
  closed: number
  wins: number
  losses: number
  pnl: number
  rSum: number | null
  winRate: number | null
  profitFactor: number | null
  avgR: number | null
}

/** Aggregate stats for one already-grouped array of trades. */
export function statOf(arr: MetricTrade[], key: string, mode: PnlMode): RowStat {
  const closed = arr.filter((t) => t.outcome !== 'open')
  let wins = 0
  let losses = 0
  let gp = 0
  let gl = 0
  let pnl = 0
  let rSum: number | null = null
  let rCount = 0
  for (const t of arr) {
    const v = pickPnl(t, mode)
    pnl += v
    if (t.rMultiple != null) {
      rSum = round2((rSum ?? 0) + t.rMultiple)
      rCount += 1
    }
  }
  for (const t of closed) {
    const v = pickPnl(t, mode)
    if (v > 0) {
      wins += 1
      gp += v
    } else if (v < 0) {
      losses += 1
      gl += -v
    }
  }
  return {
    key,
    trades: arr.length,
    closed: closed.length,
    wins,
    losses,
    pnl: round2(pnl),
    rSum,
    winRate: closed.length ? (wins / closed.length) * 100 : null,
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
    avgR: rCount ? round2((rSum ?? 0) / rCount) : null,
  }
}

export function groupBy<T>(items: T[], keyFn: (item: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = keyFn(item)
    if (k == null || k === '') continue
    const arr = map.get(k)
    if (arr) arr.push(item)
    else map.set(k, [item])
  }
  return map
}

/** groupStats-style rows (calc-compatible shape) enriched with an R sum. */
export function groupStatsR(
  trades: MetricTrade[],
  keyFn: (t: MetricTrade) => string | null,
  mode: PnlMode,
): RowStat[] {
  const rows: RowStat[] = []
  for (const [key, arr] of groupBy(trades, keyFn)) rows.push(statOf(arr, key, mode))
  rows.sort((a, b) => b.pnl - a.pnl)
  return rows
}

/** Profit factor of a closed-trade set (null when nothing closed). */
export function pfOf(closed: MetricTrade[], mode: PnlMode): number | null {
  if (!closed.length) return null
  let gp = 0
  let gl = 0
  for (const t of closed) {
    const v = pickPnl(t, mode)
    if (v > 0) gp += v
    else if (v < 0) gl += -v
  }
  if (gl > 0) return gp / gl
  return gp > 0 ? Infinity : null
}

/** Rule-check pass rate for a set of trades (null when no checks recorded). */
export function adherenceOf(trades: MetricTrade[]): number | null {
  const checks = trades.flatMap((t) => t.ruleChecks)
  if (!checks.length) return null
  return (checks.filter((c) => c.passed).length / checks.length) * 100
}

/* ------------------------------- group table -------------------------------- */

export function GroupTable({
  rows,
  nameHeader = 'Symbol',
  fmt,
  maxRows,
  emptyLabel = 'No data',
  extraCol,
  onRowClick,
}: {
  rows: RowStat[]
  nameHeader?: string
  fmt: UnitFormat
  maxRows?: number
  emptyLabel?: string
  extraCol?: { header: string; render: (row: RowStat) => ReactNode }
  onRowClick?: (key: string) => void
}) {
  const shown = maxRows ? rows.slice(0, maxRows) : rows
  if (!shown.length) {
    return <div className="py-6 text-center text-xs text-muted-foreground">{emptyLabel}</div>
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="h-8 text-[10px]">{nameHeader}</TableHead>
          <TableHead className="h-8 text-[10px] text-right">Trades</TableHead>
          <TableHead className="h-8 text-[10px] text-right">W/L</TableHead>
          <TableHead className="h-8 text-[10px] text-right">{fmt.privacy ? 'R' : 'P&L'}</TableHead>
          <TableHead className="h-8 text-[10px] text-right">Win %</TableHead>
          <TableHead className="h-8 text-[10px] text-right">PF</TableHead>
          <TableHead className="h-8 text-[10px] text-right">Avg R</TableHead>
          {extraCol && <TableHead className="h-8 text-[10px] text-right">{extraCol.header}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((row) => {
          const colorVal = fmt.privacy ? row.rSum : row.pnl
          return (
            <TableRow
              key={row.key}
              className={onRowClick ? 'cursor-pointer' : undefined}
              onClick={onRowClick ? () => onRowClick(row.key) : undefined}
            >
              <TableCell className="py-1.5 text-xs font-medium truncate max-w-40">{row.key}</TableCell>
              <TableCell className="py-1.5 text-right num text-xs">{row.trades}</TableCell>
              <TableCell className="py-1.5 text-right num text-xs text-muted-foreground">
                {row.wins}/{row.losses}
              </TableCell>
              <TableCell
                className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(colorVal))}
              >
                {fmt.aggText(row.pnl, row.rSum, row.closed)}
              </TableCell>
              <TableCell className="py-1.5 text-right num text-xs">{formatPct(row.winRate)}</TableCell>
              <TableCell className="py-1.5 text-right num text-xs">
                {row.profitFactor === Infinity
                  ? '∞'
                  : row.profitFactor != null
                    ? row.profitFactor.toFixed(2)
                    : '—'}
              </TableCell>
              <TableCell className={cn('py-1.5 text-right num text-xs', pnlColorClass(row.avgR))}>
                {fmt.r(row.avgR)}
              </TableCell>
              {extraCol && (
                <TableCell className="py-1.5 text-right num text-xs">{extraCol.render(row)}</TableCell>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/* ----------------------------- day/week/month ------------------------------- */

export type Granularity = 'day' | 'week' | 'month'

/** Sunday-start week key of a YYYY-MM-DD day key. */
export function weekStartKey(dayKey: string): string {
  const { y, m, d } = parseDayKey(dayKey)
  const base = Date.UTC(y, m - 1, d)
  const dt = new Date(base - new Date(base).getUTCDay() * 86400_000)
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

export function bucketKeyOf(dayKey: string, gran: Granularity): string {
  if (gran === 'day') return dayKey
  if (gran === 'month') return dayKey.slice(0, 7)
  return weekStartKey(dayKey)
}

export function bucketLabel(key: string, gran: Granularity, tz: string): string {
  if (gran === 'day') return dayKeyLabel(key, tz)
  if (gran === 'month') {
    const [y, m] = key.split('-').map(Number)
    return `${(MONTH_NAMES[m - 1] ?? '?').slice(0, 3)} '${String(y).slice(2)}`
  }
  return `Wk ${dayKeyLabel(key, tz)}`
}

export interface Bucket {
  key: string
  label: string
  trades: MetricTrade[]
  closed: MetricTrade[]
  net: number
  gross: number
  pnl: number // mode-respecting P&L sum
  rSum: number | null
  cumPnl: number
  cumR: number
  wins: number
  losses: number
}

/** Aggregate trades into day / week (Sunday start) / month buckets, chronological. */
export function bucketize(
  trades: MetricTrade[],
  gran: Granularity,
  mode: PnlMode,
  tz: string,
): Bucket[] {
  const map = new Map<string, MetricTrade[]>()
  for (const t of trades) {
    const k = bucketKeyOf(t.dayKey, gran)
    const arr = map.get(k)
    if (arr) arr.push(t)
    else map.set(k, [t])
  }
  const keys = [...map.keys()].sort()
  const out: Bucket[] = []
  let cumPnl = 0
  let cumR = 0
  for (const k of keys) {
    const arr = map.get(k) ?? []
    const closed: MetricTrade[] = []
    let net = 0
    let gross = 0
    let pnl = 0
    let rSum: number | null = null
    let wins = 0
    let losses = 0
    for (const t of arr) {
      net += t.netPnl
      gross += t.grossPnl
      pnl += pickPnl(t, mode)
      if (t.rMultiple != null) rSum = round2((rSum ?? 0) + t.rMultiple)
      if (t.outcome !== 'open') {
        closed.push(t)
        const v = pickPnl(t, mode)
        if (v > 0) wins += 1
        else if (v < 0) losses += 1
      }
    }
    cumPnl = round2(cumPnl + pnl)
    if (rSum != null) cumR = round2(cumR + rSum)
    out.push({
      key: k,
      label: bucketLabel(k, gran, tz),
      trades: arr,
      closed,
      net: round2(net),
      gross: round2(gross),
      pnl: round2(pnl),
      rSum,
      cumPnl,
      cumR,
      wins,
      losses,
    })
  }
  return out
}

/* --------------------------- per-bucket metrics ------------------------------ */

export type BucketMetric =
  | 'pnl'
  | 'gross'
  | 'win-rate'
  | 'profit-factor'
  | 'avg-r'
  | 'expectancy'
  | 'trade-count'
  | 'total-r'
  | 'avg-hold'

/** Value of a metric for one bucket (null when not computable). */
export function bucketMetricValue(b: Bucket, metric: BucketMetric, fmt: UnitFormat): number | null {
  switch (metric) {
    case 'pnl':
      return fmt.aggValue(b.pnl, b.rSum)
    case 'gross':
      return fmt.privacy ? b.rSum : b.gross
    case 'win-rate':
      return b.closed.length ? (b.wins / b.closed.length) * 100 : null
    case 'profit-factor': {
      const pf = pfOf(b.closed, fmt.mode)
      if (pf == null) return null
      return Math.min(pf, 5)
    }
    case 'avg-r': {
      const rs = b.closed.filter((t) => t.rMultiple != null)
      if (!rs.length) return null
      return round2(rs.reduce((a, t) => a + (t.rMultiple ?? 0), 0) / rs.length)
    }
    case 'expectancy': {
      if (!b.closed.length) return null
      if (fmt.privacy) {
        const rs = b.closed.filter((t) => t.rMultiple != null)
        return rs.length ? rs.reduce((a, t) => a + (t.rMultiple ?? 0), 0) / rs.length : null
      }
      const n = b.closed.length
      let gp = 0
      let gl = 0
      for (const t of b.closed) {
        const v = pickPnl(t, fmt.mode)
        if (v > 0) gp += v
        else if (v < 0) gl += -v
      }
      return (
        (b.wins / n) * (b.wins ? gp / b.wins : 0) - (b.losses / n) * (b.losses ? gl / b.losses : 0)
      )
    }
    case 'trade-count':
      return b.trades.length
    case 'total-r':
      return b.rSum
    case 'avg-hold': {
      const hs = b.closed.filter((t) => t.holdMinutes != null)
      return hs.length ? hs.reduce((a, t) => a + (t.holdMinutes ?? 0), 0) / hs.length : null
    }
    default:
      return null
  }
}

/** Axis/tooltip formatter for a bucket metric. */
export function metricFormatter(
  metric: BucketMetric | 'cum-pnl',
  fmt: UnitFormat,
): (v: number) => string {
  switch (metric) {
    case 'win-rate':
      return (v: number) => formatPct(v)
    case 'profit-factor':
      return (v: number) => (v >= 5 ? '5+' : v.toFixed(2))
    case 'avg-r':
    case 'total-r':
      return (v: number) => formatSigned(v, 1, 'R')
    case 'trade-count':
      return (v: number) => String(Math.round(v))
    case 'avg-hold':
      return (v: number) => formatDuration(Math.round(v))
    default:
      return fmt.chartFmt
  }
}

/* ------------------------------ series helpers ------------------------------- */

export interface DayAgg {
  dayKey: string
  trades: number
  pnl: number
  r: number
  cum: number
  cumR: number
}

/** Per-day aggregates (closed trades), chronological, with running totals. */
export function dailyAggregates(trades: MetricTrade[], mode: PnlMode): DayAgg[] {
  const map = new Map<string, { pnl: number; r: number; trades: number }>()
  for (const t of trades) {
    if (t.outcome === 'open') continue
    const cur = map.get(t.dayKey)
    if (cur) {
      cur.pnl += pickPnl(t, mode)
      cur.r += t.rMultiple ?? 0
      cur.trades += 1
    } else {
      map.set(t.dayKey, { pnl: pickPnl(t, mode), r: t.rMultiple ?? 0, trades: 1 })
    }
  }
  const out: DayAgg[] = []
  let cum = 0
  let cumR = 0
  for (const [dayKey, v] of [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    cum = round2(cum + v.pnl)
    cumR = round2(cumR + v.r)
    out.push({ dayKey, trades: v.trades, pnl: round2(v.pnl), r: round2(v.r), cum, cumR })
  }
  return out
}

/** Max drawdown of a running series (negative number). */
export function maxDdOfSeries(values: number[]): number {
  let cum = 0
  let peak = 0
  let dd = 0
  for (const v of values) {
    cum += v
    if (cum > peak) peak = cum
    if (cum - peak < dd) dd = cum - peak
  }
  return round2(dd)
}

export interface RPoint {
  label: string
  cum: number
  drawdown: number
}

/** Per-trade cumulative R curve (privacy stand-in for the dollar equity curve). */
export function rCurve(trades: MetricTrade[]): RPoint[] {
  const sorted = trades
    .filter((t) => t.outcome !== 'open' && t.rMultiple != null)
    .sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
  const out: RPoint[] = []
  let cum = 0
  let peak = 0
  for (let i = 0; i < sorted.length; i++) {
    cum += sorted[i].rMultiple ?? 0
    if (cum > peak) peak = cum
    out.push({ label: `#${i + 1} ${sorted[i].symbol}`, cum: round2(cum), drawdown: round2(cum - peak) })
  }
  return out
}

/* ------------------------------ behaviour scan ------------------------------- */

export interface StreakInfo {
  maxWin: number
  maxLoss: number
  currentType: 'win' | 'loss' | null
  currentLen: number
}

/** Max consecutive wins / losses over closed trades in chronological order. */
export function streaks(trades: MetricTrade[], mode: PnlMode): StreakInfo {
  const closed = trades
    .filter((t) => t.outcome !== 'open')
    .sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
  let maxWin = 0
  let maxLoss = 0
  let runWin = 0
  let runLoss = 0
  for (const t of closed) {
    const v = pickPnl(t, mode)
    if (v > 0) {
      runWin += 1
      runLoss = 0
    } else if (v < 0) {
      runLoss += 1
      runWin = 0
    } else {
      runWin = 0
      runLoss = 0
    }
    if (runWin > maxWin) maxWin = runWin
    if (runLoss > maxLoss) maxLoss = runLoss
  }
  let currentType: 'win' | 'loss' | null = null
  let currentLen = 0
  for (let i = closed.length - 1; i >= 0; i--) {
    const v = pickPnl(closed[i], mode)
    if (v === 0) break
    const t: 'win' | 'loss' = v > 0 ? 'win' : 'loss'
    if (currentType == null) {
      currentType = t
      currentLen = 1
    } else if (currentType === t) {
      currentLen += 1
    } else break
  }
  return { maxWin, maxLoss, currentType, currentLen }
}

export interface RevengeResult {
  count: number
  revenge: MetricTrade[]
  other: MetricTrade[]
}

/**
 * Revenge-trade detection: a trade entered within `windowMin` minutes after a
 * losing trade's exit on the same day (entry-time sequences per day).
 */
export function detectRevenge(
  trades: MetricTrade[],
  windowMin: number,
  mode: PnlMode,
): RevengeResult {
  const byDay = groupBy(
    trades.filter((t) => t.outcome !== 'open'),
    (t) => t.dayKey,
  )
  const revengeIds = new Set<string>()
  for (const arr of byDay.values()) {
    const sorted = [...arr].sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]
      if (pickPnl(prev, mode) >= 0) continue
      const prevEndMs = prev.exitTime
        ? new Date(prev.exitTime).getTime()
        : new Date(prev.entryTime).getTime() + (prev.holdMinutes ?? 0) * 60000
      const gapMin = (new Date(sorted[i].entryTime).getTime() - prevEndMs) / 60000
      if (gapMin >= 0 && gapMin <= windowMin) revengeIds.add(sorted[i].id)
    }
  }
  const revenge: MetricTrade[] = []
  const other: MetricTrade[] = []
  for (const t of trades) {
    if (t.outcome === 'open') continue
    if (revengeIds.has(t.id)) revenge.push(t)
    else other.push(t)
  }
  return { count: revenge.length, revenge, other }
}

export interface OvertradeDay {
  dayKey: string
  count: number
  pnl: number
  r: number
}

export interface OvertradeResult {
  days: OvertradeDay[]
  normalAvgPnl: number | null
  normalAvgR: number | null
  normalDays: number
}

/** Days exceeding the max-trades-per-day limit vs the average normal day. */
export function overtradingDays(
  trades: MetricTrade[],
  maxPerDay: number,
  mode: PnlMode,
): OvertradeResult {
  const map = new Map<string, MetricTrade[]>()
  for (const t of trades) {
    const arr = map.get(t.dayKey)
    if (arr) arr.push(t)
    else map.set(t.dayKey, [t])
  }
  const days: OvertradeDay[] = []
  const normalPnls: number[] = []
  const normalRs: number[] = []
  for (const [dayKey, arr] of map) {
    let pnl = 0
    let r = 0
    for (const t of arr) {
      if (t.outcome === 'open') continue
      pnl += pickPnl(t, mode)
      r += t.rMultiple ?? 0
    }
    if (arr.length > maxPerDay) {
      days.push({ dayKey, count: arr.length, pnl: round2(pnl), r: round2(r) })
    } else {
      normalPnls.push(round2(pnl))
      normalRs.push(round2(r))
    }
  }
  days.sort((a, b) => (a.dayKey > b.dayKey ? -1 : 1))
  return {
    days,
    normalDays: normalPnls.length,
    normalAvgPnl: normalPnls.length
      ? round2(normalPnls.reduce((a, b) => a + b, 0) / normalPnls.length)
      : null,
    normalAvgR: normalRs.length ? round2(normalRs.reduce((a, b) => a + b, 0) / normalRs.length) : null,
  }
}

export { DAY_NAMES_SHORT }
