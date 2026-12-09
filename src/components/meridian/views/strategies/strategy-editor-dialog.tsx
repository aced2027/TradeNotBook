'use client'

/**
 * Meridian Desk — strategy (playbook) editor dialog.
 * Create + edit a playbook: descriptive fields plus a categorized rules
 * editor (Market Context / Entry Triggers / Risk & Sizing / Management & Exit)
 * with add / remove / reorder controls.
 */

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useJournal } from '@/lib/meridian/store'
import { RULE_CATEGORIES, type PlaybookDTO, type RuleCategory } from '@/lib/meridian/types'

export const STRATEGY_CATEGORIES = ['Day Trading', 'Swing', 'Scalping', 'Position', 'Discretionary']

type RulesDraft = Record<RuleCategory, string[]>

function emptyRules(): RulesDraft {
  return {
    'Market Context': [],
    'Entry Triggers': [],
    'Risk & Sizing': [],
    'Trade Management & Exit': [],
  }
}

interface Draft {
  name: string
  description: string
  setup: string
  instruments: string
  timeframes: string
  sessions: string
  riskPerTrade: string
  category: string
  rules: RulesDraft
}

function draftFromPlaybook(p: PlaybookDTO | null): Draft {
  const rules = emptyRules()
  if (p) {
    const sorted = [...p.rules].sort((a, b) => a.sortOrder - b.sortOrder)
    for (const r of sorted) {
      const cat = (RULE_CATEGORIES as string[]).includes(r.category)
        ? (r.category as RuleCategory)
        : 'Market Context'
      rules[cat].push(r.text)
    }
  }
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    setup: p?.setup ?? '',
    instruments: p?.instruments ?? '',
    timeframes: p?.timeframes ?? '',
    sessions: p?.sessions ?? '',
    riskPerTrade: p ? String(Math.round(p.riskPerTrade * 10000) / 10000) : '0.5',
    category: STRATEGY_CATEGORIES.includes(p?.category ?? '') ? (p?.category as string) : 'Day Trading',
    rules,
  }
}

/* ------------------------------ rules section ------------------------------ */

