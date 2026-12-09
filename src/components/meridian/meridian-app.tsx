'use client'

/**
 * Meridian Desk — application shell.
 * Persistent sidebar + header controls + view router + footer status bar +
 * shared modal host. Handles bootstrap and the automatic day rollover.
 */

import { useCallback, useEffect } from 'react'
import { useJournal } from '@/lib/meridian/store'
import { todayKeyInTz, msUntilMidnight } from '@/lib/meridian/time'
import { Sidebar } from './sidebar'
import { Header } from './header'
import { DashboardView } from './views/dashboard-view'
import { DayView } from './views/day-view'
import { TradeView } from './views/trade-view'
import { NotebookView } from './views/notebook-view'
import { ReportsView } from './views/reports-view'
import { CalculatorView } from './views/calculator-view'
import { NewsView } from './views/news-view'
import { StrategiesView } from './views/strategies-view'
import { SettingsView } from './views/settings-view'
import { LogTradeModal } from './modals/log-trade-modal'
import { TradeReportModal } from './modals/trade-report-modal'
import { ImportWizard } from './modals/import-wizard'
import { TradeDetailDrawer } from './modals/trade-detail-drawer'
import { Skeleton } from '@/components/ui/skeleton'
import { Database, CalendarClock, Wallet, Moon } from 'lucide-react'
import { useTheme } from 'next-themes'

export function MeridianApp() {
  const loaded = useJournal((s) => s.loaded)
  const view = useJournal((s) => s.view)
  const tz = useJournal((s) => s.settings.timezone)
  const trades = useJournal((s) => s.trades)
  const accounts = useJournal((s) => s.accounts)
  const bootstrap = useJournal((s) => s.bootstrap)
  const setTodayKey = useJournal((s) => s.setTodayKey)
  const setView = useJournal((s) => s.setView)
  const { resolvedTheme } = useTheme()

  /* bootstrap */
  useEffect(() => {
    bootstrap().catch((e) => console.error('bootstrap failed', e))
  }, [bootstrap])

  /* ---------------- automatic midnight rollover (Day View) ---------------- */
  const checkRollover = useCallback(() => {
    const current = todayKeyInTz(tz)
    const stored = useJournal.getState().todayKey
    if (current !== stored) {
      setTodayKey(current)
    }
  }, [tz, setTodayKey])

  useEffect(() => {
    // periodic check every 30s
    const interval = setInterval(checkRollover, 30_000)
    // precise timer to next midnight in workspace tz
    let timer: ReturnType<typeof setTimeout>
    const scheduleMidnight = () => {
      timer = setTimeout(() => {
        checkRollover()
        scheduleMidnight()
      }, msUntilMidnight(tz))
    }
    scheduleMidnight()
    // window focus / visibility listeners
    const onFocus = () => checkRollover()
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkRollover()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tz, checkRollover])

  /* server cross-check every 3 minutes */
  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    const check = async () => {
      try {
        const res = await fetch(`/api/day-view?tz=${encodeURIComponent(tz)}`)
        if (!res.ok) return
        const data = (await res.json()) as { today: string }
        if (!cancelled && data.today !== useJournal.getState().todayKey) {
          setTodayKey(data.today)
        }
      } catch {
        /* offline tolerant */
      }
    }
    const id = setInterval(check, 180_000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [tz, loaded, setTodayKey])

  /* ⌘K / Ctrl+K quick log trade */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        useJournal.getState().openLogTrade()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!loaded) {
    return (
      <div className="min-h-screen flex bg-background">
        <div className="hidden md:flex w-60 shrink-0 flex-col gap-2 border-r border-border p-4 bg-sidebar">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-9 w-full mt-4" />
          {[...Array(7)].map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
        <div className="flex-1 flex flex-col">
          <div className="h-14 border-b border-border flex items-center gap-3 px-4">
            <Skeleton className="h-6 w-44" />
            <div className="ml-auto flex gap-2">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-32" />
            </div>
          </div>
          <div className="flex-1 p-6 grid gap-4 md:grid-cols-3">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-40 w-full" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex bg-background">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0">
        <Header />

        <main className="flex-1 flex flex-col min-h-0">
          {view === 'dashboard' && <DashboardView />}
          {view === 'day' && <DayView />}
          {view === 'trade' && <TradeView />}
          {view === 'notebook' && <NotebookView />}
          {view === 'reports' && <ReportsView />}
          {view === 'calculator' && <CalculatorView />}
          {view === 'news' && <NewsView />}
          {view === 'strategies' && <StrategiesView />}
          {view === 'settings' && <SettingsView />}
          {/* hidden internal views (system ops) fall back to the dashboard */}
          {view !== 'dashboard' &&
            view !== 'day' &&
            view !== 'trade' &&
            view !== 'notebook' &&
            view !== 'reports' &&
            view !== 'calculator' &&
            view !== 'news' &&
            view !== 'strategies' &&
            view !== 'settings' && <DashboardView />}
        </main>

        <footer className="mt-auto border-t border-border bg-card/60 backdrop-blur supports-[backdrop-filter]:bg-card/40">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-[11px] text-muted-foreground">
            <span className="font-display font-semibold tracking-tight text-foreground">
              TradeNot<span className="text-emerald-500">Book</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <Database className="h-3 w-3" /> SQLite · WAL · {trades.length} trades in book
            </span>
            <span className="hidden md:inline-flex items-center gap-1">
              <Wallet className="h-3 w-3" /> {accounts.length} accounts
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarClock className="h-3 w-3" /> {tz} · {useJournal.getState().todayKey}
            </span>
            <span className="hidden lg:inline-flex items-center gap-1">
              <Moon className="h-3 w-3" /> {resolvedTheme === 'dark' ? 'Dark' : 'Light'} theme
            </span>
            <button
              onClick={() => setView('settings')}
              className="ml-auto hover:text-foreground transition-colors"
            >
              Settings · v1.0
            </button>
          </div>
        </footer>
      </div>

      {/* shared overlays */}
      <LogTradeModal />
      <TradeReportModal />
      <ImportWizard />
      <TradeDetailDrawer />
    </div>
  )
}
