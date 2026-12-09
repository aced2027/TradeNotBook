'use client'

/**
 * Meridian Desk — Settings · Trading Accounts section.
 * Account CRUD with live per-account stats (trade count, current balance =
 * starting balance + P&L of its trades). Deleting an account cascades to its
 * trades server-side — the confirm dialog states this explicitly.
 *
 * Mentor Privacy Mode: when the display unit is "%" or "R", dollar balances
 * are masked and P&L is shown as an R-multiple sum (or average % return).
 */

import { useEffect, useMemo, useState } from 'react'
import { Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAllTrades, useJournal } from '@/lib/meridian/store'
import { pickPnl, round2 } from '@/lib/meridian/calc'
import {
  formatMoney,
  formatSigned,
  isPrivacyMode,
  pnlColorClass,
} from '@/lib/meridian/format'
import type { AccountDTO, DisplayUnit, MetricTrade, PnlMode } from '@/lib/meridian/types'
import { SettingsCard } from './settings-card'

/* ------------------------------- helpers ----------------------------------- */

/** Privacy-aware aggregate P&L for one account's trades. */
function accountPnlDisplay(
  trades: MetricTrade[],
  mode: PnlMode,
  unit: DisplayUnit,
): { text: string; sign: number } {
  if (isPrivacyMode(unit)) {
    if (unit === 'R') {
      let totalR = 0
      for (const t of trades) {
        if (t.rMultiple != null) totalR += t.rMultiple
      }
      return { text: formatSigned(round2(totalR), 2, 'R'), sign: totalR }
    }
    const rets: number[] = []
    for (const t of trades) {
      if (t.outcome !== 'open' && t.returnPct != null) rets.push(t.returnPct)
    }
    if (!rets.length) return { text: '—', sign: 0 }
    let sum = 0
    for (const r of rets) sum += r
    const avg = sum / rets.length
    return { text: formatSigned(round2(avg), 2, '% avg'), sign: avg }
  }
  let total = 0
  for (const t of trades) total += pickPnl(t, mode)
  return { text: formatMoney(round2(total), { sign: true }), sign: total }
}

/* ----------------------------- account dialog ------------------------------ */

