'use client'

/**
 * Meridian Desk — Notebook editor pane.
 * Uncontrolled contentEditable rich-text editor with:
 *  - debounced autosave (content + title) with "Saved · HH:MM" indicator
 *  - execCommand formatting toolbar (headings, fonts, lists, align, colors…)
 *  - plain-text-only paste interception
 *  - image attachments (max 5, compressed to fit the 200 KB note budget)
 *  - template insertion + "save as template"
 *  - timestamped session log (collapsible)
 *  - Trading Notes Book PDF export (jsPDF)
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
} from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  BookDown,
  ChevronRight,
  Clock,
  FileText,
  Highlighter,
  ImagePlus,
  Italic,
  LayoutTemplate,
  LineChart,
  Link2,
  List,
  ListCollapse,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Palette,
  Star,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import type { FolderDTO, NoteDTO, SessionLogEntry } from '@/lib/meridian/types'
import { formatMoney, formatSigned, pnlColorClass } from '@/lib/meridian/format'
import { formatDateInTz, formatDateTimeInTz, formatTimeInTz } from '@/lib/meridian/time'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

/* --------------------------------- constants -------------------------------- */

const MAX_IMAGES = 5
/** per-image budget so 5 attachments stay under the API's 200 KB contentHtml cap */
const MAX_IMAGE_CHARS = 30_000
const MAX_CONTENT_CHARS = 195_000
const AUTOSAVE_DELAY_MS = 400

const FONTS = [
  { value: 'sans-serif', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'monospace', label: 'Mono' },
]

const KIND_LABELS: Record<string, string> = {
  daily: 'Daily journal',
  trade: 'Trade note',
  session: 'Session',
  recap: 'Recap',
}

/* ------------------------------ module helpers ------------------------------ */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/'/g, '&#39;')
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Could not read file'))
    reader.readAsDataURL(file)
  })
}

function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not decode image'))
    img.src = src
  })
}

/** Downscale + re-encode an image so its data URL stays within budget. */
async function compressImage(file: File): Promise<string> {
  const raw = await readAsDataUrl(file)
  const isPngOrJpeg = raw.startsWith('data:image/png') || raw.startsWith('data:image/jpeg')
  if (isPngOrJpeg && raw.length <= MAX_IMAGE_CHARS) return raw

  const img = await loadImageEl(raw)
  const naturalWidth = img.naturalWidth || 800
  const naturalHeight = img.naturalHeight || 600
  let width = Math.min(naturalWidth, 1000)
  let height = Math.round(naturalHeight * (width / naturalWidth))
  let quality = 0.8
  let out = ''

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return isPngOrJpeg && raw.length <= 150_000 ? raw : ''

  for (let attempt = 0; attempt < 8; attempt++) {
    canvas.width = width
    canvas.height = height
    ctx.fillStyle = '#ffffff' // flatten transparency for JPEG
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    out = canvas.toDataURL('image/jpeg', quality)
    if (out.length <= MAX_IMAGE_CHARS) return out
    if (quality > 0.4) {
      quality = Math.max(0.4, Math.round((quality - 0.15) * 100) / 100)
    } else {
      width = Math.max(160, Math.round(width * 0.75))
      height = Math.max(120, Math.round(height * 0.75))
      quality = 0.75
    }
  }
  return out
}

function parseImgSrcs(html: string): string[] {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return Array.from(doc.querySelectorAll('img'))
      .map((img) => img.getAttribute('src') ?? '')
      .filter(Boolean)
  } catch {
    return []
  }
}

/* --------------------------------- component -------------------------------- */

interface NoteEditorProps {
  note: NoteDTO
  folders: FolderDTO[]
  onDeleted: () => void
}

