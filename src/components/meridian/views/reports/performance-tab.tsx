'use client'

/**
 * Meridian Desk — Reports · Performance tab.
 * Metric / granularity selectors over bucketed trades (day · week · month),
 * a primary cumulative or rate chart, a secondary comparison chart, a nested
 * Summary | Days | Trades breakdown and an A4 jsPDF export.
 * Mentor Privacy Mode: "%" and "R" units swap every dollar aggregate for an
 * R-multiple equivalent.
 */

import { useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, FileDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard, EquityCurveChart, PnlBarChart } from '@/components/meridian/charts/svg-charts'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { computeMetrics, equityCurve, pickPnl } from '@/lib/meridian/calc'
import {
  formatDuration,
  formatMoney,
  formatPct,
  formatPf,
  formatPrice,
  formatSigned,
  formatTradePnl,
  pnlColorClass,
} from '@/lib/meridian/format'
import { dayKeyLabel, lastNDayKeys } from '@/lib/meridian/time'
import { toast } from '@/hooks/use-toast'
import { SESSION_OPTIONS, type MetricTrade, type PnlMode } from '@/lib/meridian/types'
import {
  bucketize,
  bucketMetricValue,
  dailyAggregates,
  GroupTable,
  groupStatsR,
  maxDdOfSeries,
  metricFormatter,
  pfOf,
  rCurve,
  StatTile,
  statOf,
  useUnitFormat,
  type Bucket,
  type BucketMetric,
  type Granularity,
  type RowStat,
  type UnitFormat,
} from './shared'

type PrimaryMetric = 'cum-pnl' | 'win-rate' | 'profit-factor' | 'avg-r' | 'expectancy' | 'trade-count'

const PRIMARY_METRICS: { value: PrimaryMetric; label: string }[] = [
  { value: 'cum-pnl', label: 'Net P&L — cumulative' },
  { value: 'win-rate', label: 'Win Rate' },
  { value: 'profit-factor', label: 'Profit Factor' },
  { value: 'avg-r', label: 'Avg R-Multiple' },
  { value: 'expectancy', label: 'Expectancy' },
  { value: 'trade-count', label: 'Trade Count' },
]

const SECONDARY_METRICS: { value: BucketMetric; label: string }[] = [
  { value: 'pnl', label: 'Net P&L per bucket' },
  { value: 'gross', label: 'Gross P&L per bucket' },
  { value: 'win-rate', label: 'Win Rate' },
  { value: 'profit-factor', label: 'Profit Factor' },
  { value: 'avg-r', label: 'Avg R-Multiple' },
  { value: 'expectancy', label: 'Expectancy' },
  { value: 'trade-count', label: 'Trade Count' },
  { value: 'total-r', label: 'Realized R per bucket' },
  { value: 'avg-hold', label: 'Avg Hold Time' },
]

const GRANULARITIES: { value: Granularity; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

/* ------------------------------ net/gross toggle ---------------------------- */

function PnlModeToggle({ mode, onChange }: { mode: PnlMode; onChange: (m: PnlMode) => void }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-muted p-[3px] h-9">
      {(['net', 'gross'] as PnlMode[]).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            'h-7 rounded-md px-3 text-[11px] font-semibold uppercase tracking-wide transition-colors',
            mode === m
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {m === 'net' ? 'Net P&L' : 'Gross P&L'}
        </button>
      ))}
    </div>
  )
}

