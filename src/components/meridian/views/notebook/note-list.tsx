'use client'

/**
 * Meridian Desk — Notebook middle pane.
 * Searchable, updated-desc note list with folder / trade / day chips.
 */

import { useMemo } from 'react'
import { Link2, Search, Star } from 'lucide-react'
import { useJournal } from '@/lib/meridian/store'
import type { FolderDTO, NoteDTO } from '@/lib/meridian/types'
import { formatDateInTz } from '@/lib/meridian/time'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { BulkDeleteControls } from './bulk-delete-controls'

interface NoteListProps {
  notes: NoteDTO[] // already filtered + sorted by the parent
  folders: FolderDTO[]
  activeId: string | null
  search: string
  onSearch: (value: string) => void
  onSelect: (id: string) => void
  /** notes in the current sidebar scope (ignores search) — bulk delete target */
  scopeNotes: NoteDTO[]
  /** display name of the current scope, e.g. "Research and Ideas" */
  scopeLabel: string
  /** all notes in the notebook — custom-range delete target */
  allNotes: NoteDTO[]
}

export function NoteList({
  notes,
  folders,
  activeId,
  search,
  onSearch,
  onSelect,
  scopeNotes,
  scopeLabel,
  allNotes,
}: NoteListProps) {
  const tz = useJournal((s) => s.settings.timezone)
  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* search + sort */}
      <div className="border-b border-border p-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search title or content…"
            className="h-8 pl-8 text-xs"
            aria-label="Search notes"
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {notes.length} note{notes.length === 1 ? '' : 's'} · sorted by updated
          </p>
          <BulkDeleteControls scopeNotes={scopeNotes} scopeLabel={scopeLabel} allNotes={allNotes} />
        </div>
      </div>

      {/* list */}
      <div className="meridian-scroll flex-1 overflow-y-auto">
        {notes.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            {search ? 'No notes match your search.' : 'No notes here yet — create one from the left pane.'}
          </div>
        ) : (
          notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              folder={note.folderId ? folderById.get(note.folderId) ?? null : null}
              active={note.id === activeId}
              tz={tz}
              onSelect={onSelect}
            />
          ))
        )}
      </div>
    </div>
  )
}

/* -------------------------------- note card -------------------------------- */

interface NoteCardProps {
  note: NoteDTO
  folder: FolderDTO | null
  active: boolean
  tz: string
  onSelect: (id: string) => void
}

function NoteCard({ note, folder, active, tz, onSelect }: NoteCardProps) {
  const snippet = (note.plain ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

  return (
    <button
      onClick={() => onSelect(note.id)}
      className={cn(
        'relative block w-full border-b border-border/70 px-3 py-2.5 text-left transition-colors',
        active ? 'bg-accent' : 'hover:bg-accent/50',
      )}
    >
      {active && <span className="absolute bottom-0 left-0 top-0 w-0.5 bg-emerald-500" aria-hidden />}

      <div className="flex items-center gap-1.5">
        <span className="truncate text-sm font-medium">{note.title || 'Untitled'}</span>
        {note.isFavorite && <Star className="ml-auto size-3 shrink-0 fill-emerald-500 text-emerald-500" aria-label="Favorite" />}
        {note.isTemplate && <span className="ml-auto shrink-0 rounded-sm border border-emerald-500/40 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Template</span>}
      </div>

      {snippet && <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{snippet}</p>}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="num text-[10px] text-muted-foreground">{formatDateInTz(note.updatedAt, tz)}</span>
        {folder && <Chip>{folder.name}</Chip>}
        {note.tradeId && (
          <Chip>
            <Link2 className="size-2.5" /> Trade
          </Chip>
        )}
        {note.dayDate && <Chip className="num">{note.dayDate}</Chip>}
      </div>
    </button>
  )
}

function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-sm bg-zinc-100 px-1.5 py-0.5 text-[10px] text-muted-foreground dark:bg-zinc-800',
        className,
      )}
    >
      {children}
    </span>
  )
}
