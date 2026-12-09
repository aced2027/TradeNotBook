'use client'

/**
 * Meridian Desk — composite performance score card.
 * 6-axis radar (Win % · Profit Factor · Avg Win/Loss · Recovery Factor ·
 * Max Drawdown · Consistency) with the overall 0–100 score and a methodology
 * dialog. In privacy mode the Max Drawdown axis detail is re-expressed in R
 * so no dollar figure leaks.
 */
import { useMemo, useState } from 'react'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ChartCard, RadarChart } from '@/components/meridian/charts/svg-charts'
import { compositeScore } from '@/lib/meridian/calc'
import type { MetricTrade, PnlMode } from '@/lib/meridian/types'

const AXES_FORMULAS: { label: string; formula: string }[] = [
  {
    label: 'Win %',
    formula: 'Trade win rate scaled from 20%–80% onto 0–100. Below 20% scores 0; above 80% scores 100.',
  },
  {
    label: 'Profit Factor',
    formula: 'Gross profit ÷ gross loss, scaled from 0.5–2.5 onto 0–100.',
  },
  {
    label: 'Avg Win/Loss',
    formula: 'Average winner ÷ average loser, scaled from 0.3–2.5 onto 0–100.',
  },
  {
    label: 'Recovery Factor',
    formula: 'Net P&L ÷ |max drawdown|, scaled from −1 to +8 onto 0–100.',
  },
  {
    label: 'Max Drawdown',
    formula: 'Inverse drawdown severity: 1 − (|max DD| ÷ 0.75 × gross profit). Shallower drawdowns score higher.',
  },
  {
    label: 'Consistency',
    formula: 'Inverse coefficient of variation of daily P&L (stdev ÷ |mean|) — lower relative variance in daily results scores higher.',
  },
]

/** Compact radar labels — long ones clip at the SVG edge in the shared RadarChart. */
const RADAR_LABELS: Record<string, string> = {
  'Win %': 'Win %',
  'Profit Factor': 'PF',
  'Avg Win/Loss': 'W/L',
  'Recovery Factor': 'Recovery',
  'Max Drawdown': 'Max DD',
  Consistency: 'Consist.',
}

export function CompositeScoreCard({
  trades,
  mode,
  privacy,
  privacyDd,
}: {
  trades: MetricTrade[]
  mode: PnlMode
  privacy: boolean
  privacyDd: number | null
}) {
  const [open, setOpen] = useState(false)

  const score = useMemo(() => compositeScore(trades, mode), [trades, mode])

  const axes = useMemo(
    () =>
      privacy
        ? score.axes.map((a) =>
            a.label === 'Max Drawdown'
              ? {
                  ...a,
                  detail:
                    privacyDd != null
                      ? `−${Math.abs(privacyDd).toFixed(2)}R max DD`
                      : 'max DD masked',
                }
              : a,
          )
        : score.axes,
    [score, privacy, privacyDd],
  )

  const radarAxes = useMemo(
    () => axes.map((a) => ({ ...a, label: RADAR_LABELS[a.label] ?? a.label })),
    [axes],
  )

  const grade =
    score.overall >= 80
      ? 'Excellent'
      : score.overall >= 60
        ? 'Good'
        : score.overall >= 40
          ? 'Fair'
          : 'Needs work'

  return (
    <ChartCard
      title="Composite Performance Score"
      action={
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground"
          aria-label="Composite score methodology"
          onClick={() => setOpen(true)}
        >
          <Info className="h-4 w-4" />
        </Button>
      }
    >
      <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
        <div className="flex flex-row sm:flex-col items-center gap-2 sm:gap-0.5 shrink-0">
          <div className="num font-display text-4xl font-bold leading-none">{score.overall}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">of 100</div>
          <Badge
            className={cn(
              'mt-0 sm:mt-1.5 text-[10px]',
              score.overall >= 60
                ? 'border-emerald-500/40 text-emerald-500'
                : score.overall >= 40
                  ? 'text-muted-foreground'
                  : 'border-red-500/40 text-red-500',
            )}
          >
            {grade}
          </Badge>
        </div>
        <RadarChart axes={radarAxes} size={250} className="flex-1" />
      </div>

      <ul className="mt-2 space-y-1">
        {axes.map((a) => (
          <li key={a.label} className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="text-muted-foreground truncate">{a.label}</span>
            <span className="flex items-baseline gap-2 shrink-0">
              <span className="num text-muted-foreground">{a.detail}</span>
              <span
                className={cn(
                  'num font-semibold w-7 text-right',
                  a.score >= 60 ? 'text-emerald-500' : a.score >= 40 ? '' : 'text-red-500',
                )}
              >
                {a.score}
              </span>
            </span>
          </li>
        ))}
      </ul>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Composite Score Methodology</DialogTitle>
            <DialogDescription>
              Each axis maps a raw performance statistic onto a 0–100 scale, so strengths and weaknesses are
              directly comparable. Scores are computed from the currently filtered trade set.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            {AXES_FORMULAS.map((a) => (
              <div key={a.label} className="grid gap-0.5">
                <div className="text-xs font-semibold">{a.label}</div>
                <div className="text-xs text-muted-foreground">{a.formula}</div>
              </div>
            ))}
            <div className="rounded-md border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Overall</span> — the arithmetic mean of the six
              axis scores.
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </ChartCard>
  )
}
