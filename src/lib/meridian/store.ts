/**
 * Meridian Desk — global client state (Zustand).
 * Single source of truth: bootstrap data, view routing, filters, display
 * preferences, modal/drawer orchestration, and all mutations.
 */
'use client'

import { create } from 'zustand'
import type {
  AccountDTO,
  BootstrapDTO,
  DatePreset,
  DisplayUnit,
  FolderDTO,
  ImportTemplateDTO,
  NoteDTO,
  PnlMode,
  PlaybookDTO,
  TagDTO,
  TradeDTO,
  TradeFilters,
  TradeInput,
  ViewName,
  WorkspaceSettings,
  MetricTrade,
} from './types'
import { EMPTY_FILTERS, TRADE_STYLE_OPTIONS } from './types'
import { enrichTrade } from './calc'
import { addDaysToKey, dayKeyInTz, todayKeyInTz } from './time'
import * as api from './api'

export interface LogTradeDefaults {
  accountId?: string
  dayKey?: string
}

interface JournalState {
  /* data */
  loaded: boolean
  accounts: AccountDTO[]
  trades: TradeDTO[]
  playbooks: PlaybookDTO[]
  tags: TagDTO[]
  folders: FolderDTO[]
  notes: NoteDTO[]
  importTemplates: ImportTemplateDTO[]
  settings: WorkspaceSettings

  /* ui — shell */
  view: ViewName
  sidebarCollapsed: boolean
  todayKey: string

  /* ui — global filters */
  accountIds: string[] // [] = all accounts
  datePreset: DatePreset
  customFrom: string | null
  customTo: string | null
  filters: TradeFilters
  pnlMode: PnlMode
  unit: DisplayUnit

  /* ui — overlays */
  logTradeOpen: boolean
  logTradeDefaults: LogTradeDefaults | null
  logTradeEditId: string | null
  reportTradeId: string | null
  importOpen: boolean
  drawerTradeId: string | null
  manageAccountsOpen: boolean

  /* actions — lifecycle */
  bootstrap: () => Promise<void>
  setTodayKey: (k: string) => void

  /* actions — shell */
  setView: (v: ViewName) => void
  toggleSidebar: () => void
  setAccountIds: (ids: string[]) => void
  setDatePreset: (p: DatePreset, from?: string | null, to?: string | null) => void
  setFilters: (f: Partial<TradeFilters>) => void
  resetFilters: () => void
  setPnlMode: (m: PnlMode) => void
  setUnit: (u: DisplayUnit) => void
  setSettings: (s: Partial<WorkspaceSettings>) => Promise<void>

  /* actions — overlays */
  openLogTrade: (defaults?: LogTradeDefaults, editTradeId?: string) => void
  closeLogTrade: () => void
  openReport: (tradeId: string) => void
  closeReport: () => void
  openImport: () => void
  closeImport: () => void
  selectTrade: (id: string | null) => void
  setManageAccountsOpen: (v: boolean) => void
  updateRuleCheck: (checkId: string, passed: boolean) => Promise<void>
  removeTagFromTrades: (ids: string[], tagId: string) => Promise<void>

  /* actions — trades */
  saveTrade: (input: TradeInput) => Promise<TradeDTO>
  deleteTrades: (ids: string[]) => Promise<void>
  bulkAssignStrategy: (ids: string[], playbookId: string | null) => Promise<void>
  bulkAddTag: (ids: string[], tagId: string) => Promise<void>
  refreshTrades: () => Promise<void>

  /* actions — accounts */
  createAccount: (data: { name: string; broker: string; startingBalance: number }) => Promise<AccountDTO>
  updateAccount: (id: string, data: Partial<AccountDTO>) => Promise<void>
  deleteAccount: (id: string) => Promise<void>

  /* actions — playbooks */
  savePlaybook: (p: {
    id?: string
    name: string
    description: string
    setup: string
    instruments: string
    timeframes: string
    sessions: string
    riskPerTrade: number
    category: string
    rules: { category: string; text: string }[]
  }) => Promise<void>
  deletePlaybook: (id: string) => Promise<void>

