'use client'

/**
 * Meridian Desk — Day View.
 * Rolling 7-day session journal. Everything is derived from the store's
 * `todayKey` + `settings.timezone` so the global midnight rollover shifts
 * the window automatically (oldest day drops out, new day appears active).
 *
 * Day View is independent of the global date-range preset and filter drawer —
 * only the account selection applies.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  FilePen,
  FileText,
  Layers,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import { computeDayStats, fmtCompact, pickPnl, round2 } from '@/lib/meridian/calc'
import {
  DAY_NAMES_SHORT,
  MONTH_NAMES,
  dayKeyLabel,
  dayKeyWeekday,
  formatTimeInTz,
  lastNDayKeys,
  monthGrid,
  monthKeyOf,
  parseDayKey,
  zonedParts,
} from '@/lib/meridian/time'
import {
  formatMoney,
  formatNum,
  formatPct,
  formatPf,
  formatPrice,
  formatSigned,
  formatTradePnl,
  formatVolume,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import type { DisplayUnit, MetricTrade, PnlMode } from '@/lib/meridian/types'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MiniAreaChart, PnlBarChart, Sparkline } from '@/components/meridian/charts/svg-charts'
import { DayNoteModal } from '@/components/meridian/modals/day-note-modal'
import { toast } from '@/hooks/use-toast'

/* --------------------------------- helpers --------------------------------- */

/** NY session label from a decimal hour (e.g. 9.75 = 09:45). */
function nySessionOf(decimalHour: number): string {
  if (decimalHour < 4) return 'Overnight'
  if (decimalHour < 9.5) return 'Pre-Market'
  if (decimalHour < 10.5) return 'Open Drive'
  if (decimalHour < 12) return 'Morning'
  if (decimalHour < 14) return 'Midday'
  if (decimalHour < 15.5) return 'Afternoon'
  if (decimalHour < 16.25) return 'Close'
  return 'Overnight'
}

/** Shift a YYYY-MM month key by `delta` months. */
function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  return `${ny}-${String(nm).padStart(2, '0')}`
}

