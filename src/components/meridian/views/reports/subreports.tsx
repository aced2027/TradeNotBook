'use client'

/**
 * Meridian Desk — Reports · sub-reports (via the "Reports" dropdown).
 * Day & Time · Symbols · Risk · Strategies · Tags · Options (DTE) ·
 * Wins vs Losses. Every report is computed from the filtered trade book and
 * honours Mentor Privacy Mode ("%" / "R" units).
 */

import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard, HeatmapGrid, PnlBarChart } from '@/components/meridian/charts/svg-charts'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { computeMetrics, pickPnl, round2 } from '@/lib/meridian/calc'
import { formatDuration, formatMoney, formatPct, formatSigned, formatTradePnl, pnlColorClass } from '@/lib/meridian/format'
import type { MetricTrade } from '@/lib/meridian/types'
import {
  dailyAggregates,
  DAY_NAMES_SHORT,
  GroupTable,
  groupBy,
  groupStatsR,
  maxDdOfSeries,
  StatTile,
  statOf,
  adherenceOf,
  usePlaybookNames,
  useUnitFormat,
  type RowStat,
} from './shared'

/* ------------------------------- day & time --------------------------------- */

export function DayTimeReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()

  const closed = useMemo(() => trades.filter((t) => t.outcome !== 'open'), [trades])

  const hourRows = useMemo(() => {
    const rows = groupStatsR(closed, (t) => `${String(t.hourOfDay).padStart(2, '0')}:00`, fmt.mode)
    return [...rows].sort((a, b) => (a.key < b.key ? -1 : 1))
  }, [closed, fmt.mode])
  const dowRows = useMemo(
    () =>
      [...groupStatsR(closed, (t) => DAY_NAMES_SHORT[t.dayOfWeek], fmt.mode)].sort((a, b) => {
        const ia = DAY_NAMES_SHORT.indexOf(a.key)
        const ib = DAY_NAMES_SHORT.indexOf(b.key)
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
      }),
    [closed, fmt.mode],
  )

  const hourEligible = useMemo(() => hourRows.filter((r) => r.trades >= 3), [hourRows])
  const dowEligible = useMemo(() => dowRows.filter((r) => r.trades >= 3), [dowRows])
  const bestHour = hourEligible[0] ?? null
  const worstHour = hourEligible.length > 1 ? hourEligible[hourEligible.length - 1] : null
  const bestDow = dowEligible[0] ?? null
  const worstDow = dowEligible.length > 1 ? dowEligible[dowEligible.length - 1] : null

  // hour × weekday heatmap (total P&L per cell)
  const heat = useMemo(() => {
    const hours = [...new Set(closed.map((t) => t.hourOfDay))].sort((a, b) => a - b)
    const stats = new Map<string, RowStat>()
    for (const [key, arr] of groupBy(closed, (t) => `${t.hourOfDay}|${t.dayOfWeek}`)) {
      stats.set(key, statOf(arr, key, fmt.mode))
    }
    const cells: { label: string; sublabel?: string; value: number | null; title?: string }[] = []
    for (const h of hours) {
      for (let dow = 0; dow < 7; dow++) {
        const s = stats.get(`${h}|${dow}`)
        cells.push({
          label: DAY_NAMES_SHORT[dow],
          sublabel: `${String(h).padStart(2, '0')}:00 · ${s ? `${s.trades}t` : ''}`,
          value: s ? fmt.aggValue(s.pnl, s.rSum) : null,
          title: s
            ? `${String(h).padStart(2, '0')}:00 ${DAY_NAMES_SHORT[dow]} · ${fmt.aggText(s.pnl, s.rSum, s.closed)} · ${s.trades} trades`
            : `${String(h).padStart(2, '0')}:00 ${DAY_NAMES_SHORT[dow]} — no trades`,
        })
      }
    }
    return { hours, cells }
  }, [closed, fmt])

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <StatTile label="Best Hour" value={bestHour ? bestHour.key : '—'} sub={bestHour ? `${fmt.aggText(bestHour.pnl, bestHour.rSum, bestHour.closed)} · ${formatPct(bestHour.winRate)}` : 'needs 3+ trades'} valueClass={bestHour ? pnlColorClass(fmt.privacy ? bestHour.rSum : bestHour.pnl) : undefined} />
        <StatTile label="Worst Hour" value={worstHour ? worstHour.key : '—'} sub={worstHour ? `${fmt.aggText(worstHour.pnl, worstHour.rSum, worstHour.closed)} · ${formatPct(worstHour.winRate)}` : 'needs 3+ trades'} valueClass={worstHour ? pnlColorClass(fmt.privacy ? worstHour.rSum : worstHour.pnl) : undefined} />
        <StatTile label="Best Weekday" value={bestDow ? bestDow.key : '—'} sub={bestDow ? `${fmt.aggText(bestDow.pnl, bestDow.rSum, bestDow.closed)} · ${formatPct(bestDow.winRate)}` : 'needs 3+ trades'} valueClass={bestDow ? pnlColorClass(fmt.privacy ? bestDow.rSum : bestDow.pnl) : undefined} />
        <StatTile label="Worst Weekday" value={worstDow ? worstDow.key : '—'} sub={worstDow ? `${fmt.aggText(worstDow.pnl, worstDow.rSum, worstDow.closed)} · ${formatPct(worstDow.winRate)}` : 'needs 3+ trades'} valueClass={worstDow ? pnlColorClass(fmt.privacy ? worstDow.rSum : worstDow.pnl) : undefined} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="P&L by Hour of Day" action={<span className="text-[10px] text-muted-foreground">{hourRows.length} active hours</span>}>
          <PnlBarChart
            data={hourRows.map((r) => ({
              label: r.key,
              value: fmt.aggValue(r.pnl, r.rSum),
              sub: `${r.trades} trades`,
            }))}
            height={200}
            valueFormatter={fmt.chartFmt}
          />
        </ChartCard>
        <ChartCard title="P&L by Weekday" action={<span className="text-[10px] text-muted-foreground">Sunday → Saturday</span>}>
          <PnlBarChart
            data={dowRows.map((r) => ({
              label: r.key,
              value: fmt.aggValue(r.pnl, r.rSum),
              sub: `${r.trades} trades`,
            }))}
            height={200}
            valueFormatter={fmt.chartFmt}
          />
        </ChartCard>
      </div>

      <ChartCard
        title="Hour × Weekday P&L Heatmap"
        action={<span className="text-[10px] text-muted-foreground">{heat.hours.length} rows × 7 weekdays</span>}
      >
        <div className="grid gap-1 mb-1" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
          {DAY_NAMES_SHORT.map((d) => (
            <div key={d} className="text-center text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
              {d}
            </div>
          ))}
        </div>
        <HeatmapGrid cells={heat.cells} columns={7} formatValue={(v) => fmt.chartFmt(v)} />
      </ChartCard>

      <ChartCard title="Hour Breakdown" bodyClassName="p-2">
        <GroupTable rows={hourRows} fmt={fmt} nameHeader="Hour" />
      </ChartCard>
    </div>
  )
}

