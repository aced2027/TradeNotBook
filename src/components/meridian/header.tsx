'use client'

/**
 * Meridian Desk — top header: active view title, theme toggle, Log Trade,
 * multi-account selector, date-range presets, expandable filter drawer,
 * Net/Gross P&L mode and Display Units switcher.
 */

import { useMemo, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  Moon,
  Sun,
  Plus,
  ChevronsUpDown,
  CalendarRange,
  SlidersHorizontal,
  Check,
  Wallet,
  X,
  EyeOff,
  Newspaper,
} from 'lucide-react'
import { useJournal, useFilterOptions, useAllTrades } from '@/lib/meridian/store'
import type { DatePreset, DisplayUnit, DurationBucket, Side } from '@/lib/meridian/types'
import { TRADE_STYLE_OPTIONS } from '@/lib/meridian/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DAY_NAMES_SHORT, dayKeyLabel } from '@/lib/meridian/time'
import { UNITS, isPrivacyMode } from '@/lib/meridian/format'

const VIEW_TITLES: Record<string, { title: string; sub: string }> = {
  dashboard: { title: 'Dashboard', sub: 'Performance overview & discipline tracking' },
  day: { title: 'Day View', sub: 'Rolling 7-day session journal' },
  trade: { title: 'Trade View', sub: 'Full execution ledger' },
  notebook: { title: 'Notebook', sub: 'Trading journal & research notes' },
  reports: { title: 'Reports', sub: 'Performance analytics hub' },
  calculator: { title: 'Lot Size', sub: 'Position size, P&L, swap & margin calculator' },
  news: { title: 'News', sub: 'Live markets feed — top headlines ranked by importance' },
  strategies: { title: 'Strategies', sub: 'Playbook tracker & rule adherence' },
  settings: { title: 'Settings', sub: 'Accounts, behavior thresholds & data export' },
}

const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: 'all', label: 'All Dates' },
  { id: 'latest-day', label: 'Latest Day' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'mtd', label: 'Month to Date' },
  { id: 'ytd', label: 'Year to Date' },
  { id: 'custom', label: 'Custom Range' },
]

const OUTCOMES: { id: 'win' | 'loss' | 'be' | 'open'; label: string }[] = [
  { id: 'win', label: 'Winners' },
  { id: 'loss', label: 'Losers' },
  { id: 'be', label: 'Breakeven' },
  { id: 'open', label: 'Open' },
]

const DURATION_BUCKETS: { id: DurationBucket; label: string }[] = [
  { id: '0-15m', label: '0–15 min' },
  { id: '15-60m', label: '15–60 min' },
  { id: '1-4h', label: '1–4 hours' },
  { id: '4h+', label: '4+ hours' },
]

