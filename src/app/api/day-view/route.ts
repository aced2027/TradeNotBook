import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

/**
 * GET /api/day-view?tz=America/New_York
 * Server-computed 7-day rolling window used by the client for automatic
 * midnight rollover detection (client cross-checks this on focus/interval).
 */
export const GET = withApi({ route: 'GET /api/day-view' }, async (req) => {
  const url = new URL(req.url)
  let tz = url.searchParams.get('tz') || 'America/New_York'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
  } catch {
    tz = 'America/New_York'
  }

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const keyOf = (d: Date) => {
    const map: Record<string, string> = {}
    for (const p of fmt.formatToParts(d)) map[p.type] = p.value
    return `${map.year}-${map.month}-${map.day}`
  }

  const today = keyOf(new Date())
  const dayKeys: string[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    const probe = new Date(d.getTime() - i * 86400_000)
    dayKeys.push(keyOf(probe))
  }
  // ensure strictly descending unique keys anchored at today
  const unique = [...new Set([today, ...dayKeys.reverse()])].slice(-7).sort()

  const sinceMs = new Date(`${unique[0]}T00:00:00Z`).getTime() - 36 * 3600_000 // tz slack
  const trades = await db.trade.findMany({
    where: { entryTime: { gte: new Date(sinceMs) } },
    select: { entryTime: true, exitTime: true, commission: true, fees: true, swap: true, entryPrice: true, exitPrice: true, side: true, quantity: true, multiplier: true, symbol: true },
  })
  const notes = await db.notebookNote.findMany({
    where: { dayDate: { in: unique } },
    select: { dayDate: true },
  })
  const noteDays = new Set(notes.map((n) => n.dayDate))

  const days = unique.map((dayKey) => {
    const dayTrades = trades.filter((t) => keyOf(t.entryTime) === dayKey)
    let netPnl = 0
    for (const t of dayTrades) {
      if (t.exitPrice == null) continue
      const dir = t.side === 'LONG' ? 1 : -1
      const gross = (t.exitPrice - t.entryPrice) * dir * t.quantity * t.multiplier
      netPnl += gross - (t.commission + t.fees + t.swap)
    }
    return {
      dayKey,
      trades: dayTrades.length,
      netPnl: Math.round(netPnl * 100) / 100,
      hasNote: noteDays.has(dayKey),
    }
  })

  return NextResponse.json({ today, timezone: tz, serverTime: new Date().toISOString(), days })
})
