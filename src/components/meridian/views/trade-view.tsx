'use client'

/**
 * Meridian Desk — Trade View: the full execution ledger.
 * Rolling summary metric cards, searchable/sortable/customizable ledger,
 * bulk actions, CSV export, filter presets, and the per-day
 * "Trading Notes Book" PDF export.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookDown,
  Bookmark,
  BookmarkPlus,
  Columns3,
  Download,
  Layers,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import Papa from 'papaparse'
import { jsPDF } from 'jspdf'

import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { useAllTrades, useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { computeDayStats, computeMetrics, pickPnl } from '@/lib/meridian/calc'
import {
  formatAggregatePnl,
  formatDuration,
  formatMoney,
  formatPct,
  formatPf,
  formatPrice,
  formatSigned,
  formatTradePnl,
  formatVolume,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import {
  dayKeyLabel,
  formatDateInTz,
  formatDateTimeInTz,
  formatTimeInTz,
  todayKeyInTz,
} from '@/lib/meridian/time'
import type { MetricTrade, TradeFilters } from '@/lib/meridian/types'
import { Sparkline } from '@/components/meridian/charts/svg-charts'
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
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/* --------------------------------- config ---------------------------------- */

type SortKey = 'date' | 'symbol' | 'pnl' | 'r' | 'duration' | 'rating'
type SortDir = 'asc' | 'desc'

interface ColumnDef {
  key: string
  label: string
  sortable?: SortKey
  align?: 'left' | 'right'
}

const COLUMNS: ColumnDef[] = [
  { key: 'date', label: 'Date', sortable: 'date' },
  { key: 'symbol', label: 'Symbol', sortable: 'symbol' },
  { key: 'side', label: 'Side' },
  { key: 'qty', label: 'Qty', align: 'right' },
  { key: 'entryExit', label: 'Entry / Exit', align: 'right' },
  { key: 'stopTarget', label: 'Stop / Target', align: 'right' },
  { key: 'pnl', label: 'Net P&L', sortable: 'pnl', align: 'right' },
  { key: 'r', label: 'R', sortable: 'r', align: 'right' },
  { key: 'edge', label: 'Edge (MAE/MFE)' },
  { key: 'duration', label: 'Duration', sortable: 'duration' },
  { key: 'style', label: 'Style' },
  { key: 'session', label: 'Session' },
  { key: 'strategy', label: 'Strategy' },
  { key: 'setup', label: 'Setup' },
  { key: 'tags', label: 'Tags' },
  { key: 'rating', label: 'Rating', sortable: 'rating' },
  { key: 'status', label: 'Status' },
]

const DEFAULT_VISIBLE = COLUMNS.map((c) => c.key)
const PRESETS_LS_KEY = 'meridian-filter-presets'
const COLUMNS_LS_KEY = 'meridian-trade-columns'

function loadVisibleColumns(): string[] {
  if (typeof window === 'undefined') return DEFAULT_VISIBLE
  try {
    const raw = window.localStorage.getItem(COLUMNS_LS_KEY)
    if (!raw) return DEFAULT_VISIBLE
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed) && parsed.length) {
      const valid = parsed.filter((k): k is string => typeof k === 'string' && DEFAULT_VISIBLE.includes(k))
      if (valid.length) {
        // one-time migration: surface the Style column for returning users
        if (!valid.includes('style')) valid.push('style')
        return valid
      }
    }
  } catch {
    /* corrupt payload — fall back */
  }
  return DEFAULT_VISIBLE
}

function loadPresets(): Record<string, TradeFilters> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(PRESETS_LS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, TradeFilters>
    }
  } catch {
    /* corrupt payload — fall back */
  }
  return {}
}

/* ------------------------------- small pieces ------------------------------- */

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-px" aria-label={`Rated ${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn('h-3 w-3', i <= rating ? 'fill-foreground text-foreground' : 'text-muted-foreground/30')}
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
      <span className="relative block h-1.5 w-[70px] rounded-full bg-muted">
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
            className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 rounded-full bg-foreground"
            style={{ left: `calc(${markerPct}% - 1px)` }}
          />
        )}
      </span>
    </span>
  )
}

function MetricCard({
  label,
  value,
  valueClass,
  sub,
  spark,
}: {
  label: string
  value: string
  valueClass?: string
  sub?: string
  spark: number[]
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-4">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className={cn('num mt-1.5 truncate text-2xl font-semibold leading-none', valueClass)}>{value}</div>
        {sub && <div className="mt-1.5 truncate text-[11px] text-muted-foreground">{sub}</div>}
      </div>
      <div className="shrink-0 pt-1">
        <Sparkline values={spark} width={110} height={30} />
      </div>
    </div>
  )
}

