/**
 * Meridian Desk — shared DTO types (serialized JSON shapes from /api/*).
 * Dates arrive as ISO strings.
 */

export type Side = 'LONG' | 'SHORT'
export type TradeStatus = 'OPEN' | 'CLOSED' | 'EXPIRED'
export type InstrumentClass = 'future' | 'forex' | 'equity' | 'option' | 'crypto'
export type PnlMode = 'net' | 'gross'
export type DisplayUnit = '$' | '%' | 'R' | 'Ticks' | 'Pips' | 'Pts'
export type ViewName = 'dashboard' | 'day' | 'trade' | 'notebook' | 'reports' | 'calculator' | 'news' | 'strategies' | 'settings' | 'system'
export type DatePreset = 'all' | 'latest-day' | '7d' | '30d' | 'mtd' | 'ytd' | 'custom'
export type DurationBucket = '0-15m' | '15-60m' | '1-4h' | '4h+'
export type RuleCategory = 'Market Context' | 'Entry Triggers' | 'Risk & Sizing' | 'Trade Management & Exit'

export const RULE_CATEGORIES: RuleCategory[] = [
  'Market Context',
  'Entry Triggers',
  'Risk & Sizing',
  'Trade Management & Exit',
]

export const MISTAKE_OPTIONS = [
  'Moved stop',
  'No stop loss',
  'Oversized position',
  'Chased entry',
  'Revenge trade',
  'Ignored plan',
  'Early exit',
  'Late entry',
  'Overtraded',
  'Traded into news',
  'No confirmation',
  'Averaged down',
]

export const SESSION_OPTIONS = [
  'Pre-Market',
  'Open Drive',
  'Morning',
  'Midday',
  'Afternoon',
  'Close',
  'Overnight',
]

/** Trading style taxonomy — how long the trade is held / managed. */
export const TRADE_STYLE_OPTIONS = ['Scalping', 'Day Trade', 'Swing', 'Position'] as const
export type TradeStyle = (typeof TRADE_STYLE_OPTIONS)[number]

export const EMOTION_OPTIONS = [
  'Calm', 'Prepared', 'Focused', 'Anxious', 'Hesitant', 'Confident',
  'Impatient', 'Neutral', 'Composed', 'Disciplined', 'Nervous', 'FOMO',
  'Impulsive', 'Patient', 'Satisfied', 'Relieved', 'Frustrated', 'Regret',
  'Proud', 'Disappointed', 'Grateful',
]

export const MARKET_CONDITIONS = [
  'Trending up', 'Trending down', 'Range-bound', 'Choppy',
  'High volatility', 'Low volatility', 'News-driven', 'Balanced',
]

export interface AccountDTO {
  id: string
  name: string
  broker: string
  currency: string
  startingBalance: number
  isActive: boolean
  createdAt: string
}

export interface ExecutionDTO {
  id: string
  tradeId: string
  time: string
  side: 'BUY' | 'SELL'
  price: number
  quantity: number
  kind: 'ENTRY' | 'EXIT' | 'STOP' | 'TARGET' | 'PARTIAL'
  note: string
}

export interface AttachmentDTO {
  id: string
  tradeId: string
  name: string
  mimeType: string
  size: number
  data: string // data URL (uploads) or public path (seed)
  createdAt: string
}

export interface TagDTO {
  id: string
  name: string
  color: string
}

export interface RuleCheckDTO {
  id: string
  tradeId: string
  ruleId: string
  passed: boolean
  rule?: { id: string; category: string; text: string; playbookId: string }
}

export interface TradeDTO {
  id: string
  accountId: string
  symbol: string
  instrumentClass: InstrumentClass
  side: Side
  quantity: number
  multiplier: number
  tickSize: number
  pipSize: number
  entryPrice: number
  exitPrice: number | null
  stopLoss: number | null
  takeProfit: number | null
  entryTime: string
  exitTime: string | null
  commission: number
  fees: number
  swap: number
  status: TradeStatus
  playbookId: string | null
  session: string
  style: string
  rating: number
  setup: string
  mistakes: string[]
  marketCondition: string
  timeframe: string
  emotionPre: string
  emotionDuring: string
  emotionPost: string
  lessons: string
  mistakesNext: string
  notes: string
  expiredOption: boolean
  mae: number
  mfe: number
  plannedRisk: number
  createdAt: string
  tags: TagDTO[]
  executions: ExecutionDTO[]
  attachments: AttachmentDTO[]
  ruleChecks: RuleCheckDTO[]
}