export function Header() {
  const view = useJournal((s) => s.view)
  const setView = useJournal((s) => s.setView)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const { theme, setTheme } = useTheme()

  const accounts = useJournal((s) => s.accounts)
  const accountIds = useJournal((s) => s.accountIds)
  const setAccountIds = useJournal((s) => s.setAccountIds)

  const datePreset = useJournal((s) => s.datePreset)
  const customFrom = useJournal((s) => s.customFrom)
  const customTo = useJournal((s) => s.customTo)
  const todayKey = useJournal((s) => s.todayKey)
  const setDatePreset = useJournal((s) => s.setDatePreset)

  const filters = useJournal((s) => s.filters)
  const setFilters = useJournal((s) => s.setFilters)
  const resetFilters = useJournal((s) => s.resetFilters)

  const pnlMode = useJournal((s) => s.pnlMode)
  const setPnlMode = useJournal((s) => s.setPnlMode)
  const unit = useJournal((s) => s.unit)
  const setUnit = useJournal((s) => s.setUnit)

  const [filterOpen, setFilterOpen] = useState(false)

  const options = useFilterOptions()
  const allTrades = useAllTrades()
  const tz = useJournal((s) => s.settings.timezone)

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filters.symbols.length) n++
    if (filters.sides.length) n++
    if (filters.outcomes.length) n++
    if (filters.sessions.length) n++
    if ((filters.styles ?? []).length) n++
    if (filters.strategies.length) n++
    if (filters.mistakes.length) n++
    if (filters.daysOfWeek.length) n++
    if (filters.durationBuckets.length) n++
    if (filters.minRating > 0) n++
    if (filters.search) n++
    return n
  }, [filters])

  const meta = VIEW_TITLES[view] ?? VIEW_TITLES.dashboard

  const accountLabel =
    accountIds.length === 0
      ? 'All accounts'
      : accountIds.length === 1
        ? (accounts.find((a) => a.id === accountIds[0])?.name ?? '1 account')
        : `${accountIds.length} accounts`

  const dateLabel = useMemo(() => {
    const preset = DATE_PRESETS.find((p) => p.id === datePreset)
    if (datePreset === 'custom' && customFrom && customTo) {
      return `${customFrom} → ${customTo}`
    }
    return preset?.label ?? 'All Dates'
  }, [datePreset, customFrom, customTo])

  const toggleIn = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const minDate = allTrades.length ? allTrades[allTrades.length - 1].dayKey : todayKey

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 h-14">
        <div className="min-w-0 mr-auto">
          <h1 className="font-display font-bold text-base sm:text-lg leading-tight truncate">{meta.title}</h1>
          <p className="text-[11px] text-muted-foreground truncate hidden sm:block">{meta.sub}</p>
        </div>

        {/* markets feed (mobile — desktop uses the sidebar News menu) */}
        <Button
          variant="outline"
          size="icon"
          className={cn('h-8 w-8 md:hidden', view === 'news' && 'bg-accent')}
          onClick={() => setView('news')}
          title="News"
          aria-label="Open the news feed"
          aria-current={view === 'news' ? 'page' : undefined}
        >
          <Newspaper className="h-4 w-4" />
        </Button>

        {/* theme toggle */}
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title="Toggle light / dark theme"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {/* + Log Trade */}
        <Button size="sm" className="h-8 gap-1.5 font-semibold" onClick={() => openLogTrade()}>
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">Log Trade</span>
        </Button>

        {/* account selector */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 max-w-[190px]">
              <Wallet className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-xs">{accountLabel}</span>
              <ChevronsUpDown className="h-3 w-3 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-xs">Trading Accounts</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => setAccountIds([])}
              className="gap-2"
            >
              <span className={cn('h-2 w-2 rounded-full', accountIds.length === 0 ? 'bg-emerald-500' : 'bg-transparent border border-border')} />
              All accounts
              {accountIds.length === 0 && <Check className="ml-auto h-3.5 w-3.5" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {accounts.map((a) => {
              const checked = accountIds.includes(a.id)
              return (
                <DropdownMenuItem
                  key={a.id}
                  onClick={() => setAccountIds(toggleIn(accountIds, a.id))}
                  className="gap-2"
                >
                  <Checkbox checked={checked} className="pointer-events-none h-3.5 w-3.5" />
                  <span className="truncate text-xs">{a.name}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">{a.broker}</span>
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setView('settings')} className="text-xs">
              <Settings2Icon /> Manage Accounts
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* date range */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5">
              <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="hidden sm:inline text-xs">{dateLabel}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs">Date Range</DropdownMenuLabel>
            {DATE_PRESETS.map((p) => (
              <DropdownMenuItem
                key={p.id}
                onClick={() => setDatePreset(p.id, customFrom, customTo)}
                className="gap-2 text-xs"
              >
                {datePreset === p.id && <Check className="h-3.5 w-3.5 text-emerald-500" />}
                {p.label}
                {p.id === 'latest-day' && (
                  <span className="ml-auto text-[10px] text-muted-foreground num">{todayKey}</span>
                )}
              </DropdownMenuItem>
            ))}
            {datePreset === 'custom' && (
              <div className="p-2 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[10px]">From</Label>
                    <Input
                      type="date"
                      value={customFrom ?? ''}
                      min={minDate}
                      max={customTo ?? todayKey}
                      onChange={(e) => setDatePreset('custom', e.target.value || null, customTo)}
                      className="h-7 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[10px]">To</Label>
                    <Input
                      type="date"
                      value={customTo ?? ''}
                      min={customFrom ?? minDate}
                      max={todayKey}
                      onChange={(e) => setDatePreset('custom', customFrom, e.target.value || null)}
                      className="h-7 text-xs"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Today is {dayKeyLabel(todayKey, tz)} ({tz})
                </p>
              </div>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* filter drawer toggle */}
        <Button
          variant={filterOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
          size="sm"
          className="h-8 gap-1.5"
          onClick={() => setFilterOpen((v) => !v)}
          aria-expanded={filterOpen}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span className="hidden sm:inline text-xs">Filters</span>
          {activeFilterCount > 0 && (
            <Badge className="ml-0.5 h-4 px-1 text-[10px] font-bold bg-emerald-500 text-white">{activeFilterCount}</Badge>
          )}
        </Button>

        {/* net / gross toggle */}
        <div className="flex items-center rounded-md border border-border overflow-hidden h-8" role="group" aria-label="P&L mode">
          {(['net', 'gross'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setPnlMode(m)}
              className={cn(
                'px-2.5 h-full text-[11px] font-semibold transition-colors',
                pnlMode === m ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m === 'net' ? 'Net P&L' : 'Gross P&L'}
            </button>
          ))}
        </div>

        {/* display units */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5">
              <span className="num text-xs font-semibold">{unit === '$' ? '$' : unit}</span>
              <ChevronsUpDown className="h-3 w-3 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="text-xs">Display Units</DropdownMenuLabel>
            {UNITS.map((u) => (
              <DropdownMenuItem key={u} onClick={() => setUnit(u as DisplayUnit)} className="gap-2 text-xs">
                <span className="num w-10 font-semibold">{u}</span>
                <span className="text-muted-foreground">
                  {u === '$' ? 'Dollars' : u === '%' ? 'Percent (privacy)' : u === 'R' ? 'R-multiples (privacy)' : u === 'Ticks' ? 'Ticks' : u === 'Pips' ? 'Pips (FX)' : 'Points'}
                </span>
                {unit === u && <Check className="ml-auto h-3.5 w-3.5 text-emerald-500" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-[10px] text-muted-foreground flex items-start gap-1.5">
              <EyeOff className="h-3 w-3 mt-0.5 shrink-0" />
              <span>% and R enable Mentor Privacy Mode — dollar figures are masked across all views.</span>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* expandable filter drawer */}
      {filterOpen && (
        <div className="border-t border-border bg-card/70 backdrop-blur px-3 sm:px-4 py-3">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Trade Filters</div>
            <div className="flex items-center gap-2">
              {activeFilterCount > 0 && (
                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => resetFilters()}>
                  <X className="h-3 w-3" /> Clear all
                </Button>
              )}
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setFilterOpen(false)} aria-label="Close filters">
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            <FilterSelect
              label="Symbol"
              options={options.symbols}
              selected={filters.symbols}
              onToggle={(v) => setFilters({ symbols: toggleIn(filters.symbols, v as string) })}
            />
            <FilterSelect
              label="Side"
              options={['LONG', 'SHORT']}
              selected={filters.sides}
              onToggle={(v) => setFilters({ sides: toggleIn(filters.sides, v as Side) })}
            />
            <FilterSelect
              label="Outcome"
              options={OUTCOMES.map((o) => o.label)}
              values={OUTCOMES.map((o) => o.id)}
              selected={filters.outcomes}
              onToggle={(v) => setFilters({ outcomes: toggleIn(filters.outcomes, v as never) })}
            />
            <FilterSelect
              label="Style"
              options={[...TRADE_STYLE_OPTIONS]}
              selected={filters.styles ?? []}
              onToggle={(v) => setFilters({ styles: toggleIn(filters.styles ?? [], v as string) })}
            />
            <FilterSelect
              label="Session"
              options={options.sessions}
              selected={filters.sessions}
              onToggle={(v) => setFilters({ sessions: toggleIn(filters.sessions, v as string) })}
            />
            <FilterSelect
              label="Strategy"
              options={options.strategies.map((p) => p.name)}
              values={options.strategies.map((p) => p.id)}
              selected={filters.strategies}
              onToggle={(v) => setFilters({ strategies: toggleIn(filters.strategies, v as string) })}
            />
            <FilterSelect
              label="Mistake"
              options={options.mistakes}
              selected={filters.mistakes}
              onToggle={(v) => setFilters({ mistakes: toggleIn(filters.mistakes, v as string) })}
            />
            <FilterSelect
              label="Day of Week"
              options={DAY_NAMES_SHORT}
              values={[0, 1, 2, 3, 4, 5, 6]}
              selected={filters.daysOfWeek}
              onToggle={(v) => setFilters({ daysOfWeek: toggleIn(filters.daysOfWeek, v as number) })}
            />
            <FilterSelect
              label="Duration"
              options={DURATION_BUCKETS.map((b) => b.label)}
              values={DURATION_BUCKETS.map((b) => b.id)}
              selected={filters.durationBuckets}
              onToggle={(v) => setFilters({ durationBuckets: toggleIn(filters.durationBuckets, v as DurationBucket) })}
            />
            <div className="space-y-1.5">
              <Label className="text-[11px] font-medium text-muted-foreground">Search</Label>
              <Input
                value={filters.search}
                onChange={(e) => setFilters({ search: e.target.value })}
                placeholder="Symbol, setup, tag…"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[11px] font-medium text-muted-foreground">
                Min Rating {filters.minRating > 0 ? `≥ ${filters.minRating}` : '(any)'}
              </Label>
              <Slider
                value={[filters.minRating]}
                min={0}
                max={5}
                step={1}
                onValueChange={([v]) => setFilters({ minRating: v })}
                className="py-2"
              />
            </div>
          </div>
          {isPrivacyMode(unit) && (
            <div className="mt-2 text-[10px] text-muted-foreground flex items-center gap-1.5">
              <EyeOff className="h-3 w-3" /> Mentor Privacy Mode is active — dollar figures masked.
            </div>
          )}
        </div>
      )}
    </header>
  )
}

function Settings2Icon() {
  return <span className="text-xs">⚙</span>
}

function FilterSelect({
  label,
  options,
  values,
  selected,
  onToggle,
}: {
  label: string
  options: string[]
  values?: (string | number)[]
  selected: (string | number)[]
  onToggle: (v: string | number) => void
}) {
  const [open, setOpen] = useState(false)
  const opts = options.map((o, i) => ({ label: o, value: values ? values[i] : o }))
  const selectedLabels = opts.filter((o) => selected.includes(o.value)).map((o) => o.label)
  return (
    <div className="space-y-1.5 relative">
      <Label className="text-[11px] font-medium text-muted-foreground">{label}</Label>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'w-full h-8 rounded-md border border-input bg-background px-2 text-left text-xs flex items-center justify-between gap-1 hover:bg-accent transition-colors',
          selected.length > 0 && 'border-emerald-500/50',
        )}
      >
        <span className="truncate">{selectedLabels.length ? selectedLabels.join(', ') : 'Any'}</span>
        <ChevronsUpDown className="h-3 w-3 opacity-50 shrink-0" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 mt-1 w-52 max-h-64 overflow-y-auto meridian-scroll rounded-md border border-border bg-popover p-1 shadow-md">
            {opts.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No options yet</div>}
            {opts.map((o) => (
              <button
                key={String(o.value)}
                onClick={() => onToggle(o.value)}
                className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-accent text-left"
              >
                <Checkbox checked={selected.includes(o.value)} className="pointer-events-none h-3.5 w-3.5" />
                <span className="truncate">{o.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