/** Rolling-window series over a chronological trade list (reduce-based). */
function rollingSeries(
  data: MetricTrade[],
  window: number,
  compute: (arr: MetricTrade[]) => number | null,
): number[] {
  return data.reduce<number[]>((acc, _, i) => {
    const slice = data.slice(Math.max(0, i - window + 1), i + 1)
    const v = compute(slice)
    if (v != null && Number.isFinite(v)) acc.push(v)
    return acc
  }, [])
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Fetch a public path (e.g. /seed/es-5m.png) and convert it to a data URL. */
function attachmentToDataUrl(data: string): Promise<string | null> {
  if (data.startsWith('data:')) return Promise.resolve(data)
  return fetch(data)
    .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then(
      (blob) =>
        new Promise<string | null>((resolve) => {
          const reader = new FileReader()
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
          reader.onerror = () => resolve(null)
          reader.readAsDataURL(blob)
        }),
    )
    .catch(() => null)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image failed to load'))
    img.src = src
  })
}

/* --------------------------------- helpers ---------------------------------- */

function compareTrades(a: MetricTrade, b: MetricTrade, key: SortKey, dir: 1 | -1): number {
  switch (key) {
    case 'symbol':
      return a.symbol.localeCompare(b.symbol) * dir
    case 'pnl':
      return (pickPnl(a, 'net') - pickPnl(b, 'net')) * dir
    case 'r':
      return ((a.rMultiple ?? -Infinity) - (b.rMultiple ?? -Infinity)) * dir
    case 'duration':
      return ((a.holdMinutes ?? -1) - (b.holdMinutes ?? -1)) * dir
    case 'rating':
      return (a.rating - b.rating) * dir
    case 'date':
    default:
      return (a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0) * dir
  }
}

const LONG_BADGE = 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
const SHORT_BADGE = 'border-red-500/40 text-red-600 dark:text-red-400'

/* ================================== view =================================== */

