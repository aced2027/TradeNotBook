'use client'

/**
 * Meridian Desk — Reports · Compare tab.
 * Side-by-side comparison of two periods (This Month, Last Month, Last 30/90
 * Days, YTD, All) or subsets (Long / Short / account / playbook) with a full
 * metrics delta table and small A/B bar charts.
 */

import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard, PnlBarChart } from '@/components/meridian/charts/svg-charts'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import { computeMetrics, pickPnl, type Metrics } from '@/lib/meridian/calc'
import { formatPct, formatPf, formatSigned } from '@/lib/meridian/format'
import { addDaysToKey, dayKeyLabel } from '@/lib/meridian/time'
import type { AccountDTO, MetricTrade, PnlMode, PlaybookDTO } from '@/lib/meridian/types'
import { dailyAggregates, maxDdOfSeries, useUnitFormat, type UnitFormat } from './shared'

type CmpMode = 'period' | 'subset'
type PeriodKey = 'this-month' | 'last-month' | 'last-30' | 'last-90' | 'ytd' | 'all'

interface PanelState {
  mode: CmpMode
  period: PeriodKey
  subset: string
}

const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
  { value: 'last-30', label: 'Last 30 Days' },
  { value: 'last-90', label: 'Last 90 Days' },
  { value: 'ytd', label: 'Year to Date' },
  { value: 'all', label: 'All' },
]

function periodBounds(p: PeriodKey, todayKey: string, tz: string): { from: string; to: string } | null {
  switch (p) {
    case 'this-month':
      return { from: todayKey.slice(0, 8) + '01', to: todayKey }
    case 'last-month': {
      const lastDay = addDaysToKey(todayKey.slice(0, 8) + '01', -1, tz)
      return { from: lastDay.slice(0, 8) + '01', to: lastDay }
    }
    case 'last-30':
      return { from: addDaysToKey(todayKey, -29, tz), to: todayKey }
    case 'last-90':
      return { from: addDaysToKey(todayKey, -89, tz), to: todayKey }
    case 'ytd':
      return { from: todayKey.slice(0, 4) + '-01-01', to: todayKey }
    default:
      return null
  }
}

function subsetMatch(t: MetricTrade, sel: string): boolean {
  if (sel === 'long') return t.side === 'LONG'
  if (sel === 'short') return t.side === 'SHORT'
  if (sel.startsWith('account:')) return t.accountId === sel.slice('account:'.length)
  if (sel.startsWith('playbook:')) return t.playbookId === sel.slice('playbook:'.length)
  return true
}

function describePanel(state: PanelState, accounts: AccountDTO[], playbooks: PlaybookDTO[]): string {
  if (state.mode === 'period') return PERIODS.find((p) => p.value === state.period)?.label ?? '—'
  if (state.subset === 'long') return 'Long only'
  if (state.subset === 'short') return 'Short only'
  if (state.subset.startsWith('account:')) {
    const id = state.subset.slice('account:'.length)
    return `Account · ${accounts.find((a) => a.id === id)?.name ?? '—'}`
  }
  if (state.subset.startsWith('playbook:')) {
    const id = state.subset.slice('playbook:'.length)
    return `Playbook · ${playbooks.find((p) => p.id === id)?.name ?? '—'}`
  }
  return '—'
}

interface SideSet {
  trades: MetricTrade[]
  rangeText: string
}

function resolveSet(
  state: PanelState,
  base: MetricTrade[],
  todayKey: string,
  tz: string,
  accounts: AccountDTO[],
  playbooks: PlaybookDTO[],
): SideSet {
  if (state.mode === 'period') {
    const bounds = periodBounds(state.period, todayKey, tz)
    if (!bounds) return { trades: base, rangeText: 'all time' }
    const trades = base.filter((t) => t.dayKey >= bounds.from && t.dayKey <= bounds.to)
    return { trades, rangeText: `${dayKeyLabel(bounds.from, tz)} → ${dayKeyLabel(bounds.to, tz)}` }
  }
  const trades = base.filter((t) => subsetMatch(t, state.subset))
  return { trades, rangeText: describePanel(state, accounts, playbooks) }
}

