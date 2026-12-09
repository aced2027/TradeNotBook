'use client'

/**
 * Meridian Desk — Reports · Recaps & Insights tab.
 * Ten rule-based insight cards derived from the actual trade book:
 * session / weekday edge, long vs short, revenge-trade detection,
 * overtrading days, playbook + setup edge, emotion analytics, streaks and
 * duration edge — each with a small visualization and privacy-safe numbers.
 */

import { useMemo } from 'react'
import {
  ArrowLeftRight,
  BookOpen,
  Brain,
  CalendarDays,
  Flame,
  Sunrise,
  Target,
  Timer,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { PnlBarChart, Sparkline } from '@/components/meridian/charts/svg-charts'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { pickPnl } from '@/lib/meridian/calc'
import { formatPct, formatSigned, pnlColorClass } from '@/lib/meridian/format'
import { DAY_NAMES_SHORT, dayKeyLabel } from '@/lib/meridian/time'
import { SESSION_OPTIONS, type MetricTrade } from '@/lib/meridian/types'
import {
  adherenceOf,
  detectRevenge,
  groupStatsR,
  InsightCard,
  InsightEmpty,
  KV,
  overtradingDays,
  statOf,
  streaks,
  usePlaybookNames,
  useUnitFormat,
  type RowStat,
  type UnitFormat,
} from './shared'

const DURATION_ORDER = ['0-15m', '15-60m', '1-4h', '4h+'] as const
const MIN_SAMPLE = 3

function bySessionOrder(rows: RowStat[]): RowStat[] {
  return [...rows].sort((a, b) => {
    const ia = SESSION_OPTIONS.indexOf(a.key)
    const ib = SESSION_OPTIONS.indexOf(b.key)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

function byDowOrder(rows: RowStat[]): RowStat[] {
  return [...rows].sort((a, b) => {
    const ia = DAY_NAMES_SHORT.indexOf(a.key)
    const ib = DAY_NAMES_SHORT.indexOf(b.key)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

function byDurationOrder(rows: RowStat[]): RowStat[] {
  return [...rows].sort((a, b) => {
    const ia = DURATION_ORDER.indexOf(a.key as (typeof DURATION_ORDER)[number])
    const ib = DURATION_ORDER.indexOf(b.key as (typeof DURATION_ORDER)[number])
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

function statLine(row: RowStat, fmt: UnitFormat): string {
  return `${fmt.aggText(row.pnl, row.rSum, row.closed)} · ${formatPct(row.winRate)} win`
}

/* ---------------------------------- main ------------------------------------ */

export function InsightsTab() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const settings = useJournal((s) => s.settings)
  const tz = useJournal((s) => s.settings.timezone)
  const playbookNames = usePlaybookNames()

  const closed = useMemo(() => trades.filter((t) => t.outcome !== 'open'), [trades])

  /* 1 — sessions */
  const sessionRows = useMemo(() => groupStatsR(closed, (t) => t.session, fmt.mode), [closed, fmt.mode])
  const sessionEligible = useMemo(
    () => sessionRows.filter((r) => r.trades >= MIN_SAMPLE),
    [sessionRows],
  )
  const bestSession = sessionEligible[0] ?? null
  const worstSession = sessionEligible.length > 1 ? sessionEligible[sessionEligible.length - 1] : null

  /* 2 — day of week */
  const dowRows = useMemo(
    () => groupStatsR(closed, (t) => DAY_NAMES_SHORT[t.dayOfWeek], fmt.mode),
    [closed, fmt.mode],
  )
  const dowEligible = useMemo(() => dowRows.filter((r) => r.trades >= MIN_SAMPLE), [dowRows])
  const bestDow = dowEligible[0] ?? null
  const worstDow = dowEligible.length > 1 ? dowEligible[dowEligible.length - 1] : null

  /* 3 — long vs short */
  const longStat = useMemo(
    () => statOf(closed.filter((t) => t.side === 'LONG'), 'Long', fmt.mode),
    [closed, fmt.mode],
  )
  const shortStat = useMemo(
    () => statOf(closed.filter((t) => t.side === 'SHORT'), 'Short', fmt.mode),
    [closed, fmt.mode],
  )

  /* 4 — revenge trades */
  const revenge = useMemo(
    () => detectRevenge(trades, settings.revengeTradeWindowMin, fmt.mode),
    [trades, settings.revengeTradeWindowMin, fmt.mode],
  )
  const revengeAvg = useMemo(() => {
    if (!revenge.revenge.length) return null
    const vals = revenge.revenge.map((t) => (fmt.privacy ? t.rMultiple ?? 0 : pickPnl(t, fmt.mode)))
    return vals.reduce((a, b) => a + b, 0) / vals.length
  }, [revenge, fmt])
  const calmAvg = useMemo(() => {
    if (!revenge.other.length) return null
    const vals = revenge.other.map((t) => (fmt.privacy ? t.rMultiple ?? 0 : pickPnl(t, fmt.mode)))
    return vals.reduce((a, b) => a + b, 0) / vals.length
  }, [revenge, fmt])

  /* 5 — overtrading */
  const overtrade = useMemo(
    () => overtradingDays(trades, settings.maxTradesPerDay, fmt.mode),
    [trades, settings.maxTradesPerDay, fmt.mode],
  )

  /* 6 — playbooks */
  const playbookKeyFn = useMemo(
    () => (t: MetricTrade) =>
      t.playbookId ? (playbookNames.get(t.playbookId) ?? 'Unknown playbook') : 'Unassigned',
    [playbookNames],
  )
  const playbookRows = useMemo(
    () => groupStatsR(closed, playbookKeyFn, fmt.mode),
    [closed, playbookKeyFn, fmt.mode],
  )
  const playbookAdherence = useMemo(() => {
    const map = new Map<string, number | null>()
    for (const row of playbookRows) {
      const arr = closed.filter((t) => playbookKeyFn(t) === row.key)
      map.set(row.key, adherenceOf(arr))
    }
    return map
  }, [playbookRows, closed, playbookKeyFn])
  const bestPlaybook = playbookRows.find((r) => r.trades >= 2) ?? null
  const worstPlaybook = playbookRows.length > 1 ? playbookRows[playbookRows.length - 1] : null

  /* 7 — setups */
  const setupRows = useMemo(
    () => groupStatsR(closed, (t) => t.setup || null, fmt.mode),
    [closed, fmt.mode],
  )
  const setupEligible = useMemo(() => setupRows.filter((r) => r.trades >= 2), [setupRows])
  const bestSetup = setupEligible[0] ?? null
  const worstSetup = setupEligible.length > 1 ? setupEligible[setupEligible.length - 1] : null

  /* 8 — emotions */
  const emotionRows = useMemo(
    () => [...groupStatsR(closed, (t) => t.emotionPre || null, fmt.mode)].sort((a, b) => b.trades - a.trades).slice(0, 5),
    [closed, fmt.mode],
  )

  /* 9 — streaks */
  const streakInfo = useMemo(() => streaks(trades, fmt.mode), [trades, fmt.mode])
  const streakValues = useMemo(() => {
    const sorted = [...closed].sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1)).slice(-20)
    return sorted.map((t) => (fmt.privacy ? t.rMultiple ?? 0 : pickPnl(t, fmt.mode)))
  }, [closed, fmt])

  /* 10 — duration edge */
  const durationRows = useMemo(
    () => byDurationOrder(groupStatsR(closed, (t) => t.durationBucket, fmt.mode)),
    [closed, fmt.mode],
  )
  const bestDuration = durationRows.length
    ? durationRows.reduce((a, b) => ((b.avgR ?? -Infinity) > (a.avgR ?? -Infinity) ? b : a))
    : null

  const revengeBars = [
    { label: 'Revenge', value: revengeAvg ?? 0, sub: `${revenge.count} trades` },
    { label: 'Calm', value: calmAvg ?? 0, sub: `${revenge.other.length} trades` },
  ]

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {/* 1 — session edge */}
      <InsightCard
        icon={<Sunrise className="h-4 w-4" />}
        title="Session Edge"
        tone={bestSession ? (bestSession.pnl >= 0 ? 'pos' : 'neutral') : 'neutral'}
      >
        {bestSession ? (
          <>
            <KV k={`Best · ${bestSession.key}`} v={statLine(bestSession, fmt)} vClass={pnlColorClass(fmt.privacy ? bestSession.rSum : bestSession.pnl)} />
            {worstSession && (
              <KV
                k={`Worst · ${worstSession.key}`}
                v={statLine(worstSession, fmt)}
                vClass={pnlColorClass(fmt.privacy ? worstSession.rSum : worstSession.pnl)}
              />
            )}
            <PnlBarChart
              data={bySessionOrder(sessionRows).map((r) => ({
                label: r.key.slice(0, 3),
                value: fmt.aggValue(r.pnl, r.rSum),
                sub: r.key,
              }))}
              height={88}
              valueFormatter={fmt.chartFmt}
            />
          </>
        ) : (
          <InsightEmpty note={`No session has ${MIN_SAMPLE}+ trades yet`} />
        )}
      </InsightCard>

      {/* 2 — weekday edge */}
      <InsightCard
        icon={<CalendarDays className="h-4 w-4" />}
        title="Weekday Edge"
        tone={bestDow ? (bestDow.pnl >= 0 ? 'pos' : 'neutral') : 'neutral'}
      >
        {bestDow ? (
          <>
            <KV k={`Best · ${bestDow.key}`} v={statLine(bestDow, fmt)} vClass={pnlColorClass(fmt.privacy ? bestDow.rSum : bestDow.pnl)} />
            {worstDow && (
              <KV
                k={`Worst · ${worstDow.key}`}
                v={statLine(worstDow, fmt)}
                vClass={pnlColorClass(fmt.privacy ? worstDow.rSum : worstDow.pnl)}
              />
            )}
            <PnlBarChart
              data={byDowOrder(dowRows).map((r) => ({
                label: r.key,
                value: fmt.aggValue(r.pnl, r.rSum),
                sub: `${r.trades} trades`,
              }))}
              height={88}
              valueFormatter={fmt.chartFmt}
            />
          </>
        ) : (
          <InsightEmpty note={`No weekday has ${MIN_SAMPLE}+ trades yet`} />
        )}
      </InsightCard>

      {/* 3 — long vs short */}
      <InsightCard
        icon={<ArrowLeftRight className="h-4 w-4" />}
        title="Long vs Short"
        tone={longStat.pnl > 0 || shortStat.pnl > 0 ? 'pos' : 'neutral'}
      >
        {longStat.trades + shortStat.trades < 2 ? (
          <InsightEmpty />
        ) : (
          <>
            <KV
              k={`Long · ${longStat.trades} trades`}
              v={`${fmt.aggText(longStat.pnl, longStat.rSum, longStat.closed)} · ${formatPct(longStat.winRate)}`}
              vClass={pnlColorClass(fmt.privacy ? longStat.rSum : longStat.pnl)}
            />
            <KV
              k={`Short · ${shortStat.trades} trades`}
              v={`${fmt.aggText(shortStat.pnl, shortStat.rSum, shortStat.closed)} · ${formatPct(shortStat.winRate)}`}
              vClass={pnlColorClass(fmt.privacy ? shortStat.rSum : shortStat.pnl)}
            />
            <KV
              k="Avg R — long / short"
              v={`${formatSigned(longStat.avgR, 2, 'R')} / ${formatSigned(shortStat.avgR, 2, 'R')}`}
            />
            <PnlBarChart
              data={[
                { label: 'Long', value: fmt.aggValue(longStat.pnl, longStat.rSum), sub: `${longStat.trades} trades` },
                { label: 'Short', value: fmt.aggValue(shortStat.pnl, shortStat.rSum), sub: `${shortStat.trades} trades` },
              ]}
              height={88}
              valueFormatter={fmt.chartFmt}
            />
          </>
        )}
      </InsightCard>

      {/* 4 — revenge trading */}
      <InsightCard
        icon={<Flame className="h-4 w-4" />}
        title="Revenge Trade Detection"
        tone={
          revenge.count === 0 ? 'pos' : revengeAvg != null && calmAvg != null && revengeAvg < calmAvg ? 'neg' : 'neutral'
        }
      >
        {trades.length < 3 ? (
          <InsightEmpty />
        ) : revenge.count === 0 ? (
          <p className="text-xs text-muted-foreground">
            No revenge trades detected — no fill was entered within{' '}
            <span className="num font-semibold text-foreground">{settings.revengeTradeWindowMin} min</span>{' '}
            after a losing exit. Discipline holds.
          </p>
        ) : (
          <>
            <KV
              k={`Revenge trades (≤ ${settings.revengeTradeWindowMin}m after a loss)`}
              v={String(revenge.count)}
              vClass="text-red-500"
            />
            <KV
              k="Avg P&L — revenge vs calm"
              v={
                fmt.privacy
                  ? `${formatSigned(revengeAvg, 2, 'R')} vs ${formatSigned(calmAvg, 2, 'R')}`
                  : `${fmt.money(revengeAvg)} vs ${fmt.money(calmAvg)}`
              }
              vClass={pnlColorClass(revengeAvg)}
            />
            <PnlBarChart data={revengeBars} height={88} valueFormatter={fmt.chartFmt} />
          </>
        )}
      </InsightCard>

      {/* 5 — overtrading */}
      <InsightCard
        icon={<Zap className="h-4 w-4" />}
        title="Overtrading Watch"
        tone={overtrade.days.length === 0 ? 'pos' : 'neg'}
      >
        {trades.length === 0 ? (
          <InsightEmpty />
        ) : overtrade.days.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Every trading day stayed within the{' '}
            <span className="num font-semibold text-foreground">{settings.maxTradesPerDay}</span>-trade
            limit across {overtrade.normalDays} days.
          </p>
        ) : (
          <>
            {overtrade.days.slice(0, 4).map((d) => (
              <KV
                key={d.dayKey}
                k={`${dayKeyLabel(d.dayKey, tz)} · ${d.count} trades`}
                v={fmt.privacy ? formatSigned(d.r, 2, 'R') : fmt.money(d.pnl)}
                vClass={pnlColorClass(fmt.privacy ? d.r : d.pnl)}
              />
            ))}
            <KV
              k={`Avg normal day (${overtrade.normalDays} days)`}
              v={
                fmt.privacy
                  ? formatSigned(overtrade.normalAvgR, 2, 'R')
                  : fmt.money(overtrade.normalAvgPnl)
              }
              vClass={pnlColorClass(fmt.privacy ? overtrade.normalAvgR : overtrade.normalAvgPnl)}
            />
          </>
        )}
      </InsightCard>

      {/* 6 — playbook edge */}
      <InsightCard
        icon={<BookOpen className="h-4 w-4" />}
        title="Playbook Edge"
        tone={bestPlaybook ? (bestPlaybook.pnl >= 0 ? 'pos' : 'neutral') : 'neutral'}
      >
        {bestPlaybook ? (
          <>
            <KV
              k={`Best · ${bestPlaybook.key}`}
              v={statLine(bestPlaybook, fmt)}
              vClass={pnlColorClass(fmt.privacy ? bestPlaybook.rSum : bestPlaybook.pnl)}
            />
            {worstPlaybook && (
              <KV
                k={`Worst · ${worstPlaybook.key}`}
                v={statLine(worstPlaybook, fmt)}
                vClass={pnlColorClass(fmt.privacy ? worstPlaybook.rSum : worstPlaybook.pnl)}
              />
            )}
            <KV
              k={`Rule adherence — ${bestPlaybook.key}`}
              v={
                playbookAdherence.get(bestPlaybook.key) != null
                  ? formatPct(playbookAdherence.get(bestPlaybook.key))
                  : '—'
              }
            />
            <PnlBarChart
              data={playbookRows.slice(0, 5).map((r) => ({
                label: r.key.slice(0, 8),
                value: fmt.aggValue(r.pnl, r.rSum),
                sub: `${r.trades} trades · ${playbookAdherence.get(r.key) != null ? formatPct(playbookAdherence.get(r.key)) : 'no checks'}`,
              }))}
              height={88}
              valueFormatter={fmt.chartFmt}
            />
          </>
        ) : (
          <InsightEmpty note="No playbook has 2+ trades yet" />
        )}
      </InsightCard>

      {/* 7 — setup edge */}
      <InsightCard
        icon={<Target className="h-4 w-4" />}
        title="Setup Edge"
        tone={bestSetup ? (bestSetup.pnl >= 0 ? 'pos' : 'neutral') : 'neutral'}
      >
        {bestSetup && worstSetup ? (
          <>
            <KV
              k={`Best · ${bestSetup.key}`}
              v={statLine(bestSetup, fmt)}
              vClass={pnlColorClass(fmt.privacy ? bestSetup.rSum : bestSetup.pnl)}
            />
            <KV
              k={`Worst · ${worstSetup.key}`}
              v={statLine(worstSetup, fmt)}
              vClass={pnlColorClass(fmt.privacy ? worstSetup.rSum : worstSetup.pnl)}
            />
          </>
        ) : (
          <InsightEmpty note="Log setup labels on your trades to compare them" />
        )}
      </InsightCard>

      {/* 8 — emotion analytics */}
      <InsightCard icon={<Brain className="h-4 w-4" />} title="Mindset Analytics" tone="neutral">
        {emotionRows.length < 2 ? (
          <InsightEmpty note="Log pre-trade emotions to unlock this view" />
        ) : (
          <>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Win rate &amp; avg R by pre-trade emotion
            </p>
            {emotionRows.map((r) => (
              <div key={r.key} className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                <span className="text-muted-foreground truncate">
                  {r.key} <span className="text-[10px]">({r.trades}t)</span>
                </span>
                <span className="num font-semibold shrink-0">
                  <span className={pnlColorClass(r.winRate ? r.winRate - 50 : null)}>
                    {formatPct(r.winRate)}
                  </span>
                  <span className="text-muted-foreground"> · </span>
                  <span className={pnlColorClass(r.avgR)}>{formatSigned(r.avgR, 2, 'R')}</span>
                </span>
              </div>
            ))}
          </>
        )}
      </InsightCard>

      {/* 9 — streaks */}
      <InsightCard
        icon={<TrendingUp className="h-4 w-4" />}
        title="Streaks"
        tone={streakInfo.currentType === 'loss' ? 'neg' : 'neutral'}
      >
        {closed.length < 2 ? (
          <InsightEmpty />
        ) : (
          <>
            <KV k="Max win streak" v={`${streakInfo.maxWin} trades`} vClass="text-emerald-500" />
            <KV k="Max loss streak" v={`${streakInfo.maxLoss} trades`} vClass="text-red-500" />
            <KV
              k="Current"
              v={
                streakInfo.currentType
                  ? `${streakInfo.currentLen} ${streakInfo.currentType}${streakInfo.currentLen > 1 ? 's' : ''} in a row`
                  : '—'
              }
              vClass={streakInfo.currentType === 'win' ? 'text-emerald-500' : streakInfo.currentType === 'loss' ? 'text-red-500' : undefined}
            />
            <div className="pt-1">
              <Sparkline values={streakValues} width={220} height={36} />
              <p className="text-[10px] text-muted-foreground mt-1">
                Last {streakValues.length} trades · {fmt.privacy ? 'R multiples' : `${fmt.mode} P&L`}
              </p>
            </div>
          </>
        )}
      </InsightCard>

      {/* 10 — duration edge */}
      <InsightCard
        icon={<Timer className="h-4 w-4" />}
        title="Duration Edge"
        tone={bestDuration && (bestDuration.avgR ?? 0) > 0 ? 'pos' : 'neutral'}
      >
        {durationRows.length < 2 ? (
          <InsightEmpty />
        ) : (
          <>
            {bestDuration && (
              <KV
                k={`Best hold · ${bestDuration.key}`}
                v={`${formatSigned(bestDuration.avgR, 2, 'R')} avg · ${bestDuration.trades} trades`}
                vClass={pnlColorClass(bestDuration.avgR)}
              />
            )}
            <PnlBarChart
              data={durationRows.map((r) => ({
                label: r.key,
                value: r.avgR ?? 0,
                sub: `${r.trades} trades`,
              }))}
              height={88}
              valueFormatter={(v) => formatSigned(v, 1, 'R')}
            />
            <p className="text-[10px] text-muted-foreground">
              Average R multiple by holding-time bucket
            </p>
          </>
        )}
      </InsightCard>
    </div>
  )
}
