'use client'

/**
 * Meridian Desk — Notebook left pane.
 * Special views (All notes / Favorites / My Templates), system folders,
 * custom folders (deletable), and folder creation.
 */

import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  CalendarDays,
  FilePlus2,
  Folder,
  FolderOpen,
  Layers,
  LayoutTemplate,
  Lightbulb,
  LineChart,
  NotebookPen,
  Plus,
  Star,
  Trash2,
} from 'lucide-react'
import { useJournal } from '@/lib/meridian/store'
import type { FolderDTO, NoteDTO } from '@/lib/meridian/types'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { FOLDER_KEY_PREFIX, SELECTION_ALL, SELECTION_FAVORITES, SELECTION_TEMPLATES, folderKey } from './keys'

const FOLDER_ICONS: Record<string, LucideIcon> = {
  CalendarDays,
  LineChart,
  NotebookPen,
  FolderOpen,
  Lightbulb,
}

function iconForFolder(folder: FolderDTO): LucideIcon {
  return FOLDER_ICONS[folder.icon] ?? Folder
}

interface FolderSidebarProps {
  folders: FolderDTO[]
  notes: NoteDTO[]
  selection: string
  onSelect: (key: string) => void
  onCreateNote: () => void
}

export function FolderSidebar({ folders, notes, selection, onSelect, onCreateNote }: FolderSidebarProps) {
  const createFolder = useJournal((s) => s.createFolder)
  const deleteFolder = useJournal((s) => s.deleteFolder)

  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [folderToDelete, setFolderToDelete] = useState<FolderDTO | null>(null)

  const systemFolders = folders.filter((f) => f.isSystem).sort((a, b) => a.sortOrder - b.sortOrder)
  const customFolders = folders.filter((f) => !f.isSystem).sort((a, b) => a.sortOrder - b.sortOrder)

  const countInFolder = (folderId: string) => notes.filter((n) => n.folderId === folderId).length
  const favoriteCount = notes.filter((n) => n.isFavorite).length
  const templateCount = notes.filter((n) => n.isTemplate).length

  const handleCreateFolder = async () => {
    const name = newName.trim()
    if (!name) return
    setBusy(true)
    try {
      await createFolder(name)
      setNewName('')
      setCreating(false)
      toast({ title: 'Folder created', description: name })
    } catch (e) {
      toast({
        title: 'Could not create folder',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteFolder = async () => {
    const folder = folderToDelete
    setFolderToDelete(null)
    if (!folder) return
    try {
      await deleteFolder(folder.id)
      if (selection === folderKey(folder.id)) onSelect(SELECTION_ALL)
      toast({ title: 'Folder deleted', description: `${folder.name} — its notes were moved out of folders.` })
    } catch (e) {
      toast({
        title: 'Could not delete folder',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    }
  }

  return (
    <aside className="flex h-full min-h-0 flex-col bg-card/30">
      {/* header + primary action */}
      <div className="border-b border-border p-2">
        <div className="flex items-center justify-between px-1 pb-2">
          <span className="font-display text-sm font-semibold tracking-tight">Notebook</span>
          <span className="num text-[10px] text-muted-foreground">{notes.length} notes</span>
        </div>
        <Button size="sm" className="w-full" onClick={onCreateNote}>
          <FilePlus2 className="size-3.5" />
          New note
        </Button>
      </div>

      {/* navigation */}
      <div className="meridian-scroll flex-1 space-y-0.5 overflow-y-auto p-2">
        <p className="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Views</p>
        <SidebarRow
          icon={Layers}
          label="All notes"
          count={notes.length}
          active={selection === SELECTION_ALL}
          onClick={() => onSelect(SELECTION_ALL)}
        />
        <SidebarRow
          icon={Star}
          label="Favorites"
          count={favoriteCount}
          active={selection === SELECTION_FAVORITES}
          onClick={() => onSelect(SELECTION_FAVORITES)}
        />
        <SidebarRow
          icon={LayoutTemplate}
          label="My Templates"
          count={templateCount}
          active={selection === SELECTION_TEMPLATES}
          onClick={() => onSelect(SELECTION_TEMPLATES)}
        />

        <Separator className="my-2" />

        <p className="px-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Folders</p>
        {systemFolders.map((folder) => (
          <SidebarRow
            key={folder.id}
            icon={iconForFolder(folder)}
            label={folder.name}
            count={countInFolder(folder.id)}
            active={selection === folderKey(folder.id)}
            onClick={() => onSelect(folderKey(folder.id))}
          />
        ))}

        {customFolders.length > 0 && <Separator className="my-2" />}
        {customFolders.map((folder) => (
          <SidebarRow
            key={folder.id}
            icon={iconForFolder(folder)}
            label={folder.name}
            count={countInFolder(folder.id)}
            active={selection === folderKey(folder.id)}
            onClick={() => onSelect(folderKey(folder.id))}
            onDelete={() => setFolderToDelete(folder)}
          />
        ))}
        {customFolders.length === 0 && (
          <p className="px-2 py-1 text-[11px] italic text-muted-foreground/70">No custom folders yet</p>
        )}
      </div>

      {/* new folder */}
      <div className="border-t border-border p-2">
        {creating ? (
          <div className="flex items-center gap-1">
            <Input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Folder name"
              className="h-7 text-xs"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateFolder()
                if (e.key === 'Escape') {
                  setCreating(false)
                  setNewName('')
                }
              }}
            />
            <Button
              size="icon"
              variant="ghost"
              className="size-7 shrink-0 text-emerald-600 dark:text-emerald-400"
              disabled={busy || !newName.trim()}
              onClick={() => void handleCreateFolder()}
              aria-label="Create folder"
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-xs text-muted-foreground"
            onClick={() => setCreating(true)}
          >
            <Plus className="size-3.5" />
            New folder
          </Button>
        )}
      </div>

      {/* delete-folder confirm */}
      <AlertDialog open={folderToDelete != null} onOpenChange={(open) => !open && setFolderToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete folder “{folderToDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Notes inside will be kept and moved out of all folders. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-600/90 focus-visible:ring-red-500/40"
              onClick={() => void handleDeleteFolder()}
            >
              Delete folder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  )
}

/* ------------------------------- sidebar row ------------------------------- */

interface SidebarRowProps {
  icon: LucideIcon
  label: string
  count: number
  active: boolean
  onClick: () => void
  onDelete?: () => void
}

function SidebarRow({ icon: Icon, label, count, active, onClick, onDelete }: SidebarRowProps) {
  return (
    <div className="group/row flex items-center">
      <button
        onClick={onClick}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
          active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
        )}
      >
        <Icon className={cn('size-4 shrink-0', active && 'text-emerald-500')} />
        <span className="truncate">{label}</span>
        <span className="num ml-auto pl-1 text-[10px] tabular-nums text-muted-foreground">{count}</span>
      </button>
      {onDelete && (
        <button
          onClick={onDelete}
          aria-label={`Delete folder ${label}`}
          title="Delete folder"
          className="ml-0.5 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-red-500 focus-visible:opacity-100 group-hover/row:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </div>
  )
}

export { FOLDER_KEY_PREFIX }