  /* actions — notes */
  saveNote: (n: Partial<NoteDTO> & { title: string }) => Promise<NoteDTO>
  deleteNote: (id: string) => Promise<void>
  deleteNotes: (ids: string[]) => Promise<number>
  createFolder: (name: string) => Promise<void>
  deleteFolder: (id: string) => Promise<void>

  /* actions — tags */
  createTag: (name: string, color: string) => Promise<TagDTO>
  deleteTag: (id: string) => Promise<void>

  /* actions — import */
  runImport: (payload: api.ImportPayload) => Promise<{ imported: number; skipped: number; batchId: string }>
  undoImport: (batchId: string) => Promise<void>
}

const DEFAULT_SETTINGS: WorkspaceSettings = {
  timezone: 'America/New_York',
  revengeTradeWindowMin: 30,
  maxTradesPerDay: 4,
  defaultAccountId: null,
  weeklyReviewDay: 'Sunday',
  checklist: [],
}

export const useJournal = create<JournalState>((set, get) => ({
  loaded: false,
  accounts: [],
  trades: [],
  playbooks: [],
  tags: [],
  folders: [],
  notes: [],
  importTemplates: [],
  settings: DEFAULT_SETTINGS,

  view: 'dashboard',
  sidebarCollapsed: false,
  todayKey: todayKeyInTz(DEFAULT_SETTINGS.timezone),

  accountIds: [],
  datePreset: 'all',
  customFrom: null,
  customTo: null,
  filters: { ...EMPTY_FILTERS },
  pnlMode: 'net',
  unit: '$',

  logTradeOpen: false,
  logTradeDefaults: null,
  logTradeEditId: null,
  reportTradeId: null,
  importOpen: false,
  drawerTradeId: null,
  manageAccountsOpen: false,

  /* ------------------------------ lifecycle ------------------------------- */
  bootstrap: async () => {
    const data: BootstrapDTO = await api.getBootstrap()
    const tz = data.settings.timezone || 'America/New_York'
    set({
      loaded: true,
      accounts: data.accounts,
      trades: data.trades,
      playbooks: data.playbooks,
      tags: data.tags,
      folders: data.folders,
      notes: data.notes,
      importTemplates: data.importTemplates,
      settings: { ...DEFAULT_SETTINGS, ...data.settings },
      todayKey: todayKeyInTz(tz),
    })
  },

  setTodayKey: (k) => set({ todayKey: k }),

  /* -------------------------------- shell --------------------------------- */
  setView: (v) => set({ view: v }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setAccountIds: (ids) => set({ accountIds: ids }),
  setDatePreset: (p, from, to) =>
    set((s) => ({ datePreset: p, customFrom: from ?? s.customFrom, customTo: to ?? s.customTo })),
  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),
  resetFilters: () => set({ filters: { ...EMPTY_FILTERS } }),
  setPnlMode: (m) => set({ pnlMode: m }),
  setUnit: (u) => set({ unit: u }),

  setSettings: async (s) => {
    const next = { ...get().settings, ...s }
    set({ settings: next, todayKey: todayKeyInTz(next.timezone) })
    await api.putSettings(next)
  },

  /* ------------------------------- overlays -------------------------------- */
  openLogTrade: (defaults, editTradeId) => set({ logTradeOpen: true, logTradeDefaults: defaults ?? null, logTradeEditId: editTradeId ?? null }),
  closeLogTrade: () => set({ logTradeOpen: false, logTradeDefaults: null, logTradeEditId: null }),
  openReport: (tradeId) => set({ reportTradeId: tradeId }),
  closeReport: () => set({ reportTradeId: null }),
  openImport: () => set({ importOpen: true }),
  closeImport: () => set({ importOpen: false }),
  selectTrade: (id) => set({ drawerTradeId: id }),
  setManageAccountsOpen: (v) => set({ manageAccountsOpen: v }),

  /* -------------------------------- trades --------------------------------- */
  saveTrade: async (input) => {
    const saved = await api.saveTrade(input)
    await get().refreshTrades()
    return saved
  },

  deleteTrades: async (ids) => {
    await api.deleteTrades(ids)
    await get().refreshTrades()
  },

  bulkAssignStrategy: async (ids, playbookId) => {
    await api.bulkTrades({ action: 'assign-strategy', ids, playbookId })
    await get().refreshTrades()
  },

  bulkAddTag: async (ids, tagId) => {
    await api.bulkTrades({ action: 'add-tag', ids, tagId })
    await get().refreshTrades()
  },

  removeTagFromTrades: async (ids, tagId) => {
    await api.bulkTrades({ action: 'remove-tag', ids, tagId })
    await get().refreshTrades()
  },

  updateRuleCheck: async (checkId, passed) => {
    await api.updateRuleCheck(checkId, passed)
    const tradeId = useJournal.getState().drawerTradeId
    if (tradeId) {
      const trades = await api.getTrades()
      set({ trades })
    }
  },

  refreshTrades: async () => {
    const trades = await api.getTrades()
    set({ trades })
  },

  /* ------------------------------- accounts -------------------------------- */
  createAccount: async (data) => {
    const account = await api.createAccount(data)
    set((s) => ({ accounts: [...s.accounts, account] }))
    return account
  },
  updateAccount: async (id, data) => {
    await api.updateAccount(id, data)
    set((s) => ({ accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...data } : a)) }))
  },
  deleteAccount: async (id) => {
    await api.deleteAccount(id)
    set((s) => ({
      accounts: s.accounts.filter((a) => a.id !== id),
      accountIds: s.accountIds.filter((x) => x !== id),
      trades: s.trades.filter((t) => t.accountId !== id),
    }))
  },

  /* ------------------------------- playbooks -------------------------------- */
  savePlaybook: async (p) => {
    await api.savePlaybook(p)
    const playbooks = await api.getPlaybooks()
    set({ playbooks })
  },
  deletePlaybook: async (id) => {
    await api.deletePlaybook(id)
    set((s) => ({
      playbooks: s.playbooks.filter((p) => p.id !== id),
      trades: s.trades.map((t) => (t.playbookId === id ? { ...t, playbookId: null } : t)),
    }))
  },

  /* --------------------------------- notes ---------------------------------- */
  saveNote: async (n) => {
    const note = await api.saveNote(n)
    set((s) => {
      const exists = s.notes.some((x) => x.id === note.id)
      return { notes: exists ? s.notes.map((x) => (x.id === note.id ? note : x)) : [note, ...s.notes] }
    })
    return note
  },
  deleteNote: async (id) => {
    await api.deleteNote(id)
    set((s) => ({ notes: s.notes.filter((n) => n.id !== id) }))
  },
  deleteNotes: async (ids) => {
    const res = await api.deleteNotes(ids)
    const gone = new Set(ids)
    set((s) => ({ notes: s.notes.filter((n) => !gone.has(n.id)) }))
    return res.deleted
  },
  createFolder: async (name) => {
    const folder = await api.createFolder(name)
    set((s) => ({ folders: [...s.folders, folder] }))
  },
  deleteFolder: async (id) => {
    await api.deleteFolder(id)
    set((s) => ({
      folders: s.folders.filter((f) => f.id !== id),
      notes: s.notes.map((n) => (n.folderId === id ? { ...n, folderId: null } : n)),
    }))
  },

  /* --------------------------------- tags ----------------------------------- */
  createTag: async (name, color) => {
    const tag = await api.createTag(name, color)
    set((s) => ({ tags: [...s.tags, tag] }))
    return tag
  },
  deleteTag: async (id) => {
    await api.deleteTag(id)
    set((s) => ({ tags: s.tags.filter((t) => t.id !== id) }))
  },

  /* -------------------------------- import ---------------------------------- */
  runImport: async (payload) => api.runImport(payload),
  undoImport: async (batchId) => {
    await api.undoImport(batchId)
    await get().refreshTrades()
  },
}))

