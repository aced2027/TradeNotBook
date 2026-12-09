'use client'

/**
 * Meridian Desk — Notebook bulk delete controls.
 * "Delete all" clears every note in the current sidebar section (view or
 * folder, e.g. Research and Ideas). "Custom range" deletes notes whose
 * last-updated date falls inside a picked from–to window, across all
 * folders. Both actions are gated behind explicit confirmation dialogs.
 */

import { useMemo, useState } from 'react'
import { CalendarRange, Loader2, Trash2 } from 'lucide-react'
import { useJournal } from '@/lib/meridian/store'
import { dayKeyInTz } from '@/lib/meridian/time'
import type { NoteDTO } from '@/lib/meridian/types'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface BulkDeleteControlsProps {
  /** notes in the current sidebar scope (ignores the search box) */
  scopeNotes: NoteDTO[]
  /** display name of the scope, e.g. "Research and Ideas" / "All notes" */
  scopeLabel: string
  /** every note in the notebook — used by the custom-range matcher */
  allNotes: NoteDTO[]
}

export function BulkDeleteControls({ scopeNotes, scopeLabel, allNotes }: BulkDeleteControlsProps) {
  const deleteNotes = useJournal((s) => s.deleteNotes)
  const tz = useJournal((s) => s.settings.timezone)

  const [confirmAllOpen, setConfirmAllOpen] = useState(false)
  const [rangeOpen, setRangeOpen] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)

  /* notes whose last-updated day (workspace tz) falls inside [from, to] */
  const rangeIds = useMemo(() => {
    if (!from || !to || from > to) return []
    return allNotes
      .filter((n) => {
        const key = dayKeyInTz(n.updatedAt, tz)
        return key >= from && key <= to
      })
      .map((n) => n.id)
  }, [allNotes, from, to, tz])

  const rangeValid = !!from && !!to && from <= to

  const runDelete = async (ids: string[], description: string) => {
    if (!ids.length) return
    setBusy(true)
    try {
      const deleted = await deleteNotes(ids)
      toast({
        title: `Deleted ${deleted} note${deleted === 1 ? '' : 's'}`,
        description,
      })
    } catch (e) {
      toast({
        title: 'Could not delete notes',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteAll = async () => {
    setConfirmAllOpen(false)
    await runDelete(
      scopeNotes.map((n) => n.id),
      `All notes in ${scopeLabel}.`,
    )
  }

  const handleDeleteRange = async () => {
    setRangeOpen(false)
    await runDelete(rangeIds, `Notes updated ${from} → ${to}.`)
  }

  return (
    <>
      {/* toolbar buttons */}
      <div className="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-1.5 text-[10px] text-muted-foreground hover:text-red-500 dark:text-zinc-400"
          disabled={scopeNotes.length === 0 || busy}
          onClick={() => setConfirmAllOpen(true)}
          aria-label={`Delete all notes in ${scopeLabel}`}
          title={`Delete all notes in ${scopeLabel}`}
        >
          <Trash2 className="size-3" />
          <span className="hidden sm:inline">Delete all</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-1.5 text-[10px] text-muted-foreground hover:text-red-500 dark:text-zinc-400"
          disabled={allNotes.length === 0 || busy}
          onClick={() => setRangeOpen(true)}
          aria-label="Delete notes by custom date range"
          title="Delete notes by custom date range"
        >
          <CalendarRange className="size-3" />
          <span className="hidden sm:inline">Range</span>
        </Button>
      </div>

      {/* delete-all confirm */}
      <AlertDialog open={confirmAllOpen} onOpenChange={setConfirmAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete all {scopeNotes.length} note{scopeNotes.length === 1 ? '' : 's'} in “{scopeLabel}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes every note in this section, including templates and favorites
              it contains. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-600/90 focus-visible:ring-red-500/40"
              onClick={() => void handleDeleteAll()}
            >
              Delete {scopeNotes.length} note{scopeNotes.length === 1 ? '' : 's'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* custom-range delete */}
      <Dialog open={rangeOpen} onOpenChange={setRangeOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete notes by date range</DialogTitle>
            <DialogDescription>
              Permanently removes notes last updated inside the window — across every folder and
              view. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="range-from" className="text-xs">
                From
              </Label>
              <Input
                id="range-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="range-to" className="text-xs">
                To
              </Label>
              <Input
                id="range-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <p className="num text-xs text-muted-foreground" role="status">
            {!rangeValid
              ? 'Pick a valid from–to window.'
              : rangeIds.length === 0
                ? 'No notes match this range.'
                : `${rangeIds.length} note${rangeIds.length === 1 ? '' : 's'} will be deleted.`}
          </p>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRangeOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-red-600 text-white hover:bg-red-600/90 focus-visible:ring-red-500/40"
              disabled={!rangeValid || rangeIds.length === 0 || busy}
              onClick={() => void handleDeleteRange()}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              Delete {rangeValid && rangeIds.length > 0 ? rangeIds.length : ''} note
              {rangeIds.length === 1 ? '' : 's'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
