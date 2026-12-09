'use client'

/**
 * Meridian Desk — Reports · Calendar tab.
 * Full monthly P&L calendar (dollar view, or a privacy-safe R view when the
 * display unit is "%" / "R") plus a monthly summary table:
 * month · trades · net P&L · win rate · green/red days.
 */

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard } from '@/components/meridian/charts/svg-charts'
import {
  MonthlyCalendar,
  buildCalendarData,
} from '@/components/meridian/charts/monthly-calendar'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { pickPnl } from '@/lib/meridian/calc'
import { formatPct, formatSigned, pnlColorClass } from '@/lib/meridian/format'
import { MONTH_NAMES, monthGrid, monthKeyOf, parseDayKey } from '@/lib/meridian/time'
import { bucketize, useUnitFormat } from './shared'

/* --------------------------- privacy month calendar -------------------------- */

function RMonthCalendar({
  data,
  onDayClick,
}: {
  data: Record<string, { trades: number; r: number }>
  onDayClick?: (dayKey: string) => void
}) {
  const tz = useJournal((s) => s.settings.timezone)
  const todayKey = useJournal((s) => s.todayKey)
  const [monthKey, setMonthKey] = useState(() => monthKeyOf(todayKey))

  const cells = useMemo(() => monthGrid(monthKey), [monthKey])
  const monthCells = useMemo(() => monthGrid(monthKey).filter((c) => c.inMonth), [monthKey])
  const { y, m } = parseDayKey(`${monthKey}-01`)

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="font-display font-bold text-sm">
          {MONTH_NAMES[m - 1]} {y}
        </div>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="icon"
            className="h-6 w-6"
            aria-label="Previous month"
            onClick={() => {
              const p = parseDayKey(`${monthKey}-01`)
              const nm = p.m === 1 ? 12 : p.m - 1
              const ny = p.m === 1 ? p.y - 1 : p.y
              setMonthKey(`${ny}-${String(nm).padStart(2, '0')}`)
            }}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-6 px-2 text-[10px]"
            onClick={() => setMonthKey(monthKeyOf(todayKey))}
          >
            Today
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-6 w-6"
            aria-label="Next month"
            onClick={() => {
              const p = parseDayKey(`${monthKey}-01`)
              const nm = p.m === 12 ? 1 : p.m + 1
              const ny = p.m === 12 ? p.y + 1 : p.y
              setMonthKey(`${ny}-${String(nm).padStart(2, '0')}`)
            }}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-8 gap-1">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Week'].map((d) => (
          <div
            key={d}
            className="text-center text-[9px] font-semibold uppercase tracking-wide text-muted-foreground pb-1"
          >
            {d}
          </div>
        ))}

        {cells.map(({ key, inMonth }) => {
          const d = data[key]
          const isToday = key === todayKey
          const dayNum = Number(key.slice(8))
          return (
            <button
              key={key}
              disabled={!inMonth}
              onClick={() => onDayClick?.(key)}
              className={cn(
                'relative rounded-md border min-h-11 px-1 py-1 flex flex-col items-center justify-center transition-colors text-center',
                inMonth
                  ? 'border-border hover:border-foreground/40 cursor-pointer'
                  : 'border-transparent opacity-30 cursor-default',
                d && d.trades > 0 && d.r > 0 && 'border-emerald-500/40 bg-emerald-500/10',
                d && d.trades > 0 && d.r < 0 && 'border-red-500/40 bg-red-500/10',
                d && d.trades > 0 && d.r === 0 && 'bg-muted/50',
                isToday && 'ring-1 ring-emerald-500',
              )}
              title={d ? `${key}: ${d.trades} trades · ${formatSigned(d.r, 2, 'R')}` : key}
            >
              <span className={cn('num text-[10px]', isToday ? 'text-emerald-500 font-bold' : 'text-muted-foreground')}>
                {dayNum}
                {isToday ? ' •' : ''}
              </span>
              {d && d.trades > 0 && (
                <>
                  <span className={cn('num text-[10px] font-semibold leading-none', pnlColorClass(d.r))}>
                    {formatSigned(d.r, 1, 'R')}
                  </span>
                  <span className="text-[8px] text-muted-foreground leading-none mt-0.5">{d.trades}t</span>
                </>
              )}
            </button>
          )
        })}

        {Array.from({ length: 6 }).map((_, wi) => {
          const weekCells = monthCells.slice(wi * 7, wi * 7 + 7)
          if (!weekCells.length) return <div key={`w${wi}`} />
          const weekR = weekCells.reduce((a, c) => a + (data[c.key]?.r ?? 0), 0)
          const weekTrades = weekCells.reduce((a, c) => a + (data[c.key]?.trades ?? 0), 0)
          const hasData = weekTrades > 0
          return (
            <div
              key={`w${wi}`}
              className={cn(
                'rounded-md border min-h-11 px-1 py-1 flex flex-col items-center justify-center text-center',
                hasData ? 'border-border bg-muted/40' : 'border-transparent',
              )}
              title={`Week of ${weekCells[0]?.key}: ${formatSigned(weekR, 2, 'R')} · ${weekTrades} trades`}
            >
              <span className={cn('num text-[10px] font-semibold leading-none', pnlColorClass(weekR))}>
                {hasData ? formatSigned(weekR, 1, 'R') : '—'}
              </span>
              {hasData && <span className="text-[8px] text-muted-foreground leading-none mt-0.5">Σ {weekTrades}t</span>}
            </div>
          )
        })}
      </div>
      <p className="mt-1.5 text-[10px] text-muted-foreground">
        Privacy mode — daily R multiples · {tz}
      </p>
    </div>
  )
}

