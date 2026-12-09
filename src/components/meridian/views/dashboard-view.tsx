'use client'

/**
 * Meridian Desk — Dashboard view.
 * Institutional performance overview: range summary chips, KPI gauges,
 * composite score, daily cumulative / per-day P&L, account balance curve,
 * recent trades & open positions, monthly calendar, drawdown, timing
 * analytics and the discipline progress tracker.
 *
 * Mentor Privacy Mode: when the workspace display unit is "%" or "R", every
 * dollar figure is masked — R-multiple (or % return) series are swapped in
 * for all curves, axes, chips and tooltips.
 */
import { useMemo, type ReactNode } from 'react'
import { ChartLine, FileUp, NotebookPen, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  ChartCard,
  EquityCurveChart,
  GaugeArc,
  PnlBarChart,
  ScatterChart,
} from '@/components/meridian/charts/svg-charts'
import { MonthlyCalendar, buildCalendarData } from '@/components/meridian/charts/monthly-calendar'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import {
  balanceCurve,
  computeMetrics,
  dailyPnlSeries,
  equityCurve,
  pickPnl,
} from '@/lib/meridian/calc'
import {
  formatMoney,
  formatPct,
  formatPf,
  formatSigned,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import { dayKeyLabel, lastNDayKeys } from '@/lib/meridian/time'
import { CompositeScoreCard } from './dashboard/composite-score-card'
import { RecentTradesCard, OpenPositionsCard } from './dashboard/activity-cards'
import { ProgressTrackerCard } from './dashboard/progress-tracker-card'
import { MarketHoursCard } from './dashboard/market-hours-card'
import { PrivacyCalendar } from './dashboard/privacy-calendar'
import { avgReturnPct, dailyRSeries, rCurve } from './dashboard/helpers'

interface DailyUnified {
  dayKey: string
  value: number
  cum: number
  trades: number
}

/* --------------------------------- pieces ---------------------------------- */

function KpiCard({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('rounded-lg border border-border bg-card p-3 sm:p-4 flex flex-col gap-1.5 min-h-[118px]', className)}>
      <div className="flex items-start justify-between gap-2 min-h-6">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground leading-tight min-w-0">
          {title}
        </span>
        {action}
      </div>
      <div className="flex-1 flex flex-col justify-center gap-1 min-w-0">{children}</div>
    </div>
  )
}

function Chip({
  label,
  value,
  valueClass,
  title,
}: {
  label: string
  value: string
  valueClass?: string
  title?: string
}) {
  return (
    <div title={title} className="rounded-lg border border-border bg-card px-2.5 py-1 flex items-baseline gap-1.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={cn('num text-xs font-semibold', valueClass)}>{value}</span>
    </div>
  )
}

/* ---------------------------------- view ----------------------------------- */

