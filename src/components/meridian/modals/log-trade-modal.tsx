'use client'

/**
 * Meridian Desk — Log Trade Execution modal.
 * Full create/edit form for a single trade: essentials, execution details,
 * chart screenshots, and psychology — with a live P&L / R preview strip.
 * Rendered globally by the app shell whenever `logTradeOpen` is true.
 */

import { useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  ChevronDown,
  ImagePlus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { useJournal, type LogTradeDefaults } from '@/lib/meridian/store'
import {
  EMOTION_OPTIONS,
  MISTAKE_OPTIONS,
  SESSION_OPTIONS,
  TRADE_STYLE_OPTIONS,
  type AttachmentDTO,
  type InstrumentClass,
  type Side,
  type TradeDTO,
  type TradeInput,
  type TradeStatus,
} from '@/lib/meridian/types'
import {
  INSTRUMENT_PRESETS,
  SETUP_OPTIONS,
  TIMEFRAME_OPTIONS,
  lookupPreset,
} from '@/lib/meridian/instruments'
import { MARKET_CONDITIONS } from '@/lib/meridian/types'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '@/lib/meridian/time'
import { formatMoney, formatSigned } from '@/lib/meridian/format'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

/* -------------------------------- constants -------------------------------- */

const MAX_ATTACHMENTS = 5
const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024
const TAG_COLORS = ['#10b981', '#f59e0b', '#ef4444', '#71717a', '#a1a1aa', '#52525b']
const PRESET_LIST_ID = 'meridian-instrument-presets'

type UploadItem = { name: string; mimeType: string; size: number; data: string }

interface FormState {
  accountId: string
  symbol: string
  side: Side
  quantity: string
  entryPrice: string
  exitPrice: string
  stopLoss: string
  takeProfit: string
  entryTime: string // datetime-local value (workspace tz wall clock)
  exitTime: string
  commission: string
  fees: string
  swap: string
  multiplier: string
  tickSize: string
  pipSize: string
  instrumentClass: InstrumentClass
  playbookId: string // '' = none
  session: string
  style: string // '' = unset (Scalping / Day Trade / Swing / Position)
  rating: number
  setup: string
  tagIds: string[]
  mistakes: string[]
  expiredOption: boolean
  marketCondition: string
  timeframe: string
  emotionPre: string
  emotionDuring: string
  emotionPost: string
  lessons: string
  mistakesNext: string
  notes: string
}

/* --------------------------------- helpers --------------------------------- */

function toNum(v: string): number | null {
  const s = v.trim()
  if (s === '') return null
  const n = Number(s.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

function numOr(v: string, fallback: number): number {
  return toNum(v) ?? fallback
}

function asciiOf(bytes: Uint8Array, from: number, to: number): string {
  let out = ''
  for (let i = from; i < to; i++) out += String.fromCharCode(bytes[i])
  return out
}

function looksLikeImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length > 12 && asciiOf(bytes, 0, 4) === 'RIFF' && asciiOf(bytes, 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  return null
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsArrayBuffer(file)
  })
}

/* ------------------------------ form defaulting ----------------------------- */

function makeFormState(args: {
  editTrade: TradeDTO | null
  defaults: LogTradeDefaults | null
  defaultAccountId: string | null
  firstAccountId: string | undefined
  todayKey: string
  tz: string
}): FormState {
  const { editTrade: t, defaults, defaultAccountId, firstAccountId, todayKey, tz } = args
  return {
    accountId: t?.accountId ?? defaults?.accountId ?? defaultAccountId ?? firstAccountId ?? '',
    symbol: t?.symbol ?? '',
    side: t?.side ?? 'LONG',
    quantity: t ? String(t.quantity) : '1',
    entryPrice: t ? String(t.entryPrice) : '',
    exitPrice: t != null && t.exitPrice != null ? String(t.exitPrice) : '',
    stopLoss: t?.stopLoss != null ? String(t.stopLoss) : '',
    takeProfit: t?.takeProfit != null ? String(t.takeProfit) : '',
    entryTime: t
      ? toDatetimeLocalValue(t.entryTime, tz)
      : `${defaults?.dayKey ?? todayKey}T09:30`,
    exitTime: t?.exitTime ? toDatetimeLocalValue(t.exitTime, tz) : '',
    commission: t ? String(t.commission) : '0',
    fees: t ? String(t.fees) : '0',
    swap: t ? String(t.swap) : '0',
    multiplier: t ? String(t.multiplier) : '1',
    tickSize: t ? String(t.tickSize) : '0.01',
    pipSize: t ? String(t.pipSize) : '0',
    instrumentClass: t?.instrumentClass ?? 'equity',
    playbookId: t?.playbookId ?? '',
    session: t?.session ?? '',
    style: t?.style ?? '',
    rating: t?.rating ?? 3,
    setup: t?.setup ?? '',
    tagIds: t ? t.tags.map((x) => x.id) : [],
    mistakes: t ? [...t.mistakes] : [],
    expiredOption: t?.expiredOption ?? false,
    marketCondition: t?.marketCondition ?? '',
    timeframe: t?.timeframe ?? '',
    emotionPre: t?.emotionPre ?? '',
    emotionDuring: t?.emotionDuring ?? '',
    emotionPost: t?.emotionPost ?? '',
    lessons: t?.lessons ?? '',
    mistakesNext: t?.mistakesNext ?? '',
    notes: t?.notes ?? '',
  }
}

/* ------------------------------ small UI pieces ----------------------------- */

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </div>
  )
}

