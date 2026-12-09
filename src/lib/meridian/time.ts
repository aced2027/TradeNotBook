/**
 * Meridian Desk — timezone-aware date utilities.
 * All day-boundary logic flows through here so the Day View rollover,
 * monthly calendar, and date-range filters agree on "what day is it".
 */

const partsCache = new Map<string, Intl.DateTimeFormat>()

function fmt(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    })
    partsCache.set(tz, f)
  }
  return f
}

export interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number // 0=Sun … 6=Sat
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export function zonedParts(date: Date, tz: string): ZonedParts {
  const map: Record<string, string> = {}
  for (const p of fmt(tz).formatToParts(date)) map[p.type] = p.value
  return {
    year: +map.year,
    month: +map.month,
    day: +map.day,
    hour: +(map.hour === '24' ? '0' : map.hour),
    minute: +map.minute,
    second: +map.second,
    weekday: WEEKDAYS[map.weekday] ?? 0,
  }
}

/** Offset (minutes east of UTC) of `tz` at the given instant. */
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = zonedParts(date, tz)
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return (asUTC - date.getTime()) / 60000
}

/** Build a UTC Date from a wall-clock time in `tz` (DST-safe via iteration). */
export function zonedTimeToUtc(y: number, m: number, d: number, h: number, min: number, sec = 0, tz = 'UTC'): Date {
  const wall = Date.UTC(y, m - 1, d, h, min, sec)
  let ts = wall
  for (let i = 0; i < 3; i++) {
    const off = tzOffsetMinutes(new Date(ts), tz)
    ts = wall - off * 60000
  }
  return new Date(ts)
}

/** Local YYYY-MM-DD key for a timestamp in `tz`. */
export function dayKeyInTz(date: Date | string | number, tz: string): string {
  const p = zonedParts(new Date(date), tz)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function todayKeyInTz(tz: string): string {
  return dayKeyInTz(new Date(), tz)
}

/** Parse a YYYY-MM-DD key into {y,m,d}. */
export function parseDayKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split('-').map(Number)
  return { y, m, d }
}

/** Add n days (can be negative) to a YYYY-MM-DD key, staying in `tz` calendar. */
export function addDaysToKey(key: string, n: number, tz = 'UTC'): string {
  const { y, m, d } = parseDayKey(key)
  const base = zonedTimeToUtc(y, m, d, 12, 0, 0, tz)
  return dayKeyInTz(new Date(base.getTime() + n * 86400_000), tz)
}

/** Difference in calendar days between two keys (b - a). */
export function diffDaysBetweenKeys(a: string, b: string): number {
  const pa = parseDayKey(a)
  const pb = parseDayKey(b)
  const ta = Date.UTC(pa.y, pa.m - 1, pa.d)
  const tb = Date.UTC(pb.y, pb.m - 1, pb.d)
  return Math.round((tb - ta) / 86400_000)
}

/** Milliseconds until the next calendar midnight in `tz`. */
export function msUntilMidnight(tz: string): number {
  const now = new Date()
  const p = zonedParts(now, tz)
  const nextMidnightWall = Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 5)
  let ts = nextMidnightWall
  for (let i = 0; i < 3; i++) {
    const off = tzOffsetMinutes(new Date(ts), tz)
    ts = nextMidnightWall - off * 60000
  }
  return Math.max(1000, ts - now.getTime())
}

/** List the last n day keys (inclusive of today) in `tz`, oldest first. */
export function lastNDayKeys(n: number, tz: string): string[] {
  const today = todayKeyInTz(tz)
  const keys: string[] = []
  for (let i = n - 1; i >= 0; i--) keys.push(addDaysToKey(today, -i, tz))
  return keys
}

/* ------------------------------- formatting -------------------------------- */

const TIME_FMT_CACHE = new Map<string, Intl.DateTimeFormat>()

function timeFmt(tz: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = tz + JSON.stringify(opts)
  let f = TIME_FMT_CACHE.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts })
    TIME_FMT_CACHE.set(key, f)
  }
  return f
}

export function formatTimeInTz(date: Date | string, tz: string): string {
  return timeFmt(tz, { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(date))
}

export function formatDateInTz(date: Date | string, tz: string): string {
  return timeFmt(tz, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date))
}

export function formatDateTimeInTz(date: Date | string, tz: string): string {
  return timeFmt(tz, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(date))
}

export function formatWeekdayInTz(date: Date | string, tz: string): string {
  return timeFmt(tz, { weekday: 'short' }).format(new Date(date))
}

/** "Mon, Dec 2" style label for a day key. */
export function dayKeyLabel(key: string, tz = 'UTC', long = false): string {
  const { y, m, d } = parseDayKey(key)
  const date = zonedTimeToUtc(y, m, d, 12, 0, 0, tz)
  return timeFmt(tz, long ? { weekday: 'long', month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }).format(date)
}

export function dayKeyWeekday(key: string, tz = 'UTC'): string {
  const { y, m, d } = parseDayKey(key)
  const date = zonedTimeToUtc(y, m, d, 12, 0, 0, tz)
  return timeFmt(tz, { weekday: 'short' }).format(date)
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** First day key (Sunday) of the month containing `key`. */
export function startOfMonthKey(key: string): string {
  const { y, m } = parseDayKey(key)
  return `${y}-${String(m).padStart(2, '0')}-01`
}

export function monthKeyOf(key: string): string {
  return key.slice(0, 7)
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Build the 6x7 grid of day keys for a month calendar (Sunday start). */
export function monthGrid(monthKeyStr: string): { key: string; inMonth: boolean }[] {
  const [y, m] = monthKeyStr.split('-').map(Number)
  const first = zonedTimeToUtc(y, m, 1, 12, 0, 0, 'UTC')
  const startDow = first.getUTCDay()
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: { key: string; inMonth: boolean }[] = []
  const startMs = Date.UTC(y, m - 1, 1) - startDow * 86400_000
  for (let i = 0; i < 42; i++) {
    const d = new Date(startMs + i * 86400_000)
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    cells.push({ key: k, inMonth: d.getUTCMonth() + 1 === m })
  }
  return cells
}

/** ISO datetime-local input value for a timestamp in `tz`. */
export function toDatetimeLocalValue(date: Date | string, tz: string): string {
  const p = zonedParts(new Date(date), tz)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

/** Parse a datetime-local input value as wall-clock in `tz` → UTC Date ISO. */
export function fromDatetimeLocalValue(value: string, tz: string): string {
  const [datePart, timePart = '00:00'] = value.split('T')
  const [y, m, d] = datePart.split('-').map(Number)
  const [hh, mm] = timePart.split(':').map(Number)
  return zonedTimeToUtc(y, m, d, hh || 0, mm || 0, 0, tz).toISOString()
}
