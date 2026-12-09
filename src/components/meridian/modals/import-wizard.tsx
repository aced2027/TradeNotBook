'use client'

/**
 * Meridian Desk — Broker & CSV Import Wizard.
 * Three-step modal: (1) data source & mode, (2) column mapping with smart
 * auto-guess + templates, (3) review & run with SHA-256 dedupe, batch undo.
 * Rendered globally by the app shell whenever `importOpen` is true.
 */

import { useMemo, useState } from 'react'
import Papa from 'papaparse'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardPaste,
  Database,
  FileSpreadsheet,
  Layers,
  Loader2,
  RotateCcw,
  Shuffle,
  Table2,
  Undo2,
  Upload,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { useJournal } from '@/lib/meridian/store'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'

/* -------------------------------- constants -------------------------------- */

type ImportMode = 'round-trip' | 'raw-fills'
type Grouping = 'FIFO' | 'LIFO'

const NOT_MAPPED = '__not_mapped__'

/** Field → CSV column auto-guess patterns. Order matters: specific fields
 *  (exitTime/exitPrice) claim their columns before generic ones (price/time). */
const GUESS_ORDER: { field: string; re: RegExp }[] = [
  { field: 'symbol', re: /symbol|instrument|ticker/i },
  { field: 'side', re: /side|action|buysell|direction/i },
  { field: 'quantity', re: /qty|quantity|size|shares|contracts/i },
  { field: 'exitTime', re: /exit[\s_-]*time|close[\s_-]*time/i },
  { field: 'exitPrice', re: /exit|close/i },
  { field: 'entryTime', re: /time|date|datetime|timestamp/i },
  { field: 'commission', re: /commission|fee/i },
  { field: 'stopLoss', re: /stop/i },
  { field: 'takeProfit', re: /target|tp/i },
  { field: 'entryPrice', re: /price|entry|fill/i },
]

const FIELD_LABELS: Record<string, string> = {
  symbol: 'Symbol',
  side: 'Side / Action',
  quantity: 'Quantity',
  entryPrice: 'Entry Price',
  entryTime: 'Entry Time',
  exitPrice: 'Exit Price',
  exitTime: 'Exit Time',
  commission: 'Commission',
  stopLoss: 'Stop Loss',
  takeProfit: 'Take Profit',
}

const SAMPLE_CSV = [
  'symbol,side,qty,entryPrice,exitPrice,entryTime,exitTime,commission',
  'ES,BUY,2,5231.25,5240.50,2026-12-01T09:32:00,2026-12-01T10:15:00,4.30',
  'NQ,SELL,1,18650.75,18612.25,2026-12-01T11:05:00,2026-12-01T11:47:00,2.60',
  'EURUSD,BUY,100000,1.05045,1.05215,2026-12-01T08:17:00,2026-12-01T12:30:00,2.00',
  'ES,SELL,1,5242.00,5238.75,2026-12-02T09:41:00,2026-12-02T09:58:00,2.15',
  'NQ,BUY,3,18580.50,18625.00,2026-12-02T13:22:00,2026-12-02T15:04:00,6.45',
].join('\n')

/* --------------------------------- helpers --------------------------------- */

function guessMapping(
  columns: string[],
  templateMapping: Record<string, string> | null,
): Record<string, string> {
  const result: Record<string, string> = {}
  const claimed = new Set<string>()
  if (templateMapping) {
    for (const [field, col] of Object.entries(templateMapping)) {
      if (columns.includes(col) && !claimed.has(col)) {
        result[field] = col
        claimed.add(col)
      }
    }
  }
  for (const { field, re } of GUESS_ORDER) {
    if (result[field]) continue
    const hit = columns.find((c) => !claimed.has(c) && re.test(c))
    if (hit) {
      result[field] = hit
      claimed.add(hit)
    }
  }
  return result
}

function requiredFields(mode: ImportMode): string[] {
  return mode === 'raw-fills'
    ? ['symbol', 'side', 'quantity', 'entryPrice', 'entryTime']
    : ['symbol', 'side', 'quantity', 'entryPrice', 'entryTime']
}

