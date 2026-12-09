'use client'

/**
 * Meridian Desk — Settings view.
 * Workspace administration: trading accounts, behavioral-insight thresholds
 * (revenge-trade window, overtrading limit), workspace preferences (timezone,
 * weekly review day, daily checklist) and data export (read-only review
 * bundle JSON + local database info).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  Database,
  Download,
  Gauge,
  Globe2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { useJournal } from '@/lib/meridian/store'
import { downloadReviewBundle } from '@/lib/meridian/api'
import { AccountsSection } from './settings/accounts-section'
import { SettingsCard } from './settings/settings-card'

/* ------------------------------- constants --------------------------------- */

const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Curated IANA zones grouped by region (institutional desks). */
const TIMEZONE_GROUPS: { label: string; zones: string[] }[] = [
  {
    label: 'Americas',
    zones: [
      'America/New_York',
      'America/Toronto',
      'America/Chicago',
      'America/Mexico_City',
      'America/Denver',
      'America/Phoenix',
      'America/Los_Angeles',
      'America/Vancouver',
      'America/Anchorage',
      'America/Sao_Paulo',
    ],
  },
  {
    label: 'Europe & Africa',
    zones: [
      'Europe/London',
      'Europe/Dublin',
      'Europe/Paris',
      'Europe/Berlin',
      'Europe/Zurich',
      'Europe/Madrid',
      'Europe/Amsterdam',
      'Europe/Moscow',
      'Europe/Athens',
      'Africa/Johannesburg',
    ],
  },
  {
    label: 'Asia & Middle East',
    zones: [
      'Asia/Dubai',
      'Asia/Kolkata',
      'Asia/Bangkok',
      'Asia/Singapore',
      'Asia/Hong_Kong',
      'Asia/Shanghai',
      'Asia/Tokyo',
      'Asia/Seoul',
    ],
  },
  {
    label: 'Oceania & Pacific',
    zones: ['Australia/Sydney', 'Australia/Perth', 'Pacific/Auckland', 'Pacific/Honolulu'],
  },
  { label: 'Reference', zones: ['UTC'] },
]

const MAX_CHECKLIST_ITEMS = 20

