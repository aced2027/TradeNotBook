'use client'

/**
 * Meridian Desk — interactive monthly trading calendar with weekly summaries.
 */

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { dayKeyInTz, monthGrid, monthKeyOf, parseDayKey, MONTH_NAMES, addDaysToKey } from '@/lib/meridian/time'
import { formatMoney, pnlColorClass } from '@/lib/meridian/format'
import { useJournal } from '@/lib/meridian/store'

export interface CalendarDayData {
  trades: number
  netPnl: number
}

export function MonthlyCalendar({
  data,
  onDayClick,
  selectedDay,
  height = 'auto',
}: {
  data: Record<string, CalendarDayData>
  onDayClick?: (dayKey: string) => void
  selectedDay?: string | null
  height?: string
}) {
  const tz = useJournal((s) => s.settings.timezone)
  const todayKey = useJournal((s) => s.todayKey)
  const [monthKey, setMonthKey] = useState(() => monthKeyOf(todayKey))

  const cells = useMemo(() => monthGrid(monthKey), [monthKey])
  const { y, m } = parseDayKey(`${monthKey}-01`)
  const monthName = `${MONTH_NAMES[m - 1]} ${y}`

  const monthCells = useMemo(() => monthGrid(monthKey).filter((c) => c.inMonth), [monthKey])

  return (
    <div style={height !== 'auto' ? { height, overflowY: 'auto' } : undefined} className="meridian-scroll">
      <div className="flex items-center justify-between mb-2">
        <div className="font-display font-bold text-sm">{monthName}</div>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" className="h-6 w-6" aria-label="Previous month" onClick={() => {
            const { y, m } = parseDayKey(`${monthKey}-01`)
            const nm = m === 1 ? 12 : m - 1
            const ny = m === 1 ? y - 1 : y
            setMonthKey(`${ny}-${String(nm).padStart(2, '0')}`)
          }}>
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" onClick={() => setMonthKey(monthKeyOf(todayKey))}>
            Today
          </Button>
          <Button variant="outline" size="icon" className="h-6 w-6" aria-label="Next month" onClick={() => {
            const { y, m } = parseDayKey(`${monthKey}-01`)
            const nm = m === 12 ? 1 : m + 1
            const ny = m === 12 ? y + 1 : y
            setMonthKey(`${ny}-${String(nm).padStart(2, '0')}`)
          }}>
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-8 gap-1">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Week'].map((d) => (
          <div key={d} className="text-center text-[9px] font-semibold uppercase tracking-wide text-muted-foreground pb-1">
            {d}
          </div>
        ))}

        {cells.map(({ key, inMonth }) => {
          const d = data[key]
          const isToday = key === todayKey
          const dayNum = Number(key.slice(8))
          const selected = selectedDay === key
          return (
            <button
              key={key}
              disabled={!inMonth}
              onClick={() => onDayClick?.(key)}
              className={cn(
                'relative rounded-md border min-h-11 px-1 py-1 flex flex-col items-center justify-center transition-colors text-center',
                inMonth ? 'border-border hover:border-foreground/40 cursor-pointer' : 'border-transparent opacity-30 cursor-default',
                d && d.trades > 0 && d.netPnl > 0 && 'border-emerald-500/40 bg-emerald-500/10',
                d && d.trades > 0 && d.netPnl < 0 && 'border-red-500/40 bg-red-500/10',
                d && d.trades > 0 && d.netPnl === 0 && 'bg-muted/50',
                selected && 'ring-2 ring-foreground ring-offset-1 ring-offset-card',
                isToday && 'ring-1 ring-emerald-500',
              )}
              title={d ? `${key}: ${d.trades} trades · ${formatMoney(d.netPnl, { sign: true })}` : key}
            >
              <span className={cn('num text-[10px]', isToday ? 'text-emerald-500 font-bold' : 'text-muted-foreground')}>
                {dayNum}
                {isToday ? ' •' : ''}
              </span>
              {d && d.trades > 0 && (
                <>
                  <span className={cn('num text-[10px] font-semibold leading-none', pnlColorClass(d.netPnl))}>
                    {formatMoney(d.netPnl, { sign: true, decimals: 0 })}
                  </span>
                  <span className="text-[8px] text-muted-foreground leading-none mt-0.5">{d.trades}t</span>
                </>
              )}
            </button>
          )
        })}

        {/* weekly summary column — 6 rows aligned to weeks */}
        {Array.from({ length: 6 }).map((_, wi) => {
          const weekCells = monthCells.slice(wi * 7, wi * 7 + 7)
          if (!weekCells.length) return <div key={`w${wi}`} />
          const weekPnl = weekCells.reduce((a, c) => a + (data[c.key]?.netPnl ?? 0), 0)
          const weekTrades = weekCells.reduce((a, c) => a + (data[c.key]?.trades ?? 0), 0)
          const hasData = weekTrades > 0
          return (
            <div
              key={`w${wi}`}
              className={cn(
                'rounded-md border min-h-11 px-1 py-1 flex flex-col items-center justify-center text-center',
                hasData ? 'border-border bg-muted/40' : 'border-transparent',
              )}
              title={`Week of ${weekCells[0]?.key}: ${formatMoney(weekPnl, { sign: true })} · ${weekTrades} trades`}
            >
              <span className={cn('num text-[10px] font-semibold leading-none', pnlColorClass(weekPnl))}>
                {hasData ? formatMoney(weekPnl, { sign: true, decimals: 0 }) : '—'}
              </span>
              {hasData && <span className="text-[8px] text-muted-foreground leading-none mt-0.5">Σ {weekTrades}t</span>}
            </div>
          )
        })}
      </div>
      <p className="mt-1.5 text-[10px] text-muted-foreground">
        Weekly summaries in the right column · {tz} · today {todayKey}
      </p>
    </div>
  )
}

/** Build calendar data map from enriched trades. */
export function buildCalendarData(
  trades: { dayKey: string; netPnl: number; outcome: string }[],
): Record<string, CalendarDayData> {
  const map: Record<string, CalendarDayData> = {}
  for (const t of trades) {
    const cur = map[t.dayKey] ?? { trades: 0, netPnl: 0 }
    cur.trades += 1
    cur.netPnl = Math.round((cur.netPnl + t.netPnl) * 100) / 100
    map[t.dayKey] = cur
  }
  return map
}

export { dayKeyInTz, addDaysToKey }
