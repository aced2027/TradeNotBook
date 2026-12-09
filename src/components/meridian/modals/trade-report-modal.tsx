'use client'

/**
 * Meridian Desk — Individual Trade Performance Report modal.
 * Institutional printable report for a single trade: execution statistics,
 * strategy rule checks, screenshot gallery, and the grounded AI trade critique
 * (with scorecard), plus jsPDF A4 export and print support.
 */

import { useState } from 'react'
import { jsPDF } from 'jspdf'
import {
  AlertTriangle,
  Check,
  Download,
  FileCheck,
  Loader2,
  Printer,
  Sparkles,
  Star,
  X,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { useJournal } from '@/lib/meridian/store'
import { enrichTrade, pickPnl } from '@/lib/meridian/calc'
import { generateTradeAi } from '@/lib/meridian/api'
import { formatDateTimeInTz } from '@/lib/meridian/time'
import {
  formatDuration,
  formatMoney,
  formatPrice,
  formatSigned,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import {
  RULE_CATEGORIES,
  type AiTradeReport,
  type AttachmentDTO,
  type MetricTrade,
} from '@/lib/meridian/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'

/* ------------------------------ small UI pieces ----------------------------- */

function SectionTitle({ children }: { children: React.ReactNode }) {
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
  value: React.ReactNode
  sub?: React.ReactNode
  className?: string
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={cn('num mt-0.5 truncate text-sm font-medium', className)}>{value}</div>
      {sub ? <div className="num mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}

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

const LONG_BADGE = 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
const SHORT_BADGE = 'border-red-500/40 text-red-600 dark:text-red-400'

function StatusBadge({ status }: { status: MetricTrade['status'] }) {
  if (status === 'OPEN') {
    return (
      <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
        OPEN
      </Badge>
    )
  }
  if (status === 'EXPIRED') {
    return (
      <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
        EXPIRED
      </Badge>
    )
  }
  return <Badge variant="secondary">CLOSED</Badge>
}

function NoteBlock({ title, text }: { title: string; text: string }) {
  if (!text.trim()) return null
  return (
    <section className="space-y-1.5">
      <SectionTitle>{title}</SectionTitle>
      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">{text}</p>
    </section>
  )
}

const SCORE_ROWS: { key: keyof AiTradeReport['scorecard']; label: string }[] = [
  { key: 'planning', label: 'Planning' },
  { key: 'entryExecution', label: 'Entry Execution' },
  { key: 'riskManagement', label: 'Risk Management' },
  { key: 'tradeManagement', label: 'Trade Management' },
  { key: 'exitQuality', label: 'Exit Quality' },
  { key: 'discipline', label: 'Discipline' },
  { key: 'overall', label: 'Overall' },
]

/* ------------------------------- PDF helpers -------------------------------- */

/** jsPDF standard fonts are WinAnsi — map common unicode glyphs to ASCII. */
function pdfSafe(s: string): string {
  return s
    .replace(/∞/g, 'inf')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/·/g, '-')
    .replace(/•/g, '-')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/’/g, "'")
    .replace(/“|”/g, '"')
    .replace(/[^\x20-\x7E]/g, '')
}

function resolveImageData(data: string): Promise<{ dataUrl: string; fmt: 'PNG' | 'JPEG' } | null> {
  if (data.startsWith('data:')) {
    return Promise.resolve({ dataUrl: data, fmt: data.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG' })
  }
  if (data.startsWith('/')) {
    // public path (e.g. /seed/*.png) — fetch → blob → data URL
    return fetch(data)
      .then(async (res): Promise<{ dataUrl: string; fmt: 'PNG' | 'JPEG' } | null> => {
        if (!res.ok) return null
        const blob = await res.blob()
        if (blob.type !== 'image/png' && blob.type !== 'image/jpeg') return null
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(String(r.result))
          r.onerror = () => reject(new Error('read failed'))
          r.readAsDataURL(blob)
        })
        const fmt: 'PNG' | 'JPEG' = blob.type === 'image/jpeg' ? 'JPEG' : 'PNG'
        return { dataUrl, fmt }
      })
      .catch(() => null)
  }
  return Promise.resolve(null)
}

function imageDims(dataUrl: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

/* ================================== modal ================================== */

export function TradeReportModal() {
  const reportTradeId = useJournal((s) => s.reportTradeId)
  if (!reportTradeId) return null
  return <ReportBody tradeId={reportTradeId} />
}

function ReportBody({ tradeId }: { tradeId: string }) {
  const trades = useJournal((s) => s.trades)
  const accounts = useJournal((s) => s.accounts)
  const playbooks = useJournal((s) => s.playbooks)
  const tz = useJournal((s) => s.settings.timezone)
  const unit = useJournal((s) => s.unit)
  const pnlMode = useJournal((s) => s.pnlMode)
  const closeReport = useJournal((s) => s.closeReport)

  const trade = trades.find((t) => t.id === tradeId) ?? null

  /* AI critique — cached in component state while the modal is open */
  const [ai, setAi] = useState<AiTradeReport | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<AttachmentDTO | null>(null)
  const [pdfBusy, setPdfBusy] = useState(false)

  if (!trade) {
    return (
      <Dialog open onOpenChange={(v) => { if (!v) closeReport() }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display">Trade not found</DialogTitle>
            <DialogDescription>
              This trade is no longer in the journal. It may have been deleted or undone.
            </DialogDescription>
          </DialogHeader>
          <Button variant="outline" onClick={closeReport}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    )
  }

  const metric = enrichTrade(trade, tz)
  const account = accounts.find((a) => a.id === trade.accountId)
  const playbook = playbooks.find((p) => p.id === trade.playbookId) ?? null
  const privacy = isPrivacyMode(unit)
  const money = (v: number | null | undefined, sign = false) =>
    privacy ? '•••' : formatMoney(v, { sign })
  const pnl = pickPnl(metric, pnlMode)

  /* ------------------------------ rule checks ------------------------------ */

  const groupedChecks = RULE_CATEGORIES.map((cat) => ({
    cat,
    checks: trade.ruleChecks.filter((c) => (c.rule?.category ?? 'Other') === cat),
  })).filter((g) => g.checks.length > 0)
  const passedChecks = trade.ruleChecks.filter((c) => c.passed).length
  const adherence = trade.ruleChecks.length > 0 ? (passedChecks / trade.ruleChecks.length) * 100 : null
  const adherenceColor =
    adherence == null
      ? 'bg-muted-foreground/40'
      : adherence >= 75
        ? 'bg-emerald-500'
        : adherence >= 50
          ? 'bg-amber-500'
          : 'bg-red-500'

  /* --------------------------------- AI ------------------------------------ */

  const runAi = async () => {
    setAiLoading(true)
    setAiError(null)
    try {
      const report = await generateTradeAi(trade.id)
      setAi(report)
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'The AI review failed. Please retry.')
    } finally {
      setAiLoading(false)
    }
  }

  /* --------------------------------- PDF ----------------------------------- */

  const downloadPdf = async () => {
    setPdfBusy(true)
    try {
      const doc = new jsPDF({ unit: 'mm', format: 'a4' })
      const M = 14
      const RIGHT = 196
      const INK = 30
      const GRAY = 120
      const EMERALD: [number, number, number] = [16, 185, 129]
      const RED: [number, number, number] = [239, 68, 68]
      let y = 18

      const ensure = (h: number) => {
        if (y + h > 283) {
          doc.addPage()
          y = 18
        }
      }

      const sectionTitle = (title: string) => {
        ensure(14)
        y += 3
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(9)
        doc.setTextColor(INK)
        doc.text(pdfSafe(title.toUpperCase()), M, y)
        doc.setDrawColor(225)
        doc.setLineWidth(0.3)
        doc.line(M, y + 1.6, RIGHT, y + 1.6)
        y += 7
      }

      /* ---- masthead ---- */
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7)
      doc.setTextColor(GRAY)
      doc.text('TRADENOTBOOK', M, y)
      doc.setFont('helvetica', 'normal')
      doc.text(`REF ${trade.id.slice(-6).toUpperCase()}`, RIGHT, y, { align: 'right' })
      y += 6

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(14)
      doc.setTextColor(INK)
      doc.text('INDIVIDUAL TRADE PERFORMANCE REPORT', M, y)
      y += 6.5

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(GRAY)
      const sideTxt = `${trade.symbol}  ${trade.side}  ${trade.status}`
      doc.text(pdfSafe(sideTxt), M, y)
      y += 4.5
      doc.text(
        pdfSafe(
          `Account: ${account?.name ?? '—'} (${account?.broker ?? '—'})   Timezone: ${tz}`,
        ),
        M,
        y,
      )
      y += 4.5
      doc.text(
        pdfSafe(
          `Entry ${formatDateTimeInTz(trade.entryTime, tz)}  ->  Exit ${
            trade.exitTime ? formatDateTimeInTz(trade.exitTime, tz) : 'STILL OPEN'
          }`,
        ),
        M,
        y,
      )
      y += 8

      /* big P&L */
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(20)
      const pnlColor = metric.netPnl > 0 ? EMERALD : metric.netPnl < 0 ? RED : [100, 100, 100]
      doc.setTextColor(pnlColor[0], pnlColor[1], pnlColor[2])
      doc.text(pdfSafe(formatMoney(metric.netPnl, { sign: true })), M, y)
      if (metric.rMultiple != null) {
        doc.setFontSize(11)
        const rColor = metric.rMultiple > 0 ? EMERALD : metric.rMultiple < 0 ? RED : [100, 100, 100]
        doc.setTextColor(rColor[0], rColor[1], rColor[2])
        doc.text(pdfSafe(`  ${formatSigned(metric.rMultiple, 2, 'R')}`), M + 52, y)
      }
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7)
      doc.setTextColor(GRAY)
      doc.text('NET P&L', M, y + 4)
      y += 10

      /* ---- execution statistics ---- */
      sectionTitle('Execution Statistics')
      const ticksTxt = metric.ticks != null ? formatSigned(metric.ticks, 1, '') : '—'
      const pipsTxt = metric.pips != null ? formatSigned(metric.pips, 1, '') : '—'
      const stats: [string, string][] = [
        [
          'Entry',
          `${formatPrice(metric.entryPrice, metric.tickSize)}   ${formatDateTimeInTz(trade.entryTime, tz)}`,
        ],
        [
          'Exit',
          metric.exitPrice != null
            ? `${formatPrice(metric.exitPrice, metric.tickSize)}   ${
                trade.exitTime ? formatDateTimeInTz(trade.exitTime, tz) : ''
              }`
            : 'STILL OPEN',
        ],
        ['Quantity', `${metric.quantity} x ${metric.multiplier}`],
        [
          'Stop / Target',
          `${metric.stopLoss != null ? formatPrice(metric.stopLoss, metric.tickSize) : '-'} / ${
            metric.takeProfit != null ? formatPrice(metric.takeProfit, metric.tickSize) : '-'
          }`,
        ],
        ['Gross P&L', formatMoney(metric.grossPnl, { sign: true })],
        [
          'Costs (Comm/Fees/Swap)',
          `${formatMoney(metric.costs)}  (${formatMoney(trade.commission)} / ${formatMoney(trade.fees)} / ${formatMoney(trade.swap)})`,
        ],
        ['Net P&L', formatMoney(metric.netPnl, { sign: true })],
        ['Risk (1R)', formatMoney(metric.riskAmount)],
        ['R Multiple', metric.rMultiple != null ? formatSigned(metric.rMultiple, 2, 'R') : '-'],
        ['Move (T/P/Points)', `${ticksTxt} / ${pipsTxt} / ${formatSigned(metric.points, 2, '')}`],
        ['MAE / MFE', `${formatMoney(metric.mae)} / ${formatMoney(metric.mfe)}`],
        ['Hold Time', formatDuration(metric.holdMinutes)],
        ['Style', trade.style || '-'],
        ['Session', trade.session || '-'],
        ['Market Condition', trade.marketCondition || '-'],
        ['Timeframe', trade.timeframe || '-'],
        ['Setup', trade.setup || '-'],
        ['Execution Rating', `${trade.rating} / 5`],
        ['Instrument', `${trade.symbol} (${trade.instrumentClass})`],
        [
          'Emotions (Pre/During/Post)',
          pdfSafe(`${trade.emotionPre || '-'} / ${trade.emotionDuring || '-'} / ${trade.emotionPost || '-'}`),
        ],
        ['Mistakes', trade.mistakes.length ? pdfSafe(trade.mistakes.join(', ')) : '-'],
        ['Tags', trade.tags.length ? pdfSafe(trade.tags.map((t) => t.name).join(', ')) : '-'],
      ]
      for (let i = 0; i < stats.length; i += 2) {
        ensure(10)
        const left = stats[i]
        const right = i + 1 < stats.length ? stats[i + 1] : null
        doc.setFontSize(6)
        doc.setTextColor(GRAY)
        doc.text(pdfSafe(left[0].toUpperCase()), M, y)
        if (right) doc.text(pdfSafe(right[0].toUpperCase()), 108, y)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        doc.setTextColor(INK)
        doc.text(pdfSafe(left[1]), M, y + 3.6)
        if (right) doc.text(pdfSafe(right[1]), 108, y + 3.6)
        y += 8.4
      }

      /* ---- rule checks ---- */
      if (trade.ruleChecks.length > 0) {
        sectionTitle(`Strategy Rule Checks - ${playbook?.name ?? 'Playbook'}`)
        for (const group of groupedChecks) {
          ensure(12)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(8)
          doc.setTextColor(GRAY)
          doc.text(pdfSafe(group.cat.toUpperCase()), M, y)
          y += 4.5
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8.5)
          for (const check of group.checks) {
            const lines = doc.splitTextToSize(pdfSafe(check.rule?.text ?? 'Rule'), RIGHT - M - 14) as string[]
            ensure(lines.length * 4 + 2)
            doc.setFont('helvetica', 'bold')
            doc.setTextColor(...(check.passed ? EMERALD : RED))
            doc.text(check.passed ? 'PASS' : 'FAIL', M, y)
            doc.setFont('helvetica', 'normal')
            doc.setTextColor(INK)
            doc.text(lines, M + 12, y)
            y += lines.length * 4 + 1.5
          }
        }
        ensure(10)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(INK)
        doc.text(
          pdfSafe(
            `Adherence: ${passedChecks}/${trade.ruleChecks.length} rules passed (${adherence?.toFixed(0) ?? 0}%)`,
          ),
          M,
          y,
        )
        y += 3
        doc.setFillColor(230, 230, 230)
        doc.roundedRect(M, y, RIGHT - M, 1.8, 0.9, 0.9, 'F')
        if (adherence != null && adherence > 0) {
          const adc: [number, number, number] =
            adherence >= 75 ? EMERALD : adherence >= 50 ? [245, 158, 11] : RED
          doc.setFillColor(adc[0], adc[1], adc[2])
          doc.roundedRect(M, y, ((RIGHT - M) * Math.min(adherence, 100)) / 100, 1.8, 0.9, 0.9, 'F')
        }
        y += 6
      }

      /* ---- notes ---- */
      const notes: [string, string][] = [
        ['Execution Notes', trade.notes],
        ['Lessons Learned', trade.lessons],
        ['Mistakes to Avoid Next Time', trade.mistakesNext],
      ]
      const hasNotes = notes.some(([, txt]) => txt.trim() !== '')
      if (hasNotes) {
        sectionTitle('Trader Notes')
        for (const [title, txt] of notes) {
          if (!txt.trim()) continue
          const lines = doc.splitTextToSize(pdfSafe(txt), RIGHT - M - 24) as string[]
          ensure(lines.length * 4 + 8)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(7)
          doc.setTextColor(GRAY)
          doc.text(pdfSafe(title.toUpperCase()), M, y)
          y += 3.6
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8.5)
          doc.setTextColor(INK)
          doc.text(lines, M, y)
          y += lines.length * 4 + 3
        }
      }

      /* ---- screenshots ---- */
      if (trade.attachments.length > 0) {
        sectionTitle('Chart Screenshots')
        for (const att of trade.attachments) {
          const img = await resolveImageData(att.data)
          if (!img) continue
          const dims = await imageDims(img.dataUrl)
          if (!dims || dims.w === 0) continue
          const w = RIGHT - M
          let h = (w * dims.h) / dims.w
          let drawW = w
          if (h > 110) {
            h = 110
            drawW = (h * dims.w) / dims.h
          }
          ensure(h + 6)
          try {
            doc.addImage(img.dataUrl, img.fmt, M, y, drawW, h)
            y += h + 4
          } catch {
            /* unsupported image data — skip */
          }
        }
      }

      /* ---- AI critique ---- */
      if (ai) {
        sectionTitle('AI Trade Critique')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(11)
        doc.setTextColor(INK)
        const headLines = doc.splitTextToSize(pdfSafe(ai.headline), RIGHT - M) as string[]
        ensure(headLines.length * 5 + 4)
        doc.text(headLines, M, y)
        y += headLines.length * 5 + 1

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        const sumLines = doc.splitTextToSize(pdfSafe(ai.summary), RIGHT - M) as string[]
        ensure(sumLines.length * 4 + 4)
        doc.text(sumLines, M, y)
        y += sumLines.length * 4 + 4

        /* scorecard */
        for (const row of SCORE_ROWS) {
          const score = ai.scorecard[row.key]
          ensure(9)
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8)
          doc.setTextColor(INK)
          doc.text(pdfSafe(row.label), M, y)
          doc.setFont('helvetica', 'bold')
          doc.text(pdfSafe(score.toFixed(1)), 92, y, { align: 'right' })
          doc.setFillColor(232, 232, 232)
          doc.roundedRect(97, y - 2.2, 70, 2.4, 1.2, 1.2, 'F')
          if (score > 0) {
            const fill = row.key === 'overall' ? EMERALD : [70, 70, 70]
            doc.setFillColor(fill[0], fill[1], fill[2])
            doc.roundedRect(97, y - 2.2, (70 * Math.min(score, 10)) / 10, 2.4, 1.2, 1.2, 'F')
          }
          y += 5.4
        }
        y += 2

        const listBlock = (title: string, items: string[], bullet: string, color: [number, number, number]) => {
          if (!items.length) return
          ensure(10)
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(7)
          doc.setTextColor(GRAY)
          doc.text(pdfSafe(title.toUpperCase()), M, y)
          y += 3.8
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(8.5)
          for (const [idx, item] of items.entries()) {
            const label = bullet === '#' ? `${idx + 1}.` : bullet
            const lines = doc.splitTextToSize(pdfSafe(item), RIGHT - M - 8) as string[]
            ensure(lines.length * 4 + 2)
            doc.setFont('helvetica', 'bold')
            doc.setTextColor(color[0], color[1], color[2])
            doc.text(label, M, y)
            doc.setFont('helvetica', 'normal')
            doc.setTextColor(INK)
            doc.text(lines, M + 8, y)
            y += lines.length * 4 + 1.5
          }
          y += 2
        }

        listBlock('Strengths', ai.strengths, '+', EMERALD)
        listBlock('Weaknesses', ai.weaknesses, '!', RED)
        listBlock('Improvement Plan', ai.improvementPlan, '#', [30, 30, 30])
        listBlock('Grounded Facts', ai.groundedFacts, '*', [110, 110, 110])
        listBlock('Risk Flags', ai.riskFlags, '!', RED)
      } else {
        ensure(12)
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(8)
        doc.setTextColor(GRAY)
        doc.text('AI trade critique: not generated for this export.', M, y)
      }

      /* footer */
      const pages = doc.getNumberOfPages()
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(6.5)
        doc.setTextColor(GRAY)
        doc.text(
          pdfSafe(
            `TradeNotBook - Individual Trade Performance Report - ${trade.symbol} - ${new Date().toISOString().slice(0, 10)}`,
          ),
          M,
          291,
        )
        doc.text(`${p} / ${pages}`, RIGHT, 291, { align: 'right' })
      }

      doc.save(`trade-report-${trade.symbol}-${trade.id.slice(-6)}.pdf`)
      toast({ title: 'Report exported', description: `trade-report-${trade.symbol}-${trade.id.slice(-6)}.pdf` })
    } catch (e) {
      toast({ title: 'PDF export failed', description: e instanceof Error ? e.message : 'Please try again.' })
    } finally {
      setPdfBusy(false)
    }
  }

  /* -------------------------------- render --------------------------------- */

  const screenshots = trade.attachments.slice(0, 5)

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .mdn-report-print, .mdn-report-print * { visibility: visible !important; }
          .mdn-report-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: none !important;
            max-height: none !important;
            transform: none !important;
            border: 0 !important;
            box-shadow: none !important;
            border-radius: 0 !important;
            overflow: visible !important;
            display: block !important;
            background: white !important;
          }
          .mdn-report-scroll { overflow: visible !important; max-height: none !important; }
          .mdn-report-noprint, [data-slot="dialog-close"] { display: none !important; }
        }
      `}</style>

      <Dialog open onOpenChange={(v) => { if (!v) closeReport() }}>
        <DialogContent className="mdn-report-print flex max-h-[90vh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="sr-only">
            <DialogTitle className="font-display">Individual Trade Performance Report</DialogTitle>
            <DialogDescription>
              Full performance report for {trade.symbol} {trade.side}.
            </DialogDescription>
          </DialogHeader>

          <div className="meridian-scroll mdn-report-scroll min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {/* ------------------------------ masthead ------------------------------ */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    TradeNotBook · Ref {trade.id.slice(-6).toUpperCase()}
                  </div>
                  <h2 className="font-display mt-1 text-xl font-bold tracking-tight">
                    INDIVIDUAL TRADE PERFORMANCE REPORT
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="num text-sm font-semibold">{trade.symbol}</span>
                    <Badge variant="outline" className={trade.side === 'LONG' ? LONG_BADGE : SHORT_BADGE}>
                      {trade.side}
                    </Badge>
                    <StatusBadge status={trade.status} />
                    <span className="text-xs text-muted-foreground">
                      {account ? `${account.name} · ${account.broker}` : 'Unknown account'}
                    </span>
                  </div>
                  <div className="num mt-1.5 text-xs text-muted-foreground">
                    Entry {formatDateTimeInTz(trade.entryTime, tz)} → Exit{' '}
                    {trade.exitTime ? formatDateTimeInTz(trade.exitTime, tz) : 'still open'} · {tz}
                  </div>
                </div>
                <div className="text-right">
                  <div className={cn('num text-3xl font-semibold leading-none', pnlColorClass(pnl))}>
                    {privacy ? (metric.rMultiple != null ? formatSigned(metric.rMultiple, 2, 'R') : '•••') : money(pnl, true)}
                  </div>
                  <div className="mt-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                    {pnlMode === 'net' ? 'Net P&L' : 'Gross P&L'}
                  </div>
                  {metric.rMultiple != null && (
                    <div className={cn('num mt-0.5 text-sm font-medium', pnlColorClass(metric.rMultiple))}>
                      {formatSigned(metric.rMultiple, 2, 'R')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <Separator className="my-5" />

            {/* --------------------------- execution stats --------------------------- */}
            <section className="space-y-3">
              <SectionTitle>Execution Statistics</SectionTitle>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3.5 sm:grid-cols-3 lg:grid-cols-4">
                <StatCell
                  label="Entry"
                  value={formatPrice(metric.entryPrice, metric.tickSize)}
                  sub={formatDateTimeInTz(trade.entryTime, tz)}
                />
                <StatCell
                  label="Exit"
                  value={metric.exitPrice != null ? formatPrice(metric.exitPrice, metric.tickSize) : '—'}
                  sub={trade.exitTime ? formatDateTimeInTz(trade.exitTime, tz) : 'Still open'}
                />
                <StatCell
                  label="Quantity"
                  value={`${metric.quantity} × ${metric.multiplier}`}
                  sub={<span className="capitalize">{trade.instrumentClass}</span>}
                />
                <StatCell
                  label="Stop / Target"
                  value={
                    `${metric.stopLoss != null ? formatPrice(metric.stopLoss, metric.tickSize) : '—'} / ` +
                    `${metric.takeProfit != null ? formatPrice(metric.takeProfit, metric.tickSize) : '—'}`
                  }
                />
                <StatCell label="Gross P&L" value={money(metric.grossPnl, true)} />
                <StatCell
                  label="Costs"
                  value={money(metric.costs)}
                  sub={`comm ${money(trade.commission)} · fees ${money(trade.fees)} · swap ${money(trade.swap)}`}
                />
                <StatCell
                  label="Net P&L"
                  value={money(metric.netPnl, true)}
                  className={cn('text-base', pnlColorClass(metric.netPnl))}
                />
                <StatCell label="Risk (1R)" value={money(metric.riskAmount)} />
                <StatCell
                  label="R Multiple"
                  value={metric.rMultiple != null ? formatSigned(metric.rMultiple, 2, 'R') : '—'}
                  className={pnlColorClass(metric.rMultiple)}
                />
                <StatCell
                  label="Move"
                  value={`${metric.ticks != null ? formatSigned(metric.ticks, 1, ' t') : '—'} / ${
                    metric.pips != null ? formatSigned(metric.pips, 1, ' p') : '—'
                  } / ${formatSigned(metric.points, 2, ' pts')}`}
                  sub="ticks / pips / points"
                />
                <StatCell
                  label="MAE / MFE"
                  value={
                    privacy && metric.riskAmount > 0
                      ? `${formatSigned(metric.mae / metric.riskAmount, 2, 'R')} / ${formatSigned(metric.mfe / metric.riskAmount, 2, 'R')}`
                      : `${money(metric.mae)} / ${money(metric.mfe)}`
                  }
                />
                <StatCell
                  label="Hold Time"
                  value={formatDuration(metric.holdMinutes)}
                  sub={metric.holdMinutes != null ? metric.durationBucket : undefined}
                />
                <StatCell label="Style" value={trade.style || '—'} />
                <StatCell label="Session" value={trade.session || '—'} />
                <StatCell label="Market Condition" value={trade.marketCondition || '—'} />
                <StatCell label="Timeframe" value={trade.timeframe || '—'} />
                <StatCell label="Setup" value={trade.setup || '—'} />
                <StatCell label="Execution Rating" value={<Stars rating={trade.rating} />} />
                <StatCell label="Strategy" value={playbook?.name ?? '—'} />
              </div>

              {/* emotions / mistakes / tags */}
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Emotions</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[
                      ['Pre', trade.emotionPre],
                      ['During', trade.emotionDuring],
                      ['Post', trade.emotionPost],
                    ]
                      .filter(([, v]) => !!v)
                      .map(([k, v]) => (
                        <Badge key={k} variant="outline" className="gap-1 font-normal">
                          <span className="text-[10px] uppercase text-muted-foreground">{k}</span>
                          {v}
                        </Badge>
                      ))}
                    {!trade.emotionPre && !trade.emotionDuring && !trade.emotionPost && (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Mistakes</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {trade.mistakes.length ? (
                      trade.mistakes.map((m) => (
                        <Badge
                          key={m}
                          variant="outline"
                          className="border-red-500/30 font-normal text-red-600 dark:text-red-400"
                        >
                          {m}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">None recorded</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Tags</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {trade.tags.length ? (
                      trade.tags.map((t) => (
                        <Badge key={t.id} variant="outline" className="gap-1.5 font-normal">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
                          {t.name}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* ---------------------------- rule checks ----------------------------- */}
            {trade.ruleChecks.length > 0 && (
              <>
                <Separator className="my-5" />
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SectionTitle>Strategy Rule Checks — {playbook?.name ?? 'Playbook'}</SectionTitle>
                    <span className="num text-xs text-muted-foreground">
                      {passedChecks}/{trade.ruleChecks.length} passed ·{' '}
                      <span
                        className={
                          adherence == null
                            ? ''
                            : adherence >= 75
                              ? 'text-emerald-500'
                              : adherence >= 50
                                ? 'text-amber-500'
                                : 'text-red-500'
                        }
                      >
                        {adherence?.toFixed(0) ?? 0}% adherence
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn('h-full rounded-full transition-all', adherenceColor)}
                      style={{ width: `${adherence ?? 0}%` }}
                    />
                  </div>
                  <div className="space-y-3.5">
                    {groupedChecks.map((group) => (
                      <div key={group.cat} className="space-y-1.5">
                        <div className="text-[11px] font-medium text-muted-foreground">{group.cat}</div>
                        {group.checks.map((check) => (
                          <div key={check.id} className="flex items-start gap-2">
                            <span
                              className={cn(
                                'num mt-px shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-bold',
                                check.passed
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-red-500/10 text-red-600 dark:text-red-400',
                              )}
                            >
                              {check.passed ? 'PASS' : 'FAIL'}
                            </span>
                            <span className="text-[13px] leading-snug text-foreground/90">
                              {check.rule?.text ?? 'Rule'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}

            {/* ----------------------------- screenshots ----------------------------- */}
            {screenshots.length > 0 && (
              <>
                <Separator className="my-5" />
                <section className="space-y-3">
                  <SectionTitle>Chart Screenshots</SectionTitle>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {screenshots.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => setLightbox(att)}
                        className="group relative aspect-video overflow-hidden rounded-md border border-border bg-muted"
                      >
                        <img
                          src={att.data}
                          alt={att.name}
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                        <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1.5 py-0.5 text-left text-[10px] text-muted-foreground">
                          {att.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}

            {/* ------------------------------ AI review ------------------------------ */}
            <Separator className="my-5" />
            <section className="space-y-4">
              <SectionTitle>AI Trade Critique</SectionTitle>

              {!ai && !aiLoading && !aiError && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">Review with AI</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      The desk AI critiques this execution — grounded strictly in your journal record and
                      attached charts. May take up to a minute.
                    </p>
                  </div>
                  <Button onClick={() => void runAi()}>
                    <Sparkles className="h-4 w-4" />
                    Review with AI
                  </Button>
                </div>
              )}

              {aiLoading && (
                <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  <div>
                    <div className="text-sm font-medium">Analyzing trade…</div>
                    <div className="text-xs text-muted-foreground">
                      Building the dossier, reading charts, scoring the execution.
                    </div>
                  </div>
                </div>
              )}

              {aiError && !aiLoading && (
                <div className="space-y-3 rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3.5">
                  <div className="flex items-center gap-2 text-sm font-medium text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" />
                    AI review failed
                  </div>
                  <p className="text-xs text-muted-foreground">{aiError}</p>
                  <Button size="sm" variant="outline" onClick={() => void runAi()}>
                    Retry
                  </Button>
                </div>
              )}

              {ai && !aiLoading && (
                <div className="space-y-5 rounded-lg border border-border bg-card/50 p-4 sm:p-5">
                  <div className="space-y-1.5">
                    <h3 className="font-display text-base font-bold leading-snug">{ai.headline}</h3>
                    <p className="text-[13px] leading-relaxed text-foreground/90">{ai.summary}</p>
                  </div>

                  {/* scorecard */}
                  <div className="space-y-2.5">
                    {SCORE_ROWS.map((row) => {
                      const score = ai.scorecard[row.key]
                      return (
                        <div key={row.key} className="flex items-center gap-3">
                          <span
                            className={cn(
                              'w-32 shrink-0 text-xs',
                              row.key === 'overall' ? 'font-semibold' : 'text-muted-foreground',
                            )}
                          >
                            {row.label}
                          </span>
                          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                'h-full rounded-full',
                                row.key === 'overall' ? 'bg-emerald-500' : 'bg-foreground/70',
                              )}
                              style={{ width: `${Math.min(score, 10) * 10}%` }}
                            />
                          </div>
                          <span className="num w-12 shrink-0 text-right text-xs font-medium">
                            {score.toFixed(1)}/10
                          </span>
                        </div>
                      )
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    {ai.strengths.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          Strengths
                        </div>
                        {ai.strengths.map((s, i) => (
                          <div key={i} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span className="text-[13px] leading-snug text-foreground/90">{s}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {ai.weaknesses.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
                          Weaknesses
                        </div>
                        {ai.weaknesses.map((w, i) => (
                          <div key={i} className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" />
                            <span className="text-[13px] leading-snug text-foreground/90">{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {ai.improvementPlan.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Improvement Plan
                      </div>
                      <ol className="space-y-1.5">
                        {ai.improvementPlan.map((step, i) => (
                          <li key={i} className="flex items-start gap-2.5">
                            <span className="num mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border text-[10px] font-semibold">
                              {i + 1}
                            </span>
                            <span className="text-[13px] leading-snug text-foreground/90">{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {ai.groundedFacts.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Grounded Facts
                      </div>
                      {ai.groundedFacts.map((fact, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <FileCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                          <span className="text-xs leading-snug text-muted-foreground">{fact}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {ai.riskFlags.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
                        Risk Flags
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ai.riskFlags.map((flag, i) => (
                          <Badge
                            key={i}
                            variant="outline"
                            className="border-red-500/40 font-normal text-red-600 dark:text-red-400"
                          >
                            {flag}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <Button size="sm" variant="ghost" onClick={() => void runAi()}>
                      <Sparkles className="h-3.5 w-3.5" />
                      Re-run critique
                    </Button>
                  </div>
                </div>
              )}
            </section>

            {/* ---------------------------- notes blocks ----------------------------- */}
            {(trade.notes.trim() || trade.lessons.trim() || trade.mistakesNext.trim()) && (
              <>
                <Separator className="my-5" />
                <div className="space-y-4">
                  <NoteBlock title="Execution Notes" text={trade.notes} />
                  <NoteBlock title="Lessons Learned" text={trade.lessons} />
                  <NoteBlock title="Mistakes to Avoid Next Time" text={trade.mistakesNext} />
                </div>
              </>
            )}
          </div>

          {/* ------------------------------- actions ------------------------------- */}
          <div className="mdn-report-noprint flex flex-col-reverse gap-2 border-t border-border bg-card/60 px-6 py-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={closeReport}>
              <X className="h-3.5 w-3.5" />
              Close
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
            <Button onClick={() => void downloadPdf()} disabled={pdfBusy}>
              {pdfBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Download PDF
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* -------------------------------- lightbox -------------------------------- */}
      <Dialog open={lightbox != null} onOpenChange={(v) => { if (!v) setLightbox(null) }}>
        <DialogContent
          className="w-[calc(100%-2rem)] max-w-4xl gap-2 p-3"
          showCloseButton
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{lightbox?.name ?? 'Screenshot'}</DialogTitle>
            <DialogDescription>Chart screenshot attached to this trade.</DialogDescription>
          </DialogHeader>
          {lightbox && (
            <img
              src={lightbox.data}
              alt={lightbox.name}
              className="meridian-scroll max-h-[80vh] w-full rounded-md object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