/* ------------------------------- thresholds -------------------------------- */

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10)
  if (Number.isNaN(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/**
 * Number field with debounced commits (800 ms) and an immediate commit on
 * blur. Remounts via `key` whenever the persisted value changes, so external
 * updates (bootstrap, post-save canonicalization) never clobber typing.
 */
function DebouncedNumberField({
  id,
  label,
  icon,
  description,
  min,
  max,
  step,
  value,
  onCommit,
}: {
  id: string
  label: string
  icon: ReactNode
  description: string
  min: number
  max: number
  step: number
  value: number
  onCommit: (v: number) => void
}) {
  const [str, setStr] = useState(() => String(value))
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /* clear any pending debounce on unmount */
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const commit = (raw: string) => {
    const n = clampInt(raw, min, max, value)
    if (n === value) return
    onCommit(n)
  }

  const handleChange = (next: string) => {
    setStr(next)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      commit(next)
    }, 800)
  }

  const handleBlur = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    commit(str)
    /* canonicalize the field (clamped value, or the unchanged current one) */
    setStr(String(clampInt(str, min, max, value)))
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="flex items-center gap-1.5 text-xs">
        {icon}
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={str}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        className="num h-8 text-xs"
      />
      <p className="text-[11px] leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}

function ThresholdsSection() {
  const revengeWindow = useJournal((s) => s.settings.revengeTradeWindowMin)
  const maxTradesPerDay = useJournal((s) => s.settings.maxTradesPerDay)
  const setSettings = useJournal((s) => s.setSettings)

  const commitThreshold = useCallback(
    (patch: { revengeTradeWindowMin?: number; maxTradesPerDay?: number }) => {
      void setSettings(patch)
        .then(() => toast({ title: 'Thresholds saved' }))
        .catch(() =>
          toast({
            title: 'Could not save thresholds',
            description: 'Please try again.',
            variant: 'destructive',
          }),
        )
    },
    [setSettings],
  )

  return (
    <SettingsCard
      title="Behavioral Insight Thresholds"
      description="Tuning knobs for the Reports view's discipline insights. Saved automatically."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <DebouncedNumberField
          key={`revenge-${revengeWindow}`}
          id="threshold-revenge"
          label="Revenge trade window (minutes)"
          icon={<Clock className="h-3.5 w-3.5 text-muted-foreground" />}
          description={
            'Consecutive-loss window used by Reports insights — a trade taken within this many minutes after a loss is flagged as a potential revenge trade. 0–1440.'
          }
          min={0}
          max={1440}
          step={5}
          value={revengeWindow}
          onCommit={(v) => commitThreshold({ revengeTradeWindowMin: v })}
        />

        <DebouncedNumberField
          key={`max-${maxTradesPerDay}`}
          id="threshold-maxtrades"
          label="Max trades per day"
          icon={<Gauge className="h-3.5 w-3.5 text-muted-foreground" />}
          description={
            'Overtrading alert threshold — days with more trades than this are flagged in Reports insights. 1–100.'
          }
          min={1}
          max={100}
          step={1}
          value={maxTradesPerDay}
          onCommit={(v) => commitThreshold({ maxTradesPerDay: v })}
        />
      </div>
    </SettingsCard>
  )
}

/* ------------------------------- workspace --------------------------------- */

function WorkspaceSection() {
  const settings = useJournal((s) => s.settings)
  const setSettings = useJournal((s) => s.setSettings)
  const [newItem, setNewItem] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const tzGroups = useMemo(() => {
    const known = new Set(TIMEZONE_GROUPS.flatMap((g) => g.zones))
    if (settings.timezone && !known.has(settings.timezone)) {
      return [{ label: 'Current', zones: [settings.timezone] }, ...TIMEZONE_GROUPS]
    }
    return TIMEZONE_GROUPS
  }, [settings.timezone])

  const saveError = (what: string) => (e: unknown) =>
    toast({
      title: `Could not save ${what}`,
      description: e instanceof Error ? e.message : undefined,
      variant: 'destructive',
    })

  const atCapacity = settings.checklist.length >= MAX_CHECKLIST_ITEMS

  const addChecklistItem = () => {
    const v = newItem.trim()
    if (!v || atCapacity) return
    void setSettings({ checklist: [...settings.checklist, v] }).catch(saveError('checklist'))
    setNewItem('')
  }

  const removeChecklistItem = (idx: number) => {
    if (editing === settings.checklist[idx]) setEditing(null)
    void setSettings({ checklist: settings.checklist.filter((_, i) => i !== idx) }).catch(
      saveError('checklist'),
    )
  }

  const startEditChecklistItem = (item: string) => {
    setEditing(item)
    setDraft(item)
  }

  const commitEditChecklistItem = () => {
    if (editing == null) return
    const v = draft.trim()
    if (!v || v === editing) {
      setEditing(null)
      return
    }
    if (settings.checklist.includes(v)) {
      toast({ title: 'That checklist item already exists', variant: 'destructive' })
      return
    }
    setEditing(null)
    void setSettings({
      checklist: settings.checklist.map((i) => (i === editing ? v : i)),
    }).catch(saveError('checklist'))
  }

  return (
    <SettingsCard
      title="Workspace"
      description="Day boundaries, review cadence and the pre-session checklist used by Day View."
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs">
              <Globe2 className="h-3.5 w-3.5 text-muted-foreground" />
              Timezone (IANA)
            </Label>
            <Select
              value={settings.timezone}
              onValueChange={(v) => void setSettings({ timezone: v }).catch(saveError('timezone'))}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Pick a timezone" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {tzGroups.map((g) => (
                  <SelectGroup key={g.label}>
                    <SelectLabel className="text-[10px] uppercase tracking-wider">
                      {g.label}
                    </SelectLabel>
                    {g.zones.map((tz) => (
                      <SelectItem key={tz} value={tz} className="text-xs">
                        {tz.replace(/_/g, ' ')}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Day View and day boundaries follow this zone.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs">
              <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
              Weekly review day
            </Label>
            <Select
              value={settings.weeklyReviewDay}
              onValueChange={(v) =>
                void setSettings({ weeklyReviewDay: v }).catch(saveError('review day'))
              }
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Pick a day" />
              </SelectTrigger>
              <SelectContent>
                {WEEK_DAYS.map((d) => (
                  <SelectItem key={d} value={d} className="text-xs">
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The day your weekly review session is scheduled for.
            </p>
          </div>
        </div>

        <Separator />

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label className="flex items-center gap-1.5 text-xs">
              <ClipboardList className="h-3.5 w-3.5 text-muted-foreground" />
              Daily checklist
            </Label>
            <span className="num text-[10px] text-muted-foreground">
              {settings.checklist.length} / {MAX_CHECKLIST_ITEMS}
            </span>
          </div>

          <ul className="space-y-1">
            {settings.checklist.map((item, i) =>
              editing === item ? (
                <li
                  key={`edit-${i}-${item}`}
                  className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2.5 py-1.5"
                >
                  <span className="num w-4 shrink-0 text-right text-[10px] text-muted-foreground">
                    {i + 1}
                  </span>
                  <Input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitEditChecklistItem()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditing(null)
                      }
                    }}
                    maxLength={200}
                    className="h-7 min-w-0 flex-1 text-xs"
                    aria-label={`Edit checklist item: ${item}`}
                  />
                  <button
                    type="button"
                    onClick={commitEditChecklistItem}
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
                </li>
              ) : (
                <li
                  key={`${i}-${item}`}
                  className="group flex items-center gap-2 rounded-md border border-border bg-background/40 px-2.5 py-1.5"
                >
                  <span className="num w-4 shrink-0 text-right text-[10px] text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs" title={item}>
                    {item}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEditChecklistItem(item)}
                    className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                    aria-label={`Edit checklist item: ${item}`}
                    title="Edit item"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeChecklistItem(i)}
                    className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-red-500"
                    aria-label={`Delete checklist item: ${item}`}
                    title="Delete item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ),
            )}
            {settings.checklist.length === 0 && (
              <li className="text-xs text-muted-foreground">
                No checklist items yet — add your pre-session routine.
              </li>
            )}
          </ul>

          <div className="flex items-center gap-1.5">
            <Input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addChecklistItem()
                }
              }}
              disabled={atCapacity}
              className="h-8 text-xs"
              placeholder={
                atCapacity ? `Maximum of ${MAX_CHECKLIST_ITEMS} items reached` : 'Add checklist item…'
              }
              aria-label="New checklist item"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8 shrink-0 px-2 text-xs"
              onClick={addChecklistItem}
              disabled={!newItem.trim() || atCapacity}
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </div>
        </div>
      </div>
    </SettingsCard>
  )
}

