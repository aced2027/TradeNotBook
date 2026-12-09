'use client'

/**
 * Meridian Desk — privacy-mode monthly calendar.
 * Mirrors the shared MonthlyCalendar layout, but every cell renders R
 * multiples only: no dollar figure ever reaches the DOM while the workspace
 * display unit is "%" or "R" (Mentor Privacy Mode).
 */
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  dayKeyLabel,
  monthGrid,
  monthKeyOf,
  MONTH_NAMES,
  parseDayKey,
} from '@/lib/meridian/time'
import { formatSigned, pnlColorClass } from '@/lib/meridian/format'
import { useJournal } from '@/lib/meridian/store'

export interface PrivacyDayData {
  trades: number
  r: number
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function PrivacyCalendar({
  data,
  onDayClick,
}: {
  data: Record<string, PrivacyDayData>
  onDayClick?: (dayKey: string) => void
}) {
  const todayKey = useJournal((s) => s.todayKey)
  const tz = useJournal((s) => s.settings.timezone)
  const [monthKey, setMonthKey] = useState(() => monthKeyOf(todayKey))

  const cells = useMemo(() => monthGrid(monthKey), [monthKey])
  const { y, m } = parseDayKey(`${monthKey}-01`)

  const shiftMonth = (delta: number) => {
    const p = parseDayKey(`${monthKey}-01`)
    const nm = delta < 0 ? (p.m === 1 ? 12 : p.m - 1) : p.m === 12 ? 1 : p.m + 1
    const ny = delta < 0 ? (p.m === 1 ? p.y - 1 : p.y) : p.m === 12 ? p.y + 1 : p.y
    setMonthKey(`${ny}-${String(nm).padStart(2, '0')}`)
  }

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
            onClick={() => shiftMonth(-1)}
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
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_HEADERS.map((d) => (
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
          const isPast = key <= todayKey
          return (
            <button
              key={key}
              disabled={!inMonth}
              onClick={() => onDayClick?.(key)}
              title={
                d
                  ? `${dayKeyLabel(key, tz, true)} · ${d.trades} trades · ${formatSigned(d.r, 2, 'R')}`
                  : `${dayKeyLabel(key, tz, true)}${isPast ? '' : ' (upcoming)'}`
              }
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
            >
              <span className={cn('num text-[10px]', isToday ? 'text-emerald-500 font-bold' : 'text-muted-foreground')}>
                {Number(key.slice(8))}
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
      </div>
      <p className="mt-1.5 text-[10px] text-muted-foreground">
        Privacy mode — daily R multiples · {tz} · today {todayKey}
      </p>
    </div>
  )
}
