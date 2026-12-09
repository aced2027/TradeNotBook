'use client'

/**
 * Meridian Desk — dashboard activity cards.
 * Left: the latest 8 fills (any status) — click opens the global trade drawer.
 * Right: open positions ("Backtest Positions") with MFE/MAE context, an
 * execution-path sparkline and a shortcut into the trade report.
 */
import { useMemo } from 'react'
import { ArrowDownRight, ArrowUpRight, Inbox, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard, Sparkline } from '@/components/meridian/charts/svg-charts'
import { pickPnl } from '@/lib/meridian/calc'
import {
  formatMoney,
  formatPrice,
  formatSigned,
  formatTradePnl,
  pnlColorClass,
} from '@/lib/meridian/format'
import type { DisplayUnit, MetricTrade, PnlMode } from '@/lib/meridian/types'

/* ------------------------------ recent trades ------------------------------ */

export function RecentTradesCard({
  trades,
  unit,
  mode,
  onSelect,
}: {
  trades: MetricTrade[]
  unit: DisplayUnit
  mode: PnlMode
  onSelect: (id: string) => void
}) {
  const recent = useMemo(
    () =>
      [...trades]
        .sort((a, b) => (a.entryTime > b.entryTime ? -1 : a.entryTime < b.entryTime ? 1 : 0))
        .slice(0, 8),
    [trades],
  )

  return (
    <ChartCard
      title="Recent Trades"
      bodyClassName="p-2"
      action={<span className="text-[10px] text-muted-foreground">latest 8</span>}
    >
      {recent.length === 0 ? (
        <div className="py-8 text-center text-xs text-muted-foreground">No trades in the current range.</div>
      ) : (
        <div className="divide-y divide-border">
          {recent.map((t) => (
            <button
              key={t.id}
              onClick={() => onSelect(t.id)}
              className="w-full flex items-center gap-2 px-2 py-2 text-left rounded-sm hover:bg-muted/40 transition-colors"
              title={`${t.symbol} ${t.side} · ${t.session} · ${t.dayKey}`}
            >
              <Badge variant="outline" className="num font-semibold text-[11px]">
                {t.symbol}
              </Badge>
              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
                {t.side === 'LONG' ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3" />
                )}
                {t.side}
              </span>
              <span className="text-[11px] text-muted-foreground truncate">{t.session}</span>
              {t.outcome === 'open' && (
                <span className="rounded border border-border bg-muted/50 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-muted-foreground shrink-0">
                  open
                </span>
              )}
              <span className="ml-auto flex items-baseline gap-2 shrink-0">
                <span className={cn('num text-xs font-semibold', pnlColorClass(pickPnl(t, mode)))}>
                  {formatTradePnl(t, unit, mode)}
                </span>
                <span className="num text-[10px] text-muted-foreground w-14 text-right">
                  {t.rMultiple != null ? formatSigned(t.rMultiple, 2, 'R') : '— R'}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </ChartCard>
  )
}

/* ----------------------------- open positions ------------------------------ */

export function OpenPositionsCard({
  trades,
  privacy,
  onReview,
  onLogTrade,
}: {
  trades: MetricTrade[]
  privacy: boolean
  onReview: (tradeId: string) => void
  onLogTrade: () => void
}) {
  const open = useMemo(
    () =>
      trades
        .filter((t) => t.outcome === 'open')
        .sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1)),
    [trades],
  )

  return (
    <ChartCard
      title="Backtest Positions"
      bodyClassName="p-2"
      action={
        <span className="text-[10px] text-muted-foreground">
          {open.length} open{privacy ? ' · R view' : ''}
        </span>
      }
    >
      {open.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center">
          <Inbox className="h-6 w-6 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">No open positions right now.</p>
          <Button variant="outline" size="sm" onClick={onLogTrade}>
            <Plus className="h-3.5 w-3.5" />
            Log your first position
          </Button>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-[10px]">Symbol</TableHead>
              <TableHead className="h-8 text-[10px]">Side</TableHead>
              <TableHead className="h-8 text-[10px] text-right hidden sm:table-cell">Qty</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Entry</TableHead>
              <TableHead className="h-8 text-[10px] text-right">MFE / MAE</TableHead>
              <TableHead className="h-8 text-[10px] hidden md:table-cell">Path</TableHead>
              <TableHead className="h-8 text-[10px] text-right">Review</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {open.map((t) => {
              // execution path: real fills first; a single fill renders flat
              const fills = t.executions
                .filter((e) => e.kind === 'ENTRY' || e.kind === 'PARTIAL' || e.kind === 'EXIT')
                .map((e) => e.price)
              const spark = fills.length >= 2 ? fills : [t.entryPrice, fills[0] ?? t.entryPrice]
              const mfeR = t.riskAmount > 0 ? t.mfe / t.riskAmount : null
              const maeR = t.riskAmount > 0 ? -t.mae / t.riskAmount : null
              return (
                <TableRow key={t.id}>
                  <TableCell className="py-1.5">
                    <Badge variant="outline" className="num font-semibold text-[11px]">
                      {t.symbol}
                    </Badge>
                  </TableCell>
                  <TableCell className="py-1.5 text-[10px] text-muted-foreground whitespace-nowrap">
                    {t.side === 'LONG' ? (
                      <ArrowUpRight className="h-3 w-3 inline mr-0.5" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3 inline mr-0.5" />
                    )}
                    {t.side}
                  </TableCell>
                  <TableCell className="py-1.5 text-right num text-xs hidden sm:table-cell">
                    {t.quantity}
                  </TableCell>
                  <TableCell className="py-1.5 text-right num text-xs whitespace-nowrap">
                    {formatPrice(t.entryPrice, t.tickSize)}
                  </TableCell>
                  <TableCell className="py-1.5 text-right whitespace-nowrap">
                    <span className="num text-[11px] text-emerald-500">
                      {privacy
                        ? mfeR != null
                          ? formatSigned(mfeR, 1, 'R')
                          : '—'
                        : formatMoney(t.mfe, { sign: true, decimals: 0 })}
                    </span>
                    <span className="text-muted-foreground"> / </span>
                    <span className="num text-[11px] text-red-500">
                      {privacy
                        ? maeR != null
                          ? formatSigned(maeR, 1, 'R')
                          : '—'
                        : formatMoney(-t.mae, { decimals: 0 })}
                    </span>
                  </TableCell>
                  <TableCell className="py-1.5 hidden md:table-cell">
                    <Sparkline values={spark} width={80} height={22} />
                  </TableCell>
                  <TableCell className="py-1.5 text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      onClick={() => onReview(t.id)}
                    >
                      Review
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </ChartCard>
  )
}
