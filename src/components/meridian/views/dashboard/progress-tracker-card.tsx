'use client'

/**
 * Meridian Desk — progress tracker card.
 * 8-week discipline heatmap (Sun..Sat columns × 8 week rows), daily checklist
 * persisted per-day to localStorage, rule-adherence bar, green/red day counts
 * and the current trading-day streak. Privacy mode renders R multiples only.
 *
 * The daily checklist is fully editable in place: items can be added, renamed
 * inline (pencil) and removed (dustbin) — changes persist to workspace
 * settings while per-day tick state migrates along with renames.
 */
import { useEffect, useMemo, useState } from 'react'
import { Check, Flame, Pencil, Plus, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { ChartCard, HeatmapGrid } from '@/components/meridian/charts/svg-charts'
import { toast } from '@/hooks/use-toast'
import { addDaysToKey, dayKeyLabel, parseDayKey } from '@/lib/meridian/time'
import { formatMoney, formatPct, formatSigned } from '@/lib/meridian/format'
import { useJournal } from '@/lib/meridian/store'
import type { Metrics } from '@/lib/meridian/calc'
import type { MetricTrade, PnlMode, WorkspaceSettings } from '@/lib/meridian/types'
import { dayValueMap, tradingDayStreak } from './helpers'

const WEEK_HEADER = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAX_CHECKLIST_ITEMS = 20

/**
 * Daily checklist — mounted with `key={todayKey}` by the parent so each day
 * starts fresh: the persisted state is read once via the lazy useState
 * initializer (never re-set from an effect) and every change is saved to
 * localStorage by a single effect.
 *
 * Items live in workspace settings; this component edits them in place —
 * add (input + add button), rename (pencil → inline editor) and delete
 * (dustbin at the end of the row). Per-day tick state follows renames.
 */
function DailyChecklist({ items, todayKey }: { items: string[]; todayKey: string }) {
  const setSettings = useJournal((s) => s.setSettings)
  const storageKey = `meridian-checklist:${todayKey}`
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {}
    try {
      const raw = window.localStorage.getItem(storageKey)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  })
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [newItem, setNewItem] = useState('')

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(checked))
    } catch {
      /* storage unavailable — checklist stays in-memory for this session */
    }
  }, [checked, storageKey])

  const doneCount = items.filter((i) => checked[i]).length
  const atCapacity = items.length >= MAX_CHECKLIST_ITEMS

  const saveError = () =>
    toast({
      title: 'Could not save checklist',
      description: 'Please try again in a moment.',
      variant: 'destructive',
    })

  const persistItems = (next: string[]) => {
    setSettings({ checklist: next }).catch(saveError)
  }

  const toggleCheck = (item: string) => {
    const next = { ...checked, [item]: !checked[item] }
    setChecked(next)
    if (items.length > 0 && items.every((i) => next[i])) {
      toast({
        title: 'Daily checklist complete',
        description: 'Every pre-trade check is ticked — execute the plan.',
      })
    }
  }

  /* ------------------------------ item editing ----------------------------- */

  const addItem = () => {
    const v = newItem.trim()
    if (!v) return
    if (atCapacity) {
      toast({ title: `Maximum of ${MAX_CHECKLIST_ITEMS} items reached`, variant: 'destructive' })
      return
    }
    if (items.includes(v)) {
      toast({ title: 'That checklist item already exists', variant: 'destructive' })
      return
    }
    setNewItem('')
    persistItems([...items, v])
  }

  const removeItem = (item: string) => {
    const nextChecked = { ...checked }
    delete nextChecked[item]
    setChecked(nextChecked)
    if (editing === item) setEditing(null)
    persistItems(items.filter((i) => i !== item))
  }

  const startEdit = (item: string) => {
    setEditing(item)
    setDraft(item)
  }

  const commitEdit = () => {
    if (editing == null) return
    const v = draft.trim()
    if (!v || v === editing) {
      setEditing(null)
      return
    }
    if (items.includes(v)) {
      toast({ title: 'That checklist item already exists', variant: 'destructive' })
      return
    }
    // migrate the per-day tick state to the renamed item
    const nextChecked = { ...checked }
    if (nextChecked[editing] !== undefined) {
      nextChecked[v] = nextChecked[editing]
      delete nextChecked[editing]
    }
    setChecked(nextChecked)
    setEditing(null)
    persistItems(items.map((i) => (i === editing ? v : i)))
  }

  /* ---------------------------------- view --------------------------------- */

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Daily checklist
        </span>
        <span className="num text-[10px] text-muted-foreground">
          {doneCount}/{items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          No checklist items yet — add your pre-session routine below.
        </p>
      ) : (
        <div className="space-y-1.5">
          {items.map((item, i) =>
            editing === item ? (
              /* ------------------------- inline edit row ------------------------ */
              <div key={`edit-${i}-${item}`} className="flex items-center gap-1.5">
                <Input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitEdit()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditing(null)
                    }
                  }}
                  maxLength={200}
                  className="h-7 text-xs"
                  aria-label={`Edit checklist item: ${item}`}
                />
                <button
                  type="button"
                  onClick={commitEdit}
                  className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-emerald-500"
                  aria-label={`Save checklist item: ${item}`}
                  title="Save"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label="Cancel editing"
                  title="Cancel"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              /* ------------------------ normal checklist row ---------------------- */
              <div
                key={`${i}-${item}`}
                className="flex items-start gap-2 text-xs"
              >
                <label className="flex min-w-0 flex-1 cursor-pointer select-none items-start gap-2">
                  <Checkbox
                    checked={!!checked[item]}
                    onCheckedChange={() => toggleCheck(item)}
                    className="mt-0.5"
                    aria-label={item}
                  />
                  <span className={cn(checked[item] && 'line-through text-muted-foreground')}>
                    {item}
                  </span>
                </label>
                <div className="mt-0.5 flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="rounded p-1 text-muted-foreground/60 transition-colors hover:text-foreground"
                    aria-label={`Edit checklist item: ${item}`}
                    title="Edit item"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item)}
                    className="rounded p-1 text-muted-foreground/60 transition-colors hover:text-red-500"
                    aria-label={`Delete checklist item: ${item}`}
                    title="Delete item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ),
          )}
        </div>
      )}

      {/* ------------------------------ add item ------------------------------ */}
      <div className="mt-2 flex items-center gap-1.5">
        <Input
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addItem()
            }
          }}
          disabled={atCapacity}
          maxLength={200}
          className="h-7 text-xs"
          placeholder={atCapacity ? `Maximum of ${MAX_CHECKLIST_ITEMS} items` : 'Add checklist item…'}
          aria-label="New checklist item"
        />
        <Button
          size="sm"
          variant="outline"
          className="h-7 shrink-0 px-2 text-xs"
          onClick={addItem}
          disabled={atCapacity || !newItem.trim()}
          aria-label="Add checklist item"
          title="Add item"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      <p className="mt-1.5 text-[10px] text-muted-foreground">Resets each trading day ({todayKey}).</p>
    </div>
  )
}