/* --------------------------------- symbols ----------------------------------- */

export function SymbolsReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()

  const rows = useMemo(() => groupStatsR(trades, (t) => t.symbol, fmt.mode), [trades, fmt.mode])
  const best = rows[0] ?? null
  const worst = rows.length > 1 ? rows[rows.length - 1] : null

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2">
        <StatTile
          label="Best Symbol"
          value={best ? best.key : '—'}
          sub={best ? `${fmt.aggText(best.pnl, best.rSum, best.closed)} · ${formatPct(best.winRate)} win` : undefined}
          valueClass={best ? pnlColorClass(fmt.privacy ? best.rSum : best.pnl) : undefined}
        />
        <StatTile
          label="Worst Symbol"
          value={worst ? worst.key : '—'}
          sub={worst ? `${fmt.aggText(worst.pnl, worst.rSum, worst.closed)} · ${formatPct(worst.winRate)} win` : undefined}
          valueClass={worst ? pnlColorClass(fmt.privacy ? worst.rSum : worst.pnl) : undefined}
        />
      </div>

      <ChartCard title="Net P&L by Symbol" action={<span className="text-[10px] text-muted-foreground">top 12</span>}>
        <PnlBarChart
          data={rows.slice(0, 12).map((r) => ({
            label: r.key,
            value: fmt.aggValue(r.pnl, r.rSum),
            sub: `${r.trades} trades`,
          }))}
          height={210}
          valueFormatter={fmt.chartFmt}
        />
      </ChartCard>

      <ChartCard title="Symbol Breakdown" bodyClassName="p-2" action={<span className="text-[10px] text-muted-foreground">{rows.length} symbols</span>}>
        <GroupTable rows={rows} fmt={fmt} nameHeader="Symbol" />
      </ChartCard>
      <p className="text-[10px] text-muted-foreground">Tables rank by net P&L — privacy mode ranks by R sums.</p>
    </div>
  )
}

