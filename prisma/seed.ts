/**
 * Meridian Desk — Database Seed
 * Realistic institutional sample book: 3 accounts, 6 playbooks, ~80 trades
 * across futures / FX / equities / options / crypto over the last 45 days,
 * notebook, tags, templates, and workspace settings.
 * Deterministic via seeded RNG.
 */
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient({ log: ['error'] })
const TZ = 'America/New_York'

/* ---------------------------------- rng ---------------------------------- */
function mulberry32(a: number) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = mulberry32(20251107)
const ri = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min
const rf = (min: number, max: number) => rnd() * (max - min) + min
const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]
const chance = (p: number) => rnd() < p
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d

/* ------------------------------ tz helpers -------------------------------- */
function tzOffsetMinutes(date: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const map: Record<string, string> = {}
  for (const p of dtf.formatToParts(date)) map[p.type] = p.value
  const asUTC = Date.UTC(
    +map.year,
    +map.month - 1,
    +map.day,
    +(map.hour === '24' ? '0' : map.hour),
    +map.minute,
    +map.second,
  )
  return (asUTC - date.getTime()) / 60000
}

/** Build a UTC Date from a wall-clock time in `tz` (DST-safe via iteration). */
function zonedTimeToUtc(y: number, m: number, d: number, h: number, min: number, tz = TZ): Date {
  const wall = Date.UTC(y, m - 1, d, h, min)
  let ts = wall
  for (let i = 0; i < 3; i++) {
    const off = tzOffsetMinutes(new Date(ts), tz)
    ts = wall - off * 60000
  }
  return new Date(ts)
}

/** Current NY wall clock. */
function nyNow() {
  const now = new Date()
  const off = tzOffsetMinutes(now, TZ)
  return new Date(now.getTime() + off * 60000)
}

/* ------------------------------ catalog ----------------------------------- */
type SymDef = {
  sym: string
  cls: string
  mult: number
  tick: number
  pip: number
  base: number
  drift: number
  stopPts: [number, number]
  qty: number[]
  acct: 'fut' | 'fx' | 'eq' | 'opt' | 'crypto'
  playbookIds: string[]
  tf: string
  commPerUnit: number
  weekend?: boolean
}

const SYMS: SymDef[] = [
  { sym: 'ES', cls: 'future', mult: 50, tick: 0.25, pip: 0, base: 6650, drift: 330, stopPts: [9, 16], qty: [1, 2, 3], acct: 'fut', playbookIds: [], tf: '5m', commPerUnit: 2.6 },
  { sym: 'NQ', cls: 'future', mult: 20, tick: 0.25, pip: 0, base: 24350, drift: 2050, stopPts: [28, 55], qty: [1, 2], acct: 'fut', playbookIds: [], tf: '15m', commPerUnit: 2.6 },
  { sym: 'CL', cls: 'future', mult: 1000, tick: 0.01, pip: 0, base: 58.4, drift: 4.6, stopPts: [0.38, 0.7], qty: [1, 2], acct: 'fut', playbookIds: [], tf: '5m', commPerUnit: 3.2 },
  { sym: 'GC', cls: 'future', mult: 100, tick: 0.1, pip: 0, base: 3980, drift: 240, stopPts: [12, 22], qty: [1, 2], acct: 'fut', playbookIds: [], tf: '15m', commPerUnit: 3.4 },
  { sym: 'EURUSD', cls: 'forex', mult: 100000, tick: 0.00001, pip: 0.0001, base: 1.0432, drift: 0.041, stopPts: [0.0012, 0.0022], qty: [0.5, 1, 1.5], acct: 'fx', playbookIds: [], tf: '15m', commPerUnit: 3.5 },
  { sym: 'GBPUSD', cls: 'forex', mult: 100000, tick: 0.00001, pip: 0.0001, base: 1.2518, drift: 0.038, stopPts: [0.0014, 0.0024], qty: [0.5, 1], acct: 'fx', playbookIds: [], tf: '15m', commPerUnit: 3.5, weekend: false },
  { sym: 'SPY', cls: 'equity', mult: 1, tick: 0.01, pip: 0, base: 664, drift: 33, stopPts: [1.6, 2.8], qty: [100, 150, 200], acct: 'eq', playbookIds: [], tf: '5m', commPerUnit: 0.01 },
  { sym: 'AAPL', cls: 'equity', mult: 1, tick: 0.01, pip: 0, base: 254, drift: 22, stopPts: [1.1, 2.2], qty: [80, 120, 160], acct: 'eq', playbookIds: [], tf: '5m', commPerUnit: 0.008 },
  { sym: 'SPY 690C', cls: 'option', mult: 100, tick: 0.01, pip: 0, base: 2.1, drift: 2.4, stopPts: [0.45, 0.8], qty: [2, 3, 5], acct: 'opt', playbookIds: [], tf: '5m', commPerUnit: 0.65 },
  { sym: 'AAPL 280C', cls: 'option', mult: 100, tick: 0.01, pip: 0, base: 1.7, drift: 2.9, stopPts: [0.35, 0.65], qty: [2, 3, 4], acct: 'opt', playbookIds: [], tf: '5m', commPerUnit: 0.65 },
  { sym: 'BTCUSD', cls: 'crypto', mult: 1, tick: 0.5, pip: 0, base: 94500, drift: 8200, stopPts: [420, 900], qty: [0.05, 0.1, 0.2], acct: 'crypto', playbookIds: [], tf: '1h', commPerUnit: 0.0004, weekend: true },
]