/* ------------------------------- derived hooks ------------------------------ */

/** All trades enriched with computed metrics (respects the workspace timezone). */
export function useAllTrades(): MetricTrade[] {
  const trades = useJournal((s) => s.trades)
  const tz = useJournal((s) => s.settings.timezone)
  return trades.map((t) => enrichTrade(t, tz))
}

function dateRangeBounds(preset: DatePreset, todayKey: string, from: string | null, to: string | null): { from: string | null; to: string | null } {
  switch (preset) {
    case 'all':
      return { from: null, to: null }
    case 'latest-day':
      return { from: todayKey, to: todayKey }
    case '7d':
      return { from: addDaysToKey(todayKey, -6), to: todayKey }
    case '30d':
      return { from: addDaysToKey(todayKey, -29), to: todayKey }
    case 'mtd':
      return { from: todayKey.slice(0, 8) + '01', to: todayKey }
    case 'ytd':
      return { from: todayKey.slice(0, 4) + '-01-01', to: todayKey }
    case 'custom':
      return { from, to }
    default:
      return { from: null, to: null }
  }
}

/** Trades after account selection, date-range preset, and the filter drawer. */
export function useFilteredTrades(): MetricTrade[] {
  const all = useAllTrades()
  const accountIds = useJournal((s) => s.accountIds)
  const datePreset = useJournal((s) => s.datePreset)
  const customFrom = useJournal((s) => s.customFrom)
  const customTo = useJournal((s) => s.customTo)
  const filters = useJournal((s) => s.filters)
  const todayKey = useJournal((s) => s.todayKey)

  return all.filter((t) => {
    if (accountIds.length && !accountIds.includes(t.accountId)) return false
    const { from, to } = dateRangeBounds(datePreset, todayKey, customFrom, customTo)
    if (from && t.dayKey < from) return false
    if (to && t.dayKey > to) return false
    if (filters.symbols.length && !filters.symbols.includes(t.symbol)) return false
    if (filters.sides.length && !filters.sides.includes(t.side)) return false
    if (filters.outcomes.length && !filters.outcomes.includes(t.outcome)) return false
    if (filters.sessions.length && !filters.sessions.includes(t.session)) return false
    const styles = filters.styles ?? []
    if (styles.length && !styles.includes(t.style)) return false
    if (filters.strategies.length && (!t.playbookId || !filters.strategies.includes(t.playbookId))) return false
    if (filters.mistakes.length && !t.mistakes.some((m) => filters.mistakes.includes(m))) return false
    if (filters.daysOfWeek.length && !filters.daysOfWeek.includes(t.dayOfWeek)) return false
    if (filters.durationBuckets.length && !filters.durationBuckets.includes(t.durationBucket)) return false
    if (filters.minRating > 0 && t.rating < filters.minRating) return false
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const hay = `${t.symbol} ${t.setup} ${t.notes} ${t.tags.map((x) => x.name).join(' ')} ${t.session} ${t.style}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

/** Distinct filter option lists derived from the current book. */
export function useFilterOptions() {
  const all = useAllTrades()
  const symbols = [...new Set(all.map((t) => t.symbol))].sort()
  const sessions = [...new Set(all.map((t) => t.session))].sort()
  const styles = TRADE_STYLE_OPTIONS.slice()
  const mistakes = [...new Set(all.flatMap((t) => t.mistakes))].sort()
  const strategies = useJournal((s) => s.playbooks)
  return { symbols, sessions, styles, mistakes, strategies }
}

/** Non-reactive helper for one-off enrichment (PDF exports, AI payload…). */
export function enrichWithCurrentTz(t: TradeDTO): MetricTrade {
  const tz = useJournal.getState().settings.timezone
  return enrichTrade(t, tz)
}

export { dayKeyInTz }