function sortBySession(rows: RowStat[]): RowStat[] {
  return [...rows].sort((a, b) => {
    const ia = SESSION_OPTIONS.indexOf(a.key)
    const ib = SESSION_OPTIONS.indexOf(b.key)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

/* --------------------------------- summary ---------------------------------- */

function SummarySubTab({ trades, fmt }: { trades: MetricTrade[]; fmt: UnitFormat }) {
  const tz = useJournal((s) => s.settings.timezone)
  const m = useMemo(() => computeMetrics(trades, fmt.mode), [trades, fmt.mode])
  const days = useMemo(() => dailyAggregates(trades, fmt.mode), [trades, fmt.mode])
  const rDd = useMemo(() => maxDdOfSeries(days.map((d) => d.r)), [days])

  const bestDay = days.length ? days.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null
  const worstDay = days.length ? days.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null

  const avgRs = useMemo(() => {
    const closed = trades.filter((t) => t.outcome !== 'open' && t.rMultiple != null)
    const winRs = closed.filter((t) => (t.rMultiple ?? 0) > 0).map((t) => t.rMultiple as number)
    const lossRs = closed.filter((t) => (t.rMultiple ?? 0) < 0).map((t) => t.rMultiple as number)
    return {
      win: winRs.length ? winRs.reduce((a, b) => a + b, 0) / winRs.length : null,
      loss: lossRs.length ? lossRs.reduce((a, b) => a + b, 0) / lossRs.length : null,
    }
  }, [trades])

  const eqPoints = useMemo(() => {
    if (fmt.privacy) return rCurve(trades).map((p) => ({ label: p.label, value: p.cum }))
    return equityCurve(trades, fmt.mode).map((p) => ({ label: p.label, value: p.cum }))
  }, [trades, fmt.mode, fmt.privacy])

  const symbolRows = useMemo(() => groupStatsR(trades, (t) => t.symbol, fmt.mode), [trades, fmt.mode])
  const sessionRows = useMemo(
    () => sortBySession(groupStatsR(trades, (t) => t.session, fmt.mode)),
    [trades, fmt.mode],
  )
  const sideRows = useMemo(
    () => groupStatsR(trades, (t) => (t.side === 'LONG' ? 'Long' : 'Short'), fmt.mode),
    [trades, fmt.mode],
  )

  const headline = fmt.mode === 'net' ? m.netPnl : m.grossPnl
  const tiles: { label: string; value: string; sub?: string; valueClass?: string; title?: string }[] = [
    {
      label: fmt.mode === 'net' ? 'Net P&L' : 'Gross P&L',
      value: fmt.aggText(headline, m.totalR, m.closedTrades),
      valueClass: pnlColorClass(fmt.privacy ? m.totalR : headline),
      title: fmt.privacy ? 'Privacy mode — R multiples' : undefined,
    },
    { label: 'Total Trades', value: String(m.totalTrades), sub: `${m.closedTrades} closed · ${m.open} open` },
    { label: 'Winning Trades', value: String(m.wins), valueClass: 'text-emerald-500' },
    { label: 'Losing Trades', value: String(m.losses), valueClass: 'text-red-500' },
    { label: 'Win Rate', value: formatPct(m.winRate) },
    { label: 'Profit Factor', value: formatPf(m.profitFactor) },
    { label: 'Gross Profit', value: fmt.privacy ? '—' : fmt.money(m.grossProfit), valueClass: fmt.privacy ? undefined : 'text-emerald-500', title: fmt.privacy ? 'Masked in privacy mode' : undefined },
    { label: 'Gross Loss', value: fmt.privacy ? '—' : fmt.money(-m.grossLoss), valueClass: fmt.privacy ? undefined : 'text-red-500', title: fmt.privacy ? 'Masked in privacy mode' : undefined },
    { label: 'Avg Winning Trade', value: fmt.privacy ? fmt.r(avgRs.win) : fmt.money(m.avgWin) },
    { label: 'Avg Losing Trade', value: fmt.privacy ? fmt.r(avgRs.loss) : fmt.money(m.avgLoss != null ? -m.avgLoss : null) },
    { label: 'Avg Risk-to-Reward', value: fmt.r(m.avgR), sub: `Realized ${fmt.r(m.totalR)}` },
    { label: 'Max Drawdown', value: fmt.privacy ? fmt.r(rDd) : fmt.money(m.maxDrawdown), valueClass: 'text-red-500' },
    { label: 'Avg Holding Time', value: formatDuration(m.avgHoldMinutes) },
    {
      label: 'Best Trading Day',
      value: bestDay ? fmt.aggText(bestDay.pnl, bestDay.r, bestDay.trades) : '—',
      sub: bestDay ? dayKeyLabel(bestDay.dayKey, tz) : undefined,
      valueClass: pnlColorClass(bestDay ? (fmt.privacy ? bestDay.r : bestDay.pnl) : 0),
    },
    {
      label: 'Worst Trading Day',
      value: worstDay ? fmt.aggText(worstDay.pnl, worstDay.r, worstDay.trades) : '—',
      sub: worstDay ? dayKeyLabel(worstDay.dayKey, tz) : undefined,
      valueClass: pnlColorClass(worstDay ? (fmt.privacy ? worstDay.r : worstDay.pnl) : 0),
    },
    { label: 'Trading Days', value: String(m.tradingDays), sub: `${m.greenDays} green · ${m.redDays} red` },
    { label: 'Trade Expectancy', value: fmt.privacy ? `${fmt.r(m.avgR)} / trade` : m.expectancy != null ? `${fmt.money(m.expectancy)} / trade` : '—', valueClass: pnlColorClass(fmt.privacy ? m.avgR : m.expectancy) },
    { label: 'Realized R Total', value: fmt.r(m.totalR), valueClass: pnlColorClass(m.totalR) },
    { label: 'Commissions Total', value: fmt.privacy ? '—' : fmt.money(m.totalCosts), title: fmt.privacy ? 'Masked in privacy mode' : 'Commission + fees + swap' },
  ]

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {tiles.map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} sub={t.sub} valueClass={t.valueClass} title={t.title} />
        ))}
      </div>

      <ChartCard
        title="Equity Curve"
        action={
          <span className="text-[10px] text-muted-foreground">
            {fmt.privacy ? 'cumulative R per trade' : `${fmt.mode} $ per trade`}
          </span>
        }
      >
        <EquityCurveChart points={eqPoints} showDrawdown height={240} yFormatter={fmt.chartFmt} />
      </ChartCard>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Performance by Symbol" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">top 10 by P&L</span>}>
          <GroupTable rows={symbolRows} fmt={fmt} maxRows={10} nameHeader="Symbol" />
        </ChartCard>
        <ChartCard title="Performance by Session" bodyClassName="p-2">
          <GroupTable rows={sessionRows} fmt={fmt} nameHeader="Session" />
        </ChartCard>
      </div>

      <ChartCard title="Long vs Short" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">closed trades</span>}>
        <GroupTable rows={sideRows} fmt={fmt} nameHeader="Side" />
      </ChartCard>
    </div>
  )
}

