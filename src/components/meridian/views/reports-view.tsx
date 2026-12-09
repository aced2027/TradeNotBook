'use client'

/**
 * Meridian Desk — Reports view (professional analytics hub).
 * Top-level tabs: Performance · Overview · Compare · Calendar · Recaps &
 * Insights, plus a "Reports" dropdown routing to focused sub-reports
 * (Day & Time, Symbols, Risk, Strategies, Tags, Options DTE, Wins vs Losses).
 * All analytics are computed from the globally filtered trade book and honour
 * Mentor Privacy Mode and the workspace net/gross P&L mode.
 */

import { useState } from 'react'
import { ArrowLeft, ChartLine, ChevronsUpDown, FileUp, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useFilteredTrades, useJournal } from '@/lib/meridian/store'
import { PerformanceTab } from './reports/performance-tab'
import { OverviewTab } from './reports/overview-tab'
import { CompareTab } from './reports/compare-tab'
import { CalendarTab } from './reports/calendar-tab'
import { InsightsTab } from './reports/insights-tab'
import {
  DayTimeReport,
  OptionsDteReport,
  RiskReport,
  StrategiesReport,
  SymbolsReport,
  TagsReport,
  WinsLossesReport,
} from './reports/subreports'

type SubReportKey = 'day-time' | 'symbols' | 'risk' | 'strategies' | 'tags' | 'options-dte' | 'wins-losses'

const SUB_REPORTS: { key: SubReportKey; label: string }[] = [
  { key: 'day-time', label: 'Day & Time' },
  { key: 'symbols', label: 'Symbols' },
  { key: 'risk', label: 'Risk' },
  { key: 'strategies', label: 'Strategies' },
  { key: 'tags', label: 'Tags' },
  { key: 'options-dte', label: 'Options: Days till expiration' },
  { key: 'wins-losses', label: 'Wins vs Losses' },
]

function renderSubReport(key: SubReportKey) {
  switch (key) {
    case 'day-time':
      return <DayTimeReport />
    case 'symbols':
      return <SymbolsReport />
    case 'risk':
      return <RiskReport />
    case 'strategies':
      return <StrategiesReport />
    case 'tags':
      return <TagsReport />
    case 'options-dte':
      return <OptionsDteReport />
    case 'wins-losses':
      return <WinsLossesReport />
    default:
      return null
  }
}

export function ReportsView() {
  const [tab, setTab] = useState('performance')
  const [subReport, setSubReport] = useState<SubReportKey | null>(null)
  const trades = useFilteredTrades()
  const openLogTrade = useJournal((s) => s.openLogTrade)
  const openImport = useJournal((s) => s.openImport)

  const activeSub = SUB_REPORTS.find((r) => r.key === subReport) ?? null

  return (
    <div className="flex-1 overflow-y-auto meridian-scroll p-3 sm:p-4 lg:p-6 space-y-4">
      {trades.length === 0 ? (
        <div className="h-full min-h-[60vh] rounded-lg border border-dashed border-border meridian-grid-bg flex flex-col items-center justify-center gap-4 text-center p-8">
          <div className="rounded-full border border-border bg-card p-4">
            <ChartLine className="h-7 w-7 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold">No trades to report on</h2>
            <p className="text-sm text-muted-foreground max-w-sm">
              The current account / date / filter selection has no trades. Adjust the range or add
              fills to unlock performance, risk and behaviour analytics.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => openLogTrade()}>
              <Plus className="h-4 w-4" />
              Log Trade
            </Button>
            <Button variant="outline" onClick={() => openImport()}>
              <FileUp className="h-4 w-4" />
              Import
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* header row */}
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold leading-tight">Reports</h1>
              <p className="text-xs text-muted-foreground">
                Professional analytics hub · {trades.length} trades in range
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5">
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  Reports
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider">
                  Sub-reports
                </DropdownMenuLabel>
                {SUB_REPORTS.map((r) => (
                  <DropdownMenuItem key={r.key} className="text-xs" onClick={() => setSubReport(r.key)}>
                    {r.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {activeSub ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs gap-1"
                  onClick={() => setSubReport(null)}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  All reports
                </Button>
                <Badge variant="secondary" className="text-[11px]">
                  {activeSub.label}
                </Badge>
              </div>
              {renderSubReport(activeSub.key)}
            </div>
          ) : (
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="flex-wrap h-auto">
                <TabsTrigger value="performance" className="text-xs px-3">
                  Performance
                </TabsTrigger>
                <TabsTrigger value="overview" className="text-xs px-3">
                  Overview
                </TabsTrigger>
                <TabsTrigger value="compare" className="text-xs px-3">
                  Compare
                </TabsTrigger>
                <TabsTrigger value="calendar" className="text-xs px-3">
                  Calendar
                </TabsTrigger>
                <TabsTrigger value="insights" className="text-xs px-3">
                  Recaps &amp; Insights
                </TabsTrigger>
              </TabsList>
              <TabsContent value="performance">
                <PerformanceTab />
              </TabsContent>
              <TabsContent value="overview">
                <OverviewTab />
              </TabsContent>
              <TabsContent value="compare">
                <CompareTab />
              </TabsContent>
              <TabsContent value="calendar">
                <CalendarTab />
              </TabsContent>
              <TabsContent value="insights">
                <InsightsTab />
              </TabsContent>
            </Tabs>
          )}
        </>
      )}
    </div>
  )
}
