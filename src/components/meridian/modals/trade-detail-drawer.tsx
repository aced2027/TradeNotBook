'use client'

/**
 * Meridian Desk — Trade Detail Drawer.
 * Right-side Sheet with the full anatomy of a single trade: stats, strategy
 * rule checklist, tags, execution replay, and notes with chart screenshots.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTheme } from 'next-themes'
import {
  FileText,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { enrichWithCurrentTz, useAllTrades, useJournal } from '@/lib/meridian/store'
import { pickPnl } from '@/lib/meridian/calc'
import {
  formatBytes,
  formatDuration,
  formatMoney,
  formatPrice,
  formatSigned,
  formatTradePnl,
  formatVolume,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import { formatDateTimeInTz, formatTimeInTz } from '@/lib/meridian/time'
import { RULE_CATEGORIES } from '@/lib/meridian/types'
import type { AttachmentDTO, MetricTrade, TagDTO } from '@/lib/meridian/types'
import { ExecutionChart } from '@/components/meridian/charts/execution-chart'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/* ------------------------------- small pieces ------------------------------- */

const LONG_BADGE = 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
const SHORT_BADGE = 'border-red-500/40 text-red-600 dark:text-red-400'
const TAG_COLORS = ['#10b981', '#f59e0b', '#ef4444', '#71717a']

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-px" aria-label={`Rated ${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn('h-3.5 w-3.5', i <= rating ? 'fill-foreground text-foreground' : 'text-muted-foreground/30')}
        />
      ))}
    </span>
  )
}

/**
 * Edge Scale — MAE/MFE excursion bar. Center = entry, left red segment is the
 * adverse excursion share, right emerald segment the favorable share, marker
 * sits at the closed exit position.
 */
function EdgeScale({ trade, privacy }: { trade: MetricTrade; privacy: boolean }) {
  const mae = Math.max(0, trade.mae)
  const mfe = Math.max(0, trade.mfe)
  const total = mae + mfe
  if (total <= 0) return <span className="num text-xs text-muted-foreground">—</span>

  const dir = trade.side === 'LONG' ? 1 : -1
  const exitMove =
    trade.exitPrice != null
      ? (trade.exitPrice - trade.entryPrice) * dir * trade.quantity * trade.multiplier
      : null
  const markerPct =
    exitMove != null ? Math.max(0, Math.min(100, 50 + (exitMove / total) * 50)) : null
  const maePct = (mae / total) * 100

  const fmt = (v: number, sign = false) =>
    privacy && trade.riskAmount > 0
      ? formatSigned(v / trade.riskAmount, 2, 'R')
      : formatMoney(v, { sign })

  const title =
    `MAE ${fmt(-mae)} · MFE ${fmt(mfe, true)}` +
    (exitMove != null ? ` · Exit ${fmt(exitMove, exitMove >= 0)}` : ' · Open')

  return (
    <span title={title} className="inline-flex cursor-help items-center">
      <span className="relative block h-2 w-[70px] rounded-full bg-muted">
        <span
          className="absolute inset-y-0 left-0 rounded-l-full bg-red-500/70"
          style={{ width: `${maePct}%` }}
        />
        <span
          className="absolute inset-y-0 right-0 rounded-r-full bg-emerald-500/70"
          style={{ width: `${100 - maePct}%` }}
        />
        {markerPct != null && (
          <span
            className="absolute top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-foreground"
            style={{ left: `calc(${markerPct}% - 1px)` }}
          />
        )}
      </span>
    </span>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </div>
  )
}

function StatCell({
  label,
  value,
  sub,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  className?: string
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={cn('num mt-0.5 truncate text-sm font-medium', className)}>{value}</div>
      {sub && <div className="num mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  )
}

function StatsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <SectionTitle>{title}</SectionTitle>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-3">{children}</div>
    </section>
  )
}

function NoteBlock({ title, text }: { title: string; text: string }) {
  return (
    <section className="space-y-1.5">
      <SectionTitle>{title}</SectionTitle>
      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
        {text}
      </p>
    </section>
  )
}

/* ================================ drawer body =============================== */

