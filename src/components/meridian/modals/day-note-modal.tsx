'use client'

/**
 * Meridian Desk — Day Journal modal.
 * Pre-market plan / session notes / post-market review for a single day key,
 * plus a timestamped session log and linked executions context.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import { computeDayStats, pickPnl, round2 } from '@/lib/meridian/calc'
import { dayKeyLabel, formatTimeInTz, zonedParts } from '@/lib/meridian/time'
import {
  formatMoney,
  formatPct,
  formatPf,
  formatSigned,
  formatTradePnl,
  formatVolume,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import type { NoteDTO, SessionLogEntry } from '@/lib/meridian/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/hooks/use-toast'

export interface DayNoteModalProps {
  open: boolean
  onOpenChange: (v: boolean) => void
  dayKey: string
}

/* ------------------------------ html helpers ------------------------------- */

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Wrap plain text into <p> paragraphs (blank line = new paragraph, \n = <br>). */
function paras(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  return trimmed
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** Rebuild the full daily contentHtml — headings + paragraphs per section. */
function buildDailyHtml(pre: string, during: string, post: string): string {
  return (
    `<h3>Pre-Market Plan</h3>${paras(pre)}` +
    `<h3>Session Notes</h3>${paras(during)}` +
    `<h3>Post-Market Review</h3>${paras(post)}`
  )
}

/** Strip tags / decode entities into editable plain text. */
function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Parse an existing daily note's contentHtml into the three editor sections.
 * Matches the seeded headings ("Pre-Market", "During Session", "Post-Session")
 * as well as this modal's own headings.
 */
function parseDailySections(html: string): { pre: string; during: string; post: string } {
  const result = { pre: '', during: '', post: '' }
  if (!html) return result
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h[1-4]\b|$)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const heading = m[1].replace(/<[^>]+>/g, '').toLowerCase()
    const body = htmlToText(m[2])
    if (heading.includes('post')) result.post = body
    else if (heading.includes('pre')) result.pre = body
    else if (heading.includes('during') || heading.includes('session')) result.during = body
  }
  return result
}

/* -------------------------------- component -------------------------------- */

type SectionKey = 'pre' | 'during' | 'post'

const SECTION_FIELDS: { key: SectionKey; label: string; hint: string; rows: number }[] = [
  { key: 'pre', label: 'Pre-Market Plan', hint: 'Levels, catalysts, playbook scenarios, max risk', rows: 4 },
  { key: 'during', label: 'Session Notes', hint: 'Reads, executions, emotions in the moment', rows: 5 },
  { key: 'post', label: 'Post-Market Review', hint: 'What worked, what broke, one improvement', rows: 4 },
]