export interface PlaybookRuleDTO {
  id: string
  playbookId: string
  category: RuleCategory | string
  text: string
  sortOrder: number
}

export interface PlaybookDTO {
  id: string
  name: string
  description: string
  setup: string
  instruments: string
  timeframes: string
  sessions: string
  riskPerTrade: number
  category: string
  isActive: boolean
  createdAt: string
  rules: PlaybookRuleDTO[]
}

export interface FolderDTO {
  id: string
  name: string
  icon: string
  sortOrder: number
  isSystem: boolean
}

export interface SessionLogEntry {
  t: string
  text: string
}

export interface NoteDTO {
  id: string
  folderId: string | null
  title: string
  contentHtml: string
  plain: string
  kind: 'note' | 'daily' | 'trade' | 'session' | 'recap'
  isFavorite: boolean
  isTemplate: boolean
  tradeId: string | null
  dayDate: string | null
  sessionLog: SessionLogEntry[]
  createdAt: string
  updatedAt: string
}

export interface ImportTemplateDTO {
  id: string
  name: string
  broker: string
  mapping: Record<string, string>
  createdAt: string
}

export interface WorkspaceSettings {
  timezone: string
  revengeTradeWindowMin: number
  maxTradesPerDay: number
  defaultAccountId: string | null
  weeklyReviewDay: string
  checklist: string[]
}

export interface BootstrapDTO {
  accounts: AccountDTO[]
  trades: TradeDTO[]
  playbooks: PlaybookDTO[]
  tags: TagDTO[]
  folders: FolderDTO[]
  notes: NoteDTO[]
  importTemplates: ImportTemplateDTO[]
  settings: WorkspaceSettings
}

/* ------------------------- computed (client) types ------------------------- */

export interface MetricTrade extends TradeDTO {
  costs: number
  grossPnl: number
  netPnl: number
  riskAmount: number
  rMultiple: number | null
  ticks: number | null
  pips: number | null
  points: number
  holdMinutes: number | null
  isWin: boolean | null
  outcome: 'win' | 'loss' | 'be' | 'open'
  dayKey: string
  dayOfWeek: number
  hourOfDay: number
  durationBucket: DurationBucket
  returnPct: number | null
}

export interface TradeFilters {
  symbols: string[]
  sides: Side[]
  outcomes: ('win' | 'loss' | 'be' | 'open')[]
  sessions: string[]
  styles: string[]
  strategies: string[]
  mistakes: string[]
  daysOfWeek: number[]
  durationBuckets: DurationBucket[]
  minRating: number
  search: string
}

export const EMPTY_FILTERS: TradeFilters = {
  symbols: [],
  sides: [],
  outcomes: [],
  sessions: [],
  styles: [],
  strategies: [],
  mistakes: [],
  daysOfWeek: [],
  durationBuckets: [],
  minRating: 0,
  search: '',
}

export interface DayStats {
  dayKey: string
  trades: MetricTrade[]
  netPnl: number
  grossPnl: number
  wins: number
  losses: number
  commissions: number
  volume: number
  profitFactor: number | null
  bestSetup: string | null
}

export interface AiTradeReport {
  headline: string
  summary: string
  scorecard: {
    planning: number
    entryExecution: number
    riskManagement: number
    tradeManagement: number
    exitQuality: number
    discipline: number
    overall: number
  }
  strengths: string[]
  weaknesses: string[]
  improvementPlan: string[]
  groundedFacts: string[]
  riskFlags: string[]
}

export interface TradeInput {
  id?: string
  accountId: string
  symbol: string
  instrumentClass: InstrumentClass
  side: Side
  quantity: number
  multiplier: number
  tickSize: number
  pipSize: number
  entryPrice: number
  exitPrice: number | null
  stopLoss: number | null
  takeProfit: number | null
  entryTime: string
  exitTime: string | null
  commission: number
  fees: number
  swap: number
  status: TradeStatus
  playbookId: string | null
  session: string
  style: string
  rating: number
  setup: string
  mistakes: string[]
  marketCondition: string
  timeframe: string
  emotionPre: string
  emotionDuring: string
  emotionPost: string
  lessons: string
  mistakesNext: string
  notes: string
  expiredOption: boolean
  mae: number
  mfe: number
  plannedRisk: number
  tagIds: string[]
  attachments: { name: string; mimeType: string; size: number; data: string }[]
}
