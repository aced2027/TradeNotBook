'use client'

/**
 * TradeNotBook — persistent collapsible sidebar.
 */

import {
  LayoutDashboard,
  CalendarDays,
  ListOrdered,
  NotebookPen,
  BarChart3,
  Newspaper,
  Calculator,
  Target,
  Settings2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ArrowDownToLine,
} from 'lucide-react'
import { useJournal } from '@/lib/meridian/store'
import { type ViewName } from '@/lib/meridian/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTheme } from 'next-themes'
import { Moon, Sun } from 'lucide-react'

const NAV: { id: ViewName; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'day', label: 'Day View', icon: CalendarDays },
  { id: 'trade', label: 'Trade View', icon: ListOrdered },
  { id: 'notebook', label: 'Notebook', icon: NotebookPen },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'calculator', label: 'Lot Size', icon: Calculator },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'strategies', label: 'Strategies', icon: Target },
  { id: 'settings', label: 'Settings', icon: Settings2 },
]

export function Sidebar() {
  const view = useJournal((s) => s.view)
  const setView = useJournal((s) => s.setView)
  const collapsed = useJournal((s) => s.sidebarCollapsed)
  const toggleSidebar = useJournal((s) => s.toggleSidebar)
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const openImport = useJournal((s) => s.openImport)
  const accounts = useJournal((s) => s.accounts)
  const { theme, setTheme } = useTheme()

  return (
    <aside
      className={cn(
        'hidden md:flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 sticky top-0 h-screen overflow-hidden',
        collapsed ? 'w-14' : 'w-60',
      )}
    >
      {/* brand */}
      <div className="flex items-center gap-2 px-3 h-14 border-b border-sidebar-border">
        <div className="h-7 w-7 shrink-0 rounded-md bg-foreground flex items-center justify-center">
          {/* TradeNotBook arrow mark — alpha mask so it adapts to the theme */}
          <div
            aria-hidden
            className="h-[18px] w-[18px] bg-background"
            style={{
              WebkitMaskImage: 'url(/logo-mark.png)',
              maskImage: 'url(/logo-mark.png)',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
              WebkitMaskSize: 'contain',
              maskSize: 'contain',
              WebkitMaskPosition: 'center',
              maskPosition: 'center',
            }}
          />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <div className="font-display font-extrabold text-sm leading-none tracking-tight">
              TradeNot<span className="text-emerald-500">Book</span>
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Trading Journal & Analytics</div>
          </div>
        )}
      </div>

      {/* primary CTA */}
      <div className="p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className={cn('w-full justify-start gap-2 font-semibold', collapsed && 'px-0 justify-center')}>
              <Plus className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Add / Import Trades</span>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>New entry</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => openLogTrade()}>
              <Plus className="h-4 w-4" /> Log Trade
              <span className="ml-auto text-[10px] text-muted-foreground num">⌘K</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openImport()}>
              <ArrowDownToLine className="h-4 w-4" /> Import from Broker / CSV
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setView('trade')}>
              <ListOrdered className="h-4 w-4" /> Open Trade Ledger
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* navigation */}
      <nav className="flex-1 px-2 space-y-0.5 overflow-y-auto meridian-scroll" aria-label="Primary">
        {NAV.map((item) => {
          const Icon = item.icon
          const active = view === item.id
          return (
            <button
              key={item.id}
              onClick={() => setView(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'w-full flex items-center gap-2.5 rounded-md px-2.5 h-9 text-sm transition-colors',
                active
                  ? 'bg-foreground text-background font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-sidebar-accent',
                collapsed && 'justify-center px-0',
              )}
              title={collapsed ? item.label : undefined}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </button>
          )
        })}
      </nav>

      {/* footer */}
      <div className="p-2 border-t border-sidebar-border space-y-1">
        {!collapsed && (
          <div className="px-2 py-1 text-[10px] text-muted-foreground">
            {accounts.length} account{accounts.length === 1 ? '' : 's'} · journal synced
          </div>
        )}
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-md px-2.5 h-8 text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors',
            collapsed && 'justify-center px-0',
          )}
          title="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {!collapsed && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
        </button>
        <button
          onClick={toggleSidebar}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-md px-2.5 h-8 text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors',
            collapsed && 'justify-center px-0',
          )}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  )
}