function DrawerBody({ trade }: { trade: MetricTrade }) {
  const playbooks = useJournal((s) => s.playbooks)
  const tags = useJournal((s) => s.tags)
  const tz = useJournal((s) => s.settings.timezone)
  const pnlMode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const selectTrade = useJournal((s) => s.selectTrade)
  const openReport = useJournal((s) => s.openReport)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const deleteTrades = useJournal((s) => s.deleteTrades)
  const updateRuleCheck = useJournal((s) => s.updateRuleCheck)
  const removeTagFromTrades = useJournal((s) => s.removeTagFromTrades)
  const bulkAddTag = useJournal((s) => s.bulkAddTag)
  const createTag = useJournal((s) => s.createTag)
  const { resolvedTheme } = useTheme()

  const privacy = isPrivacyMode(unit)
  const money = (v: number | null | undefined, sign = false) =>
    privacy ? '•••' : formatMoney(v, { sign })

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [lightbox, setLightbox] = useState<AttachmentDTO | null>(null)
  const [createTagOpen, setCreateTagOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState(TAG_COLORS[0])

  const playbook = playbooks.find((p) => p.id === trade.playbookId) ?? null
  const pnl = pickPnl(trade, pnlMode)
  const availableTags = tags.filter((t) => !trade.tags.some((x) => x.id === t.id))
  const screenshots = trade.attachments.slice(0, 5)

  const groupedChecks = useMemo(() => {
    const groups = new Map<string, typeof trade.ruleChecks>()
    for (const cat of RULE_CATEGORIES) groups.set(cat, [])
    for (const check of trade.ruleChecks) {
      const cat = check.rule?.category ?? 'Other'
      const arr = groups.get(cat)
      if (arr) arr.push(check)
      else groups.set(cat, [check])
    }
    return [...groups.entries()].filter(([, arr]) => arr.length > 0)
  }, [trade.ruleChecks])

  const passedChecks = trade.ruleChecks.filter((c) => c.passed).length
  const adherence =
    trade.ruleChecks.length > 0 ? (passedChecks / trade.ruleChecks.length) * 100 : null
  const adherenceColor =
    adherence == null
      ? 'bg-muted-foreground/40'
      : adherence >= 75
        ? 'bg-emerald-500'
        : adherence >= 50
          ? 'bg-amber-500'
          : 'bg-red-500'

  /* ------------------------------- actions -------------------------------- */

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteTrades([trade.id])
      selectTrade(null)
      toast({ title: 'Trade deleted' })
    } catch {
      toast({ title: 'Could not delete trade', description: 'Please try again.' })
    } finally {
      setDeleting(false)
      setDeleteOpen(false)
    }
  }

  const handleRemoveTag = async (tagId: string) => {
    try {
      await removeTagFromTrades([trade.id], tagId)
    } catch {
      toast({ title: 'Could not remove tag' })
    }
  }

  const handleAddTag = async (tagId: string) => {
    try {
      await bulkAddTag([trade.id], tagId)
    } catch {
      toast({ title: 'Could not add tag' })
    }
  }

  const handleCreateTag = async () => {
    const name = newTagName.trim()
    if (!name) {
      toast({ title: 'Name the tag first' })
      return
    }
    try {
      const tag: TagDTO = await createTag(name, newTagColor)
      await bulkAddTag([trade.id], tag.id)
      setNewTagName('')
      setCreateTagOpen(false)
      toast({ title: `Tag "${name}" created and applied` })
    } catch {
      toast({ title: 'Could not create tag' })
    }
  }

  const handleRuleCheck = async (checkId: string, passed: boolean) => {
    try {
      await updateRuleCheck(checkId, passed)
    } catch {
      toast({ title: 'Could not update the rule check' })
    }
  }

  /* -------------------------------- render --------------------------------- */

  const statusBadge =
    trade.status === 'OPEN' ? (
      <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
        OPEN
      </Badge>
    ) : trade.status === 'EXPIRED' ? (
      <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
        EXPIRED
      </Badge>
    ) : (
      <Badge variant="secondary">CLOSED</Badge>
    )

  return (
    <>
      <SheetHeader className="gap-3 border-b border-border p-4 pb-3">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <SheetTitle className="font-display text-lg font-semibold tracking-tight">
            {trade.symbol}
          </SheetTitle>
          <Badge variant="outline" className={trade.side === 'LONG' ? LONG_BADGE : SHORT_BADGE}>
            {trade.side}
          </Badge>
          {statusBadge}
          <span className="num ml-1 text-xl font-semibold leading-none">
            <span className={pnlColorClass(pnl)}>{formatTradePnl(trade, unit, pnlMode)}</span>
          </span>
          {trade.rMultiple != null && (
            <span className={cn('num text-sm font-medium', pnlColorClass(trade.rMultiple))}>
              {formatSigned(trade.rMultiple, 2, 'R')}
            </span>
          )}
          <span className="num ml-auto text-[11px] text-muted-foreground">
            {trade.timeframe || '—'} · <span className="capitalize">{trade.instrumentClass}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => openLogTrade(undefined, trade.id)}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => openReport(trade.id)}>
            <FileText className="h-3.5 w-3.5" /> Individual Trade Report
          </Button>
          <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
            <AlertDialogTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="text-red-600 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this trade?</AlertDialogTitle>
                <AlertDialogDescription>
                  {trade.symbol} {trade.side} from {formatDateTimeInTz(trade.entryTime, tz)} will be
                  permanently removed with its executions, rule checks, and attachments. This action
                  cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleting}
                  onClick={(e) => {
                    e.preventDefault()
                    void handleDelete()
                  }}
                >
                  {deleting ? 'Deleting…' : 'Delete trade'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SheetHeader>

      <Tabs defaultValue="stats" className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="border-b border-border px-3 pt-2">
          <TabsList className="grid h-9 w-full grid-cols-5">
            <TabsTrigger value="stats" className="px-1 text-xs">
              Stats
            </TabsTrigger>
            <TabsTrigger value="strategy" className="px-1 text-xs">
              Strategy
            </TabsTrigger>
            <TabsTrigger value="tags" className="px-1 text-xs">
              Tags
            </TabsTrigger>
            <TabsTrigger value="executions" className="px-1 text-xs">
              Executions
            </TabsTrigger>
            <TabsTrigger value="notes" className="px-1 text-xs">
              Notes
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="meridian-scroll min-h-0 flex-1 overflow-y-auto">
          {/* ------------------------------ STATS TAB ------------------------------ */}
          <TabsContent value="stats" className="space-y-5 p-4">
            <StatsSection title="Execution">
              <StatCell
                label="Entry"
                value={formatPrice(trade.entryPrice, trade.tickSize)}
                sub={formatDateTimeInTz(trade.entryTime, tz)}
              />
              <StatCell
                label="Exit"
                value={trade.exitPrice != null ? formatPrice(trade.exitPrice, trade.tickSize) : '—'}
                sub={trade.exitTime ? formatDateTimeInTz(trade.exitTime, tz) : 'Still open'}
              />
              <StatCell
                label="Quantity"
                value={`${trade.quantity % 1 === 0 ? trade.quantity : trade.quantity.toFixed(2)} × ${trade.multiplier}`}
                sub={`${trade.side} · Volume ${formatVolume(trade.quantity * trade.multiplier)}`}
              />
              <StatCell
                label="Stop / Target"
                value={
                  `${trade.stopLoss != null ? formatPrice(trade.stopLoss, trade.tickSize) : '—'} / ` +
                  `${trade.takeProfit != null ? formatPrice(trade.takeProfit, trade.tickSize) : '—'}`
                }
              />
              <StatCell
                label="Duration"
                value={formatDuration(trade.holdMinutes)}
                sub={trade.holdMinutes != null ? trade.durationBucket : undefined}
              />
              <StatCell label="Timeframe" value={trade.timeframe || '—'} />
              <StatCell label="Style" value={trade.style || '—'} />
              <StatCell label="Session" value={trade.session || '—'} />
              <StatCell label="Market condition" value={trade.marketCondition || '—'} />
              <StatCell label="Setup" value={trade.setup || '—'} />
            </StatsSection>

            <StatsSection title="P&L">
              <StatCell
                label="Net P&L"
                value={formatTradePnl(trade, unit, pnlMode)}
                className={cn('text-base', pnlColorClass(pnl))}
              />
              <StatCell label="Gross P&L" value={money(trade.grossPnl, true)} />
              <StatCell
                label="Return"
                value={trade.returnPct != null ? formatSigned(trade.returnPct, 2, '%') : '—'}
              />
              <StatCell label="Commission" value={money(trade.commission)} />
              <StatCell label="Fees" value={money(trade.fees)} />
              <StatCell label="Swap" value={money(trade.swap)} />
            </StatsSection>

            <StatsSection title="Risk">
              <StatCell
                label="Risk amount"
                value={privacy ? '1.00R' : money(trade.riskAmount)}
                sub={trade.plannedRisk > 0 ? 'planned' : 'stop-derived'}
              />
              <StatCell
                label="R multiple"
                value={trade.rMultiple != null ? formatSigned(trade.rMultiple, 2, 'R') : '—'}
                className={pnlColorClass(trade.rMultiple)}
              />
              <StatCell label="Ticks" value={trade.ticks != null ? formatSigned(trade.ticks, 1) : '—'} />
              <StatCell label="Pips" value={trade.pips != null ? formatSigned(trade.pips, 1) : '—'} />
              <StatCell label="Points" value={formatSigned(trade.points, 2)} />
            </StatsSection>

            <section className="space-y-2.5">
              <SectionTitle>Excursion (MAE / MFE)</SectionTitle>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-3">
                <StatCell
                  label="Max adverse (MAE)"
                  value={
                    privacy
                      ? trade.riskAmount > 0
                        ? formatSigned(-trade.mae / trade.riskAmount, 2, 'R')
                        : '•••'
                      : formatMoney(-trade.mae)
                  }
                />
                <StatCell
                  label="Max favorable (MFE)"
                  value={
                    privacy
                      ? trade.riskAmount > 0
                        ? formatSigned(trade.mfe / trade.riskAmount, 2, 'R')
                        : '•••'
                      : formatMoney(trade.mfe, { sign: true })
                  }
                />
                <div className="flex flex-col justify-end gap-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Edge scale
                  </span>
                  <EdgeScale trade={trade} privacy={privacy} />
                </div>
              </div>
            </section>

            <section className="space-y-2.5">
              <SectionTitle>Psychology</SectionTitle>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="flex items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Rating</span>
                  <Stars rating={trade.rating} />
                </span>
                {[
                  { label: 'Pre', value: trade.emotionPre },
                  { label: 'During', value: trade.emotionDuring },
                  { label: 'Post', value: trade.emotionPost },
                ]
                  .filter((e) => e.value)
                  .map((e) => (
                    <Badge key={e.label} variant="outline" className="font-normal">
                      <span className="text-muted-foreground">{e.label}</span>
                      {e.value}
                    </Badge>
                  ))}
              </div>
              {trade.mistakes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {trade.mistakes.map((m) => (
                    <Badge
                      key={m}
                      variant="outline"
                      className="border-red-500/40 text-red-600 dark:text-red-400"
                    >
                      {m}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No mistakes logged.</p>
              )}
              {trade.lessons && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Lessons</div>
                  <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
                    {trade.lessons}
                  </p>
                </div>
              )}
              {trade.mistakesNext && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Mistakes to avoid next
                  </div>
                  <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
                    {trade.mistakesNext}
                  </p>
                </div>
              )}
            </section>
          </TabsContent>

          {/* ---------------------------- STRATEGY TAB ---------------------------- */}
          <TabsContent value="strategy" className="space-y-4 p-4">
            {!playbook ? (
              <div className="rounded-lg border border-dashed border-border p-8 text-center">
                <Layers className="mx-auto h-6 w-6 text-muted-foreground" />
                <p className="mt-2 font-display text-sm font-semibold">No playbook assigned</p>
                <p className="mx-auto mt-1 max-w-xs text-xs text-muted-foreground">
                  Assign via ledger bulk actions — select this trade in the ledger, then use
                  &ldquo;Assign Strategy&rdquo;.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-lg border border-border bg-card p-3">
                  <div className="font-display text-sm font-semibold">{playbook.name}</div>
                  {playbook.description && (
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {playbook.description}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    {playbook.setup && <span>Setup · {playbook.setup}</span>}
                    {playbook.instruments && <span>Instruments · {playbook.instruments}</span>}
                    {playbook.timeframes && <span>Timeframes · {playbook.timeframes}</span>}
                    {playbook.sessions && <span>Sessions · {playbook.sessions}</span>}
                    <span className="num">Risk/trade · {playbook.riskPerTrade}%</span>
                  </div>
                </div>

                {trade.ruleChecks.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <SectionTitle>Rule adherence</SectionTitle>
                      <span className="num text-xs text-muted-foreground">
                        {passedChecks}/{trade.ruleChecks.length} passed
                        {adherence != null && ` · ${adherence.toFixed(0)}%`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn('h-full rounded-full transition-all', adherenceColor)}
                        style={{ width: `${adherence ?? 0}%` }}
                      />
                    </div>
                  </div>
                )}

                {groupedChecks.map(([category, checks]) => (
                  <section key={category} className="space-y-1.5">
                    <SectionTitle>{category}</SectionTitle>
                    <div className="space-y-1">
                      {checks.map((check) => (
                        <label
                          key={check.id}
                          className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-card px-3 py-2 transition-colors hover:bg-accent/50"
                        >
                          <Checkbox
                            checked={check.passed}
                            onCheckedChange={(v) => void handleRuleCheck(check.id, v === true)}
                            className="mt-0.5"
                          />
                          <span
                            className={cn(
                              'text-[13px] leading-snug',
                              check.passed ? 'text-foreground' : 'text-muted-foreground',
                            )}
                          >
                            {check.rule?.text ?? 'Rule'}
                          </span>
                          <span
                            className={cn(
                              'ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-wider',
                              check.passed
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-500',
                            )}
                          >
                            {check.passed ? 'Pass' : 'Fail'}
                          </span>
                        </label>
                      ))}
                    </div>
                  </section>
                ))}
              </>
            )}
          </TabsContent>

          {/* ------------------------------ TAGS TAB ------------------------------ */}
          <TabsContent value="tags" className="space-y-5 p-4">
            <section className="space-y-2">
              <SectionTitle>Current tags</SectionTitle>
              {trade.tags.length === 0 ? (
                <p className="text-xs text-muted-foreground">No tags on this trade yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {trade.tags.map((tag) => (
                    <Badge
                      key={tag.id}
                      variant="outline"
                      className="gap-1 pr-1"
                      style={{ borderColor: `${tag.color}66`, color: tag.color }}
                    >
                      {tag.name}
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag.id)}
                        className="rounded-sm p-0.5 transition-colors hover:bg-foreground/10"
                        aria-label={`Remove tag ${tag.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2">
              <SectionTitle>Add tags</SectionTitle>
              <div className="flex flex-wrap items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" disabled={availableTags.length === 0}>
                      <Tag className="h-3.5 w-3.5" /> Existing tags
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuLabel className="text-[11px] uppercase tracking-wider">
                      Workspace tags
                    </DropdownMenuLabel>
                    {availableTags.map((tag) => (
                      <DropdownMenuItem key={tag.id} onClick={() => void handleAddTag(tag.id)}>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tag.color }}
                        />
                        <span className="truncate">{tag.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Popover open={createTagOpen} onOpenChange={setCreateTagOpen}>
                  <PopoverTrigger asChild>
                    <Button size="sm" variant="outline">
                      <Plus className="h-3.5 w-3.5" /> Create tag
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64">
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Tag name
                        </label>
                        <Input
                          value={newTagName}
                          onChange={(e) => setNewTagName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void handleCreateTag()
                            }
                          }}
                          placeholder="e.g. A+ setup"
                          className="h-8"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Color
                        </label>
                        <div className="flex items-center gap-2">
                          {TAG_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setNewTagColor(c)}
                              className={cn(
                                'h-6 w-6 rounded-full border-2 transition-transform',
                                newTagColor === c
                                  ? 'scale-110 border-foreground'
                                  : 'border-transparent hover:scale-105',
                              )}
                              style={{ backgroundColor: c }}
                              aria-label={`Pick color ${c}`}
                            />
                          ))}
                        </div>
                      </div>
                      <Button size="sm" className="w-full" onClick={() => void handleCreateTag()}>
                        Create & apply
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </section>
          </TabsContent>

          {/* --------------------------- EXECUTIONS TAB --------------------------- */}
          <TabsContent value="executions" className="space-y-3 p-4">
            <ExecutionChart
              trade={trade}
              executions={trade.executions.map((e) => ({
                time: e.time,
                price: e.price,
                side: e.side,
                kind: e.kind,
              }))}
              height={320}
              dark={resolvedTheme === 'dark'}
            />
            <div className="overflow-hidden rounded-lg border border-border">
              {trade.executions.length === 0 ? (
                <div className="p-4 text-xs text-muted-foreground">
                  No executions recorded for this trade.
                </div>
              ) : (
                trade.executions.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-0"
                  >
                    <span className="num shrink-0 text-xs text-muted-foreground">
                      {formatTimeInTz(e.time, tz)}
                    </span>
                    <Badge variant="outline" className="text-[10px] tracking-wide">
                      {e.kind}
                    </Badge>
                    <span
                      className={cn(
                        'shrink-0 text-xs font-semibold',
                        e.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400',
                      )}
                    >
                      {e.side}
                    </span>
                    <span className="num shrink-0 text-xs">
                      {e.quantity} @ {formatPrice(e.price, trade.tickSize)}
                    </span>
                    {e.note && (
                      <span className="ml-auto truncate text-[11px] text-muted-foreground">
                        {e.note}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          {/* ------------------------------ NOTES TAB ----------------------------- */}
          <TabsContent value="notes" className="space-y-5 p-4">
            {trade.notes ? (
              <NoteBlock title="Notes" text={trade.notes} />
            ) : (
              <section className="space-y-1.5">
                <SectionTitle>Notes</SectionTitle>
                <p className="text-xs text-muted-foreground">No notes recorded.</p>
              </section>
            )}
            {trade.lessons && <NoteBlock title="Lessons" text={trade.lessons} />}
            {trade.mistakesNext && (
              <NoteBlock title="Mistakes to avoid next" text={trade.mistakesNext} />
            )}

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SectionTitle>Chart screenshots ({trade.attachments.length})</SectionTitle>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button size="sm" variant="outline" onClick={() => openLogTrade(undefined, trade.id)}>
                      <ImagePlus className="h-3.5 w-3.5" /> Add screenshot
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Opens the Log Trade editor in edit mode</TooltipContent>
                </Tooltip>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Screenshots are uploaded from the Log Trade editor (Edit) — the drawer shows up to
                the 5 most recent.
              </p>
              {screenshots.length === 0 ? (
                <div className="meridian-grid-bg flex h-24 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                  No screenshots attached
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {screenshots.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => setLightbox(att)}
                      className="group overflow-hidden rounded-md border border-border bg-card text-left transition-colors hover:border-foreground/30"
                    >
                      <img
                        src={att.data}
                        alt={att.name}
                        className="h-24 w-full object-cover"
                        loading="lazy"
                      />
                      <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                        <span className="truncate text-[11px] font-medium">{att.name}</span>
                        <span className="num shrink-0 text-[10px] text-muted-foreground">
                          {formatBytes(att.size)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </TabsContent>
        </div>
      </Tabs>

      {/* screenshot lightbox */}
      <Dialog open={lightbox != null} onOpenChange={(o) => !o && setLightbox(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-sm">{lightbox?.name}</DialogTitle>
            <DialogDescription className="num">
              {lightbox && `${formatBytes(lightbox.size)} · ${lightbox.mimeType}`}
            </DialogDescription>
          </DialogHeader>
          {lightbox && (
            <img
              src={lightbox.data}
              alt={lightbox.name}
              className="max-h-[70vh] w-full rounded-md border border-border object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/* ================================== shell ================================== */

export function TradeDetailDrawer() {
  const drawerTradeId = useJournal((s) => s.drawerTradeId)
  const rawTrades = useJournal((s) => s.trades)
  const allTrades = useAllTrades()
  const selectTrade = useJournal((s) => s.selectTrade)

  const trade = useMemo(() => {
    const found = allTrades.find((t) => t.id === drawerTradeId)
    if (found) return found
    if (!drawerTradeId) return null
    const raw = rawTrades.find((t) => t.id === drawerTradeId)
    return raw ? enrichWithCurrentTz(raw) : null
  }, [allTrades, rawTrades, drawerTradeId])

  /* keep the last known trade mounted so the close animation has content
   * (derived-state pattern: adjust state during render only when the id moves) */
  const [lastTrade, setLastTrade] = useState<MetricTrade | null>(null)
  if (trade && lastTrade?.id !== trade.id) {
    setLastTrade(trade)
  }
  const shown = trade ?? lastTrade

  /* stale drawer id (trade deleted elsewhere) — auto-close */
  useEffect(() => {
    if (drawerTradeId && !trade) selectTrade(null)
  }, [drawerTradeId, trade, selectTrade])

  return (
    <Sheet
      open={drawerTradeId != null}
      onOpenChange={(o) => {
        if (!o) selectTrade(null)
      }}
    >
      {shown ? (
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
          aria-describedby={undefined}
        >
          <DrawerBody key={shown.id} trade={shown} />
        </SheetContent>
      ) : null}
    </Sheet>
  )
}