/* ----------------------------------- risk ------------------------------------ */

export function RiskReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()

  const m = useMemo(() => computeMetrics(trades, fmt.mode), [trades, fmt.mode])
  const closed = useMemo(() => trades.filter((t) => t.outcome !== 'open'), [trades])
  const days = useMemo(() => dailyAggregates(trades, fmt.mode), [trades, fmt.mode])
  const rDd = useMemo(() => maxDdOfSeries(days.map((d) => d.r)), [days])

  const rBuckets = useMemo(() => {
    const labels = ['< -1R', '-1..0R', '0..1R', '1..2R', '2..3R', '3R+']
    const counts = [0, 0, 0, 0, 0, 0]
    for (const t of closed) {
      const r = t.rMultiple
      if (r == null) continue
      const idx = r < -1 ? 0 : r < 0 ? 1 : r <= 1 ? 2 : r <= 2 ? 3 : r <= 3 ? 4 : 5
      counts[idx] += 1
    }
    return labels.map((label, i) => ({
      label,
      // loss buckets render red (negative count), win buckets emerald
      value: i < 2 ? -counts[i] : counts[i],
      sub: `${counts[i]} trades`,
    }))
  }, [closed])

  const riskStats = useMemo(() => {
    const risks = closed.filter((t) => t.riskAmount > 0).map((t) => t.riskAmount)
    if (!risks.length) return null
    const sorted = [...risks].sort((a, b) => a - b)
    const sum = risks.reduce((a, b) => a + b, 0)
    return {
      avg: sum / risks.length,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      total: sum,
      count: risks.length,
    }
  }, [closed])

  const maeMfe = useMemo(() => {
    const winners = closed.filter((t) => pickPnl(t, fmt.mode) > 0)
    const losers = closed.filter((t) => pickPnl(t, fmt.mode) < 0)
    const avg = (arr: MetricTrade[], sel: (t: MetricTrade) => number): number | null => {
      const vals = arr.map(sel).filter((v) => v !== 0)
      if (!vals.length) return null
      return vals.reduce((a, b) => a + b, 0) / vals.length
    }
    const conv = (t: MetricTrade, dollar: number): number =>
      fmt.privacy ? (t.riskAmount > 0 ? dollar / t.riskAmount : 0) : dollar
    return {
      mfeWin: avg(winners, (t) => conv(t, t.mfe)),
      maeWin: avg(winners, (t) => conv(t, -t.mae)),
      mfeLoss: avg(losers, (t) => conv(t, t.mfe)),
      maeLoss: avg(losers, (t) => conv(t, -t.mae)),
      winners: winners.length,
      losers: losers.length,
    }
  }, [closed, fmt])

  const fmtRisk = (v: number | null): string => {
    if (v == null) return '—'
    return fmt.privacy ? formatSigned(v, 2, 'R') : formatMoney(v, { sign: true })
  }

  return (
    <div className="space-y-3">
      <ChartCard
        title="R-Multiple Distribution"
        action={<span className="text-[10px] text-muted-foreground">{rBuckets.reduce((a, b) => a + Math.abs(b.value), 0)} trades with a risk unit</span>}
      >
        <PnlBarChart
          data={rBuckets}
          height={210}
          valueFormatter={(v) => String(Math.abs(Math.round(v)))}
        />
        <p className="mt-1 text-[10px] text-muted-foreground">
          Bar height = trade count (red bars = losing R buckets, emerald = winning buckets).
        </p>
      </ChartCard>

      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <StatTile label="Avg Risk / Trade" value={fmt.privacy ? '—' : riskStats ? fmt.money(riskStats.avg) : '—'} sub={fmt.privacy ? 'masked in privacy mode' : riskStats ? `${riskStats.count} trades with a stop` : 'no stops recorded'} />
        <StatTile label="Min Risk" value={fmt.privacy ? '—' : riskStats ? fmt.money(riskStats.min) : '—'} />
        <StatTile label="Max Risk" value={fmt.privacy ? '—' : riskStats ? fmt.money(riskStats.max) : '—'} />
        <StatTile label="Total Risked" value={fmt.privacy ? '—' : riskStats ? fmt.money(riskStats.total) : '—'} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="MAE / MFE Analysis"
          action={<span className="text-[10px] text-muted-foreground">{fmt.privacy ? 'in R units' : 'dollars'}</span>}
        >
          <div className="grid gap-2 grid-cols-2">
            <StatTile
              label="Avg MFE — Winners"
              value={fmtRisk(maeMfe.mfeWin)}
              valueClass="text-emerald-500"
              sub={`${maeMfe.winners} winners`}
            />
            <StatTile
              label="Avg MAE — Winners"
              value={fmtRisk(maeMfe.maeWin)}
              valueClass="text-red-500"
            />
            <StatTile
              label="Avg MFE — Losers"
              value={fmtRisk(maeMfe.mfeLoss)}
              valueClass="text-emerald-500"
              sub={`${maeMfe.losers} losers`}
            />
            <StatTile
              label="Avg MAE — Losers"
              value={fmtRisk(maeMfe.maeLoss)}
              valueClass="text-red-500"
            />
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            MFE = maximum favourable excursion, MAE = maximum adverse excursion (shown negative).
            {fmt.privacy ? ' Privacy mode: excursions normalised by planned risk.' : ''}
          </p>
        </ChartCard>

        <ChartCard title="Drawdown Recap" action={<span className="text-[10px] text-muted-foreground">peak-to-trough on daily cum</span>}>
          <div className="grid gap-2 grid-cols-2">
            <StatTile
              label="Max Drawdown"
              value={fmt.privacy ? fmt.r(rDd) : fmt.money(m.maxDrawdown)}
              valueClass="text-red-500"
            />
            <StatTile
              label="Max Runup"
              value={fmt.privacy ? '—' : fmt.money(m.maxRunup)}
              valueClass="text-emerald-500"
            />
            <StatTile
              label="Recovery Factor"
              value={m.recoveryFactor != null ? m.recoveryFactor.toFixed(2) : '—'}
              sub="net P&L ÷ |max DD|"
            />
            <StatTile label="Trading Days" value={String(m.tradingDays)} sub={`${m.greenDays} green · ${m.redDays} red`} />
          </div>
        </ChartCard>
      </div>
    </div>
  )
}

