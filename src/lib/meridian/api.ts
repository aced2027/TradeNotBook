/**
 * Meridian Desk — typed API client. All requests use relative paths.
 */
import type {
  AccountDTO,
  BootstrapDTO,
  FolderDTO,
  NoteDTO,
  PlaybookDTO,
  TagDTO,
  TradeDTO,
  TradeInput,
  WorkspaceSettings,
  MetricTrade,
  AiTradeReport,
} from './types'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (body?.error) message = body.error
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

/* --------------------------------- bootstrap -------------------------------- */

export function getBootstrap(): Promise<BootstrapDTO> {
  return req<BootstrapDTO>('/api/bootstrap')
}

export function getTrades(): Promise<TradeDTO[]> {
  return req<TradeDTO[]>('/api/trades')
}

/* ---------------------------------- trades ---------------------------------- */

export function saveTrade(input: TradeInput): Promise<TradeDTO> {
  return req<TradeDTO>('/api/trades', { method: 'POST', body: JSON.stringify(input) })
}

export function deleteTrades(ids: string[]): Promise<{ deleted: number }> {
  return req('/api/trades', { method: 'DELETE', body: JSON.stringify({ ids }) })
}

export function bulkTrades(payload: {
  action: 'assign-strategy' | 'add-tag' | 'remove-tag'
  ids: string[]
  playbookId?: string | null
  tagId?: string
}): Promise<{ updated: number }> {
  return req('/api/trades/bulk', { method: 'POST', body: JSON.stringify(payload) })
}

export function updateRuleCheck(id: string, passed: boolean): Promise<{ ok: true }> {
  return req('/api/rule-checks', { method: 'POST', body: JSON.stringify({ id, passed }) })
}

/* --------------------------------- accounts --------------------------------- */

export function createAccount(data: { name: string; broker: string; startingBalance: number }): Promise<AccountDTO> {
  return req('/api/accounts', { method: 'POST', body: JSON.stringify(data) })
}

export function updateAccount(id: string, data: Partial<AccountDTO>): Promise<{ ok: true }> {
  return req(`/api/accounts?id=${id}`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteAccount(id: string): Promise<{ ok: true }> {
  return req(`/api/accounts?id=${id}`, { method: 'DELETE' })
}

/* --------------------------------- playbooks -------------------------------- */

export function getPlaybooks(): Promise<PlaybookDTO[]> {
  return req('/api/playbooks')
}

export function savePlaybook(p: {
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
}): Promise<PlaybookDTO> {
  return req('/api/playbooks', { method: 'POST', body: JSON.stringify(p) })
}

export function deletePlaybook(id: string): Promise<{ ok: true }> {
  return req(`/api/playbooks?id=${id}`, { method: 'DELETE' })
}

/* ----------------------------------- notes ----------------------------------- */

export function saveNote(n: Partial<NoteDTO> & { title: string }): Promise<NoteDTO> {
  return req('/api/notes', { method: 'POST', body: JSON.stringify(n) })
}

export function deleteNote(id: string): Promise<{ ok: true }> {
  return req(`/api/notes?id=${id}`, { method: 'DELETE' })
}

/** Bulk delete notes by id list (max 500 per call). */
export function deleteNotes(ids: string[]): Promise<{ ok: true; deleted: number }> {
  return req(`/api/notes?ids=${encodeURIComponent(ids.join(','))}`, { method: 'DELETE' })
}

export function createFolder(name: string): Promise<FolderDTO> {
  return req('/api/folders', { method: 'POST', body: JSON.stringify({ name }) })
}

export function deleteFolder(id: string): Promise<{ ok: true }> {
  return req(`/api/folders?id=${id}`, { method: 'DELETE' })
}

/* ------------------------------------ tags ----------------------------------- */

export function createTag(name: string, color: string): Promise<TagDTO> {
  return req('/api/tags', { method: 'POST', body: JSON.stringify({ name, color }) })
}

export function deleteTag(id: string): Promise<{ ok: true }> {
  return req(`/api/tags?id=${id}`, { method: 'DELETE' })
}

/* --------------------------------- day view ---------------------------------- */

export interface DayViewDTO {
  today: string
  timezone: string
  serverTime: string
  days: { dayKey: string; trades: number; netPnl: number; hasNote: boolean }[]
}

export function getDayView(tz?: string): Promise<DayViewDTO> {
  const q = tz ? `?tz=${encodeURIComponent(tz)}` : ''
  return req<DayViewDTO>(`/api/day-view${q}`)
}

/* ---------------------------------- import ----------------------------------- */

export interface ImportPayload {
  accountId: string
  mode: 'round-trip' | 'raw-fills'
  grouping: 'FIFO' | 'LIFO'
  rows: Record<string, string>[]
  mapping: Record<string, string>
  templateName?: string
  saveTemplate?: boolean
}

export function runImport(payload: ImportPayload): Promise<{ imported: number; batchId: string; skipped: number }> {
  return req('/api/import', { method: 'POST', body: JSON.stringify(payload) })
}

export function undoImport(batchId: string): Promise<{ ok: true }> {
  return req(`/api/import?batchId=${batchId}`, { method: 'DELETE' })
}

/* ------------------------------------ AI ------------------------------------- */

export function generateTradeAi(tradeId: string): Promise<AiTradeReport> {
  return req('/api/reports/trade-ai', { method: 'POST', body: JSON.stringify({ tradeId }) })
}

/* ---------------------------------- settings ---------------------------------- */

export function putSettings(settings: WorkspaceSettings): Promise<{ ok: true }> {
  return req('/api/settings', { method: 'PUT', body: JSON.stringify(settings) })
}

/* ----------------------------------- export ----------------------------------- */

export function downloadReviewBundle() {
  window.open('/api/export', '_blank')
}

export type { MetricTrade }