function optionalFields(mode: ImportMode): string[] {
  return mode === 'raw-fills'
    ? ['commission']
    : ['exitPrice', 'exitTime', 'commission', 'stopLoss', 'takeProfit']
}

/* ================================== wizard ================================== */

export function ImportWizard() {
  const open = useJournal((s) => s.importOpen)
  if (!open) return null
  return <WizardBody />
}

function WizardBody() {
  const accounts = useJournal((s) => s.accounts)
  const importTemplates = useJournal((s) => s.importTemplates)
  const settings = useJournal((s) => s.settings)
  const closeImport = useJournal((s) => s.closeImport)
  const runImport = useJournal((s) => s.runImport)
  const undoImport = useJournal((s) => s.undoImport)
  const refreshTrades = useJournal((s) => s.refreshTrades)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [mode, setMode] = useState<ImportMode>('round-trip')
  const [grouping, setGrouping] = useState<Grouping>('FIFO')
  const [accountId, setAccountId] = useState(
    () => settings.defaultAccountId ?? accounts[0]?.id ?? '',
  )
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)

  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [sourceLabel, setSourceLabel] = useState<string | null>(null)
  const [pasteText, setPasteText] = useState('')

  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [saveTemplate, setSaveTemplate] = useState(false)
  const [templateName, setTemplateName] = useState('')

  const [importing, setImporting] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [result, setResult] = useState<{ imported: number; skipped: number; batchId: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const account = accounts.find((a) => a.id === accountId) ?? null
  const selectedTemplate = importTemplates.find((t) => t.id === selectedTemplateId) ?? null

  const required = requiredFields(mode)
  const missingRequired = required.filter((f) => !mapping[f])

  /** Rows that would be skipped server-side (missing required values). */
  const invalidRowCount = useMemo(
    () =>
      rows.filter((row) =>
        required.some((f) => {
          const col = mapping[f]
          return !col || (row[col] ?? '').toString().trim() === ''
        }),
      ).length,
    [rows, required, mapping],
  )

  const previewRows = rows.slice(0, 5)
  const mappedFieldList = [...required, ...optionalFields(mode)]

  /* ------------------------------- CSV parsing ------------------------------ */

  const parseCsv = (text: string, label: string) => {
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
    })
    const cols = (parsed.meta.fields ?? []).filter((c) => c != null && c.trim() !== '')
    const data = parsed.data.filter((r) =>
      Object.values(r).some((v) => (v ?? '').toString().trim() !== ''),
    )
    if (!cols.length || !data.length) {
      toast({
        title: 'Nothing to import',
        description: 'Check that the CSV has a header row and at least one data row.',
      })
      return
    }
    setRows(data)
    setColumns(cols)
    setSourceLabel(label)
    setResult(null)
    setError(null)
    const tpl = importTemplates.find((t) => t.id === selectedTemplateId) ?? null
    setMapping(guessMapping(cols, tpl?.mapping ?? null))
    toast({
      title: `Parsed ${data.length} rows`,
      description: `${cols.length} columns detected from ${label}.`,
    })
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: 'File too large', description: 'CSV imports are capped at 10 MB.' })
      return
    }
    try {
      const text = await file.text()
      parseCsv(text, file.name)
    } catch {
      toast({ title: 'Could not read the file' })
    }
  }

  const loadSample = () => {
    setPasteText(SAMPLE_CSV)
    parseCsv(SAMPLE_CSV, 'sample CSV')
  }

  const selectTemplate = (id: string | null) => {
    setSelectedTemplateId(id)
    if (columns.length) {
      const tpl = importTemplates.find((t) => t.id === id) ?? null
      setMapping(guessMapping(columns, tpl?.mapping ?? null))
    }
  }

  /* --------------------------------- import --------------------------------- */

  const handleImport = async () => {
    if (!accountId) {
      toast({ title: 'Select a target account first' })
      return
    }
    if (!rows.length) {
      toast({ title: 'No parsed rows to import' })
      return
    }
    if (missingRequired.length) {
      toast({
        title: 'Map all required columns first',
        description: `Missing: ${missingRequired.map((f) => FIELD_LABELS[f]).join(', ')}`,
      })
      return
    }
    setImporting(true)
    setError(null)
    try {
      // the underlying /api/import response also carries `skipped`
      const res = (await runImport({
        accountId,
        mode,
        grouping,
        rows,
        mapping: Object.fromEntries(Object.entries(mapping).filter(([, v]) => !!v)),
        ...(saveTemplate && templateName.trim()
          ? { templateName: templateName.trim(), saveTemplate: true }
          : {}),
      })) as { imported: number; skipped?: number; batchId: string }
      setResult({ imported: res.imported, skipped: res.skipped ?? 0, batchId: res.batchId })
      await refreshTrades()
      toast({
        title: `Imported ${res.imported} trade${res.imported === 1 ? '' : 's'}`,
        description: res.skipped
          ? `${res.skipped} row${res.skipped === 1 ? '' : 's'} skipped (duplicates or invalid).`
          : 'All rows imported.',
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed. Please try again.')
    } finally {
      setImporting(false)
    }
  }

  const handleUndo = async () => {
    if (!result) return
    setUndoing(true)
    try {
      await undoImport(result.batchId)
      toast({ title: 'Import undone', description: `${result.imported} trades removed from the journal.` })
      closeImport()
    } catch {
      toast({ title: 'Could not undo import', description: 'Please try again.' })
    } finally {
      setUndoing(false)
    }
  }

  /* --------------------------------- stepper -------------------------------- */

  const steps = ['Data Source', 'Map Columns', 'Review & Import']

  const stepper = (
    <div className="flex items-center gap-2">
      {steps.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3
        const state = n < step ? 'done' : n === step ? 'current' : 'todo'
        return (
          <div key={label} className="flex items-center gap-2">
            {i > 0 && (
              <div
                className={cn(
                  'h-px w-6 transition-colors sm:w-10',
                  n <= step ? 'bg-foreground/40' : 'bg-border',
                )}
              />
            )}
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  'num flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold transition-colors',
                  state === 'done' && 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                  state === 'current' && 'bg-foreground text-background',
                  state === 'todo' && 'border border-border text-muted-foreground',
                )}
              >
                {state === 'done' ? <Check className="h-3 w-3" /> : n}
              </span>
              <span
                className={cn(
                  'hidden text-xs font-medium sm:inline',
                  state === 'current' ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {label}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )

  /* --------------------------------- render --------------------------------- */

  return (
    <Dialog open onOpenChange={(v) => { if (!v) closeImport() }}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="space-y-2 border-b border-border px-6 py-4">
          <DialogTitle className="font-display text-lg font-semibold tracking-tight">
            Broker &amp; CSV Import
          </DialogTitle>
          <DialogDescription className="text-xs">
            Bring external executions into the journal — round-trip rows or raw fills matched
            into round trips.
          </DialogDescription>
          <div className="pt-1">{stepper}</div>
        </DialogHeader>

        <div className="meridian-scroll min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {!accounts.length && (
            <div className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              No accounts yet — create one in Settings → Accounts before importing executions.
            </div>
          )}

          {/* ------------------------------ STEP 1 ------------------------------ */}
          {step === 1 && (
            <div className="space-y-6">
              {/* saved connections */}
              <section className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Saved Connections
                </div>
                <p className="text-xs text-muted-foreground">
                  Mapping templates captured from previous imports — selecting one pre-maps
                  matching columns in step 2.
                </p>
                {importTemplates.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
                    No saved templates yet — save one from step 2 after mapping.
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {importTemplates.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => selectTemplate(selectedTemplateId === t.id ? null : t.id)}
                        className={cn(
                          'flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors',
                          selectedTemplateId === t.id
                            ? 'border-foreground/50 bg-accent'
                            : 'border-border hover:border-foreground/30',
                        )}
                      >
                        <Database
                          className={cn(
                            'mt-0.5 h-4 w-4 shrink-0',
                            selectedTemplateId === t.id ? 'text-emerald-500' : 'text-muted-foreground',
                          )}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{t.name}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {t.broker} ·{' '}
                            {Object.keys(t.mapping ?? {})
                              .slice(0, 4)
                              .join(' / ') || 'no mapping'}
                          </span>
                        </span>
                        {selectedTemplateId === t.id && (
                          <Check className="ml-auto h-4 w-4 shrink-0 text-emerald-500" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <Separator />

              {/* import mode */}
              <section className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Import Mode
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setMode('round-trip')}
                    className={cn(
                      'rounded-md border px-3 py-3 text-left transition-colors',
                      mode === 'round-trip'
                        ? 'border-foreground/50 bg-accent'
                        : 'border-border hover:border-foreground/30',
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Table2 className={cn('h-4 w-4', mode === 'round-trip' && 'text-emerald-500')} />
                      Round-Trip Trades
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Each CSV row is a complete trade with entry and exit.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('raw-fills')}
                    className={cn(
                      'rounded-md border px-3 py-3 text-left transition-colors',
                      mode === 'raw-fills'
                        ? 'border-foreground/50 bg-accent'
                        : 'border-border hover:border-foreground/30',
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Layers className={cn('h-4 w-4', mode === 'raw-fills' && 'text-emerald-500')} />
                      Raw Fill Grouping
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Fills are matched into round trips with lot queues.
                    </p>
                  </button>
                </div>
                {mode === 'raw-fills' && (
                  <div className="flex items-center gap-2 pl-1">
                    <span className="text-xs text-muted-foreground">Matching:</span>
                    <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-1">
                      {(['FIFO', 'LIFO'] as Grouping[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGrouping(g)}
                          className={cn(
                            'num rounded-sm px-3 py-1 text-xs font-semibold transition-colors',
                            grouping === g
                              ? 'bg-foreground text-background'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {grouping === 'FIFO'
                        ? 'oldest open lot closes first'
                        : 'newest open lot closes first'}
                    </span>
                  </div>
                )}
              </section>

              <Separator />

              {/* account + csv input */}
              <section className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Data
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="iw-account" className="text-xs text-muted-foreground">
                      Target Account
                    </Label>
                    <Select value={accountId || undefined} onValueChange={setAccountId}>
                      <SelectTrigger id="iw-account" className="w-full">
                        <SelectValue placeholder="Select account" />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} · {a.broker}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">CSV File</Label>
                    <label
                      htmlFor="iw-file"
                      className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Choose .csv file…
                    </label>
                    <input
                      id="iw-file"
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        void handleFile(e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="iw-paste" className="text-xs text-muted-foreground">
                      …or paste CSV text
                    </Label>
                    <button
                      type="button"
                      onClick={loadSample}
                      className="text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                    >
                      Load sample CSV
                    </button>
                  </div>
                  <Textarea
                    id="iw-paste"
                    rows={5}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={'symbol,side,qty,entryPrice,exitPrice,entryTime,exitTime,commission\nES,BUY,2,5231.25,5240.50,2026-12-01T09:32:00,2026-12-01T10:15:00,4.30'}
                    className="num text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => parseCsv(pasteText, 'pasted text')}
                    disabled={!pasteText.trim()}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Parse Pasted CSV
                  </Button>
                </div>

                {rows.length > 0 && (
                  <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3.5 w-3.5" />
                        Parsed <span className="num">{rows.length}</span> rows from{' '}
                        {sourceLabel ?? 'CSV'}
                      </span>
                      <span className="num text-muted-foreground">
                        {columns.length} columns: {columns.slice(0, 8).join(', ')}
                        {columns.length > 8 ? '…' : ''}
                      </span>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ------------------------------ STEP 2 ------------------------------ */}
          {step === 2 && (
            <div className="space-y-5">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Column Mapping
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <Shuffle className="h-3 w-3" />
                    Auto-guessed from headers
                    {selectedTemplate && (
                      <span className="rounded-full border border-border px-2 py-0.5">
                        template: {selectedTemplate.name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {mappedFieldList.map((field) => {
                    const isRequired = required.includes(field)
                    const label =
                      field === 'entryPrice' && mode === 'raw-fills'
                        ? 'Fill Price'
                        : field === 'entryTime' && mode === 'raw-fills'
                          ? 'Fill Time'
                          : FIELD_LABELS[field]
                    return (
                      <div key={field} className="space-y-1.5">
                        <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {label}
                          {isRequired ? (
                            <span className="text-red-500">*</span>
                          ) : (
                            <span className="text-[10px] font-normal text-muted-foreground/60">
                              optional
                            </span>
                          )}
                        </Label>
                        <Select
                          value={mapping[field] ?? NOT_MAPPED}
                          onValueChange={(v) =>
                            setMapping((prev) => {
                              const next = { ...prev }
                              if (v === NOT_MAPPED) delete next[field]
                              else next[field] = v
                              return next
                            })
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Not mapped" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NOT_MAPPED}>Not mapped</SelectItem>
                            {columns.map((c) => (
                              <SelectItem key={c} value={c}>
                                {c}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )
                  })}
                </div>
              </section>

              <Separator />

              {/* preview */}
              <section className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Preview — first {previewRows.length} rows as mapped
                </div>
                <div className="meridian-scroll overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/50">
                      <tr>
                        <th className="px-2.5 py-2 font-medium text-muted-foreground">#</th>
                        {mappedFieldList.map((field) => (
                          <th key={field} className="whitespace-nowrap px-2.5 py-2 font-medium text-muted-foreground">
                            {FIELD_LABELS[field]}
                            {required.includes(field) && <span className="text-red-500"> *</span>}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, i) => (
                        <tr key={i} className="border-b border-border/60 last:border-0">
                          <td className="num px-2.5 py-1.5 text-muted-foreground">{i + 1}</td>
                          {mappedFieldList.map((field) => {
                            const col = mapping[field]
                            const val = col ? (row[col] ?? '').toString() : ''
                            return (
                              <td
                                key={field}
                                className={cn(
                                  'num whitespace-nowrap px-2.5 py-1.5',
                                  val === '' ? 'text-muted-foreground/50' : '',
                                )}
                              >
                                {val === '' ? '—' : val}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <Separator />

              {/* template save */}
              <section className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Mapping Template
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={saveTemplate}
                      onCheckedChange={(v) => setSaveTemplate(v === true)}
                      aria-label="Save mapping as template"
                    />
                    Save mapping as template
                  </label>
                  {saveTemplate && (
                    <Input
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder="e.g. Tradovate — Futures Round-Trip"
                      className="h-8 w-64 text-sm"
                    />
                  )}
                </div>
                {saveTemplate && (
                  <p className="text-[11px] text-muted-foreground">
                    The template appears in Saved Connections for future imports.
                  </p>
                )}
              </section>
            </div>
          )}

          {/* ------------------------------ STEP 3 ------------------------------ */}
          {step === 3 && (
            <div className="space-y-5">
              {result ? (
                /* ---------------------------- success panel ---------------------------- */
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      <Check className="h-4 w-4" />
                      Import complete
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      <div>
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Imported
                        </div>
                        <div className="num text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
                          {result.imported}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Skipped
                        </div>
                        <div className="num text-2xl font-semibold text-muted-foreground">
                          {result.skipped}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Batch
                        </div>
                        <div className="num truncate text-sm font-medium" title={result.batchId}>
                          {result.batchId.slice(0, 13)}…
                        </div>
                      </div>
                    </div>
                    {result.skipped > 0 && (
                      <p className="mt-3 text-xs text-muted-foreground">
                        Skipped rows are exact duplicates (SHA-256 fill hash) or rows missing
                        required fields.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button variant="outline" onClick={closeImport}>
                      Done
                    </Button>
                    <Button
                      variant="outline"
                      className="text-red-600 dark:text-red-400"
                      onClick={() => void handleUndo()}
                      disabled={undoing}
                    >
                      {undoing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Undo2 className="h-4 w-4" />
                      )}
                      Undo Import
                    </Button>
                  </div>
                </div>
              ) : (
                /* ----------------------------- review panel ---------------------------- */
                <div className="space-y-5">
                  <section className="space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Review
                    </div>
                    <div className="grid gap-x-6 gap-y-2.5 rounded-md border border-border p-4 sm:grid-cols-2">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-muted-foreground">Mode</span>
                        <span className="font-medium">
                          {mode === 'round-trip' ? 'Round-Trip Trades' : 'Raw Fill Grouping'}
                        </span>
                      </div>
                      {mode === 'raw-fills' && (
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="text-muted-foreground">Grouping</span>
                          <span className="num font-medium">{grouping}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-muted-foreground">Account</span>
                        <span className="truncate font-medium">
                          {account ? `${account.name} · ${account.broker}` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-muted-foreground">Rows</span>
                        <span className="num font-medium">{rows.length}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-muted-foreground">Source</span>
                        <span className="truncate font-medium">{sourceLabel ?? '—'}</span>
                      </div>
                      {saveTemplate && templateName.trim() && (
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="text-muted-foreground">Save template</span>
                          <span className="truncate font-medium">{templateName.trim()}</span>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Field Mapping
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {mappedFieldList.map((field) => {
                        const col = mapping[field]
                        return (
                          <span
                            key={field}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                              col
                                ? required.includes(field)
                                  ? 'border-emerald-500/40 bg-emerald-500/5'
                                  : 'border-border'
                                : 'border-red-500/40 text-red-600 dark:text-red-400',
                            )}
                          >
                            {FIELD_LABELS[field]}
                            <span className="text-muted-foreground">→</span>
                            <span className="num">{col ?? 'unmapped'}</span>
                          </span>
                        )
                      })}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Validation
                    </div>
                    <div className="space-y-1.5 rounded-md border border-border bg-muted/30 px-3 py-2.5 text-xs">
                      <div className="flex items-start gap-2 text-muted-foreground">
                        <FileSpreadsheet className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          SHA-256 deduplication skips already-imported fills — re-running the
                          same file imports nothing twice.
                        </span>
                      </div>
                      {invalidRowCount > 0 && (
                        <div className="flex items-start gap-2 text-amber-600 dark:text-amber-400">
                          <Shuffle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            <span className="num font-semibold">{invalidRowCount}</span> of{' '}
                            <span className="num">{rows.length}</span> rows are missing required
                            fields and will be skipped and reported.
                          </span>
                        </div>
                      )}
                      {mode === 'raw-fills' && (
                        <div className="flex items-start gap-2 text-muted-foreground">
                          <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            Unmatched fills stay open as positions; matched fills become closed
                            round trips ({grouping} lot matching).
                          </span>
                        </div>
                      )}
                    </div>
                  </section>

                  {error && (
                    <div className="space-y-1.5 rounded-md border border-red-500/40 bg-red-500/5 px-3 py-2.5">
                      <div className="text-sm font-medium text-red-600 dark:text-red-400">
                        Import failed
                      </div>
                      <p className="text-xs text-muted-foreground">{error}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ------------------------------- footer ------------------------------- */}
        <div className="flex items-center justify-between gap-2 border-t border-border bg-card/60 px-6 py-3">
          <div className="min-w-0 text-[11px] text-muted-foreground">
            {step === 1 && (rows.length > 0 ? (
              <span className="num">
                {rows.length} rows · {columns.length} columns ready
              </span>
            ) : (
              'Upload or paste a CSV to continue'
            ))}
            {step === 2 &&
              (missingRequired.length ? (
                <span className="text-amber-600 dark:text-amber-400">
                  Required: {missingRequired.map((f) => FIELD_LABELS[f]).join(', ')}
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400">
                  All required columns mapped
                </span>
              ))}
            {step === 3 && !result && (
              <span className="num">
                {rows.length} rows → {account?.name ?? 'no account'}
              </span>
            )}
            {step === 3 && result && <span>Batch {result.batchId.slice(0, 8)}</span>}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {step === 1 && (
              <Button
                onClick={() => setStep(2)}
                disabled={!rows.length || !accountId || !accounts.length}
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}
            {step === 2 && (
              <>
                <Button variant="outline" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button onClick={() => setStep(3)} disabled={missingRequired.length > 0}>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </>
            )}
            {step === 3 && !result && (
              <>
                <Button variant="outline" onClick={() => setStep(2)} disabled={importing}>
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  onClick={() => void handleImport()}
                  disabled={importing || !accounts.length || !accountId}
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4" />
                  )}
                  {importing ? 'Importing…' : 'Run Import'}
                </Button>
              </>
            )}
            {step === 3 && result && (
              <Button variant="outline" onClick={() => setStep(1)}>
                <RotateCcw className="h-4 w-4" />
                Import Another File
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