function RuleSection({
  title,
  texts,
  hasError,
  onChange,
}: {
  title: RuleCategory
  texts: string[]
  hasError: boolean
  onChange: (next: string[]) => void
}) {
  const [pending, setPending] = useState('')

  const addRule = () => {
    const v = pending.trim()
    if (!v) return
    onChange([...texts, v])
    setPending('')
  }

  const setText = (idx: number, value: string) => {
    onChange(texts.map((t, i) => (i === idx ? value : t)))
  }

  const removeAt = (idx: number) => {
    onChange(texts.filter((_, i) => i !== idx))
  }

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= texts.length) return
    const next = [...texts]
    const tmp = next[idx]
    next[idx] = next[target]
    next[target] = tmp
    onChange(next)
  }

  return (
    <div className="rounded-lg border border-border bg-background/40 p-2.5 sm:p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </span>
        <span className="num text-[10px] text-muted-foreground">{texts.length}</span>
      </div>

      {texts.length === 0 && (
        <p className="text-[11px] text-muted-foreground/70">No rules in this section yet.</p>
      )}

      <div className="space-y-1.5">
        {texts.map((text, idx) => (
          <div key={`${title}-${idx}`} className="flex items-center gap-1">
            <span className="num w-5 shrink-0 text-right text-[10px] text-muted-foreground">
              {idx + 1}
            </span>
            <Input
              value={text}
              onChange={(e) => setText(idx, e.target.value)}
              className={`h-8 text-xs ${hasError && !text.trim() ? 'border-red-500/70 focus-visible:ring-red-500/30' : ''}`}
              placeholder="Rule text…"
              aria-label={`${title} rule ${idx + 1}`}
            />
            <div className="flex shrink-0 items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-6"
                disabled={idx === 0}
                onClick={() => move(idx, -1)}
                aria-label={`Move rule ${idx + 1} up`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-6"
                disabled={idx === texts.length - 1}
                onClick={() => move(idx, 1)}
                aria-label={`Move rule ${idx + 1} down`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-6 text-muted-foreground hover:text-red-500"
                onClick={() => removeAt(idx)}
                aria-label={`Remove rule ${idx + 1}`}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <div className="w-5 shrink-0" />
        <Input
          value={pending}
          onChange={(e) => setPending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addRule()
            }
          }}
          className="h-8 text-xs"
          placeholder={`Add a ${title.toLowerCase()} rule…`}
          aria-label={`New ${title} rule`}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0 px-2 text-xs"
          onClick={addRule}
          disabled={!pending.trim()}
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      </div>

      {hasError && (
        <p className="text-[11px] text-red-500">Rule text cannot be empty — fill it in or remove it.</p>
      )}
    </div>
  )
}

/* --------------------------------- dialog ---------------------------------- */

export function StrategyEditorDialog({
  open,
  playbook,
  onOpenChange,
}: {
  open: boolean
  /** null → create mode */
  playbook: PlaybookDTO | null
  onOpenChange: (v: boolean) => void
}) {
  const savePlaybook = useJournal((s) => s.savePlaybook)
  const [draft, setDraft] = useState<Draft>(() => draftFromPlaybook(null))
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState(false)
  const [ruleErrorCat, setRuleErrorCat] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setDraft(draftFromPlaybook(playbook))
      setNameError(false)
      setRuleErrorCat(null)
    }
  }, [open, playbook])

  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
  }

  const setRules = (cat: RuleCategory, texts: string[]) => {
    setDraft((d) => ({ ...d, rules: { ...d.rules, [cat]: texts } }))
  }

  const handleSave = async () => {
    const name = draft.name.trim()
    if (!name) {
      setNameError(true)
      toast({ title: 'Name required', description: 'Give the strategy a short, recognizable name.', variant: 'destructive' })
      return
    }
    for (const cat of RULE_CATEGORIES) {
      if (draft.rules[cat].some((r) => !r.trim())) {
        setRuleErrorCat(cat)
        toast({ title: 'Incomplete rule', description: `Every rule in “${cat}” needs text — fill it in or remove it.`, variant: 'destructive' })
        return
      }
    }
    setNameError(false)
    setRuleErrorCat(null)

    const risk = Number.parseFloat(draft.riskPerTrade)
    const rules = RULE_CATEGORIES.flatMap((cat) =>
      draft.rules[cat]
        .map((text) => text.trim())
        .filter((text) => text.length > 0)
        .map((text) => ({ category: cat, text })),
    )

    setSaving(true)
    try {
      await savePlaybook({
        id: playbook?.id,
        name,
        description: draft.description.trim(),
        setup: draft.setup.trim(),
        instruments: draft.instruments.trim(),
        timeframes: draft.timeframes.trim(),
        sessions: draft.sessions.trim(),
        riskPerTrade: Number.isFinite(risk) && risk > 0 ? risk : 0,
        category: draft.category,
        rules,
      })
      toast({
        title: playbook ? 'Strategy updated' : 'Strategy created',
        description: name,
      })
      onOpenChange(false)
    } catch (e) {
      toast({
        title: 'Could not save strategy',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="meridian-scroll max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display">
            {playbook ? 'Edit Strategy' : 'New Strategy'}
          </DialogTitle>
          <DialogDescription>
            {playbook
              ? 'Update the playbook definition and its checklist rules. Trades stay linked.'
              : 'Define a playbook: what you trade, when, and the rules that grade every trade.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* identity */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="strategy-name" className="text-xs">
                Name <span className="text-red-500">*</span>
              </Label>
              <Input
                id="strategy-name"
                value={draft.name}
                onChange={(e) => {
                  setNameError(false)
                  setField('name', e.target.value)
                }}
                placeholder="e.g. Opening Range Breakout"
                className={nameError ? 'border-red-500/70 focus-visible:ring-red-500/30' : ''}
              />
              {nameError && <p className="text-[11px] text-red-500">Name is required.</p>}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="strategy-description" className="text-xs">
                Description
              </Label>
              <Textarea
                id="strategy-description"
                value={draft.description}
                onChange={(e) => setField('description', e.target.value)}
                rows={2}
                placeholder="What edge does this strategy capture?"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="strategy-setup" className="text-xs">
                Setup
              </Label>
              <Textarea
                id="strategy-setup"
                value={draft.setup}
                onChange={(e) => setField('setup', e.target.value)}
                rows={2}
                placeholder="e.g. 15m opening range → breakout with volume confirmation → continuation into 10:30"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="strategy-instruments" className="text-xs">
                Instruments
              </Label>
              <Input
                id="strategy-instruments"
                value={draft.instruments}
                onChange={(e) => setField('instruments', e.target.value)}
                placeholder="ES, NQ"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="strategy-timeframes" className="text-xs">
                Timeframes
              </Label>
              <Input
                id="strategy-timeframes"
                value={draft.timeframes}
                onChange={(e) => setField('timeframes', e.target.value)}
                placeholder="5m, 15m"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="strategy-sessions" className="text-xs">
                Sessions
              </Label>
              <Input
                id="strategy-sessions"
                value={draft.sessions}
                onChange={(e) => setField('sessions', e.target.value)}
                placeholder="Open Drive, Morning"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="strategy-risk" className="text-xs">
                Risk % per trade
              </Label>
              <Input
                id="strategy-risk"
                type="number"
                min={0}
                step={0.05}
                value={draft.riskPerTrade}
                onChange={(e) => setField('riskPerTrade', e.target.value)}
                className="num text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Category</Label>
              <Select value={draft.category} onValueChange={(v) => setField('category', v)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Pick a style" />
                </SelectTrigger>
                <SelectContent>
                  {STRATEGY_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c} className="text-xs">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* categorized rules */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Rules
              </span>
              <span className="text-[10px] text-muted-foreground">
                Rules become the checklist graded on every linked trade
              </span>
            </div>
            {RULE_CATEGORIES.map((cat) => (
              <RuleSection
                key={cat}
                title={cat}
                texts={draft.rules[cat]}
                hasError={ruleErrorCat === cat}
                onChange={(next) => setRules(cat, next)}
              />
            ))}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving ? 'Saving…' : playbook ? 'Save Changes' : 'Create Strategy'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