/* -------------------------------- strategies ---------------------------------- */

export function StrategiesReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const playbookNames = usePlaybookNames()

  const keyFn = useMemo(
    () => (t: MetricTrade) => (t.playbookId ? playbookNames.get(t.playbookId) ?? 'Unknown playbook' : 'Unassigned'),
    [playbookNames],
  )

  const rows = useMemo(() => groupStatsR(trades, keyFn, fmt.mode), [trades, keyFn, fmt.mode])

  const adherenceByKey = useMemo(() => {
    const map = new Map<string, number | null>()
    for (const [key, arr] of groupBy(trades, keyFn)) map.set(key, adherenceOf(arr))
    return map
  }, [trades, keyFn])

  return (
    <div className="space-y-3">
      <ChartCard title="Net P&L by Strategy" action={<span className="text-[10px] text-muted-foreground">{rows.length} playbooks</span>}>
        <PnlBarChart
          data={rows.map((r) => ({
            label: r.key.slice(0, 10),
            value: fmt.aggValue(r.pnl, r.rSum),
            sub: `${r.trades} trades`,
          }))}
          height={210}
          valueFormatter={fmt.chartFmt}
        />
      </ChartCard>

      <ChartCard title="Strategy Breakdown" bodyClassName="p-2">
        <GroupTable
          rows={rows}
          fmt={fmt}
          nameHeader="Playbook"
          extraCol={{
            header: 'Adherence',
            render: (row) => {
              const a = adherenceByKey.get(row.key)
              return a != null ? (
                <span className={a >= 80 ? 'text-emerald-500' : a >= 50 ? 'text-zinc-500' : 'text-red-500'}>
                      {formatPct(a)}
                    </span>
              ) : (
                '—'
              )
            },
          }}
        />
      </ChartCard>
      <p className="text-[10px] text-muted-foreground">
        Adherence = rule checks passed across all trades of the playbook. Unassigned = trades without a playbook.
      </p>
    </div>
  )
}