function Field({
  label,
  children,
  hint,
  htmlFor,
}: {
  label: string
  children: React.ReactNode
  hint?: React.ReactNode
  htmlFor?: string
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint ? <div className="text-[11px] leading-snug text-muted-foreground">{hint}</div> : null}
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
  className,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
        active
          ? 'border-foreground/60 bg-foreground text-background'
          : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
        className,
      )}
    >
      {children}
    </button>
  )
}

/* ================================== modal ================================== */

export function LogTradeModal() {
  const open = useJournal((s) => s.logTradeOpen)
  if (!open) return null
  return <LogTradeForm />
}

function LogTradeForm() {
  const accounts = useJournal((s) => s.accounts)
  const playbooks = useJournal((s) => s.playbooks)
  const tags = useJournal((s) => s.tags)
  const trades = useJournal((s) => s.trades)
  const settings = useJournal((s) => s.settings)
  const todayKey = useJournal((s) => s.todayKey)
  const logTradeDefaults = useJournal((s) => s.logTradeDefaults)
  const logTradeEditId = useJournal((s) => s.logTradeEditId)
  const closeLogTrade = useJournal((s) => s.closeLogTrade)
  const saveTrade = useJournal((s) => s.saveTrade)
  const openReport = useJournal((s) => s.openReport)
  const createTag = useJournal((s) => s.createTag)

  const tz = settings.timezone
  const editTrade = useMemo(
    () => (logTradeEditId ? trades.find((t) => t.id === logTradeEditId) ?? null : null),
    [logTradeEditId, trades],
  )

  const [f, setF] = useState<FormState>(() =>
    makeFormState({
      editTrade: editTrade,
      defaults: logTradeDefaults,
      defaultAccountId: settings.defaultAccountId,
      firstAccountId: accounts[0]?.id,
      todayKey,
      tz,
    }),
  )
  const [existingAttachments, setExistingAttachments] = useState<AttachmentDTO[]>(() =>
    editTrade ? [...editTrade.attachments] : [],
  )
  const [newUploads, setNewUploads] = useState<UploadItem[]>([])
  const [execOpen, setExecOpen] = useState(true)
  const [saving, setSaving] = useState(false)

  /* inline tag creation */
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState(TAG_COLORS[0])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setF((prev) => ({ ...prev, [key]: value }))

  const symbolPreset = useMemo(() => lookupPreset(f.symbol), [f.symbol])

  /* ------------------------------ live preview ----------------------------- */

  const preview = useMemo(() => {
    const qty = toNum(f.quantity)
    const entry = toNum(f.entryPrice)
    const exit = toNum(f.exitPrice)
    const mult = toNum(f.multiplier)
    const costs =
      numOr(f.commission, 0) + numOr(f.fees, 0) + numOr(f.swap, 0)
    if (qty == null || entry == null || mult == null || mult <= 0) return null
    const dir = f.side === 'LONG' ? 1 : -1
    const gross =
      exit != null
        ? new Decimal(exit).minus(entry).times(dir).times(qty).times(mult).toDecimalPlaces(2).toNumber()
        : 0
    const net = new Decimal(gross).minus(costs).toDecimalPlaces(2).toNumber()
    const stop = toNum(f.stopLoss)
    const risk =
      stop != null
        ? new Decimal(entry).minus(stop).abs().times(qty).times(mult).toDecimalPlaces(2).toNumber()
        : 0
    const r =
      risk > 0 && exit != null
        ? new Decimal(net).div(risk).toDecimalPlaces(2).toNumber()
        : null
    return { gross, net, risk, r }
  }, [f.quantity, f.entryPrice, f.exitPrice, f.multiplier, f.commission, f.fees, f.swap, f.side, f.stopLoss])

  const totalAttachments = existingAttachments.length + newUploads.length

  /* ------------------------------- attachments ------------------------------ */

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    let slots = MAX_ATTACHMENTS - totalAttachments
    if (slots <= 0) {
      toast({ title: 'Screenshot limit reached', description: `A trade can hold at most ${MAX_ATTACHMENTS} chart images.` })
      return
    }
    for (const file of Array.from(files)) {
      if (slots <= 0) {
        toast({ title: 'Screenshot limit reached', description: `Only the first ${MAX_ATTACHMENTS} images were added.` })
        break
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast({ title: `"${file.name}" is too large`, description: 'Chart screenshots must be under 4.5 MB.' })
        continue
      }
      try {
        const buf = await readFileAsArrayBuffer(file)
        const mime = looksLikeImage(new Uint8Array(buf))
        if (!mime) {
          toast({
            title: `"${file.name}" rejected`,
            description: 'Content is not a valid PNG, JPEG or WEBP (magic-byte check failed).',
          })
          continue
        }
        const data = await readFileAsDataUrl(file)
        setNewUploads((prev) => [...prev, { name: file.name, mimeType: mime, size: file.size, data }])
        slots -= 1
      } catch {
        toast({ title: `Could not read "${file.name}"` })
      }
    }
  }

  /* --------------------------------- saving -------------------------------- */

  const handleSave = async (thenReport: boolean) => {
    const errors: string[] = []
    if (!accounts.length) errors.push('Create an account in Settings before logging trades.')
    if (!f.accountId) errors.push('Account is required.')
    const symbol = f.symbol.trim().toUpperCase()
    if (!symbol) errors.push('Instrument symbol is required.')
    const qty = toNum(f.quantity)
    if (qty == null || qty <= 0) errors.push('Quantity must be a positive number.')
    const entry = toNum(f.entryPrice)
    if (entry == null) errors.push('Entry price is required.')
    if (!f.entryTime) errors.push('Entry date & time is required.')
    const exit = f.exitPrice.trim() === '' ? null : toNum(f.exitPrice)
    if (f.exitPrice.trim() !== '' && exit == null) errors.push('Exit price must be a valid number.')
    if (exit != null && !f.exitTime) {
      errors.push('Exit date & time is required when an exit price is set.')
    }
    const mult = toNum(f.multiplier)
    if (mult == null || mult <= 0) errors.push('Multiplier must be a positive number.')
    const tick = toNum(f.tickSize)
    if (tick == null || tick <= 0) errors.push('Tick size must be a positive number.')
    if (errors.length) {
      toast({ title: 'Cannot save trade', description: errors[0] })
      return
    }

    const stop = f.stopLoss.trim() === '' ? null : toNum(f.stopLoss)
    const target = f.takeProfit.trim() === '' ? null : toNum(f.takeProfit)
    const plannedRisk =
      stop != null && entry != null && qty != null && mult != null
        ? new Decimal(entry).minus(stop).abs().times(qty).times(mult).toDecimalPlaces(2).toNumber()
        : editTrade?.plannedRisk ?? 0

    const status: TradeStatus = exit != null ? 'CLOSED' : f.expiredOption ? 'EXPIRED' : 'OPEN'

    const payload: TradeInput = {
      ...(logTradeEditId ? { id: logTradeEditId } : {}),
      accountId: f.accountId,
      symbol,
      instrumentClass: f.instrumentClass,
      side: f.side,
      quantity: qty as number,
      multiplier: mult as number,
      tickSize: tick as number,
      pipSize: numOr(f.pipSize, 0),
      entryPrice: entry as number,
      exitPrice: exit,
      stopLoss: stop,
      takeProfit: target,
      entryTime: fromDatetimeLocalValue(f.entryTime, tz),
      exitTime: f.exitTime ? fromDatetimeLocalValue(f.exitTime, tz) : null,
      commission: numOr(f.commission, 0),
      fees: numOr(f.fees, 0),
      swap: numOr(f.swap, 0),
      status,
      playbookId: f.playbookId || null,
      session: f.session,
      style: f.style,
      rating: f.rating,
      setup: f.setup.trim(),
      mistakes: f.mistakes,
      marketCondition: f.marketCondition,
      timeframe: f.timeframe,
      emotionPre: f.emotionPre,
      emotionDuring: f.emotionDuring,
      emotionPost: f.emotionPost,
      lessons: f.lessons,
      mistakesNext: f.mistakesNext,
      notes: f.notes,
      expiredOption: f.expiredOption,
      mae: editTrade?.mae ?? 0,
      mfe: editTrade?.mfe ?? 0,
      plannedRisk,
      tagIds: f.tagIds,
      attachments: [
        ...existingAttachments.map((a) => ({ name: a.name, mimeType: a.mimeType, size: a.size, data: a.data })),
        ...newUploads,
      ].slice(0, MAX_ATTACHMENTS),
    }

    setSaving(true)
    try {
      const saved = await saveTrade(payload)
      toast({ title: 'Trade saved', description: `${symbol} ${f.side} · ${saved.id.slice(-6).toUpperCase()}` })
      closeLogTrade()
      if (thenReport) openReport(saved.id)
    } catch (e) {
      toast({
        title: 'Could not save trade',
        description: e instanceof Error ? e.message : 'Please try again.',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleCreateTag = async () => {
    const name = newTagName.trim()
    if (!name) {
      toast({ title: 'Name the tag first' })
      return
    }
    try {
      const tag = await createTag(name, newTagColor)
      set('tagIds', [...f.tagIds, tag.id])
      setNewTagName('')
      setTagPopoverOpen(false)
      toast({ title: `Tag "${name}" created` })
    } catch {
      toast({ title: 'Could not create tag' })
    }
  }

  const toggleTag = (id: string) =>
    set('tagIds', f.tagIds.includes(id) ? f.tagIds.filter((x) => x !== id) : [...f.tagIds, id])

  const toggleMistake = (m: string) =>
    set('mistakes', f.mistakes.includes(m) ? f.mistakes.filter((x) => x !== m) : [...f.mistakes, m])

  /* --------------------------------- render -------------------------------- */

  const instrumentHint = symbolPreset
    ? symbolPreset.pipSize > 0
      ? `${symbolPreset.symbol} · ${symbolPreset.label} · 100k lot · pip ${symbolPreset.pipSize} · tick ${symbolPreset.tickSize}`
      : symbolPreset.multiplier > 1
        ? `${symbolPreset.symbol} · ${symbolPreset.label} · $${symbolPreset.multiplier}/pt · ${symbolPreset.tickSize} tick`
        : `${symbolPreset.symbol} · ${symbolPreset.label} · tick ${symbolPreset.tickSize}`
    : null

  return (
    <Dialog open onOpenChange={(v) => { if (!v) closeLogTrade() }}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <datalist id={PRESET_LIST_ID}>
          {INSTRUMENT_PRESETS.map((p) => (
            <option key={p.symbol} value={p.symbol}>
              {p.label}
            </option>
          ))}
        </datalist>

        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle className="font-display text-lg font-semibold tracking-tight">
            {editTrade ? 'Edit Trade' : 'Log Trade Execution'}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {editTrade
              ? `Editing ${editTrade.symbol} · ref ${editTrade.id.slice(-6).toUpperCase()}`
              : 'Record the execution, context, and psychology of a single trade.'}
          </DialogDescription>
        </DialogHeader>

        <div className="meridian-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {!accounts.length && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              No accounts yet — create one in Settings → Accounts before logging trades.
            </div>
          )}

          {/* ------------------------------ 1 · ESSENTIALS ------------------------------ */}
          <section className="space-y-4">
            <SectionLabel>Essentials</SectionLabel>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Account" htmlFor="lt-account">
                <Select value={f.accountId || undefined} onValueChange={(v) => set('accountId', v)}>
                  <SelectTrigger id="lt-account" className="w-full">
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Instrument Symbol" htmlFor="lt-symbol" hint={instrumentHint}>
                <Input
                  id="lt-symbol"
                  list={PRESET_LIST_ID}
                  value={f.symbol}
                  onChange={(e) => {
                    const v = e.target.value
                    const preset = lookupPreset(v)
                    setF((prev) => ({
                      ...prev,
                      symbol: v,
                      ...(preset
                        ? {
                            multiplier: String(preset.multiplier),
                            tickSize: String(preset.tickSize),
                            pipSize: String(preset.pipSize),
                            instrumentClass: preset.cls,
                          }
                        : {}),
                    }))
                  }}
                  placeholder="ES, NQ, EURUSD…"
                  autoCapitalize="characters"
                  className="num"
                />
              </Field>

              <Field label="Direction">
                <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => set('side', 'LONG')}
                    className={cn(
                      'rounded-sm px-2 py-1.5 text-xs font-semibold transition-colors',
                      f.side === 'LONG'
                        ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/40 dark:text-emerald-400'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    LONG
                  </button>
                  <button
                    type="button"
                    onClick={() => set('side', 'SHORT')}
                    className={cn(
                      'rounded-sm px-2 py-1.5 text-xs font-semibold transition-colors',
                      f.side === 'SHORT'
                        ? 'bg-red-500/15 text-red-600 ring-1 ring-red-500/40 dark:text-red-400'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    SHORT
                  </button>
                </div>
              </Field>

              <Field label="Quantity" htmlFor="lt-qty">
                <Input
                  id="lt-qty"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={f.quantity}
                  onChange={(e) => set('quantity', e.target.value)}
                  className="num"
                />
              </Field>

              <Field label="Entry Price" htmlFor="lt-entry">
                <Input
                  id="lt-entry"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={f.entryPrice}
                  onChange={(e) => set('entryPrice', e.target.value)}
                  placeholder="0.00"
                  className="num"
                />
              </Field>

              <Field
                label="Exit Price"
                htmlFor="lt-exit"
                hint={f.exitPrice.trim() === '' ? 'Leave blank for an open position.' : undefined}
              >
                <Input
                  id="lt-exit"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={f.exitPrice}
                  onChange={(e) => set('exitPrice', e.target.value)}
                  placeholder="Open"
                  className="num"
                />
              </Field>

              <Field label="Multiplier" htmlFor="lt-mult">
                <Input
                  id="lt-mult"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={f.multiplier}
                  onChange={(e) => set('multiplier', e.target.value)}
                  className="num"
                />
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Tick" htmlFor="lt-tick">
                  <Input
                    id="lt-tick"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={f.tickSize}
                    onChange={(e) => set('tickSize', e.target.value)}
                    className="num"
                  />
                </Field>
                <Field label="Pip" htmlFor="lt-pip">
                  <Input
                    id="lt-pip"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={f.pipSize}
                    onChange={(e) => set('pipSize', e.target.value)}
                    className="num"
                  />
                </Field>
              </div>
            </div>
          </section>

          <Separator />

          {/* --------------------------- 2 · EXECUTION DETAILS --------------------------- */}
          <section>
            <Collapsible open={execOpen} onOpenChange={setExecOpen}>
              <div className="flex items-center justify-between">
                <SectionLabel>Execution Details</SectionLabel>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                    {execOpen ? 'Hide' : 'Show'}
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', execOpen && 'rotate-180')} />
                  </Button>
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Field
                    label="Stop Loss"
                    htmlFor="lt-stop"
                    hint={
                      preview && preview.risk > 0
                        ? `Risk: ${formatMoney(preview.risk)} (1R)`
                        : undefined
                    }
                  >
                    <Input
                      id="lt-stop"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={f.stopLoss}
                      onChange={(e) => set('stopLoss', e.target.value)}
                      placeholder="None"
                      className="num"
                    />
                  </Field>
                  <Field label="Take Profit" htmlFor="lt-tp">
                    <Input
                      id="lt-tp"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={f.takeProfit}
                      onChange={(e) => set('takeProfit', e.target.value)}
                      placeholder="None"
                      className="num"
                    />
                  </Field>
                  <Field label="Entry Date & Time" htmlFor="lt-entry-time">
                    <Input
                      id="lt-entry-time"
                      type="datetime-local"
                      value={f.entryTime}
                      onChange={(e) => set('entryTime', e.target.value)}
                      className="num"
                    />
                  </Field>
                  <Field label="Exit Date & Time" htmlFor="lt-exit-time">
                    <Input
                      id="lt-exit-time"
                      type="datetime-local"
                      value={f.exitTime}
                      onChange={(e) => set('exitTime', e.target.value)}
                      className="num"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-3 gap-4 sm:grid-cols-6">
                  <Field label="Commission" htmlFor="lt-comm">
                    <Input
                      id="lt-comm"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={f.commission}
                      onChange={(e) => set('commission', e.target.value)}
                      className="num"
                    />
                  </Field>
                  <Field label="Fees" htmlFor="lt-fees">
                    <Input
                      id="lt-fees"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={f.fees}
                      onChange={(e) => set('fees', e.target.value)}
                      className="num"
                    />
                  </Field>
                  <Field label="Swap" htmlFor="lt-swap">
                    <Input
                      id="lt-swap"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={f.swap}
                      onChange={(e) => set('swap', e.target.value)}
                      className="num"
                    />
                  </Field>
                  <Field label="Strategy / Playbook" htmlFor="lt-playbook">
                    <Select
                      value={f.playbookId || 'none'}
                      onValueChange={(v) => set('playbookId', v === 'none' ? '' : v)}
                    >
                      <SelectTrigger id="lt-playbook" className="w-full">
                        <SelectValue placeholder="None" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {playbooks.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Style" htmlFor="lt-style" hint="Scalping · Day Trade · Swing · Position">
                    <Select value={f.style || undefined} onValueChange={(v) => set('style', v)}>
                      <SelectTrigger id="lt-style" className="w-full">
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        {TRADE_STYLE_OPTIONS.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Session" htmlFor="lt-session">
                    <Select value={f.session || undefined} onValueChange={(v) => set('session', v)}>
                      <SelectTrigger id="lt-session" className="w-full">
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        {SESSION_OPTIONS.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Execution Rating">
                    <div className="flex h-9 items-center gap-1">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => set('rating', i)}
                          aria-label={`Rate execution ${i} of 5`}
                          className="rounded-sm p-0.5 transition-transform hover:scale-110"
                        >
                          <Star
                            className={cn(
                              'h-4 w-4',
                              i <= f.rating
                                ? 'fill-foreground text-foreground'
                                : 'text-muted-foreground/30',
                            )}
                          />
                        </button>
                      ))}
                      <span className="num ml-2 text-xs text-muted-foreground">{f.rating}/5</span>
                    </div>
                  </Field>
                  <Field label="Setup Label" htmlFor="lt-setup" hint="Pick a known setup or type your own.">
                    <Input
                      id="lt-setup"
                      list="meridian-setup-options"
                      value={f.setup}
                      onChange={(e) => set('setup', e.target.value)}
                      placeholder="e.g. Opening range break"
                    />
                    <datalist id="meridian-setup-options">
                      {SETUP_OPTIONS.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </Field>
                </div>

                {/* Tags */}
                <Field
                  label="Tags"
                  hint={tags.length === 0 ? 'No tags yet — create one inline.' : 'Click to toggle · plus button to create.'}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {tags.map((t) => (
                      <Chip key={t.id} active={f.tagIds.includes(t.id)} onClick={() => toggleTag(t.id)}>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: t.color }}
                          />
                          {t.name}
                        </span>
                      </Chip>
                    ))}
                    <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
                        >
                          + New tag
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-64 space-y-3 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Create tag
                        </div>
                        <Input
                          value={newTagName}
                          onChange={(e) => setNewTagName(e.target.value)}
                          placeholder="Tag name"
                          className="h-8 text-sm"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void handleCreateTag()
                            }
                          }}
                        />
                        <div className="flex items-center gap-1.5">
                          {TAG_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              aria-label={`Color ${c}`}
                              onClick={() => setNewTagColor(c)}
                              className={cn(
                                'h-5 w-5 rounded-full ring-offset-2 ring-offset-background transition-all',
                                newTagColor === c && 'ring-2 ring-foreground',
                              )}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        <Button size="sm" className="w-full" onClick={() => void handleCreateTag()}>
                          Create & select
                        </Button>
                      </PopoverContent>
                    </Popover>
                  </div>
                </Field>

                {/* Mistakes */}
                <Field label="Mistakes">
                  <div className="flex flex-wrap gap-1.5">
                    {MISTAKE_OPTIONS.map((m) => (
                      <Chip
                        key={m}
                        active={f.mistakes.includes(m)}
                        onClick={() => toggleMistake(m)}
                        className={cn(
                          f.mistakes.includes(m) && 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400',
                        )}
                      >
                        {m}
                      </Chip>
                    ))}
                  </div>
                </Field>
              </CollapsibleContent>
            </Collapsible>
          </section>

          <Separator />

          {/* --------------------------- 3 · CHARTS & CONTEXT --------------------------- */}
          <section className="space-y-4">
            <SectionLabel>Charts &amp; Context</SectionLabel>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="lt-upload" className="sr-only">
                  Upload chart screenshots
                </Label>
                <label
                  htmlFor="lt-upload"
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground',
                    totalAttachments >= MAX_ATTACHMENTS && 'pointer-events-none opacity-50',
                  )}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload chart screenshots
                  <span className="num text-[11px]">
                    {totalAttachments}/{MAX_ATTACHMENTS}
                  </span>
                </label>
                <input
                  id="lt-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleFiles(e.target.files)
                    e.target.value = ''
                  }}
                />
                <span className="text-[11px] text-muted-foreground">
                  PNG / JPEG / WEBP · max 4.5 MB each · up to {MAX_ATTACHMENTS}
                </span>
              </div>

              {(existingAttachments.length > 0 || newUploads.length > 0) && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {existingAttachments.map((a) => (
                    <div
                      key={a.id}
                      className="group relative aspect-video overflow-hidden rounded-md border border-border bg-muted"
                    >
                      <img src={a.data} alt={a.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setExistingAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                        className="absolute right-1 top-1 rounded-sm bg-background/80 p-1 opacity-0 transition-opacity group-hover:opacity-100"
                        aria-label={`Remove ${a.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                      <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {a.name}
                      </span>
                    </div>
                  ))}
                  {newUploads.map((u, i) => (
                    <div
                      key={`${u.name}-${i}`}
                      className="group relative aspect-video overflow-hidden rounded-md border border-emerald-500/30 bg-muted"
                    >
                      <img src={u.data} alt={u.name} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setNewUploads((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute right-1 top-1 rounded-sm bg-background/80 p-1 opacity-0 transition-opacity group-hover:opacity-100"
                        aria-label={`Remove ${u.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                      <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {u.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {totalAttachments === 0 && (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                  <ImagePlus className="h-3.5 w-3.5" />
                  No screenshots attached yet — chart context powers the AI review.
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
                <div>
                  <div className="text-xs font-medium">Expired Option</div>
                  <div className="text-[11px] text-muted-foreground">Position expired worthless</div>
                </div>
                <Switch
                  checked={f.expiredOption}
                  onCheckedChange={(v) => set('expiredOption', v)}
                  aria-label="Expired option"
                />
              </div>
              <Field label="Market Condition" htmlFor="lt-mc">
                <Select value={f.marketCondition || undefined} onValueChange={(v) => set('marketCondition', v)}>
                  <SelectTrigger id="lt-mc" className="w-full">
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {MARKET_CONDITIONS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Timeframe" htmlFor="lt-tf">
                <Select value={f.timeframe || undefined} onValueChange={(v) => set('timeframe', v)}>
                  <SelectTrigger id="lt-tf" className="w-full">
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEFRAME_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </section>

          <Separator />

          {/* ------------------------------ 4 · PSYCHOLOGY ------------------------------ */}
          <section className="space-y-4">
            <SectionLabel>Psychology</SectionLabel>

            <Field label="Pre-Trade Emotion">
              <div className="flex flex-wrap gap-1.5">
                {EMOTION_OPTIONS.map((e) => (
                  <Chip
                    key={e}
                    active={f.emotionPre === e}
                    onClick={() => set('emotionPre', f.emotionPre === e ? '' : e)}
                  >
                    {e}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label="During-Trade Emotion">
              <div className="flex flex-wrap gap-1.5">
                {EMOTION_OPTIONS.map((e) => (
                  <Chip
                    key={e}
                    active={f.emotionDuring === e}
                    onClick={() => set('emotionDuring', f.emotionDuring === e ? '' : e)}
                  >
                    {e}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label="Post-Trade Emotion">
              <div className="flex flex-wrap gap-1.5">
                {EMOTION_OPTIONS.map((e) => (
                  <Chip
                    key={e}
                    active={f.emotionPost === e}
                    onClick={() => set('emotionPost', f.emotionPost === e ? '' : e)}
                  >
                    {e}
                  </Chip>
                ))}
              </div>
            </Field>

            <div className="grid grid-cols-1 gap-4">
              <Field label="Lessons Learned" htmlFor="lt-lessons">
                <Textarea
                  id="lt-lessons"
                  rows={2}
                  value={f.lessons}
                  onChange={(e) => set('lessons', e.target.value)}
                  placeholder="What did the market teach you on this trade?"
                />
              </Field>
              <Field label="Mistakes to Avoid Next Time" htmlFor="lt-mistakes-next">
                <Textarea
                  id="lt-mistakes-next"
                  rows={2}
                  value={f.mistakesNext}
                  onChange={(e) => set('mistakesNext', e.target.value)}
                  placeholder="Concrete corrections for the next session…"
                />
              </Field>
              <Field label="Execution Notes" htmlFor="lt-notes">
                <Textarea
                  id="lt-notes"
                  rows={3}
                  value={f.notes}
                  onChange={(e) => set('notes', e.target.value)}
                  placeholder="How did the trade actually unfold — fills, management, context…"
                />
              </Field>
            </div>
          </section>
        </div>

        {/* ------------------------------ 5 · ACTIONS ------------------------------ */}
        <div className="space-y-3 border-t border-border bg-card/60 px-6 py-3">
          {/* live preview strip */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Live preview
            </span>
            <span className="num text-muted-foreground">
              Gross{' '}
              <span
                className={cn(
                  'font-medium',
                  preview ? (preview.gross > 0 ? 'text-emerald-500' : preview.gross < 0 ? 'text-red-500' : '') : '',
                )}
              >
                {preview ? formatMoney(preview.gross, { sign: true }) : '—'}
              </span>
            </span>
            <span className="num text-muted-foreground">
              Net{' '}
              <span
                className={cn(
                  'font-medium',
                  preview ? (preview.net > 0 ? 'text-emerald-500' : preview.net < 0 ? 'text-red-500' : '') : '',
                )}
              >
                {preview ? formatMoney(preview.net, { sign: true }) : '—'}
              </span>
            </span>
            <span className="num text-muted-foreground">
              R{' '}
              <span
                className={cn(
                  'font-medium',
                  preview?.r != null ? (preview.r > 0 ? 'text-emerald-500' : preview.r < 0 ? 'text-red-500' : '') : '',
                )}
              >
                {preview?.r != null ? formatSigned(preview.r, 2, 'R') : '—'}
              </span>
            </span>
            {preview && preview.risk > 0 && (
              <span className="num text-muted-foreground">
                Risk <span className="font-medium">{formatMoney(preview.risk)}</span> (1R)
              </span>
            )}
            <span className="ml-auto text-[11px] text-muted-foreground">
              {f.exitPrice.trim() === ''
                ? f.expiredOption
                  ? 'Status: EXPIRED'
                  : 'Status: OPEN'
                : 'Status: CLOSED'}
            </span>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={closeLogTrade} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleSave(true)}
              disabled={saving || !accounts.length}
            >
              Save &amp; Generate Report
            </Button>
            <Button onClick={() => void handleSave(false)} disabled={saving || !accounts.length}>
              {saving ? 'Saving…' : editTrade ? 'Save Changes' : 'Save Trade'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