/* ----------------------------------- days ----------------------------------- */

function DaysSubTab({ trades, fmt }: { trades: MetricTrade[]; fmt: UnitFormat }) {
  const tz = useJournal((s) => s.settings.timezone)
  const todayKey = useJournal((s) => s.todayKey)
  const setView = useJournal((s) => s.setView)
  const setDatePreset = useJournal((s) => s.setDatePreset)
  const recentKeys = useMemo(() => new Set(lastNDayKeys(7, tz)), [tz])

  const rows = useMemo(() => {
    const dayBuckets = bucketize(trades, 'day', fmt.mode, tz)
    return [...dayBuckets].sort((a, b) => (a.key > b.key ? -1 : 1))
  }, [trades, fmt.mode, tz])

  const handleRowClick = (key: string) => {
    if (recentKeys.has(key)) {
      setView('day')
    } else {
      setDatePreset('custom', key, key)
      setView('trade')
    }
  }

  return (
    <ChartCard
      title="Trading Days"
      bodyClassName="p-2"
      action={<span className="text-[10px] text-muted-foreground">{rows.length} days · newest first</span>}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-8 text-[10px]">Date</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Trades</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Net</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Gross</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Win %</TableHead>
            <TableHead className="h-8 text-[10px] text-right">PF</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Cumulative</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((d: Bucket) => {
            const winRate = d.closed.length ? (d.wins / d.closed.length) * 100 : null
            const pf = pfOf(d.closed, fmt.mode)
            const colorVal = fmt.privacy ? d.rSum : d.pnl
            const cumVal = fmt.privacy ? d.cumR : d.cumPnl
            return (
              <TableRow key={d.key} className="cursor-pointer" onClick={() => handleRowClick(d.key)} title="Open this day">
                <TableCell className="py-1.5 text-xs whitespace-nowrap">{d.label}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{d.trades.length}</TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(colorVal))}>
                  {fmt.aggText(d.net, d.rSum, d.closed.length)}
                </TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-muted-foreground">
                  {fmt.privacy ? '—' : fmt.money(d.gross)}
                </TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{formatPct(winRate)}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">
                  {pf === Infinity ? '∞' : pf != null ? pf.toFixed(2) : '—'}
                </TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(cumVal))}>
                  {fmt.aggText(cumVal, d.cumR, d.closed.length)}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </ChartCard>
  )
}