const SESSIONS = ['Pre-Market', 'Open Drive', 'Morning', 'Midday', 'Afternoon', 'Close', 'Overnight'] as const
const SESSION_HOURS: Record<string, [number, number]> = {
  'Pre-Market': [4, 9.4],
  'Open Drive': [9.5, 10.5],
  Morning: [10.5, 12],
  Midday: [12, 14],
  Afternoon: [14, 15.5],
  Close: [15.5, 16.2],
  Overnight: [17, 23.5],
}

const MISTAKES = ['Moved stop', 'Oversized position', 'Chased entry', 'Revenge trade', 'Ignored plan', 'Early exit', 'Late entry', 'Overtraded', 'Traded into news', 'No confirmation']
const EMOTIONS_PRE = ['Calm', 'Prepared', 'Focused', 'Anxious', 'Hesitant', 'Confident', 'Impatient', 'Neutral']
const EMOTIONS_DUR = ['Composed', 'Disciplined', 'Neutral', 'Nervous', 'FOMO', 'Hesitant', 'Impulsive', 'Patient']
const EMOTIONS_POST = ['Satisfied', 'Relieved', 'Neutral', 'Frustrated', 'Regret', 'Proud', 'Disappointed', 'Grateful']
const MARKET_COND = ['Trending up', 'Trending down', 'Range-bound', 'Choppy', 'High volatility', 'Low volatility', 'News-driven', 'Balanced']
const TAGS: [string, string][] = [
  ['A+ Setup', '#10b981'],
  ['B Setup', '#f59e0b'],
  ['Followed Plan', '#10b981'],
  ['Let Winner Run', '#10b981'],
  ['Partial Exit', '#71717a'],
  ['Scalp', '#71717a'],
  ['Swing', '#71717a'],
  ['Revenge', '#ef4444'],
  ['Overtrade', '#ef4444'],
  ['FOMO', '#ef4444'],
  ['Early Exit', '#f59e0b'],
  ['Late Entry', '#f59e0b'],
  ['News Trade', '#a1a1aa'],
  ['Journal Complete', '#10b981'],
]

