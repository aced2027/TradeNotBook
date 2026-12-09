'use client'

/**
 * Meridian Desk — Strategies (Playbooks) view.
 * Full-book strategy analytics: performance ranking over the entire history,
 * playbook cards, multi-strategy equity comparison and rule-adherence
 * analytics (worst first). Rankings deliberately use ALL trades — not the
 * workspace date filter — so leaderboards cover the whole book.
 *
 * Mentor Privacy Mode: when the display unit is "%" or "R", every dollar
 * figure is masked — R-multiple sums (or average % returns) replace dollar
 * P&L in tables, cards, sparklines and comparison curves.
 */

import { useMemo, useState } from 'react'
import { ArrowRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ChartCard, MultiLineChart, Sparkline } from '@/components/meridian/charts/svg-charts'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import { groupStats, pickPnl, round2, type GroupStat } from '@/lib/meridian/calc'
import {
  formatMoney,
  formatPct,
  formatPf,
  formatSigned,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import type {
  DisplayUnit,
  MetricTrade,
  PnlMode,
  PlaybookDTO,
} from '@/lib/meridian/types'
import { StrategyEditorDialog } from './strategies/strategy-editor-dialog'

/** Comparison series palette (monochrome zinc + the emerald/red accents). */
const SERIES_PALETTE = ['#10b981', '#a1a1aa', '#f59e0b', '#ef4444', '#71717a', '#d4d4d8']

/* -------------------------------- helpers ---------------------------------- */

/** Chronological cumulative value series (R multiples when masking dollars). */
function cumulativeSeries(trades: MetricTrade[], mode: PnlMode, useR: boolean): number[] {
  const sorted = [...trades].sort((a, b) => (a.entryTime < b.entryTime ? -1 : 1))
  const out: number[] = []
  let cum = 0
  for (const t of sorted) {
    if (useR) {
      if (t.rMultiple == null) continue
      cum += t.rMultiple
    } else {
      cum += pickPnl(t, mode)
    }
    out.push(round2(cum))
  }
  return out
}

/** Rule-check adherence across a set of trades. */
function adherenceOf(trades: MetricTrade[]): { passed: number; total: number } {
  let passed = 0
  let total = 0
  for (const t of trades) {
    for (const c of t.ruleChecks) {
      total += 1
      if (c.passed) passed += 1
    }
  }
  return { passed, total }
}

/** Privacy-aware aggregate P&L for a set of trades (mirrors dashboard masking). */
function pnlDisplay(
  trades: MetricTrade[],
  statPnl: number,
  mode: PnlMode,
  unit: DisplayUnit,
): { text: string; sign: number } {
  if (isPrivacyMode(unit)) {
    const rTrades = trades.filter((t) => t.rMultiple != null)
    if (unit === 'R') {
      let totalR = 0
      for (const t of rTrades) totalR += t.rMultiple ?? 0
      return { text: formatSigned(round2(totalR), 2, 'R'), sign: totalR }
    }
    const rets: number[] = []
    for (const t of trades) {
      if (t.outcome !== 'open' && t.returnPct != null) rets.push(t.returnPct)
    }
    if (!rets.length) return { text: '—', sign: 0 }
    let sum = 0
    for (const r of rets) sum += r
    const avg = sum / rets.length
    return { text: formatSigned(round2(avg), 2, '% avg'), sign: avg }
  }
  return { text: formatMoney(statPnl, { sign: true }), sign: statPnl }
}

/** Adherence bar color: emerald when disciplined, amber when slipping, red when broken. */
function adherenceColor(rate: number): string {
  if (rate >= 85) return '#10b981'
  if (rate >= 60) return '#f59e0b'
  return '#ef4444'
}

function CategoryChip({ category }: { category: string }) {
  return (
    <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
      {category || 'Uncategorized'}
    </Badge>
  )
}

interface RankedRow {
  playbook: PlaybookDTO
  stat: GroupStat
}

interface RuleRow {
  playbookName: string
  category: string
  text: string
  checks: number
  passed: number
  passRate: number | null
}

/* ---------------------------------- view ----------------------------------- */

export function StrategiesView() {
  const all = useAllTrades() // full history — rankings ignore date filters
  const playbooks = useJournal((s) => s.playbooks)
  const mode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const setFilters = useJournal((s) => s.setFilters)
  const setView = useJournal((s) => s.setView)
  const deletePlaybook = useJournal((s) => s.deletePlaybook)

  const privacy = isPrivacyMode(unit)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<PlaybookDTO | null>(null)
  /** null → auto-select the top 3 by net P&L */
  const [compareIds, setCompareIds] = useState<string[] | null>(null)

  /* ------------------------------ derived data ----------------------------- */

  const tradesByPlaybook = useMemo(() => {
    const map = new Map<string, MetricTrade[]>()
    for (const t of all) {
      if (!t.playbookId) continue
      const arr = map.get(t.playbookId) ?? []
      arr.push(t)
      map.set(t.playbookId, arr)
    }
    return map
  }, [all])

  const statsById = useMemo(() => {
    const map = new Map<string, GroupStat>()
    for (const g of groupStats(all, (t) => t.playbookId, mode)) map.set(g.key, g)
    return map
  }, [all, mode])

  const unassigned = useMemo(() => all.filter((t) => !t.playbookId), [all])
  const unassignedStat = useMemo(
    () => groupStats(all, (t) => (t.playbookId ? null : '__none__'), mode)[0] ?? null,
    [all, mode],
  )

  /** playbooks with at least one trade, ranked by net P&L desc */
  const ranked = useMemo<RankedRow[]>(() => {
    const rows: RankedRow[] = []
    for (const p of playbooks) {
      const stat = statsById.get(p.id)
      if (stat && stat.trades > 0) rows.push({ playbook: p, stat })
    }
    rows.sort((a, b) => b.stat.pnl - a.stat.pnl)
    return rows
  }, [playbooks, statsById])

  const adherenceById = useMemo(() => {
    const map = new Map<string, { passed: number; total: number }>()
    for (const [id, trades] of tradesByPlaybook) map.set(id, adherenceOf(trades))
    return map
  }, [tradesByPlaybook])

  const sparkById = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const [id, trades] of tradesByPlaybook) map.set(id, cumulativeSeries(trades, mode, privacy))
    return map
  }, [tradesByPlaybook, mode, privacy])

  /** stable palette index per playbook id (ranked order first) */
  const paletteIndexById = useMemo(() => {
    const map = new Map<string, number>()
    const orderedIds: string[] = []
    for (const r of ranked) orderedIds.push(r.playbook.id)
    for (const p of playbooks) {
      if (!orderedIds.includes(p.id)) orderedIds.push(p.id)
    }
    orderedIds.forEach((id, i) => map.set(id, i % SERIES_PALETTE.length))
    return map
  }, [ranked, playbooks])

  const compareSelection = useMemo(() => {
    const auto = compareIds ?? ranked.slice(0, 3).map((r) => r.playbook.id)
    const known = new Set(playbooks.map((p) => p.id))
    return auto.filter((id) => known.has(id))
  }, [compareIds, ranked, playbooks])

  const toggleCompare = (id: string) => {
    const next = compareSelection.includes(id)
      ? compareSelection.filter((x) => x !== id)
      : [...compareSelection, id]
    setCompareIds(next)
  }

  const compareSeries = useMemo(() => {
    const used = new Set<string>()
    const series: { name: string; color: string; points: { label: string; value: number }[] }[] = []
    for (const id of compareSelection) {
      const p = playbooks.find((x) => x.id === id)
      if (!p) continue
      const values = cumulativeSeries(tradesByPlaybook.get(id) ?? [], mode, privacy)
      if (!values.length) continue
      let name = p.name
      let suffix = 2
      while (used.has(name)) {
        name = `${p.name} (${suffix})`
        suffix += 1
      }
      used.add(name)
      const color = SERIES_PALETTE[paletteIndexById.get(id) ?? 0]
      const points: { label: string; value: number }[] = []
      values.forEach((v, i) => points.push({ label: `#${i + 1}`, value: v }))
      series.push({ name, color, points })
    }
    return series
  }, [compareSelection, playbooks, tradesByPlaybook, mode, privacy, paletteIndexById])

  /** every rule joined with its check history across the whole book */
  const ruleRows = useMemo<RuleRow[]>(() => {
    const checksByRule = new Map<string, { checks: number; passed: number }>()
    for (const t of all) {
      for (const c of t.ruleChecks) {
        const cur = checksByRule.get(c.ruleId) ?? { checks: 0, passed: 0 }
        cur.checks += 1
        if (c.passed) cur.passed += 1
        checksByRule.set(c.ruleId, cur)
      }
    }
    const rows: RuleRow[] = []
    for (const p of playbooks) {
      for (const r of p.rules) {
        const agg = checksByRule.get(r.id)
        rows.push({
          playbookName: p.name,
          category: r.category,
          text: r.text,
          checks: agg?.checks ?? 0,
          passed: agg?.passed ?? 0,
          passRate: agg && agg.checks > 0 ? (agg.passed / agg.checks) * 100 : null,
        })
      }
    }
    rows.sort((a, b) => {
      if (a.passRate == null && b.passRate == null) return a.text < b.text ? -1 : 1
      if (a.passRate == null) return 1
      if (b.passRate == null) return -1
      if (a.passRate === b.passRate) return a.text < b.text ? -1 : 1
      return a.passRate - b.passRate
    })
    return rows
  }, [all, playbooks])

  const totalRules = ruleRows.length
  const checkedRules = ruleRows.filter((r) => r.checks > 0).length

  /* ------------------------------- empty state ------------------------------ */

  if (playbooks.length === 0) {
    return (
      <div className="meridian-scroll flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6">
        <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border meridian-grid-bg p-8 text-center">
          <div className="rounded-full border border-border bg-card p-4">
            <Plus className="h-7 w-7 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold">No strategies yet</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Codify your edge as playbooks: setup, context, risk and management rules. Every trade
              you assign gets graded against its rule checklist.
            </p>
          </div>
          <Button
            onClick={() => {
              setEditing(null)
              setEditorOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            New Strategy
          </Button>
        </div>
        <StrategyEditorDialog open={editorOpen} playbook={editing} onOpenChange={setEditorOpen} />
      </div>
    )
  }

  /* --------------------------------- render --------------------------------- */

  const pnlLabel = privacy ? (unit === 'R' ? 'Total R' : 'Avg Return') : mode === 'net' ? 'Net P&L' : 'Gross P&L'

  return (
    <div className="meridian-scroll flex-1 space-y-4 overflow-y-auto p-3 sm:p-4 lg:p-6">
      {/* header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-display text-base font-bold tracking-tight">Strategies</h2>
          <span className="text-[11px] text-muted-foreground">
            Rankings computed over full history
          </span>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null)
            setEditorOpen(true)
          }}
        >
          <Plus className="h-4 w-4" />
          New Strategy
        </Button>
      </div>

      {/* ------------------------- performance ranking ------------------------- */}
      <ChartCard
        title={`Performance Ranking — ${pnlLabel}`}
        action={
          <span className="text-[10px] text-muted-foreground">click a row to edit the playbook</span>
        }
        bodyClassName="p-0"
      >
        <div className="meridian-scroll overflow-x-auto">
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-8 text-[11px] uppercase tracking-wider text-muted-foreground">#</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Strategy</TableHead>
                <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Category</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Trades</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">W / L</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">{pnlLabel}</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Win %</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">PF</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Avg R</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Adherence</TableHead>
                <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Curve</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranked.length === 0 && (
                <TableRow>
                  <TableCell colSpan={11} className="py-6 text-center text-muted-foreground">
                    No trades assigned to strategies yet — assign playbooks from the trade ledger.
                  </TableCell>
                </TableRow>
              )}
              {ranked.map((row, i) => {
                const trades = tradesByPlaybook.get(row.playbook.id) ?? []
                const adh = adherenceById.get(row.playbook.id) ?? { passed: 0, total: 0 }
                const adhRate = adh.total > 0 ? (adh.passed / adh.total) * 100 : null
                const pnl = pnlDisplay(trades, row.stat.pnl, mode, unit)
                return (
                  <TableRow
                    key={row.playbook.id}
                    className="cursor-pointer"
                    onClick={() => {
                      setEditing(row.playbook)
                      setEditorOpen(true)
                    }}
                  >
                    <TableCell className="num text-muted-foreground">{i + 1}</TableCell>
                    <TableCell>
                      <span className="font-medium">{row.playbook.name}</span>
                    </TableCell>
                    <TableCell>
                      <CategoryChip category={row.playbook.category} />
                    </TableCell>
                    <TableCell className="num text-right">{row.stat.trades}</TableCell>
                    <TableCell className="num text-right text-muted-foreground">
                      {row.stat.wins}W / {row.stat.losses}L
                    </TableCell>
                    <TableCell className={cn('num text-right font-semibold', pnlColorClass(pnl.sign))}>
                      {pnl.text}
                    </TableCell>
                    <TableCell className="num text-right">{formatPct(row.stat.winRate)}</TableCell>
                    <TableCell className="num text-right">{formatPf(row.stat.profitFactor)}</TableCell>
                    <TableCell className={cn('num text-right', pnlColorClass(row.stat.avgR))}>
                      {formatSigned(row.stat.avgR, 2, 'R')}
                    </TableCell>
                    <TableCell className="num text-right">
                      {adhRate != null ? formatPct(adhRate) : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Sparkline values={sparkById.get(row.playbook.id) ?? []} width={88} height={24} />
                    </TableCell>
                  </TableRow>
                )
              })}

              {unassignedStat && unassignedStat.trades > 0 && (
                <TableRow className="bg-muted/20 hover:bg-muted/20" title="Trades without a strategy assignment">
                  <TableCell className="text-muted-foreground">—</TableCell>
                  <TableCell className="italic text-muted-foreground">No strategy</TableCell>
                  <TableCell>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Unassigned
                    </span>
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {unassignedStat.trades}
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {unassignedStat.wins}W / {unassignedStat.losses}L
                  </TableCell>
                  <TableCell
                    className={cn(
                      'num text-right font-semibold',
                      pnlColorClass(pnlDisplay(unassigned, unassignedStat.pnl, mode, unit).sign),
                    )}
                  >
                    {pnlDisplay(unassigned, unassignedStat.pnl, mode, unit).text}
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {formatPct(unassignedStat.winRate)}
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {formatPf(unassignedStat.profitFactor)}
                  </TableCell>
                  <TableCell className={cn('num text-right text-muted-foreground', pnlColorClass(unassignedStat.avgR))}>
                    {formatSigned(unassignedStat.avgR, 2, 'R')}
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {(() => {
                      const a = adherenceOf(unassigned)
                      return a.total > 0 ? formatPct((a.passed / a.total) * 100) : '—'
                    })()}
                  </TableCell>
                  <TableCell className="text-right">
                    <Sparkline
                      values={cumulativeSeries(unassigned, mode, privacy)}
                      width={88}
                      height={24}
                      color="#a1a1aa"
                    />
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </ChartCard>

      {/* ---------------------------- strategy cards ---------------------------- */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {playbooks.map((p) => {
          const trades = tradesByPlaybook.get(p.id) ?? []
          const stat = statsById.get(p.id) ?? null
          const adh = adherenceById.get(p.id) ?? { passed: 0, total: 0 }
          const adhRate = adh.total > 0 ? (adh.passed / adh.total) * 100 : null
          const pnl = pnlDisplay(trades, stat?.pnl ?? 0, mode, unit)
          return (
            <section
              key={p.id}
              className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3 sm:p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display min-w-0 text-sm font-semibold leading-snug">
                  {p.name}
                </h3>
                <CategoryChip category={p.category} />
              </div>

              <p className="line-clamp-2 min-h-[2rem] text-xs text-muted-foreground">
                {p.description || 'No description.'}
              </p>

              {p.setup && (
                <p className="line-clamp-1 text-[11px] text-muted-foreground/80">
                  <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                    Setup ·{' '}
                  </span>
                  {p.setup}
                </p>
              )}

              <div className="flex flex-wrap gap-1">
                {p.instruments && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {p.instruments}
                  </Badge>
                )}
                {p.timeframes && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {p.timeframes}
                  </Badge>
                )}
                {p.sessions && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {p.sessions}
                  </Badge>
                )}
                <Badge variant="secondary" className="num px-1.5 py-0 text-[10px]">
                  {Math.round(p.riskPerTrade * 10000) / 10000}% risk
                </Badge>
                <Badge variant="secondary" className="num px-1.5 py-0 text-[10px]">
                  {p.rules.length} {p.rules.length === 1 ? 'rule' : 'rules'}
                </Badge>
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-border pt-2.5">
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                    Trades
                  </span>
                  <span className="num text-sm font-semibold">{trades.length}</span>
                </div>
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                    {pnlLabel}
                  </span>
                  <span className={cn('num truncate text-sm font-semibold', pnlColorClass(pnl.sign))} title={pnl.text}>
                    {stat && stat.trades > 0 ? pnl.text : '—'}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                    Win %
                  </span>
                  <span className="num text-sm font-semibold">{formatPct(stat?.winRate ?? null)}</span>
                </div>
                <div className="space-y-0.5">
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                    PF
                  </span>
                  <span className="num text-sm font-semibold">{formatPf(stat?.profitFactor ?? null)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Rule adherence
                  </span>
                  <span className="num text-[11px] font-semibold">
                    {adhRate != null ? formatPct(adhRate) : '—'}
                    <span className="ml-1 font-normal text-muted-foreground">
                      ({adh.passed}/{adh.total})
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  {adhRate != null && (
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${adhRate}%`, backgroundColor: adherenceColor(adhRate) }}
                    />
                  )}
                </div>
              </div>

              <div className="mt-auto flex items-center gap-1.5 border-t border-border pt-2.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[11px]"
                  disabled={trades.length === 0}
                  onClick={() => {
                    setFilters({ strategies: [p.id] })
                    setView('trade')
                  }}
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  View trades
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => {
                    setEditing(p)
                    setEditorOpen(true)
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-7 px-2 text-[11px] text-muted-foreground hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete “{p.name}”?</AlertDialogTitle>
                      <AlertDialogDescription>
                        {trades.length > 0
                          ? `${trades.length} trade${trades.length === 1 ? '' : 's'} will be kept but unassigned from this strategy. Its ${p.rules.length} rule${p.rules.length === 1 ? '' : 's'} and rule-check history will be removed. This action cannot be undone.`
                          : `The playbook and its ${p.rules.length} rule${p.rules.length === 1 ? '' : 's'} will be removed. This action cannot be undone.`}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                        onClick={(e) => {
                          e.preventDefault()
                          void (async () => {
                            try {
                              await deletePlaybook(p.id)
                              toastDeleted(p.name)
                            } catch (err) {
                              toastFailed(err)
                            }
                          })()
                        }}
                      >
                        Delete Strategy
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </section>
          )
        })}
      </div>

      {/* ------------------------ equity comparison card ------------------------ */}
      <ChartCard
        title={privacy ? 'Multi-Strategy Equity — Cumulative R' : 'Multi-Strategy Equity — Cumulative P&L'}
        action={
          <span className="text-[10px] text-muted-foreground">
            per-trade, chronological · full history
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {playbooks.map((p) => {
              const checked = compareSelection.includes(p.id)
              const count = tradesByPlaybook.get(p.id)?.length ?? 0
              return (
                <label
                  key={p.id}
                  className="flex cursor-pointer select-none items-center gap-1.5 text-xs"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggleCompare(p.id)}
                    aria-label={`Compare ${p.name}`}
                  />
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: SERIES_PALETTE[paletteIndexById.get(p.id) ?? 0] }}
                  />
                  <span className={checked ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                    {p.name}
                  </span>
                  <span className="num text-[10px] text-muted-foreground">({count})</span>
                </label>
              )
            })}
          </div>
          <MultiLineChart
            series={compareSeries}
            height={260}
            yFormatter={
              privacy
                ? (v) => formatSigned(v, 1, 'R')
                : (v) => formatMoney(v, { sign: true })
            }
          />
        </div>
      </ChartCard>

      {/* --------------------------- rule adherence ----------------------------- */}
      <ChartCard
        title="Rule Adherence — Worst First"
        action={
          <span className="num text-[10px] text-muted-foreground">
            {checkedRules}/{totalRules} rules graded across the book
          </span>
        }
        bodyClassName="p-0"
      >
        {ruleRows.length === 0 ? (
          <p className="p-4 text-xs text-muted-foreground">
            No rules defined yet — add checklist rules to a strategy to start grading trades.
          </p>
        ) : (
          <div className="meridian-scroll max-h-[440px] overflow-y-auto">
            <Table className="text-xs">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_hsl(var(--border))]">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Strategy</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Category</TableHead>
                  <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Rule</TableHead>
                  <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Checks</TableHead>
                  <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Passed</TableHead>
                  <TableHead className="w-[180px] text-[11px] uppercase tracking-wider text-muted-foreground">Pass Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ruleRows.map((r) => (
                  <TableRow key={`${r.playbookName}-${r.category}-${r.text}`}>
                    <TableCell className="max-w-[200px] truncate font-medium" title={r.playbookName}>
                      {r.playbookName}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
                        {r.category}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[380px] truncate" title={r.text}>
                      {r.text}
                    </TableCell>
                    <TableCell className="num text-right text-muted-foreground">{r.checks}</TableCell>
                    <TableCell className="num text-right text-muted-foreground">{r.passed}</TableCell>
                    <TableCell>
                      {r.passRate != null ? (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:w-32">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${r.passRate}%`, backgroundColor: adherenceColor(r.passRate) }}
                            />
                          </div>
                          <span
                            className="num text-xs font-semibold"
                            style={{ color: adherenceColor(r.passRate) }}
                          >
                            {formatPct(r.passRate)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">not graded yet</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </ChartCard>

      <StrategyEditorDialog open={editorOpen} playbook={editing} onOpenChange={setEditorOpen} />
    </div>
  )
}

/* ------------------------------ toast helpers ------------------------------- */

function toastDeleted(name: string) {
  toast({ title: 'Strategy deleted', description: `“${name}” was removed. Its trades are now unassigned.` })
}

function toastFailed(e: unknown) {
  toast({
    title: 'Could not delete strategy',
    description: e instanceof Error ? e.message : undefined,
    variant: 'destructive',
  })
}