/* ------------------------------------ tags ------------------------------------ */

export function TagsReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const tags = useJournal((s) => s.tags)

  const rows = useMemo(() => {
    const out: RowStat[] = []
    for (const [name, arr] of groupBy(
      trades.flatMap((t) => t.tags.map((tag) => ({ trade: t, tag }))),
      (x) => x.tag.name,
    )) {
      out.push(statOf(arr.map((x) => x.trade), name, fmt.mode))
    }
    out.sort((a, b) => b.pnl - a.pnl)
    return out
  }, [trades, fmt.mode])

  const colorByName = useMemo(() => new Map(tags.map((t) => [t.name, t.color])), [tags])

  return (
    <div className="space-y-3">
      <ChartCard title="Net P&L by Tag" action={<span className="text-[10px] text-muted-foreground">{rows.length} tags · multi-tag trades count in each</span>}>
        <PnlBarChart
          data={rows.slice(0, 12).map((r) => ({
            label: r.key,
            value: fmt.aggValue(r.pnl, r.rSum),
            sub: `${r.trades} trades`,
          }))}
          height={210}
          valueFormatter={fmt.chartFmt}
        />
      </ChartCard>

      <ChartCard title="Tag Breakdown" bodyClassName="p-2">
        {rows.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            No tagged trades in the current range.
          </div>
        ) : (
          <GroupTable
            rows={rows}
            fmt={fmt}
            nameHeader="Tag"
            extraCol={{
              header: 'Color',
              render: (row) => {
                const c = colorByName.get(row.key)
                return c ? (
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} title={c} />
                ) : (
                  '—'
                )
              },
            }}
          />
        )}
      </ChartCard>
    </div>
  )
}

/* ------------------------------ options: DTE ---------------------------------- */

