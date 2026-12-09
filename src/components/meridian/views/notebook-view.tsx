'use client'

/**
 * Meridian Desk — Notebook view.
 * Full-height three-pane trading journal:
 *   folder sidebar | note list | rich-text editor (resizable panes).
 */

import { useCallback, useMemo, useState } from 'react'
import { FilePlus2, NotebookPen } from 'lucide-react'
import { useJournal } from '@/lib/meridian/store'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { FolderSidebar } from './notebook/folder-sidebar'
import { NoteList } from './notebook/note-list'
import { NoteEditor } from './notebook/note-editor'
import { FOLDER_KEY_PREFIX, SELECTION_FAVORITES, SELECTION_TEMPLATES } from './notebook/keys'

export function NotebookView() {
  const notes = useJournal((s) => s.notes)
  const folders = useJournal((s) => s.folders)
  const saveNote = useJournal((s) => s.saveNote)

  /** sidebar selection: 'all' | 'fav' | 'tpl' | `folder:<id>` */
  const [selection, setSelection] = useState<string>('all')
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId],
  )

  const visibleNotes = useMemo(() => {
    const query = search.trim().toLowerCase()
    const folderId = selection.startsWith(FOLDER_KEY_PREFIX) ? selection.slice(FOLDER_KEY_PREFIX.length) : null
    const list = notes.filter((n) => {
      if (selection === SELECTION_FAVORITES && !n.isFavorite) return false
      if (selection === SELECTION_TEMPLATES && !n.isTemplate) return false
      if (folderId && n.folderId !== folderId) return false
      if (query) {
        const haystack = `${n.title} ${n.plain}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
    return [...list].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
  }, [notes, selection, search])

  /** current sidebar scope (view / folder) — search ignored; bulk-delete target */
  const { scopeNotes, scopeLabel } = useMemo(() => {
    const folderId = selection.startsWith(FOLDER_KEY_PREFIX) ? selection.slice(FOLDER_KEY_PREFIX.length) : null
    let list = notes
    let label = 'All notes'
    if (selection === SELECTION_FAVORITES) {
      list = notes.filter((n) => n.isFavorite)
      label = 'Favorites'
    } else if (selection === SELECTION_TEMPLATES) {
      list = notes.filter((n) => n.isTemplate)
      label = 'My Templates'
    } else if (folderId) {
      list = notes.filter((n) => n.folderId === folderId)
      label = folders.find((f) => f.id === folderId)?.name ?? 'Folder'
    }
    return { scopeNotes: list, scopeLabel: label }
  }, [notes, folders, selection])

  const handleCreateNote = useCallback(async () => {
    const folderId = selection.startsWith(FOLDER_KEY_PREFIX) ? selection.slice(FOLDER_KEY_PREFIX.length) : null
    try {
      const note = await saveNote({ title: 'Untitled note', contentHtml: '', plain: '', kind: 'note', folderId })
      setSelectedNoteId(note.id)
      // make sure the fresh note is visible in the list pane
      if (selection === SELECTION_FAVORITES || selection === SELECTION_TEMPLATES) setSelection('all')
    } catch (e) {
      toast({
        title: 'Could not create note',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    }
  }, [saveNote, selection])

  return (
    <div className="flex-1 min-h-0">
      <ResizablePanelGroup direction="horizontal" className="h-full">
        {/* folder sidebar */}
        <ResizablePanel defaultSize={16} minSize={11} className="min-w-[190px] max-w-[320px]">
          <FolderSidebar
            folders={folders}
            notes={notes}
            selection={selection}
            onSelect={setSelection}
            onCreateNote={() => void handleCreateNote()}
          />
        </ResizablePanel>
        <ResizableHandle />

        {/* note list */}
        <ResizablePanel defaultSize={24} minSize={15} className="min-w-[240px]">
          <NoteList
            notes={visibleNotes}
            folders={folders}
            activeId={selectedNoteId}
            search={search}
            onSearch={setSearch}
            onSelect={setSelectedNoteId}
            scopeNotes={scopeNotes}
            scopeLabel={scopeLabel}
            allNotes={notes}
          />
        </ResizablePanel>
        <ResizableHandle />

        {/* editor */}
        <ResizablePanel defaultSize={60} minSize={30}>
          {selectedNote ? (
            <NoteEditor
              key={selectedNote.id}
              note={selectedNote}
              folders={folders}
              onDeleted={() => setSelectedNoteId(null)}
            />
          ) : (
            <EditorEmptyState onCreate={() => void handleCreateNote()} />
          )}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

/* -------------------------------- empty state ------------------------------- */

function EditorEmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="rounded-full border border-dashed border-border p-4">
        <NotebookPen className="size-6 text-muted-foreground" />
      </div>
      <div>
        <p className="font-display text-sm font-semibold">Select or create a note</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
          Pick a note from the list, insert a template, or start a fresh journal entry.
        </p>
      </div>
      <Button size="sm" onClick={onCreate}>
        <FilePlus2 className="size-3.5" />
        New note
      </Button>
    </div>
  )
}
