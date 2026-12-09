/**
 * Meridian Desk — display formatting.
 * Display Units: $ % R Ticks Pips Pts. "%" and "R" act as Mentor Privacy Mode
 * and mask dollar figures across every view.
 */
import type { DisplayUnit, MetricTrade, PnlMode } from './types'
import { pickPnl } from './calc'

export const UNITS: DisplayUnit[] = ['$', '%', 'R', 'Ticks', 'Pips', 'Pts']

export const isPrivacyMode = (unit: DisplayUnit) => unit === '%' || unit === 'R'

export function formatMoney(v: number | null | undefined, opts?: { sign?: boolean; decimals?: number }): string {
  if (v == null || Number.isNaN(v)) return '—'
  const sign = opts?.sign ?? false
  const dec = opts?.decimals ?? 2
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })
  const prefix = v < 0 ? '-$' : sign ? '+$' : '$'
  return `${prefix}${abs}`
}

export function formatSigned(v: number | null | undefined, decimals = 2, suffix = ''): string {
  if (v == null || Number.isNaN(v)) return '—'
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}${abs}${suffix}`
}

export function formatNum(v: number | null | undefined, decimals = 2): string {
  if (v == null || Number.isNaN(v)) return '—'
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

export function formatPf(v: number | null): string {
  if (v == null) return '—'
  if (v === Infinity) return '∞'
  return v.toFixed(2)
}

export function formatPct(v: number | null | undefined, decimals = 1): string {
  if (v == null || Number.isNaN(v)) return '—'
  return `${v.toFixed(decimals)}%`
}

/**
 * Format a trade P&L in the active display unit.
 * % and R never leak dollar amounts (Mentor Privacy Mode).
 */
export function formatTradePnl(t: MetricTrade, unit: DisplayUnit, mode: PnlMode): string {
  const pnl = pickPnl(t, mode)
  switch (unit) {
    case '$':
      return formatMoney(pnl, { sign: true })
    case '%':
      return t.returnPct != null ? formatSigned(t.returnPct, 2, '%') : '—'
    case 'R':
      return t.rMultiple != null ? formatSigned(t.rMultiple, 2, 'R') : '—'
    case 'Ticks':
      return t.ticks != null ? formatSigned(t.ticks, 1, ' t') : '—'
    case 'Pips':
      return t.pips != null ? formatSigned(t.pips, 1, ' p') : '—'
    case 'Pts':
      return formatSigned(t.points, 2, ' pts')
    default:
      return formatMoney(pnl, { sign: true })
  }
}

/** Format an aggregate P&L number (no trade context) in the active unit. */
export function formatAggregatePnl(
  dollarPnl: number,
  unit: DisplayUnit,
  ctx?: { rTotal?: number | null; tradeCount?: number },
): string {
  switch (unit) {
    case '$':
      return formatMoney(dollarPnl, { sign: true })
    case '%': {
      const r = ctx?.rTotal
      if (r != null) return `${formatSigned(r / Math.max(ctx?.tradeCount ?? 1, 1), 2, '% avg')}`
      return '—'
    }
    case 'R':
      return ctx?.rTotal != null ? formatSigned(ctx.rTotal, 2, 'R') : '—'
    case 'Ticks':
    case 'Pips':
    case 'Pts':
      // aggregates fall back to $ for these units unless caller converts
      return formatMoney(dollarPnl, { sign: true })
    default:
      return formatMoney(dollarPnl, { sign: true })
  }
}

export function pnlColorClass(v: number | null | undefined): string {
  if (v == null || v === 0) return 'text-zinc-500'
  return v > 0 ? 'text-emerald-500' : 'text-red-500'
}

export function formatDuration(minutes: number | null): string {
  if (minutes == null) return '—'
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

export function formatPrice(v: number | null | undefined, tickSize = 0.01): string {
  if (v == null || Number.isNaN(v)) return '—'
  const decimals = tickSize >= 1 ? 0 : tickSize >= 0.1 ? 1 : tickSize >= 0.01 ? 2 : tickSize >= 0.001 ? 3 : tickSize >= 0.0001 ? 4 : 5
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

export function formatVolume(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function formatBytes(b: number): string {
  if (b <= 0) return '—'
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}