/* --------------------------------- main tab ---------------------------------- */

export function CalendarTab() {
  const trades = useFilteredTrades()
  const fmt = useUnitFormat()
  const tz = useJournal((s) => s.settings.timezone)
  const todayKey = useJournal((s) => s.todayKey)
  const setView = useJournal((s) => s.setView)
  const setDatePreset = useJournal((s) => s.setDatePreset)

  // dollar calendar data (net P&L per day)
  const calendarData = useMemo(
    () => buildCalendarData(trades.map((t) => ({ dayKey: t.dayKey, netPnl: t.netPnl, outcome: t.outcome }))),
    [trades],
  )

  // privacy calendar data (R per day)
  const calendarRData = useMemo(() => {
    const out: Record<string, { trades: number; r: number }> = {}
    for (const t of trades) {
      if (t.outcome === 'open' || t.rMultiple == null) continue
      const cur = out[t.dayKey] ?? { trades: 0, r: 0 }
      cur.trades += 1
      cur.r = Math.round((cur.r + t.rMultiple) * 100) / 100
      out[t.dayKey] = cur
    }
    return out
  }, [trades])

  // monthly summary
  const monthRows = useMemo(() => {
    const buckets = bucketize(trades, 'month', fmt.mode, tz)
    return buckets.map((b) => {
      const dayMap = new Map<string, { pnl: number; r: number }>()
      for (const t of b.trades) {
        if (t.outcome === 'open') continue
        const cur = dayMap.get(t.dayKey) ?? { pnl: 0, r: 0 }
        cur.pnl += pickPnl(t, fmt.mode)
        cur.r += t.rMultiple ?? 0
        dayMap.set(t.dayKey, cur)
      }
      let green = 0
      let red = 0
      for (const v of dayMap.values()) {
        const sign = fmt.privacy ? v.r : v.pnl
        if (sign > 0) green += 1
        else if (sign < 0) red += 1
      }
      return {
        key: b.key,
        label: b.label,
        trades: b.trades.length,
        closed: b.closed.length,
        pnl: b.pnl,
        rSum: b.rSum,
        winRate: b.closed.length ? (b.wins / b.closed.length) * 100 : null,
        green,
        red,
      }
    })
  }, [trades, fmt.mode, fmt.privacy, tz])

  const handleDayClick = (key: string) => {
    const diff = Math.round(
      (Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8))) -
        Date.UTC(Number(todayKey.slice(0, 4)), Number(todayKey.slice(5, 7)) - 1, Number(todayKey.slice(8)))) /
        86400_000,
    )
    if (diff >= -6 && diff <= 0) {
      setView('day')
    } else {
      setDatePreset('custom', key, key)
      setView('trade')
    }
  }

  return (
    <div className="space-y-3">
      <ChartCard
        title="Monthly P&L Calendar"
        action={
          <span className="text-[10px] text-muted-foreground">
            {fmt.privacy ? 'daily R multiples' : 'daily net P&L'} · click a day to open it
          </span>
        }
      >
        {fmt.privacy ? (
          <RMonthCalendar data={calendarRData} onDayClick={handleDayClick} />
        ) : (
          <MonthlyCalendar data={calendarData} onDayClick={handleDayClick} />
        )}
      </ChartCard>

      <ChartCard
        title="Monthly Summary"
        bodyClassName="p-2"
        action={<span className="text-[10px] text-muted-foreground">{monthRows.length} months</span>}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-[10px]">Month</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Trades</TableHead>
              <TableHead className="h-8 text-[10px] text-right">{fmt.privacy ? 'R' : 'Net P&L'}</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Win Rate</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Green Days</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Red Days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...monthRows].reverse().map((row) => (
              <TableRow key={row.key}>
                <TableCell className="py-1.5 text-xs font-medium">{row.label}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{row.trades}</TableCell>
                <TableCell
                  className={cn(
                    'py-1.5 text-right num text-xs font-semibold',
                    pnlColorClass(fmt.privacy ? row.rSum : row.pnl),
                  )}
                >
                  {fmt.aggText(row.pnl, row.rSum, row.closed)}
                </TableCell>
                <TableCell className="py-1.5 text-right num text-xs">{formatPct(row.winRate)}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-emerald-500">{row.green}</TableCell>
                <TableCell className="py-1.5 text-right num text-xs text-red-500">{row.red}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ChartCard>
    </div>
  )
}