export function DayNoteModal({ open, onOpenChange, dayKey }: DayNoteModalProps) {
  const tz = useJournal((s) => s.settings.timezone)
  const accountIds = useJournal((s) => s.accountIds)
  const pnlMode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const notes = useJournal((s) => s.notes)
  const folders = useJournal((s) => s.folders)
  const saveNote = useJournal((s) => s.saveNote)
  const all = useAllTrades()

  const privacy = isPrivacyMode(unit)

  const existing = useMemo(
    () => notes.find((n) => n.kind === 'daily' && n.dayDate === dayKey) ?? null,
    [notes, dayKey],
  )
  const templates = useMemo(() => notes.filter((n) => n.isTemplate), [notes])
  const dailyFolderId = useMemo(
    () => folders.find((f) => f.name === 'Daily Journal')?.id ?? null,
    [folders],
  )
  const dayTrades = useMemo(() => {
    const scoped = accountIds.length ? all.filter((t) => accountIds.includes(t.accountId)) : all
    return scoped
      .filter((t) => t.dayKey === dayKey)
      .sort((a, b) => (a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0))
  }, [all, accountIds, dayKey])
  const stats = useMemo(() => computeDayStats(dayKey, dayTrades), [dayKey, dayTrades])
  const rSum = useMemo(
    () => round2(stats.trades.reduce((a, t) => a + (t.rMultiple ?? 0), 0)),
    [stats],
  )
  const modePnlSum = useMemo(
    () => round2(stats.trades.reduce((a, t) => a + pickPnl(t, pnlMode), 0)),
    [stats, pnlMode],
  )
  const closedCount = useMemo(
    () => stats.trades.filter((t) => t.outcome !== 'open').length,
    [stats],
  )
  const winRate = closedCount > 0 ? (stats.wins / closedCount) * 100 : null

  /* editor state */
  const [sections, setSections] = useState<Record<SectionKey, string>>({
    pre: '',
    during: '',
    post: '',
  })
  const [sessionLog, setSessionLog] = useState<SessionLogEntry[]>([])
  const [logTime, setLogTime] = useState('')
  const [logText, setLogText] = useState('')
  const [statsOpen, setStatsOpen] = useState(true)
  const [saving, setSaving] = useState(false)
  const lastFocusRef = useRef<SectionKey>('during')

  /* hydrate from the existing note whenever the modal opens / day changes */
  useEffect(() => {
    if (!open) return
    const parsed = parseDailySections(existing?.contentHtml ?? '')
    setSections({ pre: parsed.pre, during: parsed.during, post: parsed.post })
    setSessionLog(existing?.sessionLog ?? [])
    const p = zonedParts(new Date(), tz)
    setLogTime(`${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`)
    setLogText('')
    setStatsOpen(true)
  }, [open, dayKey, existing, tz])

  const addLogEntry = () => {
    const text = logText.trim()
    if (!text) return
    setSessionLog((prev) => [...prev, { t: logTime.trim() || '--:--', text }])
    setLogText('')
  }

  const removeLogEntry = (index: number) => {
    setSessionLog((prev) => prev.filter((_, i) => i !== index))
  }

  const insertTemplate = (tpl: NoteDTO) => {
    const text = htmlToText(tpl.contentHtml)
    if (!text) return
    setSections((prev) => ({
      ...prev,
      [lastFocusRef.current]: `${prev[lastFocusRef.current]}${prev[lastFocusRef.current].trim() ? '\n\n' : ''}${text}`,
    }))
    toast({ title: 'Template inserted', description: tpl.title.replace(/^Template\s*—\s*/i, '') })
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const contentHtml = buildDailyHtml(sections.pre, sections.during, sections.post)
      const plain = [sections.pre, sections.during, sections.post]
        .map((s) => s.trim())
        .filter(Boolean)
        .join('\n\n')
      await saveNote({
        id: existing?.id,
        title: `Daily Journal — ${dayKey}`,
        kind: 'daily',
        dayDate: dayKey,
        folderId: dailyFolderId,
        contentHtml,
        plain,
        sessionLog,
        isFavorite: existing?.isFavorite ?? false,
        isTemplate: existing?.isTemplate ?? false,
        tradeId: existing?.tradeId ?? null,
      })
      toast({
        title: 'Journal saved',
        description: `${dayKeyLabel(dayKey, tz, true)} · ${sessionLog.length} session log ${sessionLog.length === 1 ? 'entry' : 'entries'}`,
      })
      onOpenChange(false)
    } catch {
      toast({ title: 'Failed to save journal', variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const statCells: { label: string; value: string; num?: boolean; className?: string }[] = [
    { label: 'Trades', value: String(stats.trades.length), num: true },
    {
      label: 'Net P&L',
      value: privacy ? formatSigned(rSum, 2, 'R') : formatMoney(modePnlSum, { sign: true }),
      num: true,
      className: pnlColorClass(privacy ? rSum : modePnlSum),
    },
    { label: 'Gross P&L', value: privacy ? '—' : formatMoney(stats.grossPnl, { sign: true }), num: true, className: privacy ? undefined : pnlColorClass(stats.grossPnl) },
    { label: 'Win / Loss', value: `${stats.wins}W / ${stats.losses}L`, num: true },
    { label: 'Win Rate', value: winRate != null ? formatPct(winRate) : '—', num: true },
    { label: 'Commissions', value: privacy ? '—' : formatMoney(stats.commissions), num: true },
    { label: 'Volume', value: stats.volume > 0 ? formatVolume(stats.volume) : '—', num: true },
    { label: 'Profit Factor', value: formatPf(stats.profitFactor), num: true },
    { label: 'Best Setup', value: stats.bestSetup ?? '—' },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="meridian-scroll max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">
            Day Journal — {dayKeyLabel(dayKey, tz, true)}
          </DialogTitle>
          <DialogDescription>
            Pre-market plan, session log and post-market review. Saved to the Daily Journal folder.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* expandable day summary */}
          <Collapsible open={statsOpen} onOpenChange={setStatsOpen}>
            <div className="flex items-center justify-between gap-2">
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground">
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', statsOpen && 'rotate-180')} />
                  Day Summary
                </Button>
              </CollapsibleTrigger>
              <span className="num text-[11px] text-muted-foreground">
                {stats.trades.length} linked {stats.trades.length === 1 ? 'execution' : 'executions'}
              </span>
            </div>
            <CollapsibleContent>
              <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/30 p-3">
                {statCells.map((cell) => (
                  <div key={cell.label} className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {cell.label}
                    </div>
                    <div
                      className={cn(
                        'truncate text-xs font-semibold',
                        cell.num && 'num',
                        cell.className ?? 'text-foreground',
                      )}
                      title={cell.value}
                    >
                      {cell.value}
                    </div>
                  </div>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>

          {/* rich-text note areas */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Journal Sections
              </h4>
              {templates.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
                      <Plus className="h-3.5 w-3.5" /> Insert template
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {templates.map((tpl) => (
                      <DropdownMenuItem key={tpl.id} onClick={() => insertTemplate(tpl)} className="gap-2 text-xs">
                        <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                        <span className="truncate">{tpl.title.replace(/^Template\s*—\s*/i, '')}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            {SECTION_FIELDS.map((field) => (
              <div key={field.key} className="flex flex-col gap-1">
                <label
                  htmlFor={`day-note-${field.key}`}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {field.label}
                  </span>
                  <span className="truncate text-[10px] text-muted-foreground/70">{field.hint}</span>
                </label>
                <Textarea
                  id={`day-note-${field.key}`}
                  value={sections[field.key]}
                  onChange={(e) => setSections((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  onFocus={() => {
                    lastFocusRef.current = field.key
                  }}
                  rows={field.rows}
                  placeholder={`${field.label}…`}
                  className="min-h-[72px] resize-y text-sm leading-relaxed"
                />
              </div>
            ))}
          </div>

          {/* session log */}
          <div className="rounded-lg border border-border">
            <div className="flex h-9 items-center border-b border-border px-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Session Log
              </h4>
            </div>
            {sessionLog.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-muted-foreground">
                No log entries yet — timestamp observations as the session unfolds.
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {sessionLog.map((entry, i) => (
                  <li key={`${entry.t}-${i}`} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="num w-11 shrink-0 text-[11px] font-semibold text-muted-foreground">
                      {entry.t}
                    </span>
                    <span className="min-w-0 flex-1 text-xs">{entry.text}</span>
                    <button
                      type="button"
                      onClick={() => removeLogEntry(i)}
                      className="shrink-0 text-muted-foreground transition-colors hover:text-red-500"
                      title="Delete entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2 border-t border-border p-2">
              <Input
                value={logTime}
                onChange={(e) => setLogTime(e.target.value)}
                className="num h-8 w-[4.75rem] px-2 text-xs"
                placeholder="HH:MM"
                aria-label="Log time"
              />
              <Input
                value={logText}
                onChange={(e) => setLogText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addLogEntry()
                }}
                className="h-8 flex-1 text-xs"
                placeholder="Timestamped observation…"
                aria-label="Log text"
              />
              <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={addLogEntry}>
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          </div>

          {/* linked executions */}
          <div className="rounded-lg border border-border">
            <div className="flex h-9 items-center border-b border-border px-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Linked Executions
              </h4>
            </div>
            {dayTrades.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-muted-foreground">
                No executions recorded for this day.
              </p>
            ) : (
              <ul className="meridian-scroll max-h-44 divide-y divide-border/60 overflow-y-auto">
                {dayTrades.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                    <span className="font-semibold">{t.symbol}</span>
                    <span
                      className={cn(
                        'rounded px-1 py-px text-[9px] font-bold tracking-wide',
                        t.side === 'LONG' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500',
                      )}
                    >
                      {t.side}
                    </span>
                    <span className="num text-muted-foreground">{formatTimeInTz(t.entryTime, tz)}</span>
                    <span
                      className={cn(
                        'num ml-auto font-semibold',
                        t.outcome === 'open' ? 'text-muted-foreground' : pnlColorClass(pickPnl(t, pnlMode)),
                      )}
                    >
                      {t.outcome === 'open' ? 'Open' : formatTradePnl(t, unit, pnlMode)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save Journal'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