export function ProgressTrackerCard({
  trades,
  mode,
  privacy,
  metrics,
  settings,
  todayKey,
  tz,
}: {
  trades: MetricTrade[]
  mode: PnlMode
  privacy: boolean
  metrics: Metrics
  settings: WorkspaceSettings
  todayKey: string
  tz: string
}) {
  /* -------------------------- heatmap (8 weeks) --------------------------- */
  const dayMap = useMemo(() => dayValueMap(trades, mode, privacy), [trades, mode, privacy])

  const cells = useMemo(() => {
    const { y, m, d } = parseDayKey(todayKey)
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = Sunday
    // grid starts on the Sunday 8 weeks back → 8 rows × 7 columns (Sun..Sat)
    const startKey = addDaysToKey(todayKey, -(49 + dow), tz)
    const out: { label: string; value: number | null; title: string }[] = []
    for (let i = 0; i < 56; i++) {
      const key = addDaysToKey(startKey, i, tz)
      const v = key > todayKey ? null : (dayMap.get(key) ?? null)
      out.push({
        label: String(Number(key.slice(8))),
        value: v,
        title: `${dayKeyLabel(key, tz, true)} · ${
          v == null ? 'no trades' : privacy ? formatSigned(v, 2, 'R') : formatMoney(v, { sign: true })
        }`,
      })
    }
    return out
  }, [dayMap, todayKey, tz, privacy])

  const streak = useMemo(
    () => tradingDayStreak(trades.map((t) => t.dayKey), todayKey, tz),
    [trades, todayKey, tz],
  )

  return (
    <ChartCard
      title="Progress Tracker"
      action={
        <span className="text-[10px] text-muted-foreground">
          last 8 weeks · {privacy ? 'R per day' : 'daily net P&L'}
        </span>
      }
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="grid grid-cols-7 gap-1">
            {WEEK_HEADER.map((d) => (
              <div
                key={d}
                className="text-center text-[9px] font-semibold uppercase tracking-wide text-muted-foreground pb-0.5"
              >
                {d}
              </div>
            ))}
          </div>
          <HeatmapGrid
            columns={7}
            cells={cells}
            formatValue={(v) => (privacy ? formatSigned(v, 1, 'R') : formatSigned(v, 0))}
          />
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md border border-border bg-muted/30 p-2">
              <div className="num text-lg font-bold leading-none flex items-center justify-center gap-1">
                <Flame className="h-3.5 w-3.5 text-emerald-500" />
                {streak}
              </div>
              <div className="text-[9px] uppercase tracking-wide text-muted-foreground mt-1">
                Day streak
              </div>
            </div>
            <div className="rounded-md border border-border bg-muted/30 p-2">
              <div className="num text-lg font-bold leading-none text-emerald-500">{metrics.greenDays}</div>
              <div className="text-[9px] uppercase tracking-wide text-muted-foreground mt-1">
                Green days
              </div>
            </div>
            <div className="rounded-md border border-border bg-muted/30 p-2">
              <div className="num text-lg font-bold leading-none text-red-500">{metrics.redDays}</div>
              <div className="text-[9px] uppercase tracking-wide text-muted-foreground mt-1">
                Red days
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between text-[11px] mb-1">
              <span className="text-muted-foreground">Rule adherence</span>
              <span className="num font-semibold">
                {metrics.ruleAdherence != null ? formatPct(metrics.ruleAdherence, 0) : '—'}
              </span>
            </div>
            <Progress value={metrics.ruleAdherence ?? 0} className="h-1.5" />
            <p className="mt-1 text-[10px] text-muted-foreground">
              Share of playbook rule checks passed on filtered trades.
            </p>
          </div>

          <DailyChecklist key={todayKey} items={settings.checklist} todayKey={todayKey} />
        </div>
      </div>
    </ChartCard>
  )
}