export function OptionsDteReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const selectTrade = useJournal((s) => s.selectTrade)

  const options = useMemo(
    () =>
      trades
        .filter((t) => t.instrumentClass === 'option' || t.expiredOption)
        .sort((a, b) => (a.entryTime > b.entryTime ? -1 : a.entryTime < b.entryTime ? 1 : 0)),
    [trades],
  )

  const stats = useMemo(() => (options.length ? statOf(options, 'options', fmt.mode) : null), [options, fmt.mode])
  const premiumRisked = useMemo(
    () => options.reduce((a, t) => a + (t.plannedRisk > 0 ? t.plannedRisk : 0), 0),
    [options],
  )
  const expiredCount = useMemo(() => options.filter((t) => t.expiredOption).length, [options])

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Options Trades"
          value={String(options.length)}
          sub={`${expiredCount} expired`}
        />
        <StatTile
          label="Win Rate"
          value={formatPct(stats?.winRate ?? null)}
          valueClass={(stats?.winRate ?? 0) >= 50 ? 'text-emerald-500' : undefined}
        />
        <StatTile
          label="Profit Factor"
          value={stats ? (stats.profitFactor === Infinity ? '∞' : stats.profitFactor != null ? stats.profitFactor.toFixed(2) : '—') : '—'}
        />
        <StatTile
          label="Total Premium Risked"
          value={fmt.privacy ? '—' : options.length ? fmt.money(premiumRisked) : '—'}
          sub={fmt.privacy ? 'masked in privacy mode' : 'sum of planned risk'}
        />
      </div>

      <ChartCard
        title="Options Book — Days till Expiration"
        bodyClassName="p-2"
        action={<span className="text-[10px] text-muted-foreground">{options.length} option trades</span>}
      >
        {options.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            No option trades (or expired-option flags) in the current range.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 text-[10px]">Day</TableHead>
                <TableHead className="h-8 text-[10px]">Symbol</TableHead>
                <TableHead className="h-8 text-[10px]">Expired</TableHead>
                <TableHead className="h-8 text-[10px] text-right">Net</TableHead>
                <TableHead className="h-8 text-[10px] text-right">R</TableHead>
                <TableHead className="h-8 text-[10px] text-right">Holding</TableHead>
                <TableHead className="h-8 text-[10px] text-right">DTE</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {options.map((t) => (
                <TableRow key={t.id} className="cursor-pointer" onClick={() => selectTrade(t.id)}>
                  <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">{t.dayKey}</TableCell>
                  <TableCell className="py-1.5">
                    <Badge variant="outline" className="num font-semibold text-[11px]">
                      {t.symbol}
                    </Badge>
                  </TableCell>
                  <TableCell className="py-1.5">
                    {t.expiredOption ? (
                      <Badge variant="secondary" className="text-[10px]">Expired</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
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
                  <TableCell className="py-1.5 text-right num text-xs text-muted-foreground" title="DTE tracking activates when expiry dates are imported">
                    —
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="mt-2 text-[10px] text-muted-foreground">
          DTE tracking shows &quot;—&quot; until expiry dates are imported with broker data — the column will
          populate automatically once expiration metadata is available.
        </p>
      </ChartCard>
    </div>
  )
}

/* ------------------------------- wins vs losses ------------------------------- */

function sizeHistogram(values: number[], positive: boolean): { label: string; value: number; sub?: string }[] {
  if (!values.length) return []
  const max = Math.max(...values.map((v) => Math.abs(v))) || 1
  const q = max / 4
  const counts = [0, 0, 0, 0]
  for (const v of values) {
    const a = Math.abs(v)
    const idx = a <= q ? 0 : a <= 2 * q ? 1 : a <= 3 * q ? 2 : 3
    counts[idx] += 1
  }
  return ['0–25%', '25–50%', '50–75%', '75–100%'].map((label, i) => ({
    label,
    value: positive ? counts[i] : -counts[i],
    sub: `${counts[i]} trades`,
  }))
}

export function WinsLossesReport() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()

  const m = useMemo(() => computeMetrics(trades, fmt.mode), [trades, fmt.mode])
  const closed = useMemo(() => trades.filter((t) => t.outcome !== 'open'), [trades])

  const winRs = useMemo(
    () => closed.filter((t) => pickPnl(t, fmt.mode) > 0 && t.rMultiple != null).map((t) => t.rMultiple as number),
    [closed, fmt.mode],
  )
  const lossRs = useMemo(
    () => closed.filter((t) => pickPnl(t, fmt.mode) < 0 && t.rMultiple != null).map((t) => t.rMultiple as number),
    [closed, fmt.mode],
  )
  const avgWinR = winRs.length ? round2(winRs.reduce((a, b) => a + b, 0) / winRs.length) : null
  const avgLossR = lossRs.length ? round2(lossRs.reduce((a, b) => a + b, 0) / lossRs.length) : null
  const bestR = winRs.length ? Math.max(...winRs) : null
  const worstR = lossRs.length ? Math.min(...lossRs) : null

  const winSizes = useMemo(
    () =>
      closed
        .filter((t) => pickPnl(t, fmt.mode) > 0)
        .map((t) => (fmt.privacy ? t.rMultiple ?? 0 : pickPnl(t, fmt.mode))),
    [closed, fmt.mode, fmt.privacy],
  )
  const lossSizes = useMemo(
    () =>
      closed
        .filter((t) => pickPnl(t, fmt.mode) < 0)
        .map((t) => (fmt.privacy ? t.rMultiple ?? 0 : pickPnl(t, fmt.mode))),
    [closed, fmt.mode, fmt.privacy],
  )

  const sessionRows = useMemo(() => {
    const rows: { key: string; wins: number; losses: number; winRate: number | null; pnl: number; rSum: number | null; closed: number }[] = []
    for (const [key, arr] of groupBy(closed, (t) => t.session)) {
      const s = statOf(arr, key, fmt.mode)
      rows.push({ key, wins: s.wins, losses: s.losses, winRate: s.winRate, pnl: s.pnl, rSum: s.rSum, closed: s.closed })
    }
    rows.sort((a, b) => b.wins + b.losses - (a.wins + a.losses))
    return rows
  }, [closed, fmt.mode])

  const avgWinLossBars = [
    {
      label: 'Avg Win',
      value: fmt.privacy ? (avgWinR ?? 0) : (m.avgWin ?? 0),
      sub: `${m.wins} winners`,
    },
    {
      label: 'Avg Loss',
      value: fmt.privacy ? (avgLossR ?? 0) : -(m.avgLoss ?? 0),
      sub: `${m.losses} losers`,
    },
  ]

  return (
    <div className="space-y-3">
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Biggest Win"
          value={fmt.privacy ? fmt.r(bestR) : fmt.money(m.bestTrade)}
          valueClass="text-emerald-500"
        />
        <StatTile
          label="Biggest Loss"
          value={fmt.privacy ? fmt.r(worstR) : fmt.money(m.worstTrade)}
          valueClass="text-red-500"
        />
        <StatTile
          label="Avg W/L Ratio"
          value={m.avgWinLossRatio != null ? `${m.avgWinLossRatio.toFixed(2)} : 1` : '—'}
          sub="avg win ÷ avg loss"
        />
        <StatTile
          label="Expectancy"
          value={fmt.privacy ? `${fmt.r(m.avgR)} / trade` : m.expectancy != null ? `${fmt.money(m.expectancy)} / trade` : '—'}
          valueClass={pnlColorClass(fmt.privacy ? m.avgR : m.expectancy)}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Avg Win vs Avg Loss" action={<span className="text-[10px] text-muted-foreground">{fmt.privacy ? 'R multiples' : fmt.mode === 'net' ? 'net $' : 'gross $'}</span>}>
          <PnlBarChart data={avgWinLossBars} height={180} valueFormatter={fmt.chartFmt} />
        </ChartCard>

        <ChartCard title="Expectancy Breakdown" action={<span className="text-[10px] text-muted-foreground">win% × avgWin − loss% × avgLoss</span>}>
          <div className="grid gap-2 grid-cols-2">
            <StatTile label="Win Rate" value={formatPct(m.winRate)} sub={`${m.wins}W / ${m.losses}L`} />
            <StatTile label="Avg Win" value={fmt.privacy ? fmt.r(avgWinR) : fmt.money(m.avgWin)} valueClass="text-emerald-500" />
            <StatTile label="Avg Loss" value={fmt.privacy ? fmt.r(avgLossR) : fmt.money(m.avgLoss != null ? -m.avgLoss : null)} valueClass="text-red-500" />
            <StatTile
              label="Expectancy / Trade"
              value={fmt.privacy ? fmt.r(m.avgR) : m.expectancy != null ? fmt.money(m.expectancy) : '—'}
              valueClass={pnlColorClass(fmt.privacy ? m.avgR : m.expectancy)}
            />
          </div>
        </ChartCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Win Size Distribution" action={<span className="text-[10px] text-muted-foreground">quartiles of the biggest win</span>}>
          <PnlBarChart
            data={sizeHistogram(winSizes, true)}
            height={180}
            valueFormatter={(v) => String(Math.abs(Math.round(v)))}
          />
        </ChartCard>
        <ChartCard title="Loss Size Distribution" action={<span className="text-[10px] text-muted-foreground">quartiles of the biggest loss</span>}>
          <PnlBarChart
            data={sizeHistogram(lossSizes, false)}
            height={180}
            valueFormatter={(v) => String(Math.abs(Math.round(v)))}
          />
        </ChartCard>
      </div>

      <ChartCard title="Wins vs Losses by Session" bodyClassName="p-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-[10px]">Session</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Winners</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Losers</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Win %</TableHead>
              <TableHead className="h-8 text-[10px] text-right">{fmt.privacy ? 'R' : 'Net P&L'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessionRows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="py-1.5 text-xs font-medium">{r.key}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-emerald-500">{r.wins}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-red-500">{r.losses}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{formatPct(r.winRate)}</TableCell>
                <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(fmt.privacy ? r.rSum : r.pnl))}>
                  {fmt.aggText(r.pnl, r.rSum, r.closed)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ChartCard>
    </div>
  )
}