export function NoteEditor({ note, folders, onDeleted }: NoteEditorProps) {
  const saveNote = useJournal((s) => s.saveNote)
  const deleteNote = useJournal((s) => s.deleteNote)
  const selectTrade = useJournal((s) => s.selectTrade)
  const allNotes = useJournal((s) => s.notes)
  const tz = useJournal((s) => s.settings.timezone)
  const allTrades = useAllTrades()

  /* refs — the editor is uncontrolled once mounted */
  const editorRef = useRef<HTMLDivElement>(null)
  const imgInputRef = useRef<HTMLInputElement>(null)
  const savedRangeRef = useRef<Range | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const titleRef = useRef(note.title)
  const lastHtmlRef = useRef(note.contentHtml)
  const lastPlainRef = useRef(note.plain)
  const deletedRef = useRef(false)

  const [title, setTitle] = useState(note.title)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [savedAt, setSavedAt] = useState('')
  const [imgCount, setImgCount] = useState(() => parseImgSrcs(note.contentHtml).length)
  const [sessionOpen, setSessionOpen] = useState(true)
  const [logTime, setLogTime] = useState(() => formatTimeInTz(new Date(), tz))
  const [logText, setLogText] = useState('')

  const templates = useMemo(
    () => allNotes.filter((n) => n.isTemplate && n.id !== note.id),
    [allNotes, note.id],
  )
  const linkedTrade = useMemo(
    () => (note.tradeId ? allTrades.find((t) => t.id === note.tradeId) ?? null : null),
    [allTrades, note.tradeId],
  )
  const entries: SessionLogEntry[] = note.sessionLog ?? []

  /* ------------------------------ save machinery ----------------------------- */

  /** Build the full save payload from the freshest store note + live editor DOM. */
  const buildPayload = useCallback(
    (patch?: Partial<NoteDTO>): (Partial<NoteDTO> & { title: string }) | null => {
      const fresh = useJournal.getState().notes.find((n) => n.id === note.id)
      if (!fresh) return null
      const el = editorRef.current
      const contentHtml = el ? el.innerHTML : lastHtmlRef.current
      const plain = (el ? el.innerText : lastPlainRef.current).slice(0, 40_000)
      const next: Partial<NoteDTO> & { title: string } = {
        ...fresh,
        ...patch,
        title: patch?.title ?? titleRef.current,
        contentHtml,
        plain,
      }
      const unchanged =
        next.title === fresh.title &&
        next.contentHtml === fresh.contentHtml &&
        next.plain === fresh.plain &&
        next.folderId === fresh.folderId &&
        next.isFavorite === fresh.isFavorite &&
        next.isTemplate === fresh.isTemplate &&
        next.tradeId === fresh.tradeId &&
        next.dayDate === fresh.dayDate &&
        next.kind === fresh.kind &&
        JSON.stringify(next.sessionLog ?? []) === JSON.stringify(fresh.sessionLog ?? [])
      if (unchanged) return null
      if ((next.contentHtml ?? '').length > MAX_CONTENT_CHARS) {
        toast({
          title: 'Note is too large to save',
          description: 'Remove an attachment to stay under the 200 KB limit.',
          variant: 'destructive',
        })
        return null
      }
      return next
    },
    [note.id],
  )

  const runSave = useCallback(
    async (patch?: Partial<NoteDTO>) => {
      if (deletedRef.current) return
      const payload = buildPayload(patch)
      if (!payload) return
      setSaveState('saving')
      try {
        await saveNote(payload)
        setSaveState('saved')
        setSavedAt(formatTimeInTz(new Date(), useJournal.getState().settings.timezone))
      } catch {
        setSaveState('idle')
        toast({ title: 'Autosave failed', description: 'Your last edits could not be saved.', variant: 'destructive' })
      }
    },
    [buildPayload, saveNote],
  )

  const scheduleSave = useCallback(
    (delay = AUTOSAVE_DELAY_MS) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        void runSave()
      }, delay)
    },
    [runSave],
  )

  /** Immediate save for discrete actions (favorite, folder move, session log…). */
  const saveNow = useCallback(
    (patch: Partial<NoteDTO>) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      return runSave(patch)
    },
    [runSave],
  )

  /* ------------------------------- mount effect ------------------------------- */

  /* Set innerHTML ONLY when the editor mounts for a note (parent uses key={note.id}). */
  useEffect(() => {
    const el = editorRef.current
    if (el) el.innerHTML = note.contentHtml
    lastHtmlRef.current = note.contentHtml
    lastPlainRef.current = note.plain
    titleRef.current = note.title
    setTitle(note.title)
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      void runSave() // flush pending edits when switching notes / unmounting
    }
  }, [])

  /* Track the editor selection so toolbar controls can restore it. */
  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection()
      if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange()
      }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  /* ------------------------------ editor helpers ----------------------------- */

  const restoreSelection = () => {
    const el = editorRef.current
    if (!el) return
    el.focus({ preventScroll: true })
    const range = savedRangeRef.current
    if (range) {
      const sel = window.getSelection()
      if (sel) {
        sel.removeAllRanges()
        sel.addRange(range)
      }
    }
  }

  const syncFromDom = () => {
    const el = editorRef.current
    if (!el) return
    lastHtmlRef.current = el.innerHTML
    lastPlainRef.current = el.innerText
    setImgCount(el.querySelectorAll('img').length)
  }

  /** execCommand is deprecated but remains the only cross-browser rich-text API. */
  const exec = useCallback(
    (command: string, value?: string) => {
      restoreSelection()
      try {
        document.execCommand(command, false, value)
      } catch {
        /* ignore unsupported commands */
      }
      syncFromDom()
      scheduleSave()
    },
    [scheduleSave],
  )

  const execStyleWithCss = useCallback(
    (command: string, value: string, fallback?: string) => {
      restoreSelection()
      try {
        document.execCommand('styleWithCSS', false, 'true')
      } catch {
        /* ignore */
      }
      try {
        document.execCommand(command, false, value)
      } catch {
        if (fallback) {
          try {
            document.execCommand(fallback, false, value)
          } catch {
            /* ignore */
          }
        }
      }
      syncFromDom()
      scheduleSave()
    },
    [scheduleSave],
  )

  const insertHtml = useCallback(
    (html: string) => {
      restoreSelection()
      try {
        document.execCommand('insertHTML', false, html)
      } catch {
        /* ignore */
      }
      syncFromDom()
      scheduleSave()
    },
    [scheduleSave],
  )

  /* --------------------------------- handlers -------------------------------- */

  const handleTitleChange = (value: string) => {
    setTitle(value)
    titleRef.current = value
    scheduleSave(600)
  }

  const handleInput = () => {
    syncFromDom()
    scheduleSave()
  }

  /* Paste sanitization — plain text only. */
  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    restoreSelection()
    try {
      document.execCommand('insertText', false, text)
    } catch {
      /* ignore */
    }
    syncFromDom()
    scheduleSave()
  }

  const applyLink = () => {
    restoreSelection()
    const selected = (window.getSelection()?.toString() ?? '').trim()
    const url = window.prompt(selected ? `Link URL for “${selected.slice(0, 40)}”` : 'Link URL', 'https://')
    if (!url) return
    if (selected) {
      exec('createLink', url)
    } else {
      insertHtml(`<a href="${escapeAttr(url)}">${escapeHtml(url)}</a>`)
    }
  }

  const insertSection = () => {
    restoreSelection()
    const selected = (window.getSelection()?.toString() ?? '').trim()
    const body = selected ? escapeHtml(selected) : '<p>Section content…</p>'
    insertHtml(`<details><summary>Section title</summary>${body}</details><p></p>`)
  }

  const insertTemplate = (template: NoteDTO) => {
    insertHtml(template.contentHtml)
    toast({ title: 'Template inserted', description: template.title })
  }

  const handleAttach = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-selecting the same file
    if (!file) return
    const el = editorRef.current
    if (!el) return
    if (el.querySelectorAll('img').length >= MAX_IMAGES) {
      toast({
        title: 'Image limit reached',
        description: `A note can hold up to ${MAX_IMAGES} images.`,
        variant: 'destructive',
      })
      return
    }
    try {
      const dataUrl = await compressImage(file)
      if (!dataUrl) {
        toast({ title: 'Could not attach image', description: 'The file could not be processed.', variant: 'destructive' })
        return
      }
      if (lastHtmlRef.current.length + dataUrl.length > MAX_CONTENT_CHARS) {
        toast({
          title: 'Image too large',
          description: 'Not enough room in this note (200 KB content limit). Remove an attachment first.',
          variant: 'destructive',
        })
        return
      }
      insertHtml(`<img src="${dataUrl}" alt="attachment" style="max-width:100%;border-radius:8px;border:1px solid #8884" />`)
    } catch {
      toast({ title: 'Could not attach image', variant: 'destructive' })
    }
  }

  const handleDelete = async () => {
    deletedRef.current = true
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await deleteNote(note.id)
      onDeleted()
      toast({ title: 'Note deleted', description: note.title })
    } catch (err) {
      deletedRef.current = false
      toast({
        title: 'Could not delete note',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    }
  }

  const addLogEntry = async () => {
    const text = logText.trim()
    if (!text) return
    const t = logTime || formatTimeInTz(new Date(), tz)
    setLogText('')
    await saveNow({ sessionLog: [...entries, { t, text }] })
  }

  const removeLogEntry = async (index: number) => {
    const next = entries.filter((_, i) => i !== index)
    await saveNow({ sessionLog: next })
  }

  /* ------------------------------- PDF export -------------------------------- */

  const exportPdf = async () => {
    try {
      const { jsPDF } = await import('jspdf')
      const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
      const pageWidth = doc.internal.pageSize.getWidth()
      const pageHeight = doc.internal.pageSize.getHeight()
      const margin = 48
      const contentWidth = pageWidth - margin * 2
      let y = margin + 10

      const ensureSpace = (needed: number) => {
        if (y + needed > pageHeight - margin) {
          doc.addPage()
          y = margin
        }
      }

      /* title page header */
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(14)
      doc.setTextColor(24, 24, 27)
      doc.text('TRADENOTBOOK', margin, y)
      const brandWidth = doc.getTextWidth('TRADENOTBOOK')
      doc.setTextColor(16, 185, 129)
      doc.text('— TRADING NOTES BOOK', margin + brandWidth + 8, y)
      y += 10
      doc.setDrawColor(16, 185, 129)
      doc.setLineWidth(1.2)
      doc.line(margin, y, pageWidth - margin, y)
      y += 32

      /* note title + dates */
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(20)
      doc.setTextColor(24, 24, 27)
      const titleLines = doc.splitTextToSize(note.title || 'Untitled note', contentWidth) as string[]
      doc.text(titleLines, margin, y)
      y += titleLines.length * 24 + 4

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(113, 113, 122)
      doc.text(
        `Created ${formatDateInTz(note.createdAt, tz)}   ·   Updated ${formatDateTimeInTz(note.updatedAt, tz)}   ·   ${tz}`,
        margin,
        y,
      )
      y += 13
      if (note.dayDate) {
        doc.text(`Trading day: ${note.dayDate}`, margin, y)
        y += 13
      }
      if (note.isFavorite || note.isTemplate) {
        doc.text([note.isFavorite ? 'Favorite' : '', note.isTemplate ? 'Template' : ''].filter(Boolean).join(' · '), margin, y)
        y += 13
      }
      y += 10

      /* content — plain text with pagination */
      const plain = (editorRef.current?.innerText || lastPlainRef.current || note.plain || '').trim()
      if (plain) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(10.5)
        doc.setTextColor(39, 39, 42)
        const lines = doc.splitTextToSize(plain, contentWidth) as string[]
        for (const line of lines) {
          ensureSpace(16)
          doc.text(line, margin, y)
          y += 15
        }
        y += 10
      }

      /* embedded images from the note body */
      const html = editorRef.current?.innerHTML ?? note.contentHtml
      for (const src of parseImgSrcs(html)) {
        const format = src.startsWith('data:image/png') ? 'PNG' : src.startsWith('data:image/jpeg') ? 'JPEG' : null
        if (!format) continue
        try {
          const img = await loadImageEl(src)
          const naturalWidth = img.naturalWidth || 600
          const naturalHeight = img.naturalHeight || 400
          const width = Math.min(contentWidth, naturalWidth)
          const height = Math.round(naturalHeight * (width / naturalWidth))
          ensureSpace(height + 16)
          doc.addImage(src, format, margin, y, width, height)
          y += height + 16
        } catch {
          /* skip images that cannot be embedded */
        }
      }

      /* session log */
      if (entries.length > 0) {
        ensureSpace(48)
        y += 6
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(12)
        doc.setTextColor(24, 24, 27)
        doc.text('SESSION LOG', margin, y)
        y += 8
        doc.setDrawColor(228, 228, 231)
        doc.setLineWidth(0.75)
        doc.line(margin, y, pageWidth - margin, y)
        y += 20
        doc.setFont('courier', 'normal')
        doc.setFontSize(10)
        for (const entry of entries) {
          const rows = doc.splitTextToSize(entry.text || ' ', contentWidth - 60) as string[]
          ensureSpace(rows.length * 14 + 4)
          doc.setTextColor(16, 185, 129)
          doc.text(entry.t, margin, y)
          doc.setTextColor(39, 39, 42)
          doc.text(rows, margin + 60, y)
          y += rows.length * 14 + 6
        }
      }

      /* page numbers */
      const total = doc.getNumberOfPages()
      for (let page = 1; page <= total; page++) {
        doc.setPage(page)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        doc.setTextColor(161, 161, 170)
        doc.text(`${page} / ${total}`, pageWidth / 2, pageHeight - 24, { align: 'center' })
      }

      await doc.save(`trading-notes-${note.id}.pdf`, { returnPromise: true })
      toast({
        title: 'Trading Notes Book exported',
        description: `${note.title || 'Untitled note'} · ${total} page${total > 1 ? 's' : ''}`,
      })
    } catch (err) {
      toast({
        title: 'PDF export failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    }
  }

  /* ---------------------------------- render --------------------------------- */

  const saveIndicator =
    saveState === 'saving' ? 'Saving…' : savedAt ? `Saved · ${savedAt}` : 'Synced'

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ------------------------------ editor header ----------------------------- */}
      <div className="border-b border-border px-6 pb-3 pt-4">
        <Input
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          placeholder="Untitled note"
          aria-label="Note title"
          className="h-auto border-0 bg-transparent px-0 text-xl font-display font-semibold tracking-tight shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
        />

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="num text-[11px] text-muted-foreground">Updated {formatDateTimeInTz(note.updatedAt, tz)}</span>

          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span
              className={cn(
                'size-1.5 rounded-full',
                saveState === 'saving' ? 'animate-pulse bg-zinc-400' : saveState === 'saved' ? 'bg-emerald-500' : 'bg-zinc-600',
              )}
              aria-hidden
            />
            {saveIndicator}
          </span>

          <span className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Folder</span>
            <Select
              value={note.folderId ?? 'none'}
              onValueChange={(value) => void saveNow({ folderId: value === 'none' ? null : value })}
            >
              <SelectTrigger className="h-7 w-[150px] rounded-md text-xs" aria-label="Move note to folder">
                <SelectValue placeholder="No folder" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No folder</SelectItem>
                {folders.map((folder) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {folder.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>

          {note.isTemplate && (
            <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
              Template
            </Badge>
          )}
          {note.kind !== 'note' && KIND_LABELS[note.kind] && (
            <Badge variant="outline" className="text-muted-foreground">
              {KIND_LABELS[note.kind]}
            </Badge>
          )}

          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className={cn('size-8', note.isFavorite ? 'text-emerald-500' : 'text-muted-foreground')}
              onClick={() => void saveNow({ isFavorite: !note.isFavorite })}
              aria-label={note.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              title={note.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Star className={cn('size-4', note.isFavorite && 'fill-current')} />
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => void exportPdf()}
              title="Export this note as a Trading Notes Book PDF"
            >
              <BookDown className="size-3.5" />
              Trading Notes Book
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={() => {
                    void saveNow({ isTemplate: true })
                    toast({ title: 'Saved as template', description: 'Available from the toolbar Templates menu.' })
                  }}
                >
                  <LayoutTemplate className="size-3.5" />
                  Save as template
                </DropdownMenuItem>
                {note.isTemplate && (
                  <DropdownMenuItem onClick={() => void saveNow({ isTemplate: false })}>
                    <LayoutTemplate className="size-3.5" />
                    Remove template flag
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-red-500"
                  aria-label="Delete note"
                  title="Delete note"
                >
                  <Trash2 className="size-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this note?</AlertDialogTitle>
                  <AlertDialogDescription>
                    “{note.title || 'Untitled note'}” will be permanently removed. This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-red-600 text-white hover:bg-red-600/90 focus-visible:ring-red-500/40"
                    onClick={() => void handleDelete()}
                  >
                    Delete note
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        {/* linked trade summary */}
        {linkedTrade && (
          <button
            onClick={() => note.tradeId && selectTrade(note.tradeId)}
            className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs transition-colors hover:border-emerald-500/50"
            title="Open trade in the global drawer"
          >
            <LineChart className="size-3.5 text-muted-foreground" />
            <span className="num font-semibold">{linkedTrade.symbol}</span>
            <span className="text-muted-foreground">{linkedTrade.side === 'LONG' ? 'Long' : 'Short'}</span>
            <span className={cn('num font-semibold', pnlColorClass(linkedTrade.netPnl))}>
              {formatMoney(linkedTrade.netPnl, { sign: true })}
            </span>
            {linkedTrade.rMultiple != null && (
              <span className={cn('num', pnlColorClass(linkedTrade.rMultiple))}>
                {formatSigned(linkedTrade.rMultiple, 2, 'R')}
              </span>
            )}
            <span className="ml-auto text-[10px] uppercase tracking-wider text-muted-foreground">Linked trade</span>
          </button>
        )}
      </div>

      {/* ------------------------------ editor + toolbar ---------------------------- */}
      <div className="meridian-scroll flex-1 min-h-0 overflow-y-auto">
        <TooltipProvider delayDuration={250}>
          <div className="sticky top-0 z-20 flex flex-wrap items-center gap-0.5 border-b border-border bg-background/95 px-4 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-background/85">
            {/* paragraph style */}
            <select
              aria-label="Paragraph style"
              className={SELECT_CLS}
              defaultValue=""
              onChange={(e) => {
                const value = e.target.value
                if (value) exec('formatBlock', `<${value}>`)
                e.target.value = ''
              }}
            >
              <option value="" disabled>
                Style
              </option>
              <option value="p">Paragraph</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
            </select>

            {/* font family */}
            <select
              aria-label="Font family"
              className={SELECT_CLS}
              defaultValue=""
              onChange={(e) => {
                const value = e.target.value
                if (value) exec('fontName', value)
                e.target.value = ''
              }}
            >
              <option value="" disabled>
                Font
              </option>
              {FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>

            {/* font size */}
            <select
              aria-label="Font size"
              className={SELECT_CLS}
              defaultValue=""
              onChange={(e) => {
                const value = e.target.value
                if (value) exec('fontSize', value)
                e.target.value = ''
              }}
            >
              <option value="" disabled>
                Size
              </option>
              {[1, 2, 3, 4, 5, 6, 7].map((size) => (
                <option key={size} value={String(size)}>
                  {size}
                </option>
              ))}
            </select>

            <ToolbarDivider />

            <ToolButton icon={Bold} label="Bold (Ctrl+B)" onAct={() => exec('bold')} />
            <ToolButton icon={Italic} label="Italic (Ctrl+I)" onAct={() => exec('italic')} />
            <ToolButton icon={Underline} label="Underline (Ctrl+U)" onAct={() => exec('underline')} />
            <ToolButton icon={Strikethrough} label="Strikethrough" onAct={() => exec('strikeThrough')} />

            <ToolbarDivider />

            <ToolButton icon={List} label="Bullet list" onAct={() => exec('insertUnorderedList')} />
            <ToolButton icon={ListOrdered} label="Numbered list" onAct={() => exec('insertOrderedList')} />

            <ToolbarDivider />

            <ToolButton icon={AlignLeft} label="Align left" onAct={() => exec('justifyLeft')} />
            <ToolButton icon={AlignCenter} label="Align center" onAct={() => exec('justifyCenter')} />
            <ToolButton icon={AlignRight} label="Align right" onAct={() => exec('justifyRight')} />

            <ToolbarDivider />

            {/* text color */}
            <label
              className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Text color"
            >
              <Palette className="pointer-events-none size-3.5" />
              <input
                type="color"
                defaultValue="#18181b"
                onChange={(e) => exec('foreColor', e.target.value)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                aria-label="Text color"
              />
            </label>

            {/* highlight */}
            <label
              className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Highlight"
            >
              <Highlighter className="pointer-events-none size-3.5" />
              <input
                type="color"
                defaultValue="#fde68a"
                onChange={(e) => execStyleWithCss('hiliteColor', e.target.value, 'backColor')}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                aria-label="Highlight color"
              />
            </label>

            <ToolButton icon={Link2} label="Insert link" onAct={applyLink} />
            <ToolButton icon={Minus} label="Horizontal rule" onAct={() => exec('insertHorizontalRule')} />
            <ToolButton icon={ListCollapse} label="Section (accordion)" onAct={insertSection} />

            <ToolbarDivider />

            <ToolButton
              icon={ImagePlus}
              label={`Attach image (${imgCount}/${MAX_IMAGES})`}
              onAct={() => imgInputRef.current?.click()}
            />

            {/* templates */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-muted-foreground">
                  <LayoutTemplate className="size-3.5" />
                  Templates
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60">
                <DropdownMenuLabel className="text-[11px]">Insert template at caret</DropdownMenuLabel>
                {templates.length === 0 && <DropdownMenuItem disabled>No templates yet</DropdownMenuItem>}
                {templates.map((template) => (
                  <DropdownMenuItem key={template.id} onClick={() => insertTemplate(template)} className="text-xs">
                    <FileText className="size-3.5" />
                    <span className="truncate">{template.title}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <span className="num ml-auto pr-1 text-[10px] text-muted-foreground">
              {imgCount}/{MAX_IMAGES} images
            </span>
          </div>
        </TooltipProvider>

        {/* rich-text surface */}
        <div className="px-6 pb-2 pt-4">
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={`${note.title || 'Note'} content`}
            tabIndex={0}
            onInput={handleInput}
            onPaste={handlePaste}
            className="rte-content prose-free min-h-[300px] text-sm leading-relaxed outline-none"
          />
        </div>

        {/* timestamped session log */}
        <Collapsible open={sessionOpen} onOpenChange={setSessionOpen}>
          <div className="border-t border-border px-6 py-3">
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                <Clock className="size-3.5" />
                Session Log
                <Badge variant="outline" className="num px-1.5 py-0 text-[10px]">
                  {entries.length}
                </Badge>
                <ChevronRight className={cn('size-3.5 transition-transform', sessionOpen && 'rotate-90')} />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-3 space-y-1">
                {entries.length === 0 && (
                  <p className="px-2 py-1 text-xs italic text-muted-foreground/70">
                    No entries yet — log what happened, as it happened.
                  </p>
                )}
                {entries.map((entry, index) => (
                  <div
                    key={`${entry.t}-${index}`}
                    className="group flex items-start gap-2 rounded-md px-2 py-1 text-sm transition-colors hover:bg-accent/50"
                  >
                    <span className="num w-11 shrink-0 pt-0.5 text-[11px] text-emerald-600 dark:text-emerald-500">
                      {entry.t}
                    </span>
                    <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{entry.text}</span>
                    <button
                      onClick={() => void removeLogEntry(index)}
                      aria-label="Delete log entry"
                      className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}

                <div className="flex items-center gap-2 pt-1.5">
                  <Input
                    type="time"
                    value={logTime}
                    onChange={(e) => setLogTime(e.target.value)}
                    className="num h-8 w-28 text-xs"
                    aria-label="Log entry time"
                  />
                  <Input
                    value={logText}
                    onChange={(e) => setLogText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void addLogEntry()
                    }}
                    placeholder="What happened during the session?"
                    className="h-8 flex-1 text-xs"
                    aria-label="Log entry text"
                  />
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => void addLogEntry()} disabled={!logText.trim()}>
                    Add
                  </Button>
                </div>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>

        <div className="h-10" />
      </div>

      {/* hidden file input for image attachments */}
      <input
        ref={imgInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => void handleAttach(e)}
        aria-hidden
      />
    </div>
  )
}

/* ------------------------------ toolbar pieces ------------------------------ */

const SELECT_CLS =
  'h-7 rounded-md border border-input bg-transparent px-1.5 text-[11px] text-muted-foreground outline-none transition-colors hover:bg-accent focus-visible:border-ring dark:bg-input/30'

function ToolbarDivider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
}

function ToolButton({
  icon: Icon,
  label,
  onAct,
}: {
  icon: typeof Bold
  label: string
  onAct: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          /* keep the editor selection alive while clicking toolbar controls */
          onMouseDown={(e) => e.preventDefault()}
          onClick={onAct}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Icon className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="px-2 py-1 text-[11px]">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}