/* ---------------------------------- data ----------------------------------- */

function DataSection() {
  const tradeCount = useJournal((s) => s.trades.length)
  const playbookCount = useJournal((s) => s.playbooks.length)
  const noteCount = useJournal((s) => s.notes.length)

  return (
    <SettingsCard title="Data">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium">Read-Only Review Bundle</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Full read-only snapshot of trades, playbooks, notes and settings as JSON — opens in a
              new tab.
            </p>
          </div>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => downloadReviewBundle()}>
            <Download className="h-4 w-4" />
            Export JSON
          </Button>
        </div>

        <Separator />

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Database className="h-3.5 w-3.5 shrink-0" />
          <span>
            Local SQLite · WAL mode · <span className="num">{tradeCount}</span> trades ·{' '}
            <span className="num">{playbookCount}</span> playbooks ·{' '}
            <span className="num">{noteCount}</span> notes
          </span>
        </div>
      </div>
    </SettingsCard>
  )
}

/* ---------------------------------- view ----------------------------------- */

export function SettingsView() {
  return (
    <div className="meridian-scroll flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        {/* header row */}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-display text-base font-bold tracking-tight">Settings</h2>
          <span className="text-[11px] text-muted-foreground">
            Workspace preferences — changes save to the local database
          </span>
        </div>

        <AccountsSection />
        <ThresholdsSection />
        <WorkspaceSection />
        <DataSection />
      </div>
    </div>
  )
}