/* ---------------------------------- trades ----------------------------------- */

function TradesSubTab({ trades, fmt }: { trades: MetricTrade[]; fmt: UnitFormat }) {
  const selectTrade = useJournal((s) => s.selectTrade)
  const sorted = useMemo(
    () => [...trades].sort((a, b) => (a.entryTime > b.entryTime ? -1 : a.entryTime < b.entryTime ? 1 : 0)),
    [trades],
  )

  return (
    <ChartCard
      title="All Trades"
      bodyClassName="p-2"
      action={<span className="text-[10px] text-muted-foreground">{sorted.length} trades · click a row to open</span>}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="h-8 text-[10px]">Day</TableHead>
            <TableHead className="h-8 text-[10px]">Symbol</TableHead>
            <TableHead className="h-8 text-[10px]">Side</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Entry → Exit</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Net</TableHead>
            <TableHead className="h-8 text-[10px] text-right">R</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Duration</TableHead>
            <TableHead className="h-8 text-[10px] hidden md:table-cell">Session</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Rating</TableHead>
            <TableHead className="h-8 text-[10px] text-right">Adherence</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((t) => {
            const checks = t.ruleChecks
            const passed = checks.filter((c) => c.passed).length
            return (
              <TableRow key={t.id} className="cursor-pointer" onClick={() => selectTrade(t.id)}>
                <TableCell className="py-1.5 text-xs whitespace-nowrap text-muted-foreground">{t.dayKey}</TableCell>
                <TableCell className="py-1.5">
                  <Badge variant="outline" className="num font-semibold text-[11px]">
                    {t.symbol}
                  </Badge>
                </TableCell>
                <TableCell className="py-1.5 text-[10px] text-muted-foreground whitespace-nowrap">
                  {t.side === 'LONG' ? (
                    <ArrowUpRight className="h-3 w-3 inline mr-0.5 text-emerald-500" />
                  ) : (
                    <ArrowDownRight className="h-3 w-3 inline mr-0.5 text-red-500" />
                  )}
                  {t.side}
                </TableCell>
                <TableCell className="py-1.5 text-right num text-xs whitespace-nowrap">
                  {formatPrice(t.entryPrice, t.tickSize)} →{' '}
                  {t.exitPrice != null ? formatPrice(t.exitPrice, t.tickSize) : <span className="text-muted-foreground">open</span>}
                </TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(pickPnl(t, fmt.mode)))}>
                  {formatTradePnl(t, fmt.unit, fmt.mode)}
                </TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs', pnlColorClass(t.rMultiple))}>
                  {fmt.r(t.rMultiple)}
                </TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-muted-foreground">
                  {formatDuration(t.holdMinutes)}
                </TableCell>
                <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell">{t.session}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{t.rating}</TableCell>
                <TableCell
                  className="py-1.5 text-right num text-xs"
                  title={checks.length ? `${passed}/${checks.length} rule checks passed` : 'No rule checks recorded'}
                >
                  {checks.length ? `${Math.round((passed / checks.length) * 100)}%` : '—'}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </ChartCard>
  )
}

/* --------------------------------- main tab ---------------------------------- */

export function PerformanceTab() {
  const trades = useFilteredTrades()
  const mode = useJournal((s) => s.pnlMode)
  const setPnlMode = useJournal((s) => s.setPnlMode)
  const tz = useJournal((s) => s.settings.timezone)
  const accounts = useJournal((s) => s.accounts)
  const accountIds = useJournal((s) => s.accountIds)
  const datePreset = useJournal((s) => s.datePreset)
  const customFrom = useJournal((s) => s.customFrom)
  const customTo = useJournal((s) => s.customTo)
  const fmt = useUnitFormat()

  const [metric, setMetric] = useState<PrimaryMetric>('cum-pnl')
  const [gran, setGran] = useState<Granularity>('day')
  const [secondary, setSecondary] = useState<BucketMetric>('pnl')
  const [exporting, setExporting] = useState(false)

  const buckets = useMemo(() => bucketize(trades, gran, mode, tz), [trades, gran, mode, tz])

  const cumPoints = useMemo(
    () =>
      buckets.map((b) => ({
        label: b.label,
        value: fmt.privacy ? b.cumR : b.cumPnl,
      })),
    [buckets, fmt.privacy],
  )

  const primaryBars = useMemo(() => {
    const out: { label: string; value: number; sub: string }[] = []
    for (const b of buckets) {
      const v = bucketMetricValue(b, metric === 'cum-pnl' ? 'pnl' : metric, fmt)
      if (v == null) continue
      out.push({ label: b.label, value: v, sub: `${b.trades.length} trades` })
    }
    return out
  }, [buckets, metric, fmt])

  const secondaryBars = useMemo(() => {
    const out: { label: string; value: number; sub: string }[] = []
    for (const b of buckets) {
      const v = bucketMetricValue(b, secondary, fmt)
      if (v == null) continue
      out.push({ label: b.label, value: v, sub: `${b.trades.length} trades` })
    }
    return out
  }, [buckets, secondary, fmt])

  const granLabel = GRANULARITIES.find((g) => g.value === gran)?.label ?? 'Day'
  const metricLabel = PRIMARY_METRICS.find((x) => x.value === metric)?.label ?? ''

  const accountLabel = useMemo(() => {
    if (!accountIds.length) return 'All accounts'
    const names = accounts.filter((a) => accountIds.includes(a.id)).map((a) => a.name)
    return names.length ? names.join(', ') : 'All accounts'
  }, [accounts, accountIds])

  const rangeLabel = useMemo(() => {
    switch (datePreset) {
      case 'all':
        return 'All time'
      case 'latest-day':
        return 'Latest day'
      case '7d':
        return 'Last 7 days'
      case '30d':
        return 'Last 30 days'
      case 'mtd':
        return 'Month to date'
      case 'ytd':
        return 'Year to date'
      case 'custom':
        return `Custom ${customFrom ?? '…'} → ${customTo ?? '…'}`
      default:
        return 'All time'
    }
  }, [datePreset, customFrom, customTo])

  const handleExportPdf = async () => {
    setExporting(true)
    try {
      const { jsPDF } = await import('jspdf')
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const privacy = fmt.privacy
      const m = computeMetrics(trades, mode)
      const L = 15
      const R = 195
      let y = 20

      const write = (
        s: string,
        x: number,
        opts: { size?: number; bold?: boolean; gray?: number; align?: 'left' | 'right' } = {},
      ) => {
        doc.setFont('helvetica', opts.bold ? 'bold' : 'normal')
        doc.setFontSize(opts.size ?? 9)
        doc.setTextColor(opts.gray ?? 0)
        doc.text(s, x, y, { align: opts.align ?? 'left' })
      }

      write('TRADENOTBOOK — PERFORMANCE REPORT', L, { size: 15, bold: true })
      y += 6
      const generated = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
      write(`Generated ${generated} · ${mode.toUpperCase()} mode · Display unit: ${fmt.unit}`, L, { size: 8.5, gray: 100 })
      y += 4.5
      write(`Accounts: ${accountLabel}`, L, { size: 8.5, gray: 100 })
      y += 4.5
      write(`Range: ${rangeLabel} · ${trades.length} trades (${m.closedTrades} closed)`, L, { size: 8.5, gray: 100 })
      y += 8

      const section = (t: string) => {
        if (y > 262) {
          doc.addPage()
          y = 20
        }
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10.5)
        doc.setTextColor(0)
        doc.text(t.toUpperCase(), L, y)
        doc.setDrawColor(210)
        doc.setLineWidth(0.3)
        doc.line(L, y + 1.5, R, y + 1.5)
        y += 7
      }

      const agg = (dollar: number, rSum: number | null) =>
        privacy ? (rSum != null ? formatSigned(rSum, 2, 'R') : '—') : formatMoney(dollar, { sign: true })

      // summary grid
      const avgRs = (() => {
        const closed = trades.filter((t) => t.outcome !== 'open' && t.rMultiple != null)
        const winRs = closed.filter((t) => (t.rMultiple ?? 0) > 0).map((t) => t.rMultiple as number)
        const lossRs = closed.filter((t) => (t.rMultiple ?? 0) < 0).map((t) => t.rMultiple as number)
        return {
          win: winRs.length ? winRs.reduce((a, b) => a + b, 0) / winRs.length : null,
          loss: lossRs.length ? lossRs.reduce((a, b) => a + b, 0) / lossRs.length : null,
        }
      })()
      const days = dailyAggregates(trades, mode)
      const bestDay = days.length ? days.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null
      const worstDay = days.length ? days.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null

      const summaryRows: [string, string][] = [
        [mode === 'net' ? 'Net P&L' : 'Gross P&L', agg(mode === 'net' ? m.netPnl : m.grossPnl, m.totalR)],
        ['Total trades', String(m.totalTrades)],
        ['Winning / losing trades', `${m.wins} / ${m.losses}`],
        ['Win rate', formatPct(m.winRate)],
        ['Profit factor', formatPf(m.profitFactor)],
        ['Gross profit / loss', privacy ? '— / —' : `${formatMoney(m.grossProfit)} / ${formatMoney(-m.grossLoss)}`],
        ['Avg winning trade', privacy ? formatSigned(avgRs.win, 2, 'R') : formatMoney(m.avgWin ?? 0, { sign: true })],
        ['Avg losing trade', privacy ? formatSigned(avgRs.loss, 2, 'R') : formatMoney(m.avgLoss != null ? -m.avgLoss : 0, { sign: true })],
        ['Avg R multiple', formatSigned(m.avgR, 2, 'R')],
        ['Realized R total', formatSigned(m.totalR, 2, 'R')],
        ['Max drawdown', privacy ? formatSigned(maxDdOfSeries(days.map((d) => d.r)), 2, 'R') : formatMoney(m.maxDrawdown)],
        ['Avg holding time', formatDuration(m.avgHoldMinutes)],
        ['Trading days', String(m.tradingDays)],
        ['Expectancy / trade', privacy ? `${formatSigned(m.avgR, 2, 'R')}` : m.expectancy != null ? formatMoney(m.expectancy, { sign: true }) : '—'],
        ['Commissions total', privacy ? '—' : formatMoney(m.totalCosts)],
        ['Green / red days', `${m.greenDays} / ${m.redDays}`],
      ]

      section('Summary')
      for (let i = 0; i < summaryRows.length; i += 2) {
        if (y > 280) {
          doc.addPage()
          y = 20
        }
        for (let c = 0; c < 2; c++) {
          const cell = summaryRows[i + c]
          if (!cell) continue
          const x = c === 0 ? L : 108
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8)
          doc.setTextColor(110)
          doc.text(cell[0], x, y)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9)
          doc.setTextColor(0)
          doc.text(cell[1], x + 76, y, { align: 'right' })
        }
        y += 5.5
      }
      y += 3

      // equity description
      section('Equity Curve')
      const eqPts: { cum: number; drawdown: number }[] = privacy
        ? rCurve(trades).map((p) => ({ cum: p.cum, drawdown: p.drawdown }))
        : equityCurve(trades, mode).map((p) => ({ cum: p.cum, drawdown: p.drawdown }))
      const endVal = eqPts.length ? eqPts[eqPts.length - 1].cum : null
      const peakVal = eqPts.length ? Math.max(...eqPts.map((p) => p.cum)) : null
      const ddVal = eqPts.length ? Math.min(...eqPts.map((p) => p.drawdown)) : null
      const equityRows: [string, string][] = [
        ['Ending cumulative', endVal != null ? (privacy ? formatSigned(endVal, 2, 'R') : formatMoney(endVal, { sign: true })) : '—'],
        ['Peak equity', peakVal != null ? (privacy ? formatSigned(peakVal, 2, 'R') : formatMoney(peakVal, { sign: true })) : '—'],
        ['Max drawdown', ddVal != null ? (privacy ? formatSigned(ddVal, 2, 'R') : formatMoney(ddVal)) : '—'],
        ['Recovery factor', m.recoveryFactor != null ? m.recoveryFactor.toFixed(2) : '—'],
        [
          'Best day',
          bestDay
            ? `${dayKeyLabel(bestDay.dayKey, tz)} · ${agg(bestDay.pnl, bestDay.r)}`
            : '—',
        ],
        [
          'Worst day',
          worstDay
            ? `${dayKeyLabel(worstDay.dayKey, tz)} · ${agg(worstDay.pnl, worstDay.r)}`
            : '—',
        ],
      ]
      for (let i = 0; i < equityRows.length; i += 2) {
        if (y > 280) {
          doc.addPage()
          y = 20
        }
        for (let c = 0; c < 2; c++) {
          const cell = equityRows[i + c]
          if (!cell) continue
          const x = c === 0 ? L : 108
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8)
          doc.setTextColor(110)
          doc.text(cell[0], x, y)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9)
          doc.setTextColor(0)
          doc.text(cell[1], x + 76, y, { align: 'right' })
        }
        y += 5.5
      }
      y += 3

      // top symbols table
      section('Top Symbols')
      const symbolRows = groupStatsR(trades, (t) => t.symbol, mode).slice(0, 8)
      if (y > 262) {
        doc.addPage()
        y = 20
      }
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(110)
      doc.text('SYMBOL', L, y)
      doc.text('TRADES', 78, y, { align: 'right' })
      doc.text('W/L', 96, y, { align: 'right' })
      doc.text(privacy ? 'R' : 'NET', 128, y, { align: 'right' })
      doc.text('WIN %', 152, y, { align: 'right' })
      doc.text('PF', R, y, { align: 'right' })
      y += 5
      for (const s of symbolRows) {
        if (y > 280) {
          doc.addPage()
          y = 20
        }
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        doc.setTextColor(0)
        doc.text(s.key.slice(0, 18), L, y)
        doc.text(String(s.trades), 78, y, { align: 'right' })
        doc.text(`${s.wins}/${s.losses}`, 96, y, { align: 'right' })
        doc.text(agg(s.pnl, s.rSum), 128, y, { align: 'right' })
        doc.text(formatPct(s.winRate), 152, y, { align: 'right' })
        doc.text(s.profitFactor === Infinity ? '∞' : s.profitFactor != null ? s.profitFactor.toFixed(2) : '—', R, y, { align: 'right' })
        y += 5
      }
      y += 3

      // long vs short
      section('Long vs Short')
      const longStat = statOf(
        trades.filter((t) => t.side === 'LONG'),
        'Long',
        mode,
      )
      const shortStat = statOf(
        trades.filter((t) => t.side === 'SHORT'),
        'Short',
        mode,
      )
      for (const s of [longStat, shortStat]) {
        if (y > 280) {
          doc.addPage()
          y = 20
        }
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(9)
        doc.setTextColor(0)
        doc.text(`${s.key} · ${s.trades} trades`, L, y)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        doc.setTextColor(60)
        doc.text(
          `W/L ${s.wins}/${s.losses} · Win ${formatPct(s.winRate)} · PF ${s.profitFactor === Infinity ? '∞' : s.profitFactor != null ? s.profitFactor.toFixed(2) : '—'} · ${agg(s.pnl, s.rSum)} · Avg R ${formatSigned(s.avgR, 2, 'R')}`,
          L + 40,
          y,
        )
        y += 5.5
      }

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(140)
      doc.text('Generated by TradeNotBook — institutional trading journal', L, 290)

      doc.save('meridian-performance-report.pdf')
      toast({
        title: 'Performance report exported',
        description: 'meridian-performance-report.pdf has been saved.',
      })
    } catch {
      toast({ title: 'Export failed', description: 'Could not generate the PDF report.' })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* header controls */}
      <div className="flex flex-wrap items-center gap-2">
        <PnlModeToggle mode={mode} onChange={setPnlMode} />
        <Select value={metric} onValueChange={(v) => setMetric(v as PrimaryMetric)}>
          <SelectTrigger size="sm" className="w-[185px] text-xs" aria-label="Primary metric">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRIMARY_METRICS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={gran} onValueChange={(v) => setGran(v as Granularity)}>
          <SelectTrigger size="sm" className="w-[100px] text-xs" aria-label="Granularity">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRANULARITIES.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto h-8 text-xs gap-1.5"
          onClick={handleExportPdf}
          disabled={exporting || !trades.length}
        >
          <FileDown className="h-3.5 w-3.5" />
          {exporting ? 'Exporting…' : 'Export PDF'}
        </Button>
      </div>

      {/* primary chart */}
      <ChartCard
        title={metric === 'cum-pnl' ? `${metricLabel} — ${granLabel.toLowerCase()} buckets` : `${metricLabel} by ${granLabel.toLowerCase()}`}
        action={
          <span className="text-[10px] text-muted-foreground">
            {buckets.length} {granLabel.toLowerCase()} buckets · {fmt.privacy ? 'R view' : `${mode} $`}
          </span>
        }
      >
        {metric === 'cum-pnl' ? (
          <EquityCurveChart points={cumPoints} showDrawdown height={280} yFormatter={fmt.chartFmt} />
        ) : (
          <PnlBarChart
            data={primaryBars}
            height={280}
            maxBars={90}
            valueFormatter={metricFormatter(metric, fmt)}
          />
        )}
      </ChartCard>

      {/* secondary chart */}
      <ChartCard
        title="Comparison Metric"
        action={
          <Select value={secondary} onValueChange={(v) => setSecondary(v as BucketMetric)}>
            <SelectTrigger size="sm" className="h-7 w-[175px] text-[11px]" aria-label="Secondary metric">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SECONDARY_METRICS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      >
        <PnlBarChart
          data={secondaryBars}
          height={200}
          maxBars={90}
          valueFormatter={metricFormatter(secondary, fmt)}
        />
      </ChartCard>

      {/* breakdown tabs */}
      <Tabs defaultValue="summary">
        <TabsList>
          <TabsTrigger value="summary" className="text-xs">Summary</TabsTrigger>
          <TabsTrigger value="days" className="text-xs">Days</TabsTrigger>
          <TabsTrigger value="trades" className="text-xs">Trades</TabsTrigger>
        </TabsList>
        <TabsContent value="summary">
          <SummarySubTab trades={trades} fmt={fmt} />
        </TabsContent>
        <TabsContent value="days">
          <DaysSubTab trades={trades} fmt={fmt} />
        </TabsContent>
        <TabsContent value="trades">
          <TradesSubTab trades={trades} fmt={fmt} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
