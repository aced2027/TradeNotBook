'use client'

/**
 * Meridian Desk — Reports · Overview tab.
 * Condensed executive summary: KPI stat cards, equity curve, monthly P&L bars
 * and a recent-performance strip. All privacy-mode aware.
 */

import { useMemo } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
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
import { ChartCard, EquityCurveChart, PnlBarChart } from '@/components/meridian/charts/svg-charts'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { computeMetrics, equityCurve, pickPnl } from '@/lib/meridian/calc'
import {
  formatPct,
  formatPf,
  formatSigned,
  formatTradePnl,
  pnlColorClass,
} from '@/lib/meridian/format'
import { dayKeyLabel } from '@/lib/meridian/time'
import { type MetricTrade } from '@/lib/meridian/types'
import {
  bucketize,
  dailyAggregates,
  maxDdOfSeries,
  rCurve,
  StatTile,
  useUnitFormat,
} from './shared'

export function OverviewTab() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const tz = useJournal((s) => s.settings.timezone)
  const selectTrade = useJournal((s) => s.selectTrade)

  const m = useMemo(() => computeMetrics(trades, fmt.mode), [trades, fmt.mode])
  const days = useMemo(() => dailyAggregates(trades, fmt.mode), [trades, fmt.mode])
  const rDd = useMemo(() => maxDdOfSeries(days.map((d) => d.r)), [days])

  const eqPoints = useMemo(() => {
    if (fmt.privacy) return rCurve(trades).map((p) => ({ label: p.label, value: p.cum }))
    return equityCurve(trades, fmt.mode).map((p) => ({ label: p.label, value: p.cum }))
  }, [trades, fmt.mode, fmt.privacy])

  const monthBars = useMemo(() => {
    const buckets = bucketize(trades, 'month', fmt.mode, tz)
    return buckets.map((b) => ({
      label: b.label,
      value: fmt.aggValue(b.pnl, b.rSum),
      sub: `${b.trades.length} trades`,
    }))
  }, [trades, fmt.mode, fmt, tz])

  const recent = useMemo(
    () =>
      [...trades]
        .sort((a, b) => (a.entryTime > b.entryTime ? -1 : a.entryTime < b.entryTime ? 1 : 0))
        .slice(0, 10),
    [trades],
  )

  const headline = fmt.mode === 'net' ? m.netPnl : m.grossPnl

  return (
    <div className="space-y-3">
      {/* KPI cards */}
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile
          big
          label={fmt.mode === 'net' ? 'Net P&L' : 'Gross P&L'}
          value={fmt.aggText(headline, m.totalR, m.closedTrades)}
          valueClass={pnlColorClass(fmt.privacy ? m.totalR : headline)}
          sub={`${m.closedTrades} closed · ${m.tradingDays} days`}
        />
        <StatTile big label="Win Rate" value={formatPct(m.winRate)} sub={`${m.wins}W / ${m.losses}L`} />
        <StatTile
          big
          label="Profit Factor"
          value={formatPf(m.profitFactor)}
          valueClass={m.profitFactor != null && m.profitFactor < 1 ? 'text-red-500' : undefined}
          sub="gross profit ÷ loss"
        />
        <StatTile big label="Avg R" value={fmt.r(m.avgR)} valueClass={pnlColorClass(m.avgR)} sub={`Total ${fmt.r(m.totalR)}`} />
        <StatTile
          big
          label="Max Drawdown"
          value={fmt.privacy ? fmt.r(rDd) : fmt.money(m.maxDrawdown)}
          valueClass="text-red-500"
          title={fmt.privacy ? 'Drawdown in R' : 'Peak-to-trough drawdown'}
        />
        <StatTile
          big
          label="Expectancy"
          value={fmt.privacy ? `${fmt.r(m.avgR)} / trade` : m.expectancy != null ? `${fmt.money(m.expectancy)} / trade` : '—'}
          valueClass={pnlColorClass(fmt.privacy ? m.avgR : m.expectancy)}
          title="Expected P&L per closed trade"
        />
      </div>

      {/* equity curve */}
      <ChartCard
        title="Equity Curve"
        action={
          <span className="text-[10px] text-muted-foreground">
            {fmt.privacy ? 'cumulative R per trade' : `${fmt.mode} $ per trade`}
          </span>
        }
      >
        <EquityCurveChart points={eqPoints} showDrawdown height={230} yFormatter={fmt.chartFmt} />
      </ChartCard>

      {/* monthly bars + recent strip */}
      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard
          title="Monthly P&L"
          action={<span className="text-[10px] text-muted-foreground">{monthBars.length} months</span>}
        >
          <PnlBarChart data={monthBars} height={210} valueFormatter={fmt.chartFmt} />
        </ChartCard>

        <ChartCard
          title="Recent Performance"
          bodyClassName="p-2"
          action={<span className="text-[10px] text-muted-foreground">last 10 trades</span>}
        >
          {recent.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">No trades in the current range.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 text-[10px]">Day</TableHead>
                  <TableHead className="h-8 text-[10px]">Symbol</TableHead>
                  <TableHead className="h-8 text-[10px] hidden sm:table-cell">Session</TableHead>
                  <TableHead className="h-8 text-[10px] text-right">P&L</TableHead>
                  <TableHead className="h-8 text-[10px] text-right">R</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((t: MetricTrade) => (
                  <TableRow key={t.id} className="cursor-pointer" onClick={() => selectTrade(t.id)}>
                    <TableCell className="py-1.5 text-[11px] text-muted-foreground whitespace-nowrap">
                      {dayKeyLabel(t.dayKey, tz)}
                    </TableCell>
                    <TableCell className="py-1.5">
                      <Badge variant="outline" className="num font-semibold text-[11px]">
                        {t.symbol}
                      </Badge>
                      <span className="ml-1.5 text-[10px] text-muted-foreground">
                        {t.side === 'LONG' ? (
                          <ArrowUpRight className="h-3 w-3 inline text-emerald-500" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3 inline text-red-500" />
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="py-1.5 text-[11px] text-muted-foreground hidden sm:table-cell">
                      {t.session}
                    </TableCell>
                    <TableCell className={cn('py-1.5 text-right num text-xs font-semibold', pnlColorClass(pickPnl(t, fmt.mode)))}>
                      {formatTradePnl(t, fmt.unit, fmt.mode)}
                    </TableCell>
                    <TableCell className={cn('py-1.5 text-right num text-xs', pnlColorClass(t.rMultiple))}>
                      {formatSigned(t.rMultiple, 2, 'R')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </ChartCard>
      </div>
    </div>
  )
}