/** Most frequent non-empty emotion for a field across the day's trades. */
function modeEmotion(trades: MetricTrade[], field: 'emotionPre' | 'emotionDuring' | 'emotionPost'): string | null {
  const counts = new Map<string, number>()
  for (const t of trades) {
    const v = t[field]
    if (!v) continue
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  let best: string | null = null
  let bestCount = 0
  for (const [k, c] of counts) {
    if (c > bestCount) {
      best = k
      bestCount = c
    }
  }
  return best
}

/** Format an aggregate P&L in the active unit (privacy mode → R sum). */
function fmtAggPnl(pnl: number, r: number, privacy: boolean): string {
  if (privacy) return formatSigned(round2(r), 2, 'R')
  return formatMoney(pnl, { sign: true })
}

/** Compact signed number for tiny calendar cells ("+4.6k" / "-205"). */
function compactSigned(v: number): string {
  return `${v > 0 ? '+' : ''}${fmtCompact(v)}`
}

const TRADE_GRID =
  'grid-cols-[3.5rem_minmax(6rem,1fr)_3rem_minmax(9rem,1.25fr)_6.75rem_4rem_3.25rem_2.5rem]'

/* --------------------------------- day card -------------------------------- */

interface DayCardProps {
  dayKey: string
  trades: MetricTrade[]
  tz: string
  pnlMode: PnlMode
  unit: DisplayUnit
  isToday: boolean
  hasDailyNote: boolean
  compact?: boolean
  onOpenNote: (dayKey: string) => void
  onSelectTrade: (id: string) => void
  onOpenReport: (id: string) => void
  onOpenLogTrade: (defaults: { dayKey: string }) => void
}

function DayCard({
  dayKey,
  trades,
  tz,
  pnlMode,
  unit,
  isToday,
  hasDailyNote,
  compact = false,
  onOpenNote,
  onSelectTrade,
  onOpenReport,
  onOpenLogTrade,
}: DayCardProps) {
  const privacy = isPrivacyMode(unit)

  const stats = useMemo(() => computeDayStats(dayKey, trades), [dayKey, trades])
  const sorted = useMemo(
    () =>
      [...trades].sort((a, b) =>
        a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0,
      ),
    [trades],
  )
  const closed = useMemo(
    () =>
      stats.trades
        .filter((t) => t.outcome !== 'open')
        .sort((a, b) => {
          const ka = a.exitTime ?? a.entryTime
          const kb = b.exitTime ?? b.entryTime
          return ka < kb ? -1 : ka > kb ? 1 : 0
        }),
    [stats],
  )
  const openCount = stats.trades.length - closed.length

  const modePnlSum = useMemo(
    () => round2(stats.trades.reduce((a, t) => a + pickPnl(t, pnlMode), 0)),
    [stats, pnlMode],
  )
  const rSum = useMemo(
    () => round2(stats.trades.reduce((a, t) => a + (t.rMultiple ?? 0), 0)),
    [stats],
  )
  const headerPnl = fmtAggPnl(modePnlSum, rSum, privacy)

  /** Most significant closed trade by |P&L| in the active mode. */
  const mostSignificant = useMemo(
    () =>
      closed.reduce<MetricTrade | null>(
        (best, t) =>
          best == null || Math.abs(pickPnl(t, pnlMode)) > Math.abs(pickPnl(best, pnlMode)) ? t : best,
        null,
      ),
    [closed, pnlMode],
  )

  /** Intraday cumulative P&L series (open trades excluded), seeded at 0 so a
   *  single closed trade still renders a 2-point ramp. */
  const cumValues = useMemo(() => {
    const vals = closed.map((t) => (privacy ? t.rMultiple ?? 0 : pickPnl(t, pnlMode)))
    return [0, ...vals]
  }, [closed, privacy, pnlMode])

  /** AI-review telemetry: adherence, avg rating, mode emotions. */
  const telemetry = useMemo(() => {
    const checks = stats.trades.flatMap((t) => t.ruleChecks)
    const adherence = checks.length
      ? Math.round((checks.filter((c) => c.passed).length / checks.length) * 100)
      : null
    const avgRating = stats.trades.length
      ? stats.trades.reduce((a, t) => a + t.rating, 0) / stats.trades.length
      : null
    return {
      adherence,
      avgRating,
      pre: modeEmotion(stats.trades, 'emotionPre'),
      during: modeEmotion(stats.trades, 'emotionDuring'),
      post: modeEmotion(stats.trades, 'emotionPost'),
    }
  }, [stats])

  const closedCount = closed.length
  const winRate = closedCount > 0 ? (stats.wins / closedCount) * 100 : null
  const isEmpty = stats.trades.length === 0

  const metricCells: { label: string; value: string; num?: boolean; color?: string; title?: string }[] = [
    { label: 'Total Trades', value: String(stats.trades.length), num: true },
    {
      label: 'Gross P&L',
      value: privacy ? '—' : formatMoney(stats.grossPnl, { sign: true }),
      num: true,
      color: privacy ? undefined : pnlColorClass(stats.grossPnl),
    },
    { label: 'Winners / Losers', value: `${stats.wins}W / ${stats.losses}L`, num: true },
    { label: 'Commissions', value: privacy ? '—' : formatMoney(stats.commissions), num: true },
    { label: 'Win Rate', value: winRate != null ? formatPct(winRate) : '—', num: true },
    { label: 'Volume', value: stats.volume > 0 ? formatVolume(stats.volume) : '—', num: true },
    { label: 'Profit Factor', value: formatPf(stats.profitFactor), num: true },
    { label: 'Best Setup', value: stats.bestSetup ?? '—', title: stats.bestSetup ?? undefined },
  ]

  const handleReplay = () => {
    if (!mostSignificant) {
      toast({
        title: 'Nothing to replay',
        description: `No closed trades on ${dayKeyLabel(dayKey, tz, true)}.`,
      })
      return
    }
    onSelectTrade(mostSignificant.id)
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      {/* header */}
      <header
        className={cn(
          'flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border',
          compact ? 'px-3 py-2.5' : 'px-4 py-3',
        )}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn('font-display font-semibold', compact ? 'text-sm' : 'text-base')}>
              {dayKeyLabel(dayKey, tz, true)}
            </h3>
            {isToday && (
              <Badge className="border-transparent bg-emerald-500 text-[9px] font-bold tracking-wider text-zinc-950">
                TODAY
              </Badge>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <span className="num font-medium">
              {stats.trades.length} {stats.trades.length === 1 ? 'trade' : 'trades'}
            </span>
            <span aria-hidden>·</span>
            <span className="num">
              {stats.wins}W / {stats.losses}L
            </span>
            {openCount > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="num">{openCount} open</span>
              </>
            )}
          </div>
        </div>

        <div
          className={cn(
            'num font-semibold',
            compact ? 'text-xl' : 'text-2xl',
            pnlColorClass(privacy ? rSum : modePnlSum),
          )}
        >
          {headerPnl}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={handleReplay}
            title="Open the day's most significant closed trade"
          >
            <Play className="h-3.5 w-3.5" /> Replay
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={() => onOpenNote(dayKey)}
          >
            <FilePen className="h-3.5 w-3.5" /> {hasDailyNote ? 'Edit note' : 'Add note'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs"
            disabled={!mostSignificant}
            title={
              mostSignificant
                ? `AI review of ${mostSignificant.symbol} — the day's most significant closed trade`
                : 'No closed trades to review'
            }
            onClick={() => {
              if (mostSignificant) onOpenReport(mostSignificant.id)
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500" /> Review with AI
          </Button>
        </div>
      </header>

      <div className={cn('flex flex-col gap-4', compact ? 'p-3' : 'p-4')}>
        {isEmpty ? (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-md border border-dashed border-border py-8 text-center">
            <p className="text-sm text-muted-foreground">No trades yet — the book is open.</p>
            {isToday && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 text-xs"
                onClick={() => onOpenLogTrade({ dayKey })}
              >
                <Plus className="h-3.5 w-3.5" /> Log a trade
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* intraday cumulative P&L */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Intraday Cumulative P&L {privacy ? '(R)' : ''}
                </h4>
                {openCount > 0 && (
                  <span className="num text-[10px] text-muted-foreground">
                    {openCount} open {openCount === 1 ? 'position' : 'positions'} excluded
                  </span>
                )}
              </div>
              <MiniAreaChart values={cumValues} height={compact ? 48 : 64} />
            </div>

            {/* AI review telemetry strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border border-border bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider">
                <Sparkles className="h-3 w-3 text-emerald-500" /> Review Telemetry
              </span>
              <span>
                Adherence{' '}
                <span className="num font-semibold text-foreground">
                  {telemetry.adherence != null ? `${telemetry.adherence}%` : '—'}
                </span>
              </span>
              <span>
                Avg execution rating{' '}
                <span className="num font-semibold text-foreground">
                  {telemetry.avgRating != null ? `${telemetry.avgRating.toFixed(1)}/5` : '—'}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                Emotions:
                {(
                  [
                    ['pre', telemetry.pre],
                    ['during', telemetry.during],
                    ['post', telemetry.post],
                  ] as const
                ).map(([label, value]) => (
                  <span
                    key={label}
                    className="rounded border border-border bg-card px-1.5 py-px text-[10px]"
                    title={`${label} emotion`}
                  >
                    {label}: <span className="font-medium text-foreground">{value ?? '—'}</span>
                  </span>
                ))}
              </span>
            </div>
          </>
        )}

        {/* 8 summary metrics */}
        <div className={cn('grid gap-3', compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-4')}>
          {metricCells.map((cell) => (
            <div key={cell.label} className="min-w-0 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2">
              <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {cell.label}
              </div>
              <div
                className={cn(
                  'truncate text-sm font-semibold',
                  cell.num && 'num',
                  cell.color ?? 'text-foreground',
                )}
                title={cell.title ?? cell.value}
              >
                {cell.value}
              </div>
            </div>
          ))}
        </div>

        {/* day's trades table */}
        <div>
          <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executions
          </h4>
          <div className="meridian-scroll overflow-x-auto">
            <div className="min-w-[700px]">
              <div
                className={cn(
                  'grid items-center gap-2 border-b border-border pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground',
                  TRADE_GRID,
                )}
              >
                <span>Open</span>
                <span>Symbol</span>
                <span className="text-right">Qty</span>
                <span>Entry → Exit</span>
                <span className="text-right">Net P&L</span>
                <span className="text-right">R</span>
                <span className="text-center">Shots</span>
                <span className="text-right">Report</span>
              </div>
              {sorted.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No executions recorded for this day.
                </p>
              ) : (
                sorted.map((t) => (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTrade(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectTrade(t.id)
                      }
                    }}
                    className={cn(
                      'grid cursor-pointer items-center gap-2 border-b border-border/50 px-0 py-1.5 text-xs transition-colors last:border-b-0 hover:bg-muted/50',
                      TRADE_GRID,
                    )}
                  >
                    <span className="num text-muted-foreground">{formatTimeInTz(t.entryTime, tz)}</span>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold">{t.symbol}</span>
                      <span
                        className={cn(
                          'shrink-0 rounded px-1 py-px text-[9px] font-bold tracking-wide',
                          t.side === 'LONG'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-red-500/15 text-red-500',
                        )}
                      >
                        {t.side}
                      </span>
                      {t.outcome === 'open' && (
                        <span className="shrink-0 rounded bg-muted px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Open
                        </span>
                      )}
                    </span>
                    <span className="num text-right text-muted-foreground">{t.quantity}</span>
                    <span className="num truncate text-muted-foreground">
                      {formatPrice(t.entryPrice, t.tickSize)}
                      <span className="mx-1 opacity-50">→</span>
                      {t.exitPrice != null ? formatPrice(t.exitPrice, t.tickSize) : '—'}
                    </span>
                    <span
                      className={cn(
                        'num text-right font-semibold',
                        t.outcome === 'open'
                          ? 'text-muted-foreground'
                          : pnlColorClass(pickPnl(t, pnlMode)),
                      )}
                    >
                      {t.outcome === 'open' ? 'Open' : formatTradePnl(t, unit, pnlMode)}
                    </span>
                    <span className="num text-right text-muted-foreground">
                      {t.rMultiple != null ? formatSigned(t.rMultiple, 2) : '—'}
                    </span>
                    <span className="flex items-center justify-center">
                      {t.attachments.length > 0 ? (
                        <span
                          className="inline-flex items-center gap-0.5 text-muted-foreground"
                          title={t.attachments.map((a) => a.name).join(', ')}
                        >
                          <Camera className="h-3 w-3" />
                          <span className="num text-[10px]">{t.attachments.length}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </span>
                    <span className="flex items-center justify-end">
                      <button
                        type="button"
                        className="text-muted-foreground transition-colors hover:text-foreground"
                        title={`Individual Trade Report — ${t.symbol}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenReport(t.id)
                        }}
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------- mini calendar ------------------------------ */

interface MiniCalendarProps {
  anchorDay: string
  todayKey: string
  activeDay: string
  tz: string
  dayKeys: string[]
  dayAgg: Map<string, { pnl: number; r: number; count: number }>
  privacy: boolean
  onSelectDay: (dayKey: string) => void
}

function MiniCalendar({
  anchorDay,
  todayKey,
  activeDay,
  tz,
  dayKeys,
  dayAgg,
  privacy,
  onSelectDay,
}: MiniCalendarProps) {
  /* user month navigation, re-anchored when the active day changes
     (state adjusted during render — no effect needed) */
  const [calState, setCalState] = useState<{ anchor: string; offset: number }>({
    anchor: anchorDay,
    offset: 0,
  })
  if (calState.anchor !== anchorDay) {
    setCalState({ anchor: anchorDay, offset: 0 })
  }
  const offset = calState.anchor === anchorDay ? calState.offset : 0

  const monthKey = shiftMonth(monthKeyOf(anchorDay), offset)
  const [year, monthNum] = monthKey.split('-').map(Number)
  const grid = useMemo(() => monthGrid(monthKey), [monthKey])
  const windowSet = useMemo(() => new Set(dayKeys), [dayKeys])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-semibold">
          {MONTH_NAMES[monthNum - 1]} <span className="num text-muted-foreground">{year}</span>
        </h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded-md border border-border p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => setCalState({ anchor: anchorDay, offset: offset - 1 })}
            title="Previous month"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="rounded-md border border-border p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => setCalState({ anchor: anchorDay, offset: offset + 1 })}
            title="Next month"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div>
        <div className="grid grid-cols-7 gap-px">
          {DAY_NAMES_SHORT.map((d) => (
            <div
              key={d}
              className="flex h-6 items-center justify-center text-[9px] font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {d.slice(0, 1)}
            </div>
          ))}
          {grid.map((cell) => {
            const inWindow = windowSet.has(cell.key)
            const isToday = cell.key === todayKey
            const isActive = cell.key === activeDay
            const agg = dayAgg.get(cell.key)
            const dayNum = parseDayKey(cell.key).d
            return (
              <button
                key={cell.key}
                type="button"
                disabled={!inWindow}
                aria-pressed={isActive}
                title={
                  inWindow
                    ? `${dayKeyLabel(cell.key, tz, true)}${agg ? ` · ${fmtAggPnl(agg.pnl, agg.r, privacy)} · ${agg.count} trades` : ''}`
                    : `${dayKeyLabel(cell.key, tz, true)} — outside the 7-day window`
                }
                onClick={() => {
                  if (inWindow) onSelectDay(cell.key)
                }}
                className={cn(
                  'relative flex h-9 flex-col items-center justify-center rounded-md text-[11px] leading-none transition-colors',
                  !cell.inMonth && 'text-muted-foreground/40',
                  inWindow
                    ? 'cursor-pointer hover:bg-muted'
                    : 'cursor-default opacity-30 hover:bg-transparent',
                  isActive && 'bg-foreground font-semibold text-background hover:bg-foreground',
                  isToday && !isActive && 'font-bold',
                )}
              >
                <span className={cn('num', isToday && !isActive && 'text-emerald-500')}>{dayNum}</span>
                {isToday && (
                  <span
                    className={cn(
                      'absolute inset-0 rounded-md ring-1 ring-emerald-500',
                      isActive && 'ring-2',
                    )}
                    aria-hidden
                  />
                )}
                {agg && agg.count > 0 && (
                  <span
                    className={cn(
                      'num text-[8px] font-medium',
                      isActive
                        ? 'text-background/80'
                        : agg.pnl > 0
                          ? 'text-emerald-500'
                          : agg.pnl < 0
                            ? 'text-red-500'
                            : 'text-muted-foreground',
                    )}
                  >
                    {privacy ? formatSigned(agg.r, 1, 'R') : compactSigned(agg.pnl)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-1.5 border-t border-border pt-3 text-[10px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-foreground" /> Active
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm ring-1 ring-emerald-500" /> Today
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-emerald-500/70" /> Green day
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-red-500/70" /> Red day
          </span>
        </div>
        <p>
          Window:{' '}
          <span className="num font-medium text-foreground">
            {dayKeyLabel(dayKeys[0], tz)}
          </span>{' '}
          →{' '}
          <span className="num font-medium text-foreground">
            {dayKeyLabel(dayKeys[dayKeys.length - 1], tz)}
          </span>
        </p>
      </div>
    </div>
  )
}

/* ---------------------------------- view ----------------------------------- */

type ViewMode = 'single' | 'all' | 'summary'

export function DayView() {
  const todayKey = useJournal((s) => s.todayKey)
  const tz = useJournal((s) => s.settings.timezone)
  const accountIds = useJournal((s) => s.accountIds)
  const pnlMode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const notes = useJournal((s) => s.notes)
  const selectTrade = useJournal((s) => s.selectTrade)
  const openReport = useJournal((s) => s.openReport)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const all = useAllTrades()

  const privacy = isPrivacyMode(unit)

  /* Day View ignores the global date preset & filter drawer — account selection only. */
  const trades = useMemo(
    () => (accountIds.length ? all.filter((t) => accountIds.includes(t.accountId)) : all),
    [all, accountIds],
  )

  /* rolling 7-day window, recomputed when the shell rolls todayKey over */
  const dayKeys = useMemo(() => lastNDayKeys(7, tz), [tz, todayKey])
  const windowSet = useMemo(() => new Set(dayKeys), [dayKeys])

  const tradesByDay = useMemo(() => {
    const map = new Map<string, MetricTrade[]>()
    for (const t of trades) {
      const arr = map.get(t.dayKey)
      if (arr) arr.push(t)
      else map.set(t.dayKey, [t])
    }
    return map
  }, [trades])

  const dayAgg = useMemo(() => {
    const map = new Map<string, { pnl: number; r: number; count: number }>()
    for (const [key, arr] of tradesByDay) {
      map.set(key, {
        pnl: round2(arr.reduce((a, t) => a + pickPnl(t, pnlMode), 0)),
        r: round2(arr.reduce((a, t) => a + (t.rMultiple ?? 0), 0)),
        count: arr.length,
      })
    }
    return map
  }, [tradesByDay, pnlMode])

  const noteDays = useMemo(() => {
    const set = new Set<string>()
    for (const n of notes) if (n.dayDate) set.add(n.dayDate)
    return set
  }, [notes])
  const dailyNoteDays = useMemo(() => {
    const set = new Set<string>()
    for (const n of notes) if (n.kind === 'daily' && n.dayDate) set.add(n.dayDate)
    return set
  }, [notes])

  /* ui state */
  const [pinnedDay, setPinnedDay] = useState<string | null>(null)
  const [mode, setMode] = useState<ViewMode>('single')
  const [noteModal, setNoteModal] = useState<{ key: string; open: boolean } | null>(null)
  const [now, setNow] = useState<Date | null>(null)

  const activeDay = pinnedDay && windowSet.has(pinnedDay) ? pinnedDay : todayKey

  /* live clock (HH:MM:SS in workspace tz) */
  useEffect(() => {
    const tick = () => setNow(new Date())
    const raf = requestAnimationFrame(tick)
    const id = setInterval(tick, 1000)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(id)
    }
  }, [])

  /* midnight rollover: follow the new today unless the user pinned another day */
  const prevTodayRef = useRef(todayKey)
  useEffect(() => {
    const prev = prevTodayRef.current
    prevTodayRef.current = todayKey
    if (prev !== todayKey) {
      setPinnedDay((p) => (p == null || p === prev ? null : p))
    }
  }, [todayKey])

  /* live clock formatter + session label */
  const clockFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [tz],
  )
  const nowParts = now ? zonedParts(now, tz) : null
  const clock = now ? clockFormatter.format(now).replace(/^24:/, '00:') : '--:--:--'
  const sessionLabel = nowParts
    ? nySessionOf(nowParts.hour + nowParts.minute / 60)
    : '—'

  const selectDay = (dayKey: string) => {
    setPinnedDay(dayKey === todayKey ? null : dayKey)
    setMode('single')
  }

  const openNote = (dayKey: string) => setNoteModal({ key: dayKey, open: true })

  /* 7-day summary aggregate */
  const summary = useMemo(() => {
    const windowTrades = trades.filter((t) => windowSet.has(t.dayKey))
    const closed = windowTrades.filter((t) => t.outcome !== 'open')
    const wins = closed.filter((t) => pickPnl(t, pnlMode) > 0)
    const losses = closed.filter((t) => pickPnl(t, pnlMode) < 0)
    const grossProfit = wins.reduce((a, t) => a + pickPnl(t, pnlMode), 0)
    const grossLoss = Math.abs(losses.reduce((a, t) => a + pickPnl(t, pnlMode), 0))
    const net = round2(windowTrades.reduce((a, t) => a + pickPnl(t, pnlMode), 0))
    const gross = round2(windowTrades.reduce((a, t) => a + t.grossPnl, 0))
    const costs = round2(windowTrades.reduce((a, t) => a + t.costs, 0))
    const rSum = round2(windowTrades.reduce((a, t) => a + (t.rMultiple ?? 0), 0))
    const winRate = closed.length ? (wins.length / closed.length) * 100 : null
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null

    const daily = dayKeys.map((key) => {
      const arr = tradesByDay.get(key) ?? []
      const closedArr = arr.filter((t) => t.outcome !== 'open')
      const agg = dayAgg.get(key) ?? { pnl: 0, r: 0, count: 0 }
      return {
        dayKey: key,
        pnl: agg.pnl,
        r: agg.r,
        count: agg.count,
        wins: closedArr.filter((t) => t.netPnl > 0).length,
        losses: closedArr.filter((t) => t.netPnl < 0).length,
      }
    })
    const cumSeries = daily.reduce<number[]>((acc, d) => {
      acc.push(round2((acc[acc.length - 1] ?? 0) + (privacy ? d.r : d.pnl)))
      return acc
    }, [])
    let best: { dayKey: string; pnl: number; r: number } | null = null
    let worst: { dayKey: string; pnl: number; r: number } | null = null
    for (const d of daily) {
      if (d.count === 0) continue
      if (best == null || d.pnl > best.pnl) best = { dayKey: d.dayKey, pnl: d.pnl, r: d.r }
      if (worst == null || d.pnl < worst.pnl) worst = { dayKey: d.dayKey, pnl: d.pnl, r: d.r }
    }
    return {
      totalTrades: windowTrades.length,
      net,
      gross,
      costs,
      rSum,
      winRate,
      profitFactor,
      daily,
      cumSeries,
      best,
      worst,
    }
  }, [trades, windowSet, dayKeys, tradesByDay, dayAgg, pnlMode, privacy])

  const summaryCells: { label: string; value: string; num?: boolean; color?: string }[] = [
    { label: 'Total Trades', value: String(summary.totalTrades), num: true },
    {
      label: 'Net P&L',
      value: fmtAggPnl(summary.net, summary.rSum, privacy),
      num: true,
      color: pnlColorClass(privacy ? summary.rSum : summary.net),
    },
    {
      label: 'Gross P&L',
      value: privacy ? '—' : formatMoney(summary.gross, { sign: true }),
      num: true,
      color: privacy ? undefined : pnlColorClass(summary.gross),
    },
    { label: 'Win Rate', value: summary.winRate != null ? formatPct(summary.winRate) : '—', num: true },
    { label: 'Profit Factor', value: formatPf(summary.profitFactor), num: true },
    {
      label: 'Best Day',
      value: summary.best
        ? `${dayKeyLabel(summary.best.dayKey, tz)} · ${fmtAggPnl(summary.best.pnl, summary.best.r, privacy)}`
        : '—',
      num: true,
    },
    {
      label: 'Worst Day',
      value: summary.worst
        ? `${dayKeyLabel(summary.worst.dayKey, tz)} · ${fmtAggPnl(summary.worst.pnl, summary.worst.r, privacy)}`
        : '—',
      num: true,
    },
    { label: 'Commissions', value: privacy ? '—' : formatMoney(summary.costs), num: true },
    { label: 'Avg Trades / Day', value: formatNum(summary.totalTrades / 7, 1), num: true },
  ]

  const dayCardProps = {
    tz,
    pnlMode,
    unit,
    onOpenNote: openNote,
    onSelectTrade: selectTrade,
    onOpenReport: openReport,
    onOpenLogTrade: openLogTrade,
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* main column */}
      <div className="meridian-scroll flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
          {/* today indicator line */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <span className="text-sm">
              <span className="font-medium">Today:</span>{' '}
              <span className="num font-semibold">{todayKey}</span>
            </span>
            <span className="text-xs text-muted-foreground">{tz}</span>
            <span className="num text-sm font-semibold tabular-nums">{clock}</span>
            <Badge
              variant="outline"
              className="gap-1 border-border bg-card text-[10px] font-medium text-muted-foreground"
            >
              <Clock className="h-3 w-3" /> {sessionLabel}
            </Badge>
          </div>

          {/* 7-day navigation strip */}
          <div className="meridian-scroll -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {dayKeys.map((key) => {
              const agg = dayAgg.get(key)
              const isToday = key === todayKey
              const isActive = key === activeDay && mode === 'single'
              const pnlText = agg
                ? fmtAggPnl(agg.pnl, agg.r, privacy)
                : privacy
                  ? formatSigned(0, 2, 'R')
                  : formatMoney(0, { sign: true })
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={isActive}
                  title={dayKeyLabel(key, tz, true)}
                  onClick={() => selectDay(key)}
                  className={cn(
                    'relative flex min-w-[104px] flex-1 flex-col items-center gap-0.5 rounded-lg border px-2 py-2 transition-colors',
                    isActive
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card hover:border-foreground/40',
                  )}
                >
                  {isToday && (
                    <span className="absolute -top-px right-1 rounded-bl-md rounded-tr-md bg-emerald-500 px-1 py-px text-[8px] font-bold tracking-wider text-zinc-950">
                      TODAY
                    </span>
                  )}
                  <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
                    {dayKeyWeekday(key, tz)}
                  </span>
                  <span className="num text-lg font-semibold leading-none">{parseDayKey(key).d}</span>
                  <span
                    className={cn(
                      'num text-[11px] font-medium',
                      pnlColorClass(privacy ? agg?.r ?? 0 : agg?.pnl ?? 0),
                    )}
                  >
                    {pnlText}
                  </span>
                  <span className="flex items-center gap-1 text-[10px] opacity-70">
                    <span className="num">{agg?.count ?? 0}</span>
                    <span>{(agg?.count ?? 0) === 1 ? 'trade' : 'trades'}</span>
                    {noteDays.has(key) && <FileText className="h-3 w-3" />}
                  </span>
                </button>
              )
            })}
          </div>

          {/* mode toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className={cn(
                'h-8 gap-1.5 text-xs',
                mode === 'all' && 'border-transparent bg-foreground text-background hover:bg-foreground/90 hover:text-background',
              )}
              aria-pressed={mode === 'all'}
              onClick={() => setMode(mode === 'all' ? 'single' : 'all')}
            >
              <Layers className="h-3.5 w-3.5" /> All 7 Days
            </Button>
            <Button
              size="sm"
              variant="outline"
              className={cn(
                'h-8 gap-1.5 text-xs',
                mode === 'summary' && 'border-transparent bg-foreground text-background hover:bg-foreground/90 hover:text-background',
              )}
              aria-pressed={mode === 'summary'}
              onClick={() => setMode(mode === 'summary' ? 'single' : 'summary')}
            >
              <BarChart3 className="h-3.5 w-3.5" /> 7-Day Summary
            </Button>
          </div>

          {/* active content */}
          {mode === 'single' && (
            <DayCard
              key={activeDay}
              dayKey={activeDay}
              trades={tradesByDay.get(activeDay) ?? []}
              isToday={activeDay === todayKey}
              hasDailyNote={dailyNoteDays.has(activeDay)}
              {...dayCardProps}
            />
          )}

          {mode === 'all' &&
            [...dayKeys].reverse().map((key) => (
              <DayCard
                key={key}
                dayKey={key}
                trades={tradesByDay.get(key) ?? []}
                isToday={key === todayKey}
                hasDailyNote={dailyNoteDays.has(key)}
                compact
                {...dayCardProps}
              />
            ))}

          {mode === 'summary' && (
            <section className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold">7-Day Summary</h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {dayKeyLabel(dayKeys[0], tz)} → {dayKeyLabel(dayKeys[dayKeys.length - 1], tz)} ·{' '}
                    <span className="num">{summary.totalTrades}</span> trades
                  </p>
                </div>
                <div
                  className={cn(
                    'num text-2xl font-semibold',
                    pnlColorClass(privacy ? summary.rSum : summary.net),
                  )}
                >
                  {fmtAggPnl(summary.net, summary.rSum, privacy)}
                </div>
              </header>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {summaryCells.map((cell) => (
                  <div
                    key={cell.label}
                    className="min-w-0 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2"
                  >
                    <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {cell.label}
                    </div>
                    <div
                      className={cn(
                        'truncate text-sm font-semibold',
                        cell.num && 'num',
                        cell.color ?? 'text-foreground',
                      )}
                      title={cell.value}
                    >
                      {cell.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Daily Net P&L {privacy ? '(R)' : ''}
                  </h4>
                  <PnlBarChart
                    height={150}
                    data={summary.daily.map((d) => ({
                      label: dayKeyWeekday(d.dayKey, tz),
                      sub: dayKeyLabel(d.dayKey, tz),
                      value: privacy ? round2(d.r) : d.pnl,
                    }))}
                    valueFormatter={(v) =>
                      privacy ? formatSigned(v, 2, 'R') : formatMoney(v, { sign: true })
                    }
                  />
                </div>
                <div>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Cumulative {privacy ? 'R' : 'Equity'} Curve
                  </h4>
                  <div className="rounded-md border border-border/70 bg-muted/20 p-3">
                    <Sparkline
                      values={summary.cumSeries}
                      width={300}
                      height={64}
                      className="h-auto w-full"
                    />
                    <p className="num mt-1.5 text-[10px] text-muted-foreground">
                      Start 0 → End{' '}
                      <span
                        className={cn(
                          'font-semibold',
                          pnlColorClass(privacy ? summary.rSum : summary.net),
                        )}
                      >
                        {fmtAggPnl(summary.net, summary.rSum, privacy)}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Per-Day Breakdown
                </h4>
                <div className="overflow-hidden rounded-md border border-border">
                  {[...summary.daily].reverse().map((d) => (
                    <button
                      key={d.dayKey}
                      type="button"
                      onClick={() => selectDay(d.dayKey)}
                      className="flex w-full items-center gap-3 border-b border-border/50 px-3 py-1.5 text-left text-xs transition-colors last:border-b-0 hover:bg-muted/50"
                    >
                      <span className="w-32 shrink-0 truncate font-medium">
                        {dayKeyLabel(d.dayKey, tz, true)}
                      </span>
                      {d.dayKey === todayKey && (
                        <Badge className="border-transparent bg-emerald-500 px-1 py-0 text-[8px] font-bold tracking-wider text-zinc-950">
                          TODAY
                        </Badge>
                      )}
                      <span className="num w-16 shrink-0 text-muted-foreground">
                        {d.count} {d.count === 1 ? 'trade' : 'trades'}
                      </span>
                      <span className="num w-16 shrink-0 text-muted-foreground">
                        {d.wins}W / {d.losses}L
                      </span>
                      <span
                        className={cn(
                          'num ml-auto shrink-0 font-semibold',
                          pnlColorClass(privacy ? d.r : d.pnl),
                        )}
                      >
                        {fmtAggPnl(d.pnl, d.r, privacy)}
                      </span>
                      {noteDays.has(d.dayKey) && (
                        <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* right sticky mini calendar */}
      <aside className="meridian-scroll sticky top-14 hidden max-h-full w-72 shrink-0 self-start overflow-y-auto border-l border-border p-4 xl:block">
        <MiniCalendar
          anchorDay={activeDay}
          todayKey={todayKey}
          activeDay={activeDay}
          tz={tz}
          dayKeys={dayKeys}
          dayAgg={dayAgg}
          privacy={privacy}
          onSelectDay={selectDay}
        />
      </aside>

      {/* day journal modal */}
      <DayNoteModal
        open={noteModal?.open ?? false}
        onOpenChange={(v) => setNoteModal((s) => (s ? { ...s, open: v } : s))}
        dayKey={noteModal?.key ?? todayKey}
      />
    </div>
  )
}