export function TradeView() {
  const trades = useFilteredTrades()
  const allTrades = useAllTrades()
  const playbooks = useJournal((s) => s.playbooks)
  const tags = useJournal((s) => s.tags)
  const notes = useJournal((s) => s.notes)
  const filters = useJournal((s) => s.filters)
  const setFilters = useJournal((s) => s.setFilters)
  const resetFilters = useJournal((s) => s.resetFilters)
  const pnlMode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const tz = useJournal((s) => s.settings.timezone)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const openImport = useJournal((s) => s.openImport)
  const selectTrade = useJournal((s) => s.selectTrade)
  const deleteTrades = useJournal((s) => s.deleteTrades)
  const bulkAssignStrategy = useJournal((s) => s.bulkAssignStrategy)
  const bulkAddTag = useJournal((s) => s.bulkAddTag)

  const privacy = isPrivacyMode(unit)

  /* ------------------------------ local UI state ----------------------------- */

  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'date', dir: 'desc' })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [visibleColumns, setVisibleColumns] = useState<string[]>(DEFAULT_VISIBLE)
  const [presets, setPresets] = useState<Record<string, TradeFilters>>({})
  const [presetName, setPresetName] = useState('')
  const [pdfBusyDay, setPdfBusyDay] = useState<string | null>(null)

  useEffect(() => {
    setVisibleColumns(loadVisibleColumns())
    setPresets(loadPresets())
  }, [])

  const visibleSet = useMemo(() => new Set(visibleColumns), [visibleColumns])
  const playbookById = useMemo(() => new Map(playbooks.map((p) => [p.id, p.name])), [playbooks])

  /* -------------------------------- sorting ---------------------------------- */

  const sortedTrades = useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...trades].sort((a, b) => compareTrades(a, b, sort.key, dir))
  }, [trades, sort])

  const toggleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'date' ? 'desc' : 'asc' },
    )
  }, [])

  /* ------------------------------ metrics + cards ---------------------------- */

  const metrics = useMemo(() => computeMetrics(trades, pnlMode), [trades, pnlMode])

  const last30Closed = useMemo(() => {
    const closed = trades.filter((t) => t.outcome !== 'open')
    closed.sort((a, b) => (a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0))
    return closed.slice(-30)
  }, [trades])

  const modePnl = useMemo(() => trades.reduce((acc, t) => acc + pickPnl(t, pnlMode), 0), [trades, pnlMode])
  const netPnlText = formatAggregatePnl(modePnl, unit, {
    rTotal: metrics.totalR,
    tradeCount: metrics.closedTrades,
  })

  const cumPnlSeries = useMemo(
    () =>
      last30Closed.reduce<number[]>((acc, t) => {
        acc.push(acc.length ? acc[acc.length - 1] + pickPnl(t, pnlMode) : pickPnl(t, pnlMode))
        return acc
      }, []),
    [last30Closed, pnlMode],
  )

  const rollingWinRate = useMemo(
    () =>
      rollingSeries(last30Closed, 10, (w) => {
        if (!w.length) return null
        const wins = w.filter((t) => pickPnl(t, pnlMode) > 0).length
        return (wins / w.length) * 100
      }),
    [last30Closed, pnlMode],
  )

  const rollingAvgWinLoss = useMemo(
    () =>
      rollingSeries(last30Closed, 10, (w) => {
        const wins = w.filter((t) => pickPnl(t, pnlMode) > 0)
        const losses = w.filter((t) => pickPnl(t, pnlMode) < 0)
        if (!wins.length || !losses.length) return null
        const gp = wins.reduce((a, t) => a + pickPnl(t, pnlMode), 0)
        const gl = Math.abs(losses.reduce((a, t) => a + pickPnl(t, pnlMode), 0))
        if (gl <= 0) return null
        return gp / wins.length / (gl / losses.length)
      }),
    [last30Closed, pnlMode],
  )

  const rollingPf = useMemo(
    () =>
      rollingSeries(last30Closed, 10, (w) => {
        const wins = w.filter((t) => pickPnl(t, pnlMode) > 0)
        const losses = w.filter((t) => pickPnl(t, pnlMode) < 0)
        const gp = wins.reduce((a, t) => a + pickPnl(t, pnlMode), 0)
        const gl = Math.abs(losses.reduce((a, t) => a + pickPnl(t, pnlMode), 0))
        if (gl <= 0) return gp > 0 ? 10 : null
        return Math.min(gp / gl, 10)
      }),
    [last30Closed, pnlMode],
  )

  /* -------------------------------- selection -------------------------------- */

  const allVisibleSelected = sortedTrades.length > 0 && sortedTrades.every((t) => selected.has(t.id))

  const toggleAllVisible = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const t of sortedTrades) {
        if (allVisibleSelected) next.delete(t.id)
        else next.add(t.id)
      }
      return next
    })
  }, [sortedTrades, allVisibleSelected])

  const toggleOne = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectedIds = useMemo(() => [...selected], [selected])

  const handleBulkDelete = useCallback(async () => {
    if (!selectedIds.length) return
    setDeleting(true)
    try {
      await deleteTrades(selectedIds)
      setSelected(new Set())
      toast({ title: `Deleted ${selectedIds.length} trade${selectedIds.length === 1 ? '' : 's'}` })
    } catch {
      toast({ title: 'Could not delete trades', description: 'Please try again.' })
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }, [deleteTrades, selectedIds])

  const handleAssignStrategy = useCallback(
    async (playbookId: string | null) => {
      if (!selectedIds.length) return
      const n = selectedIds.length
      try {
        await bulkAssignStrategy(selectedIds, playbookId)
        toast({
          title: playbookId
            ? `Strategy assigned to ${n} trade${n === 1 ? '' : 's'}`
            : `Strategy cleared on ${n} trade${n === 1 ? '' : 's'}`,
        })
      } catch {
        toast({ title: 'Bulk strategy update failed' })
      }
    },
    [bulkAssignStrategy, selectedIds],
  )

  const handleBulkAddTag = useCallback(
    async (tagId: string) => {
      if (!selectedIds.length) return
      const n = selectedIds.length
      try {
        await bulkAddTag(selectedIds, tagId)
        toast({ title: `Tag added to ${n} trade${n === 1 ? '' : 's'}` })
      } catch {
        toast({ title: 'Bulk tag update failed' })
      }
    },
    [bulkAddTag, selectedIds],
  )

  /* ------------------------------ CSV export --------------------------------- */

  const exportCsv = useCallback(() => {
    if (!sortedTrades.length) {
      toast({ title: 'Nothing to export', description: 'No trades match the current filters.' })
      return
    }
    const rows = sortedTrades.map((t) => ({
      id: t.id,
      dayKey: t.dayKey,
      symbol: t.symbol,
      side: t.side,
      qty: t.quantity,
      entry: t.entryPrice,
      exit: t.exitPrice ?? '',
      netPnl: t.netPnl,
      rMultiple: t.rMultiple ?? '',
      duration: t.holdMinutes != null ? formatDuration(t.holdMinutes) : '',
      style: t.style,
      session: t.session,
      setup: t.setup,
      playbook: t.playbookId ? (playbookById.get(t.playbookId) ?? '') : '',
      tags: t.tags.map((x) => x.name).join('; '),
    }))
    const csv = Papa.unparse(rows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `meridian-trades-${todayKeyInTz(tz)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    toast({ title: `Exported ${rows.length} trades to CSV` })
  }, [sortedTrades, playbookById, tz])

  /* ------------------------------ filter presets ------------------------------ */

  const persistPresets = useCallback((next: Record<string, TradeFilters>) => {
    setPresets(next)
    try {
      window.localStorage.setItem(PRESETS_LS_KEY, JSON.stringify(next))
    } catch {
      /* storage full/blocked — keep in-memory copy */
    }
  }, [])

  const savePreset = useCallback(() => {
    const name = presetName.trim()
    if (!name) {
      toast({ title: 'Name your preset first' })
      return
    }
    persistPresets({ ...presets, [name]: filters })
    setPresetName('')
    toast({ title: `Filter preset "${name}" saved` })
  }, [presetName, presets, filters, persistPresets])

  const applyPreset = useCallback(
    (name: string) => {
      const preset = presets[name]
      if (!preset) return
      setFilters(preset)
      toast({ title: `Applied preset "${name}"` })
    },
    [presets, setFilters],
  )

  const deletePreset = useCallback(
    (name: string) => {
      const next = { ...presets }
      delete next[name]
      persistPresets(next)
    },
    [presets, persistPresets],
  )

  /* --------------------------- column customization --------------------------- */

  const toggleColumn = useCallback((key: string) => {
    setVisibleColumns((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 1) {
          toast({ title: 'Keep at least one column visible' })
          return prev
        }
        const next = prev.filter((k) => k !== key)
        try {
          window.localStorage.setItem(COLUMNS_LS_KEY, JSON.stringify(next))
        } catch {
          /* ignore */
        }
        return next
      }
      const next = [...prev, key]
      try {
        window.localStorage.setItem(COLUMNS_LS_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  /* ----------------------- Trading Notes Book (PDF) -------------------------- */

  const downloadNotesBook = useCallback(
    async (dayKey: string) => {
      if (pdfBusyDay) return
      setPdfBusyDay(dayKey)
      try {
        const dayTrades = allTrades
          .filter((t) => t.dayKey === dayKey)
          .sort((a, b) => (a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0))
        const stats = computeDayStats(dayKey, allTrades)
        const dailyNote =
          notes.find((n) => n.kind === 'daily' && n.dayDate === dayKey) ?? null

        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
        const W = doc.internal.pageSize.getWidth()
        const H = doc.internal.pageSize.getHeight()
        const M = 14
        const CW = W - M * 2
        let y = M

        const ensureSpace = (h: number) => {
          if (y + h > H - M) {
            doc.addPage()
            y = M
          }
        }
        const sectionTitle = (title: string) => {
          ensureSpace(16)
          y += 5
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9)
          doc.setTextColor(113, 113, 122)
          doc.text(title.toUpperCase(), M, y)
          doc.setDrawColor(228, 228, 231)
          doc.setLineWidth(0.3)
          doc.line(M, y + 1.6, W - M, y + 1.6)
          y += 7.5
        }
        const statLine = (label: string, value: string) => {
          ensureSpace(7)
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(10)
          doc.setTextColor(113, 113, 122)
          doc.text(label, M, y)
          doc.setFont('helvetica', 'bold')
          doc.setTextColor(24, 24, 27)
          doc.text(value, W - M, y, { align: 'right' })
          y += 6.2
        }
        const bodyText = (text: string, opts?: { indent?: number; italic?: boolean }) => {
          const indent = opts?.indent ?? 0
          doc.setFont('helvetica', opts?.italic ? 'italic' : 'normal')
          doc.setFontSize(9.5)
          doc.setTextColor(63, 63, 70)
          const lines = doc.splitTextToSize(text, CW - indent) as string[]
          for (const line of lines) {
            ensureSpace(5.5)
            doc.text(line, M + indent, y)
            y += 4.8
          }
        }

        const dayR = dayTrades
          .filter((t) => t.outcome !== 'open')
          .reduce((acc, t) => acc + (t.rMultiple ?? 0), 0)
        const rText = (v: number | null) => (v != null ? formatSigned(v, 2, 'R') : '—')
        const money = (v: number, sign = false) => formatMoney(v, { sign })

        /* ---- cover header ---- */
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(17)
        doc.setTextColor(24, 24, 27)
        doc.text('TRADENOTBOOK', M, y + 2)
        doc.setFontSize(11)
        doc.setTextColor(16, 185, 129)
        doc.text('TRADING NOTES BOOK', M, y + 9)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9)
        doc.setTextColor(113, 113, 122)
        doc.text(dayKeyLabel(dayKey, tz, true), W - M, y + 2, { align: 'right' })
        doc.text(`Generated ${formatDateTimeInTz(new Date(), tz)}`, W - M, y + 7, { align: 'right' })
        doc.setDrawColor(24, 24, 27)
        doc.setLineWidth(0.6)
        doc.line(M, y + 13.5, W - M, y + 13.5)
        y += 21

        /* ---- section 1 · session metrics ---- */
        sectionTitle('1 · Session Metrics')
        statLine('Trades', String(stats.trades.length))
        statLine('Closed P&L (net)', privacy ? rText(dayR) : money(stats.netPnl, true))
        statLine('Gross P&L', privacy ? '•••' : money(stats.grossPnl, true))
        statLine('Wins / Losses', `${stats.wins} / ${stats.losses}`)
        statLine('Commissions & fees', privacy ? '•••' : money(stats.commissions))
        statLine('Volume (contracts × multiplier)', formatVolume(stats.volume))
        statLine('Profit factor', formatPf(stats.profitFactor))
        if (stats.bestSetup) statLine('Best setup (net)', stats.bestSetup)

        /* ---- section 2 · trades ---- */
        sectionTitle('2 · Trades')
        if (!dayTrades.length) {
          bodyText('No trades recorded for this session.', { italic: true })
        }
        for (const t of dayTrades) {
          ensureSpace(16)
          const head =
            `${formatTimeInTz(t.entryTime, tz)}–${t.exitTime ? formatTimeInTz(t.exitTime, tz) : 'open'}  ` +
            `${t.symbol}  ${t.side}  ${t.quantity}× @ ${formatPrice(t.entryPrice, t.tickSize)}` +
            (t.exitPrice != null ? ` → ${formatPrice(t.exitPrice, t.tickSize)}` : '')
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(10)
          doc.setTextColor(24, 24, 27)
          doc.text(head, M, y)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9.5)
          if (t.netPnl > 0) doc.setTextColor(16, 185, 129)
          else if (t.netPnl < 0) doc.setTextColor(239, 68, 68)
          else doc.setTextColor(113, 113, 122)
          doc.text(privacy ? rText(t.rMultiple) : money(t.netPnl, true), W - M, y, { align: 'right' })
          y += 5.4
          const metaBits = [
            t.style,
            t.session,
            t.setup,
            t.playbookId ? (playbookById.get(t.playbookId) ?? null) : null,
            t.rating > 0 ? `${'★'.repeat(t.rating)}` : null,
            t.status,
          ].filter((s): s is string => Boolean(s))
          bodyText(metaBits.join(' · '), { indent: 2 })
          y += 1.6
        }

        /* ---- section 3 · trader notes ---- */
        sectionTitle('3 · Trader Notes')
        const dailyPlain = dailyNote
          ? (dailyNote.plain && dailyNote.plain.trim()) || stripHtml(dailyNote.contentHtml)
          : ''
        let traderNotes = 0
        if (dailyPlain) {
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9.5)
          doc.setTextColor(24, 24, 27)
          ensureSpace(8)
          doc.text(dailyNote?.title ?? 'Daily Journal', M, y)
          y += 5.2
          bodyText(dailyPlain)
          y += 2
          traderNotes++
        }
        for (const t of dayTrades) {
          const combined = [t.notes, t.lessons]
            .filter((s) => s && s.trim())
            .map((s) => stripHtml(s))
            .join('\n')
          if (!combined) continue
          ensureSpace(12)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9.5)
          doc.setTextColor(24, 24, 27)
          doc.text(`${t.symbol} ${formatTimeInTz(t.entryTime, tz)} · ${t.side}`, M, y)
          y += 5.2
          bodyText(combined, { indent: 3 })
          y += 1.6
          traderNotes++
        }
        if (!traderNotes) bodyText('No trader notes recorded for this session.', { italic: true })

        /* ---- section 4 · psychology notes ---- */
        sectionTitle('4 · Psychology Notes')
        let psychEntries = 0
        for (const t of dayTrades) {
          const emotions = [
            t.emotionPre ? `Pre: ${t.emotionPre}` : null,
            t.emotionDuring ? `During: ${t.emotionDuring}` : null,
            t.emotionPost ? `Post: ${t.emotionPost}` : null,
          ].filter((s): s is string => Boolean(s))
          if (!emotions.length && !t.mistakes.length) continue
          psychEntries++
          ensureSpace(14)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(9.5)
          doc.setTextColor(24, 24, 27)
          doc.text(`${t.symbol} ${formatTimeInTz(t.entryTime, tz)}`, M, y)
          y += 5.2
          if (emotions.length) bodyText(emotions.join(' · '), { indent: 3 })
          if (t.mistakes.length) {
            ensureSpace(6)
            doc.setFont('helvetica', 'italic')
            doc.setFontSize(9)
            doc.setTextColor(239, 68, 68)
            doc.text(`Mistakes: ${t.mistakes.join(', ')}`, M + 3, y)
            y += 5.4
          }
          y += 1.4
        }
        if (!psychEntries) bodyText('No psychology data recorded for this session.', { italic: true })

        /* ---- section 5 · chart screenshots ---- */
        sectionTitle('5 · Chart Screenshots')
        const shots = dayTrades.flatMap((t) => t.attachments.map((a) => ({ trade: t, att: a })))
        if (!shots.length) {
          bodyText("No chart screenshots attached to this session's trades.", { italic: true })
        } else {
          let added = 0
          const maxImgH = H - 2 * M - 14
          for (const { trade: t, att } of shots) {
            try {
              const data = await attachmentToDataUrl(att.data)
              if (!data) continue
              const img = await loadImage(data)
              const scale = Math.min(CW / img.naturalWidth, maxImgH / img.naturalHeight)
              const drawW = img.naturalWidth * scale
              const drawH = img.naturalHeight * scale
              ensureSpace(drawH + 10)
              doc.setFont('helvetica', 'bold')
              doc.setFontSize(8.5)
              doc.setTextColor(113, 113, 122)
              doc.text(
                `${t.symbol} ${formatTimeInTz(t.entryTime, tz)} · ${att.name}`,
                M,
                y,
              )
              y += 3.6
              const fmt = data.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG'
              doc.addImage(data, fmt, M, y, drawW, drawH)
              y += drawH + 4.5
              added++
            } catch {
              /* skip broken images gracefully */
            }
          }
          if (!added) bodyText('Attached screenshots could not be loaded.', { italic: true })
        }

        doc.save(`trading-notes-book-${dayKey}.pdf`)
        toast({ title: 'Trading Notes Book downloaded' })
      } catch (err) {
        console.error('Trading Notes Book generation failed', err)
        toast({
          title: 'Could not generate the Trading Notes Book',
          description: 'Check the browser console for details.',
        })
      } finally {
        setPdfBusyDay(null)
      }
    },
    [allTrades, notes, tz, privacy, playbookById, pdfBusyDay],
  )

  /* -------------------------------- rendering -------------------------------- */

  const renderHead = (col: ColumnDef) => {
    const alignCls = col.align === 'right' ? 'text-right' : 'text-left'
    const sortableKey = col.sortable
    const isActive = sortableKey != null && sort.key === sortableKey
    return (
      <TableHead key={col.key} className={alignCls}>
        {sortableKey != null ? (
          <button
            type="button"
            onClick={() => toggleSort(sortableKey)}
            className={cn(
              'inline-flex items-center gap-1 text-[11px] uppercase tracking-wider transition-colors hover:text-foreground',
              isActive && 'text-foreground',
            )}
          >
            {col.label}
            {isActive ? (
              sort.dir === 'asc' ? (
                <ArrowUp className="h-3 w-3" />
              ) : (
                <ArrowDown className="h-3 w-3" />
              )
            ) : (
              <ArrowUpDown className="h-3 w-3 opacity-40" />
            )}
          </button>
        ) : (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {col.label}
          </span>
        )}
      </TableHead>
    )
  }

  const renderCell = (t: MetricTrade, key: string) => {
    switch (key) {
      case 'date':
        return (
          <TableCell key={key}>
            <div className="flex items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={pdfBusyDay === t.dayKey}
                    onClick={(e) => {
                      e.stopPropagation()
                      void downloadNotesBook(t.dayKey)
                    }}
                    className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                    aria-label="Download Trading Notes Book (PDF)"
                  >
                    <BookDown className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Download Trading Notes Book (PDF)</TooltipContent>
              </Tooltip>
              <div className="min-w-0">
                <div className="num text-[13px] leading-tight">{formatDateInTz(t.entryTime, tz)}</div>
                <div className="num text-[11px] leading-tight text-muted-foreground">
                  {formatTimeInTz(t.entryTime, tz)}
                </div>
              </div>
            </div>
          </TableCell>
        )
      case 'symbol':
        return (
          <TableCell key={key}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-default font-semibold">{t.symbol}</span>
              </TooltipTrigger>
              <TooltipContent className="capitalize">{t.instrumentClass}</TooltipContent>
            </Tooltip>
          </TableCell>
        )
      case 'side':
        return (
          <TableCell key={key}>
            <Badge variant="outline" className={t.side === 'LONG' ? LONG_BADGE : SHORT_BADGE}>
              {t.side}
            </Badge>
          </TableCell>
        )
      case 'qty':
        return (
          <TableCell key={key} className="text-right">
            <span className="num">
              {t.quantity % 1 === 0 ? t.quantity.toLocaleString('en-US') : t.quantity.toFixed(2)}
            </span>
          </TableCell>
        )
      case 'entryExit':
        return (
          <TableCell key={key} className="text-right">
            <div className="num">
              <div>{formatPrice(t.entryPrice, t.tickSize)}</div>
              <div className="text-[11px] text-muted-foreground">
                {t.exitPrice != null ? formatPrice(t.exitPrice, t.tickSize) : 'open'}
              </div>
            </div>
          </TableCell>
        )
      case 'stopTarget':
        return (
          <TableCell key={key} className="text-right">
            <div className="num text-muted-foreground">
              <div>{t.stopLoss != null ? formatPrice(t.stopLoss, t.tickSize) : '—'}</div>
              <div className="text-[11px]">
                {t.takeProfit != null ? formatPrice(t.takeProfit, t.tickSize) : '—'}
              </div>
            </div>
          </TableCell>
        )
      case 'pnl':
        return (
          <TableCell key={key} className="text-right">
            <span className={cn('num font-semibold', pnlColorClass(pickPnl(t, pnlMode)))}>
              {formatTradePnl(t, unit, pnlMode)}
            </span>
          </TableCell>
        )
      case 'r':
        return (
          <TableCell key={key} className="text-right">
            <span className={cn('num font-medium', pnlColorClass(t.rMultiple))}>
              {t.rMultiple != null ? formatSigned(t.rMultiple, 2) : '—'}
            </span>
          </TableCell>
        )
      case 'edge':
        return (
          <TableCell key={key}>
            <EdgeScale trade={t} privacy={privacy} />
          </TableCell>
        )
      case 'duration':
        return (
          <TableCell key={key}>
            <span className="num text-muted-foreground">{formatDuration(t.holdMinutes)}</span>
          </TableCell>
        )
      case 'style':
        return (
          <TableCell key={key}>
            {t.style ? (
              <Badge
                variant="outline"
                className={cn(
                  'px-1.5 text-[10px] font-semibold',
                  t.style === 'Scalping' && 'border-amber-500/40 text-amber-600 dark:text-amber-400',
                  t.style === 'Day Trade' && 'border-zinc-500/40 text-zinc-600 dark:text-zinc-300',
                  t.style === 'Swing' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
                  t.style === 'Position' && 'border-rose-500/40 text-rose-600 dark:text-rose-400',
                )}
              >
                {t.style}
              </Badge>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </TableCell>
        )
      case 'session':
        return (
          <TableCell key={key}>
            <span className="text-muted-foreground">{t.session || '—'}</span>
          </TableCell>
        )
      case 'strategy':
        return (
          <TableCell key={key}>
            <span className={t.playbookId ? '' : 'text-muted-foreground'}>
              {t.playbookId ? (playbookById.get(t.playbookId) ?? '—') : '—'}
            </span>
          </TableCell>
        )
      case 'setup':
        return (
          <TableCell key={key}>
            <span className="text-[13px] text-muted-foreground">{t.setup || '—'}</span>
          </TableCell>
        )
      case 'tags':
        return (
          <TableCell key={key}>
            {t.tags.length === 0 ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <div className="flex items-center gap-1">
                {t.tags.slice(0, 2).map((tag) => (
                  <Badge
                    key={tag.id}
                    variant="outline"
                    className="px-1.5 text-[10px] font-medium"
                    style={{ borderColor: `${tag.color}55`, color: tag.color }}
                  >
                    {tag.name}
                  </Badge>
                ))}
                {t.tags.length > 2 && (
                  <span className="text-[10px] text-muted-foreground">+{t.tags.length - 2}</span>
                )}
              </div>
            )}
          </TableCell>
        )
      case 'rating':
        return (
          <TableCell key={key}>
            <Stars rating={t.rating} />
          </TableCell>
        )
      case 'status':
        return (
          <TableCell key={key}>
            {t.status === 'OPEN' ? (
              <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                OPEN
              </Badge>
            ) : t.status === 'EXPIRED' ? (
              <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
                EXPIRED
              </Badge>
            ) : (
              <Badge variant="secondary">CLOSED</Badge>
            )}
          </TableCell>
        )
      default:
        return null
    }
  }

  return (
    <div className="meridian-scroll flex-1 space-y-4 overflow-y-auto p-3 sm:p-4 lg:p-6">
      {/* ------------------------------ summary cards ----------------------------- */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Net P&L"
          value={netPnlText}
          valueClass={pnlColorClass(modePnl)}
          sub={`${metrics.closedTrades} closed · ${metrics.totalTrades} total`}
          spark={cumPnlSeries}
        />
        <MetricCard
          label="Win %"
          value={formatPct(metrics.winRate)}
          sub={`${metrics.wins}W · ${metrics.losses}L · ${metrics.breakeven}BE`}
          spark={rollingWinRate}
        />
        <MetricCard
          label="Avg Win / Loss"
          value={metrics.avgWinLossRatio != null ? `${metrics.avgWinLossRatio.toFixed(2)} : 1` : '—'}
          sub={
            privacy
              ? 'avg win ÷ avg loss (last 10)'
              : `avg win ${formatMoney(metrics.avgWin ?? 0)} · avg loss ${formatMoney(-(metrics.avgLoss ?? 0))}`
          }
          spark={rollingAvgWinLoss}
        />
        <MetricCard
          label="Profit Factor"
          value={formatPf(metrics.profitFactor)}
          sub={
            privacy
              ? 'gross profit ÷ gross loss (last 10)'
              : `expectancy ${formatMoney(metrics.expectancy ?? 0, { sign: true })} / trade`
          }
          spark={rollingPf}
        />
      </div>

      {/* -------------------------------- toolbar -------------------------------- */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filters.search}
            onChange={(e) => setFilters({ search: e.target.value })}
            placeholder="Search symbol, setup, tag, notes…"
            className="h-9 pl-8"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => setFilters({ search: '' })}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => openLogTrade()}>
            <Plus className="h-4 w-4" /> Add
          </Button>
          <Button size="sm" variant="outline" onClick={openImport}>
            <Upload className="h-4 w-4" /> Import
          </Button>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>

          {/* filter presets */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <BookmarkPlus className="h-4 w-4" /> Presets
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <div className="flex items-center gap-2 p-2">
                <Input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      savePreset()
                    }
                  }}
                  placeholder="Preset name"
                  className="h-8"
                />
                <Button size="sm" className="h-8 px-2.5" onClick={savePreset}>
                  Save
                </Button>
              </div>
              <DropdownMenuSeparator />
              {Object.keys(presets).length === 0 ? (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  No saved presets yet — set filters above and save them here.
                </div>
              ) : (
                Object.entries(presets).map(([name]) => (
                  <div key={name} className="flex items-center justify-between gap-1 pr-1">
                    <DropdownMenuItem className="flex-1" onClick={() => applyPreset(name)}>
                      <Bookmark className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="truncate">{name}</span>
                    </DropdownMenuItem>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        deletePreset(name)
                      }}
                      className="rounded p-1 text-muted-foreground transition-colors hover:text-red-500"
                      aria-label={`Delete preset ${name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* column customization */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Columns3 className="h-4 w-4" /> Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel className="text-[11px] uppercase tracking-wider">
                Visible columns
              </DropdownMenuLabel>
              {COLUMNS.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.key}
                  checked={visibleSet.has(c.key)}
                  onCheckedChange={() => toggleColumn(c.key)}
                  onSelect={(e) => e.preventDefault()}
                  className="text-xs capitalize"
                >
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* ----------------------------- bulk action bar ---------------------------- */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
          <span className="text-sm font-medium">
            <span className="num">{selected.size}</span> selected
          </span>
          <span className="h-4 w-px bg-border" />
          <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="outline" className="text-red-600 dark:text-red-400">
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {selected.size} trade{selected.size === 1 ? '' : 's'}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently removes the selected trades and their executions, notes, and
                  attachments. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleting}
                  onClick={(e) => {
                    e.preventDefault()
                    void handleBulkDelete()
                  }}
                >
                  {deleting ? 'Deleting…' : 'Delete'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Layers className="h-3.5 w-3.5" /> Assign Strategy
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {playbooks.length === 0 ? (
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  No playbooks yet — create one in Strategies.
                </DropdownMenuLabel>
              ) : (
                playbooks.map((p) => (
                  <DropdownMenuItem key={p.id} onClick={() => void handleAssignStrategy(p.id)}>
                    <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </DropdownMenuItem>
                ))
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void handleAssignStrategy(null)}>
                <X className="h-3.5 w-3.5 text-muted-foreground" /> Clear strategy
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Tag className="h-3.5 w-3.5" /> Add Tag
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {tags.length === 0 ? (
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  No tags yet — create one in the trade drawer.
                </DropdownMenuLabel>
              ) : (
                tags.map((tag) => (
                  <DropdownMenuItem key={tag.id} onClick={() => void handleBulkAddTag(tag.id)}>
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                    <span className="truncate">{tag.name}</span>
                  </DropdownMenuItem>
                ))
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            <X className="h-3.5 w-3.5" /> Clear selection
          </Button>
        </div>
      )}

      {/* ------------------------------ trades ledger ------------------------------ */}
      <div className="meridian-scroll max-h-[70vh] overflow-auto rounded-lg border border-border bg-card">
        {sortedTrades.length === 0 ? (
          <div className="p-12 text-center">
            <p className="font-display text-sm font-semibold">No trades match the current filters</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Adjust the search, filters, or the date range in the header — or log a new trade.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              <Button variant="outline" size="sm" onClick={resetFilters}>
                Reset filters
              </Button>
              <Button size="sm" onClick={() => openLogTrade()}>
                <Plus className="h-4 w-4" /> Log a trade
              </Button>
            </div>
          </div>
        ) : (
          <table className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-20 bg-card shadow-[0_1px_0_0_hsl(var(--border))]">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10">
                  <Checkbox
                    checked={allVisibleSelected}
                    onCheckedChange={toggleAllVisible}
                    aria-label="Select all visible trades"
                  />
                </TableHead>
                {COLUMNS.filter((c) => visibleSet.has(c.key)).map(renderHead)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedTrades.map((t) => {
                const isSelected = selected.has(t.id)
                return (
                  <TableRow
                    key={t.id}
                    onClick={() => selectTrade(t.id)}
                    className="cursor-pointer"
                    data-state={isSelected ? 'selected' : undefined}
                  >
                    <TableCell className="w-10">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleOne(t.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${t.symbol} trade`}
                      />
                    </TableCell>
                    {COLUMNS.filter((c) => visibleSet.has(c.key)).map((c) => renderCell(t, c.key))}
                  </TableRow>
                )
              })}
            </TableBody>
          </table>
        )}
      </div>
    </div>
  )
}