export function DashboardView() {
  const trades = useFilteredTrades()
  const mode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const tz = useJournal((s) => s.settings.timezone)
  const todayKey = useJournal((s) => s.todayKey)
  const accounts = useJournal((s) => s.accounts)
  const accountIds = useJournal((s) => s.accountIds)
  const settings = useJournal((s) => s.settings)
  const setView = useJournal((s) => s.setView)
  const setDatePreset = useJournal((s) => s.setDatePreset)
  const selectTrade = useJournal((s) => s.selectTrade)
  const openReport = useJournal((s) => s.openReport)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const openImport = useJournal((s) => s.openImport)

  const privacy = isPrivacyMode(unit)

  /* ------------------------------ derived data ----------------------------- */

  const m = useMemo(() => computeMetrics(trades, mode), [trades, mode])
  const daily = useMemo(() => dailyPnlSeries(trades, mode), [trades, mode])
  const dailyR = useMemo(() => dailyRSeries(trades), [trades])
  const rc = useMemo(() => rCurve(trades), [trades])
  const eq = useMemo(() => equityCurve(trades, mode), [trades, mode])

  const rMaxDd = rc.length ? Math.min(...rc.map((p) => p.drawdown)) : null
  const avgRet = useMemo(() => (unit === '%' ? avgReturnPct(trades) : null), [trades, unit])

  const headlinePnl = mode === 'net' ? m.netPnl : m.grossPnl
  const pnlCard = privacy
    ? unit === 'R'
      ? { label: 'Total R Multiple', text: formatSigned(m.totalR, 2, 'R'), sign: m.totalR }
      : { label: 'Avg Return / Trade', text: formatSigned(avgRet, 2, '%'), sign: avgRet ?? 0 }
    : {
        label: mode === 'net' ? 'Net P&L' : 'Gross P&L',
        text: formatMoney(headlinePnl, { sign: true }),
        sign: headlinePnl,
      }

  /** One daily series in the active display basis: $ (net/gross) or R. */
  const dailyUnified = useMemo<DailyUnified[]>(
    () =>
      privacy
        ? dailyR.map((d) => ({ dayKey: d.dayKey, value: d.r, cum: d.cum, trades: d.trades }))
        : daily.map((d) => ({ dayKey: d.dayKey, value: d.pnl, cum: d.cum, trades: d.trades })),
    [privacy, dailyR, daily],
  )

  const cumPoints = useMemo(
    () => dailyUnified.map((d) => ({ label: dayKeyLabel(d.dayKey, tz), value: d.cum })),
    [dailyUnified, tz],
  )

  const dailyBars = useMemo(
    () =>
      dailyUnified.map((d) => ({
        label: d.dayKey.slice(5),
        value: d.value,
        sub: `${d.trades} trades`,
      })),
    [dailyUnified],
  )

  const startBalance = useMemo(() => {
    const sel = accountIds.length ? accounts.filter((a) => accountIds.includes(a.id)) : accounts
    return sel.reduce((a, x) => a + x.startingBalance, 0)
  }, [accounts, accountIds])

  const balance = useMemo(() => balanceCurve(trades, startBalance), [trades, startBalance])

  const balancePoints = useMemo(() => {
    if (privacy) {
      if (startBalance <= 0) return []
      return balance.map((b) => ({
        label: dayKeyLabel(b.dayKey, tz),
        value: (b.balance / startBalance - 1) * 100,
      }))
    }
    return balance.map((b) => ({ label: dayKeyLabel(b.dayKey, tz), value: b.balance }))
  }, [balance, privacy, startBalance, tz])

  const calendarData = useMemo(
    () => buildCalendarData(trades.map((t) => ({ dayKey: t.dayKey, netPnl: t.netPnl, outcome: t.outcome }))),
    [trades],
  )

  const calendarRData = useMemo(() => {
    const out: Record<string, { trades: number; r: number }> = {}
    for (const d of dailyR) out[d.dayKey] = { trades: d.trades, r: d.r }
    return out
  }, [dailyR])

  const ddBars = useMemo(
    () =>
      privacy
        ? rc.map((p) => ({ label: p.label, value: p.drawdown, sub: `cum ${formatSigned(p.cum, 1, 'R')}` }))
        : eq.map((p) => ({
            label: p.label,
            value: p.drawdown,
            sub: `cum ${formatMoney(p.cum, { sign: true, decimals: 0 })}`,
          })),
    [privacy, rc, eq],
  )

  const durationPoints = useMemo(() => {
    const pts: { x: number; y: number; label: string }[] = []
    for (const t of trades) {
      if (t.outcome === 'open' || t.holdMinutes == null) continue
      const y = privacy ? t.rMultiple : pickPnl(t, mode)
      if (y == null) continue
      pts.push({ x: t.holdMinutes, y, label: `${t.symbol} ${t.side} · ${t.holdMinutes}m hold` })
    }
    return pts
  }, [trades, privacy, mode])

  const hourPoints = useMemo(() => {
    const pts: { x: number; y: number; label: string }[] = []
    for (const t of trades) {
      if (t.outcome === 'open') continue
      const y = privacy ? t.rMultiple : pickPnl(t, mode)
      if (y == null) continue
      pts.push({
        x: t.hourOfDay,
        y,
        label: `${t.symbol} ${t.side} · ${String(t.hourOfDay).padStart(2, '0')}:00 ${tz}`,
      })
    }
    return pts
  }, [trades, privacy, mode, tz])

  const recentKeys = useMemo(() => new Set(lastNDayKeys(7, tz)), [tz])

  const handleDayClick = (key: string) => {
    if (recentKeys.has(key)) {
      setView('day')
    } else {
      setDatePreset('custom', key, key)
      setView('trade')
    }
  }

  const moneyFmt = (v: number) => formatMoney(v, { sign: true })
  const moneyFmt0 = (v: number) => formatMoney(v, { sign: true, decimals: 0 })
  const rFmt = (v: number) => formatSigned(v, 1, 'R')

  /* ------------------------------- empty state ------------------------------ */

  if (trades.length === 0) {
    return (
      <div className="flex-1 p-3 sm:p-4 lg:p-6 overflow-y-auto meridian-scroll">
        <div className="h-full min-h-[60vh] rounded-lg border border-dashed border-border meridian-grid-bg flex flex-col items-center justify-center gap-4 text-center p-8">
          <div className="rounded-full border border-border bg-card p-4">
            <ChartLine className="h-7 w-7 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold">No trades in the current range</h2>
            <p className="text-sm text-muted-foreground max-w-sm">
              Log a manual fill or import your broker history to start tracking performance, discipline
              and R multiples.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => openLogTrade()}>
              <Plus className="h-4 w-4" />
              Log Trade
            </Button>
            <Button variant="outline" onClick={() => openImport()}>
              <FileUp className="h-4 w-4" />
              Import
            </Button>
          </div>
        </div>
      </div>
    )
  }

  /* ---------------------------------- view ---------------------------------- */

  return (
    <div className="flex-1 p-3 sm:p-4 lg:p-6 space-y-4 overflow-y-auto meridian-scroll">
      {/* top region — summary + KPIs left, market hours rail right (xl+) */}
      <div className="flex flex-col xl:flex-row gap-3 md:gap-4">
        <div className="flex-1 min-w-0 space-y-3 md:space-y-4">
          {/* range summary strip */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Range summary
            </span>
            <Chip
              label="Trades"
              value={String(m.totalTrades)}
              title={`${m.closedTrades} closed · ${m.open} open`}
            />
            <Chip label="Trading days" value={String(m.tradingDays)} />
            <Chip
              label="Max DD"
              value={privacy ? (rMaxDd != null ? formatSigned(rMaxDd, 1, 'R') : '—') : formatMoney(m.maxDrawdown)}
              valueClass={pnlColorClass(privacy ? rMaxDd : m.maxDrawdown)}
            />
            <Chip label="Avg R" value={formatSigned(m.avgR, 2, 'R')} valueClass={pnlColorClass(m.avgR)} />
            <Chip label="Total R" value={formatSigned(m.totalR, 2, 'R')} valueClass={pnlColorClass(m.totalR)} />
          </div>

          {/* KPI strip */}
          <div className="grid gap-3 md:gap-4 grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            <KpiCard
              title={pnlCard.label}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px] gap-1"
                  onClick={() => setView('notebook')}
                >
                  <NotebookPen className="h-3 w-3" />
                  Journal
                </Button>
              }
            >
              <div
                className={cn(
                  'num font-bold tracking-tight',
                  pnlCard.text.length > 13
                    ? 'text-lg'
                    : pnlCard.text.length > 10
                      ? 'text-xl'
                      : 'text-2xl xl:text-3xl',
                  'whitespace-nowrap',
                  pnlColorClass(pnlCard.sign),
                )}
                title={pnlCard.text}
              >
                {pnlCard.text}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {m.closedTrades} closed trades{m.open > 0 ? ` · ${m.open} open` : ''}
              </div>
            </KpiCard>

            <KpiCard title="Trade Win Rate">
              <GaugeArc
                value={m.winRate}
                min={0}
                max={100}
                label="of closed trades"
                valueText={formatPct(m.winRate)}
                size={140}
              />
            </KpiCard>

            <KpiCard title="Profit Factor">
              <GaugeArc
                value={m.profitFactor == null ? null : Math.min(m.profitFactor, 3)}
                min={0}
                max={3}
                dangerBelow={1}
                label="gross profit ÷ gross loss"
                valueText={formatPf(m.profitFactor)}
                size={140}
              />
            </KpiCard>

            <KpiCard title="Day Win Rate">
              <GaugeArc
                value={m.dayWinRate}
                min={0}
                max={100}
                label="green trading days"
                valueText={formatPct(m.dayWinRate)}
                size={140}
              />
            </KpiCard>

            <KpiCard title="Avg Win/Loss · Expectancy" className="col-span-2 lg:col-span-1">
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground shrink-0">Avg Win / Avg Loss</span>
                  <span
                    className={cn(
                      'num text-sm font-bold',
                      m.avgWinLossRatio == null
                        ? 'text-zinc-500'
                        : m.avgWinLossRatio >= 1
                          ? 'text-emerald-500'
                          : 'text-red-500',
                    )}
                  >
                    {m.avgWinLossRatio != null ? `${m.avgWinLossRatio.toFixed(2)} : 1` : '—'}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground shrink-0">Expectancy</span>
                  <span
                    className={cn('num text-sm font-bold text-right', pnlColorClass(privacy ? m.avgR : m.expectancy))}
                    title={privacy ? 'Average R per closed trade' : 'Expected P&L per closed trade'}
                  >
                    {privacy
                      ? formatSigned(m.avgR, 2, 'R')
                      : m.expectancy != null
                        ? formatMoney(m.expectancy, { sign: true })
                        : '—'}
                  </span>
                </div>
              </div>
            </KpiCard>
          </div>

        </div>

        {/* market hours — live exchange clocks & countdowns */}
        <MarketHoursCard className="order-first xl:order-none xl:w-[280px] shrink-0" />
      </div>

      {/* composite score + daily cumulative P&L */}
      <div className="grid gap-3 md:gap-4 lg:grid-cols-3">
        <CompositeScoreCard trades={trades} mode={mode} privacy={privacy} privacyDd={rMaxDd} />
        <ChartCard
          title="Daily Net Cumulative P&L"
          className="lg:col-span-2"
          action={
            <span className="text-[10px] text-muted-foreground">
              {privacy ? 'R multiples' : mode === 'net' ? 'net' : 'gross'} · {m.tradingDays} days
            </span>
          }
        >
          <EquityCurveChart
            points={cumPoints}
            showDrawdown
            height={260}
            yFormatter={privacy ? rFmt : moneyFmt}
          />
        </ChartCard>
      </div>

      {/* daily bars + account balance */}
      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <ChartCard
          title="Net Daily P&L"
          action={<span className="text-[10px] text-muted-foreground">{privacy ? 'R per day' : 'per day'}</span>}
        >
          <PnlBarChart
            data={dailyBars}
            maxBars={30}
            height={210}
            valueFormatter={privacy ? rFmt : moneyFmt0}
          />
        </ChartCard>

        <ChartCard
          title="Account Balance"
          action={
            privacy ? (
              <span className="text-[10px] text-muted-foreground">starting balance masked</span>
            ) : startBalance > 0 ? (
              <span className="num text-[10px] text-muted-foreground">start {formatMoney(startBalance)}</span>
            ) : undefined
          }
        >
          <EquityCurveChart
            points={balancePoints}
            baselineZero={false}
            showDrawdown={false}
            height={210}
            yFormatter={privacy ? (v: number) => formatSigned(v, 1, '%') : (v: number) => formatMoney(v)}
          />
          {privacy && (
            <p className="mt-1 text-[10px] text-muted-foreground">
              Privacy mode — indexed as % return from the period start.
            </p>
          )}
        </ChartCard>
      </div>

      {/* recent trades + open positions */}
      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <RecentTradesCard trades={trades} unit={unit} mode={mode} onSelect={selectTrade} />
        <OpenPositionsCard
          trades={trades}
          privacy={privacy}
          onReview={openReport}
          onLogTrade={() => openLogTrade()}
        />
      </div>

      {/* monthly calendar + drawdown */}
      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <ChartCard
          title="Monthly Trading Calendar"
          action={<span className="text-[10px] text-muted-foreground">{privacy ? 'daily R' : 'daily net P&L'}</span>}
        >
          {privacy ? (
            <PrivacyCalendar data={calendarRData} onDayClick={handleDayClick} />
          ) : (
            <MonthlyCalendar data={calendarData} onDayClick={handleDayClick} />
          )}
        </ChartCard>

        <ChartCard
          title="Drawdown (peak-to-trough)"
          action={
            <span className="text-[10px] text-muted-foreground">
              {privacy ? 'R' : mode === 'net' ? 'net $' : 'gross $'} · per trade
            </span>
          }
        >
          <PnlBarChart
            data={ddBars}
            maxBars={60}
            height={230}
            valueFormatter={privacy ? rFmt : (v: number) => formatMoney(v, { decimals: 0 })}
          />
        </ChartCard>
      </div>

      {/* timing analytics */}
      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <ChartCard
          title="Trade Duration Performance"
          action={<span className="text-[10px] text-muted-foreground">{durationPoints.length} closed trades</span>}
        >
          <ScatterChart
            points={durationPoints}
            xLabel="Hold time (min)"
            yLabel={privacy ? 'R' : 'P&L'}
            height={230}
            yFormatter={privacy ? rFmt : moneyFmt}
          />
        </ChartCard>

        <ChartCard
          title="Trade Time Performance"
          action={<span className="text-[10px] text-muted-foreground">{hourPoints.length} closed trades</span>}
        >
          <ScatterChart
            points={hourPoints}
            xLabel={`Hour of day (${tz})`}
            yLabel={privacy ? 'R' : 'P&L'}
            height={230}
            yFormatter={privacy ? rFmt : moneyFmt}
          />
        </ChartCard>
      </div>

      {/* progress tracker */}
      <ProgressTrackerCard
        trades={trades}
        mode={mode}
        privacy={privacy}
        metrics={m}
        settings={settings}
        todayKey={todayKey}
        tz={tz}
      />
    </div>
  )
}