/* ------------------------------ main --------------------------------------- */
async function main() {
  console.log('Seeding Meridian Desk…')
  await db.$queryRawUnsafe('PRAGMA journal_mode=WAL;')

  // wipe
  await db.tradeRuleCheck.deleteMany()
  await db.execution.deleteMany()
  await db.tradeAttachment.deleteMany()
  await db.tradeTag.deleteMany()
  await db.trade.deleteMany()
  await db.playbookRule.deleteMany()
  await db.playbook.deleteMany()
  await db.notebookNote.deleteMany()
  await db.notebookFolder.deleteMany()
  await db.tag.deleteMany()
  await db.account.deleteMany()
  await db.importTemplate.deleteMany()
  await db.workspaceKV.deleteMany()

  /* accounts */
  const acctFut = await db.account.create({ data: { name: 'Meridian Prime — Futures', broker: 'Tradovate', startingBalance: 75000 } })
  const acctFx = await db.account.create({ data: { name: 'Meridian FX Book', broker: 'Interactive Brokers', startingBalance: 40000 } })
  const acctEq = await db.account.create({ data: { name: 'Meridian Equity & Options', broker: 'TD Ameritrade', startingBalance: 60000 } })
  const acctCrypto = await db.account.create({ data: { name: 'Meridian Digital Assets', broker: 'Coinbase Advanced', startingBalance: 30000 } })
  const ACCT = { fut: acctFut.id, fx: acctFx.id, eq: acctEq.id, opt: acctEq.id, crypto: acctCrypto.id }

  /* playbooks + rules */
  const mkRules = (defs: [string, string][]) => ({
    create: defs.map(([category, text], i) => ({ category, text, sortOrder: i })),
  })

  const pbOrb = await db.playbook.create({
    data: {
      name: 'Opening Range Breakout',
      description: 'Trade the first 15-minute opening range break with volume confirmation on index futures. Capitalize on initial balance expansion during the first hour.',
      setup: '15m opening range (9:30–9:45 ET) → breakout with delta/volume confirmation → continuation into 10:30',
      instruments: 'ES, NQ',
      timeframes: '5m, 15m',
      sessions: 'Open Drive',
      riskPerTrade: 0.5,
      category: 'Day Trading',
      rules: mkRules([
        ['Market Context', 'Overnight inventory is balanced or short — no extreme one-sided positioning'],
        ['Market Context', 'ES opens within 0.3% of prior day value area'],
        ['Market Context', 'No FOMC / CPI / NFP scheduled before 10:30 ET'],
        ['Entry Triggers', 'Price closes outside the 15-minute opening range'],
        ['Entry Triggers', 'Breakout candle volume > 1.5× 20-bar average'],
        ['Risk & Sizing', 'Stop beyond the opposite side of the opening range or 1× ATR(5), whichever is tighter'],
        ['Risk & Sizing', 'Max 0.5% account risk per attempt; max 2 attempts per direction'],
        ['Trade Management & Exit', 'Take 50% at 1R, move stop to breakeven'],
        ['Trade Management & Exit', 'Hard flat by 11:30 ET if neither stop nor 2R hit'],
      ]),
    },
  })

  const pbVwap = await db.playbook.create({
    data: {
      name: 'VWAP Mean Reversion',
      description: 'Fade stretched moves back to session VWAP when overnight inventory is extreme and value is building away from price.',
      setup: 'Price 2σ+ from VWAP with decaying momentum → fade back to VWAP band',
      instruments: 'ES',
      timeframes: '2m, 5m',
      sessions: 'Morning, Midday',
      riskPerTrade: 0.35,
      category: 'Day Trading',
      rules: mkRules([
        ['Market Context', 'Overnight inventory extreme (long or short)'],
        ['Market Context', 'Session is rotational — price accepting back inside value'],
        ['Entry Triggers', '2m exhaustion wick + delta divergence at 2σ VWAP band'],
        ['Risk & Sizing', 'Stop beyond the session extreme, risk 0.35% max'],
        ['Trade Management & Exit', 'Target: VWAP. Scale 60/40.'],
        ['Trade Management & Exit', 'Abort immediately if price makes a new session high/low on volume'],
      ]),
    },
  })

  const pbLondon = await db.playbook.create({
    data: {
      name: 'London Session Breakout',
      description: 'Asian-range breakout during London open on majors, filtered by prior-day directional bias.',
      setup: 'Asian range < 40 pips → London open breakout in direction of D1 trend → measured move target',
      instruments: 'EURUSD, GBPUSD',
      timeframes: '15m, 1H',
      sessions: 'Pre-Market',
      riskPerTrade: 0.4,
      category: 'Day Trading',
      rules: mkRules([
        ['Market Context', 'Asian session range compressed (< 40 pips)'],
        ['Market Context', 'D1 candle closed in direction of trade'],
        ['Entry Triggers', '15m close beyond Asian range with follow-through candle'],
        ['Entry Triggers', 'No UK high-impact news within 30 minutes'],
        ['Risk & Sizing', 'Stop: other side of Asian range + spread. Risk 0.4%.'],
        ['Trade Management & Exit', 'Move to BE at 1R; take 70% at 1.5R'],
      ]),
    },
  })

  const pbTrend = await db.playbook.create({
    data: {
      name: 'Trend Pullback Continuation',
      description: 'Join established multi-day trends on energy/metals/tech futures via first pullback to the 20-EMA on 15m.',
      setup: 'Higher-timeframe trend intact → 15m pullback to 20 EMA → rejection wick entry → continuation',
      instruments: 'CL, GC, NQ',
      timeframes: '15m, 1H',
      sessions: 'Morning, Afternoon',
      riskPerTrade: 0.6,
      category: 'Swing / Intraday',
      rules: mkRules([
        ['Market Context', 'Daily trend up (price > 20D EMA, higher lows)'],
        ['Market Context', 'Pullback is corrective: declining volume, shallow depth (<38.2% retrace)'],
        ['Entry Triggers', '15m bullish rejection at 20 EMA with engulfing close'],
        ['Risk & Sizing', 'Stop below pullback swing low; risk 0.6%'],
        ['Trade Management & Exit', 'Trail stop under each new 15m higher low'],
        ['Trade Management & Exit', 'Exit half into prior high; rest with trail'],
      ]),
    },
  })

  const pbOptions = await db.playbook.create({
    data: {
      name: 'Weekly Consolidation Break (Options)',
      description: 'Buy weekly ATM calls/puts on tight weekly consolidations in mega-cap names ahead of continuation moves.',
      setup: '3+ inside weekly bars contracting range → buy ATM weekly option on daily close through range high/low',
      instruments: 'SPY, AAPL options',
      timeframes: 'Daily',
      sessions: 'Close',
      riskPerTrade: 0.75,
      category: 'Swing',
      rules: mkRules([
        ['Market Context', 'Weekly range contracting 3+ weeks (inside bars)'],
        ['Market Context', 'IV rank below 40 — no inflated premium'],
        ['Entry Triggers', 'Daily close beyond consolidation boundary on above-average volume'],
        ['Risk & Sizing', 'Premium at risk ≤ 0.75% of account; max 5 contracts'],
        ['Trade Management & Exit', 'Take profit at 75%+ gain or 5 trading days, whichever first'],
        ['Trade Management & Exit', 'Cut at 50% premium decay if thesis stagnant'],
      ]),
    },
  })

  const pbCrypto = await db.playbook.create({
    data: {
      name: 'Crypto Momentum Continuation',
      description: 'Ride BTC hourly momentum expansions with pyramid adds, respecting funding and liquidation clusters.',
      setup: '1h EMA stack aligned → breakout of prior 1h high on volume → ride with trailing stop',
      instruments: 'BTCUSD',
      timeframes: '1H, 4H',
      sessions: 'Overnight',
      riskPerTrade: 0.8,
      category: 'Swing',
      rules: mkRules([
        ['Market Context', '1h/4h EMA stack aligned in trade direction'],
        ['Market Context', 'Funding rates not extremely crowded (> 0.05% 8h)'],
        ['Entry Triggers', 'Break of prior 1h swing high/low with volume expansion'],
        ['Risk & Sizing', 'Risk 0.8% base; pyramid add only after 1R move'],
        ['Trade Management & Exit', 'Trail stop below 4h EMA21'],
      ]),
    },
  })

  const PLAYBOOKS = [pbOrb, pbVwap, pbLondon, pbTrend, pbOptions, pbCrypto]
  const PB_BY_TYPE: Record<string, string[]> = {
    future: [pbOrb.id, pbVwap.id, pbTrend.id],
    forex: [pbLondon.id],
    equity: [pbOrb.id, pbTrend.id],
    option: [pbOptions.id],
    crypto: [pbCrypto.id],
  }

  /* tags */
  const tagRecs: Record<string, string> = {}
  for (const [name, color] of TAGS) {
    const t = await db.tag.create({ data: { name, color } })
    tagRecs[name] = t.id
  }

  /* notebook folders */
  const fJournal = await db.notebookFolder.create({ data: { name: 'Daily Journal', icon: 'CalendarDays', sortOrder: 0, isSystem: true } })
  const fTrade = await db.notebookFolder.create({ data: { name: 'Trade Notes', icon: 'LineChart', sortOrder: 1, isSystem: true } })
  const fRecap = await db.notebookFolder.create({ data: { name: 'Sessions Recap', icon: 'NotebookPen', sortOrder: 2, isSystem: true } })
  const fMine = await db.notebookFolder.create({ data: { name: 'My Notes', icon: 'FolderOpen', sortOrder: 3, isSystem: true } })
  await db.notebookFolder.create({ data: { name: 'Research & Ideas', icon: 'Lightbulb', sortOrder: 4 } })

  /* import templates */
  await db.importTemplate.create({
    data: {
      name: 'Tradovate — Futures Round-Trip',
      broker: 'Tradovate',
      mapping: JSON.stringify({ symbol: 'Symbol', side: 'Action', quantity: 'Quantity', entryPrice: 'Price', entryTime: 'DateTime', commission: 'Commission', strategy: 'Tags' }),
    },
  })
  await db.importTemplate.create({
    data: {
      name: 'IBKR Flex — FX Fills',
      broker: 'Interactive Brokers',
      mapping: JSON.stringify({ symbol: 'symbol', side: 'buySell', quantity: 'quantity', entryPrice: 'price', entryTime: 'dateTime', commission: 'commission' }),
    },
  })

  /* workspace settings */
  await db.workspaceKV.create({
    data: {
      key: 'settings',
      value: JSON.stringify({
        timezone: TZ,
        revengeTradeWindowMin: 30,
        maxTradesPerDay: 4,
        defaultAccountId: acctFut.id,
        weeklyReviewDay: 'Sunday',
        checklist: [
          'Markets reviewed pre-session',
          'Key levels drawn',
          'Risk limits set in platform',
          'Playbook scenarios reviewed',
          'No trading during news blackout',
        ],
      }),
    },
  })

  /* ---------------------------- trade generation --------------------------- */
  const nowNy = nyNow()
  const todayY = nowNy.getUTCFullYear()
  const todayM = nowNy.getUTCMonth() + 1
  const todayD = nowNy.getUTCDate()

  const DAYS = 45
  // per-symbol daily anchor prices
  const anchors: Record<string, number[]> = {}
  for (const s of SYMS) {
    const arr: number[] = []
    let p = s.base
    for (let d = 0; d <= DAYS; d++) {
      p += (s.drift / DAYS) * rf(0.3, 1.7)
      arr.push(p)
    }
    anchors[s.sym] = arr
  }

  type TradeSeed = {
    sym: SymDef
    dayIdx: number
    date: Date
    entry: Date
    exit: Date | null
    side: 'LONG' | 'SHORT'
    qty: number
    entryPrice: number
    exitPrice: number | null
    stop: number | null
    target: number | null
    win: boolean | null
    session: string
    style: string
    rating: number
    playbookId: string | null
    setup: string
    mistakesArr: string[]
    tags: string[]
    emotionPre: string
    emotionDuring: string
    emotionPost: string
    marketCondition: string
    notes: string
    lessons: string
    mistakesNext: string
    commission: number
    fees: number
    swap: number
    mae: number
    mfe: number
    plannedRisk: number
    status: 'OPEN' | 'CLOSED' | 'EXPIRED'
    expiredOption: boolean
    chart: string | null
  }

  const trades: TradeSeed[] = []
  const usedNames: Record<string, number> = {}

  const priceOf = (s: SymDef, dayIdx: number) => anchors[s.sym][dayIdx]

  function buildTrade(s: SymDef, dayIdx: number, opts?: { forceOpen?: boolean; forceExpired?: boolean }): TradeSeed {
    const date = zonedTimeToUtc(todayY, todayM, todayD - (DAYS - dayIdx), 12, 0)
    const sess = s.cls === 'crypto' ? pick(['Overnight', 'Morning', 'Midday', 'Afternoon']) : pick(SESSIONS.filter((x) => x !== 'Overnight'))
    const [h0, h1] = SESSION_HOURS[sess]
    const startH = Math.floor(rf(h0, Math.max(h0 + 0.2, h1 - 0.5)))
    const startM = ri(0, 59)
    const entry = zonedTimeToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), startH, startM)
    const side: 'LONG' | 'SHORT' = chance(0.56) ? 'LONG' : 'SHORT'
    const qty = pick(s.qty)
    const dayPrice = priceOf(s, dayIdx)
    const entryPrice = round(dayPrice * (1 + rf(-0.002, 0.002)), s.tick < 0.1 ? 5 : 2)
    const stopDist = rf(s.stopPts[0], s.stopPts[1])
    const dir = side === 'LONG' ? 1 : -1

    // recency bias: recent week performs better
    const winProb = dayIdx >= DAYS - 7 ? 0.56 : 0.46
    const isOpen = !!opts?.forceOpen
    const isExpired = !!opts?.forceExpired
    const win = isOpen || isExpired ? null : chance(winProb)

    let exit: Date | null = null
    let exitPrice: number | null = null
    let rMult = 0
    if (isOpen) {
      exit = null
      exitPrice = null
    } else if (isExpired) {
      const holdH = ri(18, 72)
      exit = new Date(entry.getTime() + holdH * 3600_000)
      exitPrice = 0.05
      rMult = -1
    } else {
      // hold profile → drives the Style taxonomy (Scalping / Day Trade / Swing / Position)
      // crypto & some equities take multi-day swing / position holds (kept inside the past window)
      const multiDay =
        !isOpen && dayIdx <= DAYS - 10 && ((s.cls === 'crypto' && chance(0.85)) || (s.cls === 'equity' && chance(0.12)))
      let holdMin: number
      if (multiDay) {
        holdMin = ri(2, 9) * 24 * 60
      } else if (s.tf === '1h') {
        holdMin = ri(60, 480)
      } else if (s.tf === '15m') {
        holdMin = chance(0.3) ? ri(15, 28) : ri(20, 220)
      } else {
        holdMin = chance(0.35) ? ri(4, 25) : ri(6, 150)
      }
      exit = new Date(entry.getTime() + holdMin * 60_000)
      rMult = win ? rf(0.65, 2.9) * (chance(0.08) ? 1.45 : 1) : -rf(0.35, 1.12)
      exitPrice = round(entryPrice + dir * stopDist * rMult, s.tick < 0.1 ? 5 : 2)
    }

    const stop = round(entryPrice - dir * stopDist, s.tick < 0.1 ? 5 : 2)
    const target = round(entryPrice + dir * stopDist * 2, s.tick < 0.1 ? 5 : 2)
    const plannedRisk = round(stopDist * qty * s.mult, 2)

    const gross = exitPrice != null ? (exitPrice - entryPrice) * dir * qty * s.mult : 0
    const mfe = win || isOpen ? Math.abs(gross) * rf(1.05, 1.55) + plannedRisk * rf(0.05, 0.3) : plannedRisk * rf(0.1, 0.75)
    const mae = win ? plannedRisk * rf(0.1, 0.6) : Math.abs(gross) * rf(1.02, 1.35)

    const mistakesArr: string[] = []
    if (!win && chance(0.45)) mistakesArr.push(pick(MISTAKES))
    if (!win && chance(0.18)) mistakesArr.push(pick(MISTAKES.filter((m) => !mistakesArr.includes(m))))
    if (win && chance(0.12)) mistakesArr.push(pick(['Early exit', 'Late entry', 'Oversized position']))

    const tags: string[] = []
    const adherence = win ? rnd() : rnd() * 0.8
    if (adherence > 0.55) tags.push('Followed Plan')
    if (win && rMult > 2.4) tags.push('Let Winner Run')
    if (rMult > 0 && rMult < 0.8 && win) tags.push('Early Exit')
    if (mistakesArr.includes('Revenge trade')) tags.push('Revenge')
    if (mistakesArr.includes('Overtraded')) tags.push('Overtrade')
    if (chance(0.1)) tags.push('FOMO')
    if (s.cls === 'option' || holdCheck(entry, exit)) tags.push('Scalp')
    if (s.cls === 'crypto') tags.push('Swing')
    if (chance(0.35)) tags.push(chance(0.5) ? 'A+ Setup' : 'B Setup')

    const playbookId = chance(0.85) ? pick(PB_BY_TYPE[s.cls]) : null
    const rating = Math.max(1, Math.min(5, win ? ri(3, 5) : ri(1, 4)))

    const chartMap: Record<string, string> = {
      ES: '/seed/es-5m.png',
      NQ: '/seed/nq-15m.png',
      CL: '/seed/cl-5m.png',
      GC: '/seed/cl-5m.png',
      EURUSD: '/seed/eurusd-15m.png',
      GBPUSD: '/seed/eurusd-15m.png',
      SPY: '/seed/aapl-daily.png',
      AAPL: '/seed/aapl-daily.png',
      'SPY 690C': '/seed/aapl-daily.png',
      'AAPL 280C': '/seed/aapl-daily.png',
      BTCUSD: '/seed/btc-1h.png',
    }

    const noteSamples = [
      'Clean setup — waited for the confirmation candle instead of anticipating. Execution matched the playbook to the letter.',
      'Entered slightly early; the level was valid but I did not wait for the retest. Still managed it per plan.',
      'Thesis invalidated quickly and I respected the stop. Loss is a business expense — no damage done.',
      'Sized a touch above plan because conviction was high; correct process would have been same size as always.',
      'Trailed too tight and got shaken out before the real move. The stop belonged under the swing, not the EMA.',
      'Textbook trade. Levels marked pre-session, entry on the trigger, scale-out at 1R, runner to target.',
    ]

    return {
      sym: s,
      dayIdx,
      date,
      entry,
      exit,
      side,
      qty,
      entryPrice,
      exitPrice,
      stop,
      target,
      win,
      session: sess,
      style: styleOf(entry, exit, s.cls),
      rating,
      playbookId,
      setup: pick([
        'Opening range break',
        'VWAP 2σ fade',
        'EMA pullback continuation',
        'Asian range breakout',
        'Weekly consolidation break',
        'Momentum continuation',
        'Failed breakout reversal',
      ]),
      mistakesArr,
      tags,
      emotionPre: pick(EMOTIONS_PRE),
      emotionDuring: pick(EMOTIONS_DUR),
      emotionPost: pick(EMOTIONS_POST),
      marketCondition: pick(MARKET_COND),
      notes: chance(0.55) ? pick(noteSamples) : '',
      lessons: win ? (chance(0.4) ? 'Patience at the level was the edge. Wait for the same trigger next time.' : '') : chance(0.65) ? pick(['Do not widen stops — the first stop is the best stop.', 'Skip trades when the session context does not match the playbook.', 'Size down after a loss instead of up.', 'Wait for the retest; anticipation costs money.']) : '',
      mistakesNext: !win && chance(0.5) ? pick(['No revenge trades within 30 minutes of a loss.', 'Cap at 3 trades per session.', 'Only A+ setups on option Fridays.', 'Take the partial at 1R without exception.']) : '',
      commission: round(s.commPerUnit * qty * 2, 2),
      fees: round(chance(0.3) ? rf(0.5, 4) : 0, 2),
      swap: s.cls === 'forex' && chance(0.5) ? round(rf(-3.5, 1.2), 2) : 0,
      mae: round(mae, 2),
      mfe: round(mfe, 2),
      plannedRisk,
      status: isOpen ? 'OPEN' : isExpired ? 'EXPIRED' : 'CLOSED',
      expiredOption: isExpired,
      chart: chance(0.55) ? chartMap[s.sym] : null,
    }
  }

  function holdCheck(entry: Date, exit: Date | null) {
    if (!exit) return false
    return exit.getTime() - entry.getTime() < 30 * 60_000
  }

  /** Trading style from holding period: Scalp < 30m, Day < 8h, Swing < 7d, Position beyond. */
  function styleOf(entry: Date, exit: Date | null, cls: string): string {
    if (!exit) return cls === 'crypto' ? 'Swing' : 'Day Trade'
    const mins = (exit.getTime() - entry.getTime()) / 60_000
    if (mins < 30) return 'Scalping'
    if (mins < 8 * 60) return 'Day Trade'
    if (mins < 7 * 24 * 60) return 'Swing'
    return 'Position'
  }

  // daily population
  for (let dayIdx = 0; dayIdx <= DAYS; dayIdx++) {
    const date = zonedTimeToUtc(todayY, todayM, todayD - (DAYS - dayIdx), 12, 0)
    const dow = date.getUTCDay()
    const isWeekend = dow === 0 || dow === 6
    const isRecent = dayIdx >= DAYS - 7

    let n: number
    if (dayIdx === DAYS) n = 2
    else if (isRecent) n = ri(2, 4)
    else if (isWeekend) n = chance(0.5) ? 1 : 0
    else n = chance(0.18) ? 0 : chance(0.5) ? 1 : 2

    for (let k = 0; k < n; k++) {
      // symbol weighting: futures heavier
      const weights = [2.2, 1.4, 1.1, 0.7, 1.2, 0.7, 0.8, 0.7, 0.8, 0.6, 0.9]
      const total = weights.reduce((a, b) => a + b, 0)
      let roll = rnd() * total
      let si = 0
      for (let i = 0; i < SYMS.length; i++) {
        roll -= weights[i]
        if (roll <= 0) {
          si = i
          break
        }
      }
      const s = SYMS[si]
      if (isWeekend && !s.weekend) continue
      trades.push(buildTrade(s, dayIdx, { forceOpen: dayIdx === DAYS && k === 0 }))
    }
  }
  // one expired option + one additional open position
  const optSym = SYMS.find((s) => s.cls === 'option')!
  const expiredTrade = buildTrade(optSym, DAYS - 9, { forceExpired: true })
  trades.push(expiredTrade)
  const btcSym = SYMS.find((s) => s.sym === 'BTCUSD')!
  const openBtc = buildTrade(btcSym, DAYS - 1, { forceOpen: true })
  trades.push(openBtc)

  /* insert trades */
  const inserted: { id: string; seed: TradeSeed }[] = []
  for (const t of trades) {
    const acctId = ACCT[t.sym.acct]
    const key = `${t.entry.toISOString().slice(0, 13)}-${t.sym.sym}`
    usedNames[key] = (usedNames[key] || 0) + 1

    const trade = await db.trade.create({
      data: {
        accountId: acctId,
        symbol: t.sym.sym,
        instrumentClass: t.sym.cls,
        side: t.side,
        quantity: t.qty,
        multiplier: t.sym.mult,
        tickSize: t.sym.tick,
        pipSize: t.sym.pip,
        entryPrice: t.entryPrice,
        exitPrice: t.exitPrice,
        stopLoss: t.stop,
        takeProfit: t.target,
        entryTime: t.entry,
        exitTime: t.exit,
        commission: t.commission,
        fees: t.fees,
        swap: t.swap,
        status: t.status,
        playbookId: t.playbookId,
        session: t.session,
        style: t.style,
        rating: t.rating,
        setup: t.setup,
        mistakes: JSON.stringify(t.mistakesArr),
        marketCondition: t.marketCondition,
        timeframe: t.sym.tf,
        emotionPre: t.emotionPre,
        emotionDuring: t.emotionDuring,
        emotionPost: t.emotionPost,
        lessons: t.lessons,
        mistakesNext: t.mistakesNext,
        notes: t.notes,
        expiredOption: t.expiredOption,
        mae: t.mae,
        mfe: t.mfe,
        plannedRisk: t.plannedRisk,
      },
    })

    // executions
    await db.execution.create({ data: { tradeId: trade.id, time: t.entry, side: t.side === 'LONG' ? 'BUY' : 'SELL', price: t.entryPrice, quantity: t.qty, kind: 'ENTRY', note: 'Initial fill' } })
    if (t.exit && t.status === 'CLOSED') {
      const partial = t.win === true && chance(0.35)
      if (partial) {
        const halfQty = Math.max(1, Math.round(t.qty / 2))
        const firstExit = round((t.exitPrice! + t.entryPrice) / 2, 2)
        await db.execution.create({ data: { tradeId: trade.id, time: new Date(t.exit.getTime() - 5 * 60_000), side: t.side === 'LONG' ? 'SELL' : 'BUY', price: firstExit, quantity: halfQty, kind: 'PARTIAL', note: 'Scale at 1R' } })
        await db.execution.create({ data: { tradeId: trade.id, time: t.exit, side: t.side === 'LONG' ? 'SELL' : 'BUY', price: t.exitPrice!, quantity: t.qty - halfQty, kind: 'EXIT', note: 'Runner exit' } })
      } else {
        await db.execution.create({ data: { tradeId: trade.id, time: t.exit, side: t.side === 'LONG' ? 'SELL' : 'BUY', price: t.exitPrice!, quantity: t.qty, kind: t.win === false && chance(0.5) ? 'STOP' : 'EXIT', note: t.win === false ? 'Stop respected' : 'Target/management exit' } })
      }
    }

    // tags
    for (const name of t.tags) {
      await db.tradeTag.create({ data: { tradeId: trade.id, tagId: tagRecs[name] } }).catch(() => {})
    }

    // chart attachment
    if (t.chart) {
      await db.tradeAttachment.create({
        data: { tradeId: trade.id, name: `${t.sym.sym} ${t.sym.tf} — ${t.session}`, mimeType: 'image/png', size: 0, data: t.chart },
      })
    }

    // rule checks
    if (t.playbookId) {
      const rules = await db.playbookRule.findMany({ where: { playbookId: t.playbookId } })
      for (const r of rules) {
        const passed = t.win === false ? chance(0.62) : chance(0.93)
        await db.tradeRuleCheck.create({ data: { tradeId: trade.id, ruleId: r.id, passed } })
      }
    }

    inserted.push({ id: trade.id, seed: t })
  }

  /* linked trade notes for a few recent trades */
  const recentClosed = inserted.filter((x) => x.seed.status === 'CLOSED' && x.seed.dayIdx >= DAYS - 10).slice(0, 5)
  for (const [i, tr] of recentClosed.entries()) {
    await db.notebookNote.create({
      data: {
        folderId: fTrade.id,
        title: `${tr.seed.sym.sym} ${tr.seed.side} — Post-Mortem`,
        kind: 'trade',
        isFavorite: i === 0,
        tradeId: tr.id,
        contentHtml: `<h2>Trade Review — ${tr.seed.sym.sym} ${tr.seed.side}</h2><p><b>Setup:</b> ${tr.seed.setup} · <b>Style:</b> ${tr.seed.style} · <b>Session:</b> ${tr.seed.session} · <b>Rating:</b> ${tr.seed.rating}/5</p><p>${tr.seed.notes || 'Execution reviewed against the playbook checklist below.'}</p><ul><li>Entry process ${tr.seed.win ? 'followed' : 'partially deviated from'} plan</li><li>${tr.seed.lessons || 'No structural lesson recorded — keep monitoring repeat behaviour.'}</li></ul>`,
        plain: `Trade Review ${tr.seed.sym.sym}`,
      },
    })
  }

  /* daily journals + session recaps */
  const journalDays = inserted
    .map((x) => x.seed)
    .filter((s) => s.status !== 'OPEN')
    .sort((a, b) => b.entry.getTime() - a.entry.getTime())
  const seenDays = new Set<string>()
  let journals = 0
  for (const s of journalDays) {
    if (journals >= 8) break
    const key = s.date.toISOString().slice(0, 10)
    if (seenDays.has(key)) continue
    seenDays.add(key)
    const dayKey = nyDayKey(s.entry)
    await db.notebookNote.create({
      data: {
        folderId: fJournal.id,
        title: `Daily Journal — ${dayKey}`,
        kind: 'daily',
        dayDate: dayKey,
        isFavorite: journals === 0,
        contentHtml: `<h2>Session Journal — ${dayKey}</h2><h3>Pre-Market</h3><p>Reviewed overnight inventory, marked value area and composite key levels. Economic calendar checked — ${chance(0.5) ? 'no high-impact releases during RTH' : 'watching the 10:00 ET data'}.</p><h3>During Session</h3><p>Executed only A/A- setups from the playbooks. Sizing consistent with risk model.</p><h3>Post-Session</h3><p>Journaling complete, screenshots attached to each trade, tomorrow's levels already drafted.</p>`,
        plain: `Session journal ${dayKey}`,
        sessionLog: JSON.stringify([
          { t: '08:30', text: 'Levels marked, playbook scenarios reviewed' },
          { t: '09:30', text: 'RTH open — observing first 15 minutes' },
          { t: '11:30', text: 'Lunch break — flat, no positions' },
          { t: '16:00', text: 'Journal + screenshots complete' },
        ]),
      },
    })
    journals++
  }

  await db.notebookNote.create({
    data: {
      folderId: fRecap.id,
      title: 'Weekly Recap — Discipline Focus',
      kind: 'recap',
      isFavorite: true,
      contentHtml: `<h2>Weekly Recap</h2><p>Focus of the week: <b>process over P&L</b>.</p><h3>What Worked</h3><ul><li>Waiting for the 15m opening range to complete before entries</li><li>Taking the 1R partial without hesitation</li><li>Stopping for the day after 3 trades</li></ul><h3>What Needs Work</h3><ul><li>One revenge sequence after the first stop-out</li><li>Options entries slightly oversized vs playbook risk</li></ul><h3>Next Week Commitments</h3><p>Max 3 trades/day, zero trades outside playbook contexts, screenshots before entry.</p>`,
      plain: 'Weekly recap discipline focus',
    },
  })
  await db.notebookNote.create({
    data: {
      folderId: fMine.id,
      title: 'Playbook Refinement Notes',
      kind: 'note',
      contentHtml: `<h2>Ideas Under Research</h2><ul><li>ORB success rate improves when overnight inventory is short — track this filter explicitly next month.</li><li>VWAP fades work best when VIX term structure is in contango.</li><li>Consider cutting crypto size during funding spikes above 0.08%.</li></ul>`,
      plain: 'Playbook refinement notes',
    },
  })

  /* templates */
  await db.notebookNote.create({
    data: {
      folderId: fMine.id,
      title: 'Template — Daily Review',
      kind: 'note',
      isTemplate: true,
      contentHtml: `<h2>Daily Review</h2><h3>Pre-Session Prep</h3><p>[Levels, catalysts, bias]</p><h3>Execution Quality</h3><p>[Adherence to playbook, sizing, timing]</p><h3>Emotional State</h3><p>[Calm / tilted / neutral — triggers]</p><h3>One Improvement for Tomorrow</h3><p>[Single actionable item]</p>`,
      plain: 'Daily review template',
    },
  })
  await db.notebookNote.create({
    data: {
      folderId: fMine.id,
      title: 'Template — Trade Post-Mortem',
      kind: 'note',
      isTemplate: true,
      contentHtml: `<h2>Trade Post-Mortem</h2><p><b>Symbol / Direction / Date:</b> [ ]</p><h3>Thesis</h3><p>[Why was this trade supposed to work?]</p><h3>Execution vs Plan</h3><p>[Deviations]</p><h3>Outcome & R</h3><p>[Result]</p><h3>Lesson</h3><p>[Repeatable takeaway]</p>`,
      plain: 'Trade post-mortem template',
    },
  })
  await db.notebookNote.create({
    data: {
      folderId: fMine.id,
      title: 'Template — Session Log',
      kind: 'note',
      isTemplate: true,
      contentHtml: `<h2>Session Log</h2><p>Timestamped entries captured during the session. Keep it short and factual.</p>`,
      plain: 'Session log template',
      sessionLog: JSON.stringify([{ t: '—', text: '[timestamped entries added during session]' }]),
    },
  })

  const counts = {
    trades: await db.trade.count(),
    executions: await db.execution.count(),
    notes: await db.notebookNote.count(),
    playbooks: await db.playbook.count(),
    attachments: await db.tradeAttachment.count(),
    ruleChecks: await db.tradeRuleCheck.count(),
  }
  console.log('Seed complete:', counts)
}

function nyDayKey(d: Date): string {
  const off = tzOffsetMinutes(d, TZ)
  const ny = new Date(d.getTime() + off * 60000)
  const y = ny.getUTCFullYear()
  const m = String(ny.getUTCMonth() + 1).padStart(2, '0')
  const day = String(ny.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