/* --------------------------------- panel ------------------------------------ */

function ComparePanel({
  sideLabel,
  state,
  onChange,
  accounts,
  playbooks,
  matched,
  rangeText,
}: {
  sideLabel: string
  state: PanelState
  onChange: (s: PanelState) => void
  accounts: AccountDTO[]
  playbooks: PlaybookDTO[]
  matched: number
  rangeText: string
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {sideLabel}
        </span>
        <Badge variant="outline" className="text-[10px] max-w-44 truncate">
          {describePanel(state, accounts, playbooks)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Select value={state.mode} onValueChange={(v) => onChange({ ...state, mode: v as CmpMode })}>
          <SelectTrigger size="sm" className="w-[105px] text-xs" aria-label="Comparison mode">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="period">Period</SelectItem>
            <SelectItem value="subset">Subset</SelectItem>
          </SelectContent>
        </Select>
        {state.mode === 'period' ? (
          <Select
            value={state.period}
            onValueChange={(v) => onChange({ ...state, period: v as PeriodKey })}
          >
            <SelectTrigger size="sm" className="w-[150px] text-xs" aria-label="Period preset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Select value={state.subset} onValueChange={(v) => onChange({ ...state, subset: v })}>
            <SelectTrigger size="sm" className="w-[190px] text-xs" aria-label="Subset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="long">Long only</SelectItem>
              <SelectItem value="short">Short only</SelectItem>
              {accounts.length > 0 && <SelectLabel>Accounts</SelectLabel>}
              {accounts.map((a) => (
                <SelectItem key={a.id} value={`account:${a.id}`}>
                  {a.name}
                </SelectItem>
              ))}
              {playbooks.length > 0 && <SelectLabel>Playbooks</SelectLabel>}
              {playbooks.map((p) => (
                <SelectItem key={p.id} value={`playbook:${p.id}`}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <p className="text-[10px] text-muted-foreground">
        {matched} trades matched · {rangeText}
      </p>
    </div>
  )
}

/* ------------------------------ delta helpers -------------------------------- */

interface DeltaCell {
  text: string
  cls: string
}

function deltaCell(
  va: number | null,
  vb: number | null,
  better: 'higher' | 'lower' | 'none',
  fmtDelta: (v: number) => string,
  pctBase?: number,
): DeltaCell | null {
  if (va == null || vb == null) return null
  const d = va - vb
  let text = fmtDelta(d)
  if (pctBase != null && pctBase !== 0) text += ` (${((d / Math.abs(pctBase)) * 100).toFixed(0)}%)`
  const good = better === 'higher' ? d > 0 : better === 'lower' ? d < 0 : null
  const cls = good == null || d === 0 ? 'text-zinc-500' : good ? 'text-emerald-500' : 'text-red-500'
  return { text, cls }
}

function avgRofSide(trades: MetricTrade[], mode: PnlMode, winners: boolean): number | null {
  const rs = trades
    .filter((t) => t.outcome !== 'open' && t.rMultiple != null)
    .filter((t) => (winners ? pickPnl(t, mode) > 0 : pickPnl(t, mode) < 0))
    .map((t) => t.rMultiple as number)
  if (!rs.length) return null
  return rs.reduce((a, b) => a + b, 0) / rs.length
}

interface CmpRow {
  label: string
  a: string
  b: string
  delta: DeltaCell | null
}

function buildRows(
  sideA: SideSet,
  sideB: SideSet,
  mA: Metrics,
  mB: Metrics,
  fmt: UnitFormat,
  tz: string,
): CmpRow[] {
  const out: CmpRow[] = []
  const push = (label: string, a: string, b: string, delta: DeltaCell | null) =>
    out.push({ label, a, b, delta })

  const agg = (m: Metrics) => fmt.aggText(m.netPnl, m.totalR, m.closedTrades)
  const daysA = dailyAggregates(sideA.trades, fmt.mode)
  const daysB = dailyAggregates(sideB.trades, fmt.mode)
  const ddA = maxDdOfSeries(daysA.map((d) => d.r))
  const ddB = maxDdOfSeries(daysB.map((d) => d.r))
  const bestA = daysA.length ? daysA.reduce((x, y) => (y.pnl > x.pnl ? y : x)) : null
  const bestB = daysB.length ? daysB.reduce((x, y) => (y.pnl > x.pnl ? y : x)) : null
  const worstA = daysA.length ? daysA.reduce((x, y) => (y.pnl < x.pnl ? y : x)) : null
  const worstB = daysB.length ? daysB.reduce((x, y) => (y.pnl < x.pnl ? y : x)) : null
  const dayText = (d: { dayKey: string; pnl: number; r: number; trades: number } | null) =>
    d ? `${dayKeyLabel(d.dayKey, tz)} · ${fmt.aggText(d.pnl, d.r, d.trades)}` : '—'

  const winRA = avgRofSide(sideA.trades, fmt.mode, true)
  const winRB = avgRofSide(sideB.trades, fmt.mode, true)
  const lossRA = avgRofSide(sideA.trades, fmt.mode, false)
  const lossRB = avgRofSide(sideB.trades, fmt.mode, false)

  push(
    'Net P&L',
    agg(mA),
    agg(mB),
    deltaCell(
      fmt.privacy ? mA.totalR : mA.netPnl,
      fmt.privacy ? mB.totalR : mB.netPnl,
      'higher',
      (v) => (fmt.privacy ? formatSigned(v, 1, 'R') : fmt.money(v)),
      fmt.privacy ? (mB.totalR ?? undefined) : mB.netPnl,
    ),
  )
  push(
    'Gross P&L',
    fmt.privacy ? '—' : fmt.money(mA.grossPnl),
    fmt.privacy ? '—' : fmt.money(mB.grossPnl),
    fmt.privacy
      ? null
      : deltaCell(mA.grossPnl, mB.grossPnl, 'higher', (v) => fmt.money(v), mB.grossPnl),
  )
  push('Total Trades', String(mA.totalTrades), String(mB.totalTrades), deltaCell(mA.totalTrades, mB.totalTrades, 'none', (v) => formatSigned(v, 0)))
  push('Winning Trades', String(mA.wins), String(mB.wins), deltaCell(mA.wins, mB.wins, 'higher', (v) => formatSigned(v, 0)))
  push('Losing Trades', String(mA.losses), String(mB.losses), deltaCell(mA.losses, mB.losses, 'lower', (v) => formatSigned(v, 0)))
  push('Win Rate', formatPct(mA.winRate), formatPct(mB.winRate), deltaCell(mA.winRate, mB.winRate, 'higher', (v) => `${v.toFixed(1)}pp`))
  push('Profit Factor', formatPf(mA.profitFactor), formatPf(mB.profitFactor), deltaCell(mA.profitFactor, mB.profitFactor, 'higher', (v) => v.toFixed(2)))
  push(
    'Gross Profit',
    fmt.privacy ? '—' : fmt.money(mA.grossProfit),
    fmt.privacy ? '—' : fmt.money(mB.grossProfit),
    fmt.privacy ? null : deltaCell(mA.grossProfit, mB.grossProfit, 'higher', (v) => fmt.money(v)),
  )
  push(
    'Gross Loss',
    fmt.privacy ? '—' : fmt.money(-mA.grossLoss),
    fmt.privacy ? '—' : fmt.money(-mB.grossLoss),
    fmt.privacy ? null : deltaCell(-mA.grossLoss, -mB.grossLoss, 'higher', (v) => fmt.money(v)),
  )
  push(
    'Avg Winning Trade',
    fmt.privacy ? fmt.r(winRA) : fmt.money(mA.avgWin),
    fmt.privacy ? fmt.r(winRB) : fmt.money(mB.avgWin),
    deltaCell(
      fmt.privacy ? winRA : mA.avgWin,
      fmt.privacy ? winRB : mB.avgWin,
      'higher',
      (v) => (fmt.privacy ? formatSigned(v, 2, 'R') : fmt.money(v)),
      fmt.privacy ? (winRB ?? undefined) : (mB.avgWin ?? undefined),
    ),
  )
  push(
    'Avg Losing Trade',
    fmt.privacy ? fmt.r(lossRA) : fmt.money(mA.avgLoss != null ? -mA.avgLoss : null),
    fmt.privacy ? fmt.r(lossRB) : fmt.money(mB.avgLoss != null ? -mB.avgLoss : null),
    deltaCell(
      fmt.privacy ? lossRA : mA.avgLoss != null ? -mA.avgLoss : null,
      fmt.privacy ? lossRB : mB.avgLoss != null ? -mB.avgLoss : null,
      'higher',
      (v) => (fmt.privacy ? formatSigned(v, 2, 'R') : fmt.money(v)),
    ),
  )
  push(
    'Avg W/L Ratio',
    mA.avgWinLossRatio != null ? `${mA.avgWinLossRatio.toFixed(2)} : 1` : '—',
    mB.avgWinLossRatio != null ? `${mB.avgWinLossRatio.toFixed(2)} : 1` : '—',
    deltaCell(mA.avgWinLossRatio, mB.avgWinLossRatio, 'higher', (v) => v.toFixed(2)),
  )
  push(
    'Expectancy / Trade',
    fmt.privacy ? `${fmt.r(mA.avgR)} / trade` : mA.expectancy != null ? `${fmt.money(mA.expectancy)} / trade` : '—',
    fmt.privacy ? `${fmt.r(mB.avgR)} / trade` : mB.expectancy != null ? `${fmt.money(mB.expectancy)} / trade` : '—',
    deltaCell(
      fmt.privacy ? mA.avgR : mA.expectancy,
      fmt.privacy ? mB.avgR : mB.expectancy,
      'higher',
      (v) => (fmt.privacy ? formatSigned(v, 2, 'R') : fmt.money(v)),
    ),
  )
  push('Avg R', fmt.r(mA.avgR), fmt.r(mB.avgR), deltaCell(mA.avgR, mB.avgR, 'higher', (v) => formatSigned(v, 2, 'R')))
  push('Total R', fmt.r(mA.totalR), fmt.r(mB.totalR), deltaCell(mA.totalR, mB.totalR, 'higher', (v) => formatSigned(v, 1, 'R')))
  push(
    'Max Drawdown',
    fmt.privacy ? fmt.r(ddA) : fmt.money(mA.maxDrawdown),
    fmt.privacy ? fmt.r(ddB) : fmt.money(mB.maxDrawdown),
    deltaCell(
      fmt.privacy ? ddA : mA.maxDrawdown,
      fmt.privacy ? ddB : mB.maxDrawdown,
      'higher',
      (v) => (fmt.privacy ? formatSigned(v, 1, 'R') : fmt.money(v)),
    ),
  )
  push('Trading Days', String(mA.tradingDays), String(mB.tradingDays), deltaCell(mA.tradingDays, mB.tradingDays, 'none', (v) => formatSigned(v, 0)))
  push('Best Day', dayText(bestA), dayText(bestB), null)
  push('Worst Day', dayText(worstA), dayText(worstB), null)
  return out
}

/* --------------------------------- main tab ---------------------------------- */

export function CompareTab() {
  const all = useAllTrades()
  const accountIds = useJournal((s) => s.accountIds)
  const accounts = useJournal((s) => s.accounts)
  const playbooks = useJournal((s) => s.playbooks)
  const todayKey = useJournal((s) => s.todayKey)
  const tz = useJournal((s) => s.settings.timezone)
  const fmt = useUnitFormat()

  const [panelA, setPanelA] = useState<PanelState>({ mode: 'period', period: 'this-month', subset: 'long' })
  const [panelB, setPanelB] = useState<PanelState>({ mode: 'period', period: 'last-month', subset: 'short' })

  // Base set respects only the global account selection — periods bring their own dates.
  const base = useMemo(
    () => (accountIds.length ? all.filter((t) => accountIds.includes(t.accountId)) : all),
    [all, accountIds],
  )

  const sideA = useMemo(
    () => resolveSet(panelA, base, todayKey, tz, accounts, playbooks),
    [panelA, base, todayKey, tz, accounts, playbooks],
  )
  const sideB = useMemo(
    () => resolveSet(panelB, base, todayKey, tz, accounts, playbooks),
    [panelB, base, todayKey, tz, accounts, playbooks],
  )

  const mA = useMemo(() => computeMetrics(sideA.trades, fmt.mode), [sideA, fmt.mode])
  const mB = useMemo(() => computeMetrics(sideB.trades, fmt.mode), [sideB, fmt.mode])

  const labelA = describePanel(panelA, accounts, playbooks)
  const labelB = describePanel(panelB, accounts, playbooks)

  const rows = useMemo(
    () => buildRows(sideA, sideB, mA, mB, fmt, tz),
    [sideA, sideB, mA, mB, fmt, tz],
  )

  const pnlBars = [
    { label: 'A', value: fmt.aggValue(mA.netPnl, mA.totalR), sub: labelA },
    { label: 'B', value: fmt.aggValue(mB.netPnl, mB.totalR), sub: labelB },
  ]
  const winRateBars = [
    { label: 'A', value: mA.winRate ?? 0, sub: labelA },
    { label: 'B', value: mB.winRate ?? 0, sub: labelB },
  ]
  const avgRBars = [
    { label: 'A', value: mA.avgR ?? 0, sub: labelA },
    { label: 'B', value: mB.avgR ?? 0, sub: labelB },
  ]

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <ComparePanel
          sideLabel="A — Left side"
          state={panelA}
          onChange={setPanelA}
          accounts={accounts}
          playbooks={playbooks}
          matched={sideA.trades.length}
          rangeText={sideA.rangeText}
        />
        <ComparePanel
          sideLabel="B — Right side"
          state={panelB}
          onChange={setPanelB}
          accounts={accounts}
          playbooks={playbooks}
          matched={sideB.trades.length}
          rangeText={sideB.rangeText}
        />
      </div>

      {/* small A/B charts */}
      <div className="grid gap-3 md:grid-cols-3">
        <ChartCard title="Net P&L" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">A vs B</span>}>
          <PnlBarChart data={pnlBars} height={150} valueFormatter={fmt.chartFmt} />
        </ChartCard>
        <ChartCard title="Win Rate" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">A vs B</span>}>
          <PnlBarChart data={winRateBars} height={150} valueFormatter={(v) => formatPct(v)} />
        </ChartCard>
        <ChartCard title="Avg R" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">A vs B</span>}>
          <PnlBarChart data={avgRBars} height={150} valueFormatter={(v) => formatSigned(v, 2, 'R')} />
        </ChartCard>
      </div>

      {/* comparison table */}
      <ChartCard
        title="Metric Comparison"
        bodyClassName="p-2"
        action={
          <span className="text-[10px] text-muted-foreground max-w-72 truncate">
            A: {labelA} · B: {labelB}
          </span>
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-[10px]">Metric</TableHead>
              <TableHead className="h-8 text-[10px] text-right">A</TableHead>
              <TableHead className="h-8 text-[10px] text-right">B</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Δ A − B</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="py-1.5 text-xs font-medium">{row.label}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{row.a}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{row.b}</TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', row.delta?.cls ?? 'text-zinc-500')}>
                  {row.delta ? row.delta.text : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ChartCard>
    </div>
  )
}
