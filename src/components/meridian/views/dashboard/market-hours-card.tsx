'use client'

/**
 * TradeNotBook — Market Hours widget (dashboard, top-right rail).
 *
 * Live exchange clock for the world's major equities venues: open/closed
 * status, the exchange's local wall-clock time and a second-accurate
 * countdown to the next open or close. Weekend rollover is handled
 * (Friday after the close counts down to Monday's open); exchange
 * holidays are not modelled.
 *
 * Renders time-independent placeholders until mount so server and client
 * markup match (no hydration mismatch on live clocks).
 */

import { useMemo, useSyncExternalStore } from 'react'
import { Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MarketDef {
  id: string
  city: string
  exchange: string
  tz: string
  /** session bounds in the exchange's local time, [hour, minute] */
  open: [number, number]
  close: [number, number]
}

const MARKETS: MarketDef[] = [
  { id: 'nyse', city: 'New York', exchange: 'NYSE', tz: 'America/New_York', open: [9, 30], close: [16, 0] },
  { id: 'lse', city: 'London', exchange: 'LSE', tz: 'Europe/London', open: [8, 0], close: [16, 30] },
  { id: 'nse', city: 'Mumbai', exchange: 'NSE', tz: 'Asia/Kolkata', open: [9, 15], close: [15, 30] },
  { id: 'tse', city: 'Tokyo', exchange: 'TSE', tz: 'Asia/Tokyo', open: [9, 0], close: [15, 0] },
  { id: 'asx', city: 'Sydney', exchange: 'ASX', tz: 'Australia/Sydney', open: [10, 0], close: [16, 0] },
]

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

const pad = (n: number) => String(n).padStart(2, '0')

/* Intl formatters are expensive — one per timezone, cached at module scope. */
const fmtCache = new Map<string, Intl.DateTimeFormat>()
function zonedFormatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    fmtCache.set(tz, f)
  }
  return f
}

interface MarketStatus {
  open: boolean
  /** seconds until the close (open) or the next open (closed) */
  secondsLeft: number
  /** exchange-local wall clock, "HH:MM" */
  localTime: string
  /** day label when the next open is on a later day, e.g. "Mon" */
  opensDay: string | null
}

function computeStatus(def: MarketDef, now: Date): MarketStatus {
  const parts: Record<string, string> = {}
  for (const p of zonedFormatter(def.tz).formatToParts(now)) parts[p.type] = p.value
  const dayIdx = WEEKDAYS[parts.weekday] ?? 0
  const h = Number(parts.hour) % 24
  const m = Number(parts.minute)
  const s = Number(parts.second)
  const secsNow = h * 3600 + m * 60 + s
  const secsOpen = def.open[0] * 3600 + def.open[1] * 60
  const secsClose = def.close[0] * 3600 + def.close[1] * 60
  const localTime = `${pad(h)}:${pad(m)}`
  const isWeekday = dayIdx >= 1 && dayIdx <= 5

  /* live session */
  if (isWeekday && secsNow >= secsOpen && secsNow < secsClose) {
    return { open: true, secondsLeft: secsClose - secsNow, localTime, opensDay: null }
  }

  /* before today's open */
  if (isWeekday && secsNow < secsOpen) {
    return { open: false, secondsLeft: secsOpen - secsNow, localTime, opensDay: null }
  }

  /* after the close or on a weekend — count down to the next trading day's open */
  let ahead = 1
  for (;;) {
    const next = (dayIdx + ahead) % 7
    if (next >= 1 && next <= 5) break
    ahead++
  }
  return {
    open: false,
    secondsLeft: ahead * 86400 + secsOpen - secsNow,
    localTime,
    opensDay: DAY_NAMES[(dayIdx + ahead) % 7] ?? null,
  }
}

/** "6h 03m 31s" style countdown; rolls to days when the open is far out. */
function formatCountdown(total: number): string {
  const t = Math.max(0, Math.floor(total))
  const d = Math.floor(t / 86400)
  const h = Math.floor((t % 86400) / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${pad(s)}s`
  return `${m}m ${pad(s)}s`
}

/* ------------------------------ ticking clock ------------------------------ */

/**
 * Shared 1-second clock store (useSyncExternalStore). One interval serves
 * every mounted card; the server snapshot is null so server and hydration
 * markup match — live clocks only start after mount.
 */
const clockListeners = new Set<() => void>()
let clockCurrent: Date | null = null
let clockInterval: ReturnType<typeof setInterval> | null = null

function clockSubscribe(onStoreChange: () => void): () => void {
  clockListeners.add(onStoreChange)
  if (clockInterval === null) {
    clockCurrent = new Date()
    clockInterval = setInterval(() => {
      clockCurrent = new Date()
      for (const listener of clockListeners) listener()
    }, 1000)
  }
  return () => {
    clockListeners.delete(onStoreChange)
    if (clockListeners.size === 0 && clockInterval !== null) {
      clearInterval(clockInterval)
      clockInterval = null
    }
  }
}

function clockSnapshot(): Date | null {
  if (clockCurrent === null) clockCurrent = new Date()
  return clockCurrent
}

const clockServerSnapshot = (): Date | null => null

function useClock(): Date | null {
  return useSyncExternalStore(clockSubscribe, clockSnapshot, clockServerSnapshot)
}

/* --------------------------------- widget ---------------------------------- */

export function MarketHoursCard({ className }: { className?: string }) {
  /* null until mount — keeps SSR markup free of live clocks (hydration-safe) */
  const now = useClock()

  const rows = useMemo(
    () =>
      now
        ? MARKETS.map((def) => ({ def, ...computeStatus(def, now) }))
        : MARKETS.map((def) => ({
            def,
            open: false,
            secondsLeft: 0,
            localTime: '--:--',
            opensDay: null,
          })),
    [now],
  )
  const ready = now !== null
  const openCount = rows.filter((r) => r.open).length

  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-card p-3 sm:p-4 flex flex-col gap-2 min-w-0',
        className,
      )}
      aria-label="Market hours"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Market Hours
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              openCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400',
            )}
          />
          {ready ? `${openCount}/${rows.length} open` : 'syncing…'}
        </span>
      </div>

      <div className="flex-1 flex flex-col justify-around gap-0.5">
        {rows.map(({ def, open, secondsLeft, localTime, opensDay }) => (
          <div
            key={def.id}
            className="flex items-center gap-2.5 rounded-md px-1 py-1.5 transition-colors hover:bg-sidebar-accent/50"
            title={`${def.exchange} session ${def.open[0]}:${pad(def.open[1])}–${def.close[0]}:${pad(def.close[1])} exchange-local · Mon–Fri (holidays excluded)`}
          >
            {open ? (
              <Sun className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold leading-tight truncate">{def.city}</div>
              <div className="num text-[10px] text-muted-foreground leading-tight">
                {def.exchange} · {localTime}
              </div>
            </div>
            <div className="ml-auto text-right shrink-0">
              <div
                className={cn(
                  'num text-[11px] font-bold leading-tight tabular-nums',
                  open ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
                )}
              >
                {ready ? formatCountdown(secondsLeft) : '--:--'}
              </div>
              <div className="text-[9px] uppercase tracking-wide text-muted-foreground/80 leading-tight">
                {open ? 'closes in' : opensDay ? `opens ${opensDay}` : 'opens in'}
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[9px] text-muted-foreground/70 border-t border-border pt-1.5">
        Exchange-local hours · Mon–Fri · holidays not included
      </p>
    </div>
  )
}