function AccountDialog({
  open,
  account,
  onOpenChange,
}: {
  open: boolean
  /** null → create mode */
  account: AccountDTO | null
  onOpenChange: (v: boolean) => void
}) {
  const createAccount = useJournal((s) => s.createAccount)
  const updateAccount = useJournal((s) => s.updateAccount)
  const [name, setName] = useState('')
  const [broker, setBroker] = useState('')
  const [starting, setStarting] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setName(account?.name ?? '')
      setBroker(account?.broker ?? '')
      setStarting(account ? String(account.startingBalance) : '')
      setError(null)
    }
  }, [open, account])

  const handleSave = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Name is required.')
      return
    }
    const balance = Number.parseFloat(starting)
    if (!Number.isFinite(balance)) {
      setError('Starting balance must be a number.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      if (account) {
        await updateAccount(account.id, {
          name: trimmed,
          broker: broker.trim(),
          startingBalance: balance,
        })
        toast({ title: 'Account updated', description: trimmed })
      } else {
        await createAccount({ name: trimmed, broker: broker.trim(), startingBalance: balance })
        toast({ title: 'Account created', description: trimmed })
      }
      onOpenChange(false)
    } catch (e) {
      toast({
        title: 'Could not save account',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">
            {account ? 'Edit Account' : 'Add Account'}
          </DialogTitle>
          <DialogDescription>
            {account
              ? 'Update the account record. Existing trades stay linked.'
              : 'Add a trading account to log trades and imports against.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="account-name" className="text-xs">
              Name <span className="text-red-500">*</span>
            </Label>
            <Input
              id="account-name"
              value={name}
              onChange={(e) => {
                setError(null)
                setName(e.target.value)
              }}
              placeholder="e.g. Meridian Prime — Futures"
              className={error && !name.trim() ? 'border-red-500/70' : ''}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="account-broker" className="text-xs">
              Broker
            </Label>
            <Input
              id="account-broker"
              value={broker}
              onChange={(e) => setBroker(e.target.value)}
              placeholder="e.g. Tradovate"
              className="text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="account-balance" className="text-xs">
              Starting balance
            </Label>
            <Input
              id="account-balance"
              type="number"
              step={0.01}
              value={starting}
              onChange={(e) => setStarting(e.target.value)}
              placeholder="e.g. 50000"
              className={cn('num text-xs', error && !Number.isFinite(Number.parseFloat(starting)) ? 'border-red-500/70' : '')}
            />
          </div>
          {error && <p className="text-[11px] text-red-500">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving ? 'Saving…' : account ? 'Save Changes' : 'Add Account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------ accounts card ------------------------------ */

export function AccountsSection() {
  const accounts = useJournal((s) => s.accounts)
  const all = useAllTrades()
  const mode = useJournal((s) => s.pnlMode)
  const unit = useJournal((s) => s.unit)
  const deleteAccount = useJournal((s) => s.deleteAccount)

  const privacy = isPrivacyMode(unit)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AccountDTO | null>(null)
  const [deleting, setDeleting] = useState(false)

  const tradesByAccount = useMemo(() => {
    const map = new Map<string, MetricTrade[]>()
    for (const t of all) {
      const arr = map.get(t.accountId) ?? []
      arr.push(t)
      map.set(t.accountId, arr)
    }
    return map
  }, [all])

  const handleDelete = async (account: AccountDTO) => {
    setDeleting(true)
    try {
      await deleteAccount(account.id)
      toast({
        title: 'Account deleted',
        description: `“${account.name}” and its trades were removed.`,
      })
    } catch (e) {
      toast({
        title: 'Could not delete account',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <SettingsCard
      title="Trading Accounts"
      description="Each account keeps its own trade history. Current balance = starting balance + P&L of its trades."
      action={
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-[11px]"
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Account
        </Button>
      }
      bodyClassName="p-0"
    >
      <div className="meridian-scroll overflow-x-auto">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-[11px] uppercase tracking-wider text-muted-foreground">Account</TableHead>
              <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Starting</TableHead>
              <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Trades</TableHead>
              <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">Current</TableHead>
              <TableHead className="text-right text-[11px] uppercase tracking-wider text-muted-foreground">
                {privacy ? (unit === 'R' ? 'Total R' : 'Avg Return') : 'P&L'}
              </TableHead>
              <TableHead className="w-20 text-right text-[11px] uppercase tracking-wider text-muted-foreground">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                  No accounts yet — add one to start logging trades.
                </TableCell>
              </TableRow>
            )}
            {accounts.map((a) => {
              const trades = tradesByAccount.get(a.id) ?? []
              const pnl = accountPnlDisplay(trades, mode, unit)
              const currentBalance = a.startingBalance + (privacy ? 0 : pnl.sign)
              return (
                <TableRow key={a.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Landmark className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{a.name}</div>
                        <div className="truncate text-[10px] text-muted-foreground">
                          {a.broker || 'No broker'} · {a.currency}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {privacy ? '•••••' : formatMoney(a.startingBalance)}
                  </TableCell>
                  <TableCell className="num text-right">{trades.length}</TableCell>
                  <TableCell className="num text-right font-medium">
                    {privacy ? '•••••' : formatMoney(currentBalance)}
                  </TableCell>
                  <TableCell className={cn('num text-right font-semibold', pnlColorClass(pnl.sign))}>
                    {trades.length ? pnl.text : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-0.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-muted-foreground"
                        onClick={() => {
                          setEditing(a)
                          setDialogOpen(true)
                        }}
                        aria-label={`Edit ${a.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-red-500"
                            aria-label={`Delete ${a.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete “{a.name}”?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This permanently deletes the account
                              {trades.length > 0
                                ? ` and its ${trades.length} trade${trades.length === 1 ? '' : 's'} (executions, notes and attachments included)`
                                : ''}
                              . This action cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                              disabled={deleting}
                              onClick={(e) => {
                                e.preventDefault()
                                void handleDelete(a)
                              }}
                            >
                              {deleting ? 'Deleting…' : 'Delete Account'}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {privacy && (
        <p className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
          Balances are masked in privacy mode ({unit}) — switch the display unit to $ to manage
          dollar figures.
        </p>
      )}

      <AccountDialog open={dialogOpen} account={editing} onOpenChange={setDialogOpen} />
    </SettingsCard>
  )
}
