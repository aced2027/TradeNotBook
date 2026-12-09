/**
 * TradeNotBook — Lot Size Calculator engine.
 * Comprehensive instrument catalog (forex majors/crosses/exotics, futures,
 * micro futures, crypto, US/IN stocks, indices) + pure position-sizing math.
 *
 * Core model — every instrument reduces to:
 *   valuePerPriceMovePerLot (quote ccy) = multiplier
 *   converted to the account currency with live FX rates:
 *   quoteToAccount = rates[account] / rates[quote]
 *   lots = riskAmount / (stopDistance × multiplier × quoteToAccount)
 */

import type { InstrumentClass } from './types'

export interface CalcInstrument {
  symbol: string
  name: string
  group: string
  klass: InstrumentClass
  contractSize: number // units per 1 lot (forex 100k, everything else 1)
  multiplier: number // quote-ccy value of a 1.0 price move per lot
  tickSize: number // minimum price increment
  pipSize: number // forex pip size (0 for non-forex)
  quoteCurrency: string
  baseCurrency: string
  swapPoints: number // typical broker overnight swap, points per lot per night
}

/* --------------------------------- forex ---------------------------------- */

const FX_MAJOR: [string, string, string, string][] = [
  // [symbol, name, base, quote]
  ['EURUSD', 'Euro / US Dollar', 'EUR', 'USD'],
  ['GBPUSD', 'British Pound / US Dollar', 'GBP', 'USD'],
  ['USDJPY', 'US Dollar / Japanese Yen', 'USD', 'JPY'],
  ['USDCHF', 'US Dollar / Swiss Franc', 'USD', 'CHF'],
  ['AUDUSD', 'Australian Dollar / US Dollar', 'AUD', 'USD'],
  ['USDCAD', 'US Dollar / Canadian Dollar', 'USD', 'CAD'],
  ['NZDUSD', 'New Zealand Dollar / US Dollar', 'NZD', 'USD'],
]

const FX_CROSS: [string, string, string, string][] = [
  ['EURGBP', 'Euro / British Pound', 'EUR', 'GBP'],
  ['EURJPY', 'Euro / Japanese Yen', 'EUR', 'JPY'],
  ['EURCHF', 'Euro / Swiss Franc', 'EUR', 'CHF'],
  ['EURAUD', 'Euro / Australian Dollar', 'EUR', 'AUD'],
  ['EURCAD', 'Euro / Canadian Dollar', 'EUR', 'CAD'],
  ['EURNZD', 'Euro / New Zealand Dollar', 'EUR', 'NZD'],
  ['GBPJPY', 'British Pound / Japanese Yen', 'GBP', 'JPY'],
  ['GBPCHF', 'British Pound / Swiss Franc', 'GBP', 'CHF'],
  ['GBPAUD', 'British Pound / Australian Dollar', 'GBP', 'AUD'],
  ['GBPCAD', 'British Pound / Canadian Dollar', 'GBP', 'CAD'],
  ['GBPNZD', 'British Pound / New Zealand Dollar', 'GBP', 'NZD'],
  ['AUDJPY', 'Australian Dollar / Japanese Yen', 'AUD', 'JPY'],
  ['AUDCHF', 'Australian Dollar / Swiss Franc', 'AUD', 'CHF'],
  ['AUDCAD', 'Australian Dollar / Canadian Dollar', 'AUD', 'CAD'],
  ['AUDNZD', 'Australian Dollar / New Zealand Dollar', 'AUD', 'NZD'],
  ['NZDJPY', 'New Zealand Dollar / Japanese Yen', 'NZD', 'JPY'],
  ['NZDCAD', 'New Zealand Dollar / Canadian Dollar', 'NZD', 'CAD'],
  ['NZDCHF', 'New Zealand Dollar / Swiss Franc', 'NZD', 'CHF'],
  ['CADJPY', 'Canadian Dollar / Japanese Yen', 'CAD', 'JPY'],
  ['CADCHF', 'Canadian Dollar / Swiss Franc', 'CAD', 'CHF'],
  ['CHFJPY', 'Swiss Franc / Japanese Yen', 'CHF', 'JPY'],
]

const FX_EXOTIC: [string, string, string, string][] = [
  ['USDINR', 'US Dollar / Indian Rupee', 'USD', 'INR'],
  ['USDMXN', 'US Dollar / Mexican Peso', 'USD', 'MXN'],
  ['USDBRL', 'US Dollar / Brazilian Real', 'USD', 'BRL'],
  ['USDZAR', 'US Dollar / South African Rand', 'USD', 'ZAR'],
  ['USDTRY', 'US Dollar / Turkish Lira', 'USD', 'TRY'],
  ['USDSEK', 'US Dollar / Swedish Krona', 'USD', 'SEK'],
  ['USDNOK', 'US Dollar / Norwegian Krone', 'USD', 'NOK'],
  ['USDDKK', 'US Dollar / Danish Krone', 'USD', 'DKK'],
  ['USDPLN', 'US Dollar / Polish Zloty', 'USD', 'PLN'],
  ['USDSGD', 'US Dollar / Singapore Dollar', 'USD', 'SGD'],
  ['USDHKD', 'US Dollar / Hong Kong Dollar', 'USD', 'HKD'],
  ['USDCNH', 'US Dollar / Chinese Yuan (offshore)', 'USD', 'CNH'],
  ['EURPLN', 'Euro / Polish Zloty', 'EUR', 'PLN'],
  ['EURTRY', 'Euro / Turkish Lira', 'EUR', 'TRY'],
  ['EURSEK', 'Euro / Swedish Krona', 'EUR', 'SEK'],
  ['EURNOK', 'Euro / Norwegian Krone', 'EUR', 'NOK'],
]

function fx(
  pair: [string, string, string, string],
  group: string,
  swapPoints: number,
): CalcInstrument {
  const [symbol, name, base, quote] = pair
  const pipSize = quote === 'JPY' || quote === 'INR' ? 0.01 : 0.0001
  return {
    symbol,
    name,
    group,
    klass: 'forex',
    contractSize: 100_000,
    multiplier: 100_000,
    tickSize: pipSize / 10,
    pipSize,
    quoteCurrency: quote,
    baseCurrency: base,
    swapPoints,
  }
}

/* -------------------------------- futures --------------------------------- */

/** [symbol, name, multiplier, tickSize] — tick value = multiplier × tickSize (USD) */
const FUTURES: [string, string, number, number][] = [
  ['ES', 'E-mini S&P 500', 50, 0.25],
  ['NQ', 'E-mini Nasdaq 100', 20, 0.25],
  ['YM', 'E-mini Dow Jones', 5, 1],
  ['RTY', 'E-mini Russell 2000', 50, 0.1],
  ['MES', 'Micro E-mini S&P 500', 5, 0.25],
  ['MNQ', 'Micro E-mini Nasdaq 100', 2, 0.25],
  ['MYM', 'Micro E-mini Dow', 0.5, 1],
  ['M2K', 'Micro E-mini Russell 2000', 5, 0.1],
  ['CL', 'Crude Oil (WTI)', 1000, 0.01],
  ['QM', 'Micro Crude Oil', 100, 0.01],
  ['GC', 'Gold Futures', 100, 0.1],
  ['MGC', 'Micro Gold', 10, 0.1],
  ['SI', 'Silver Futures', 5000, 0.005],
  ['HG', 'Copper Futures', 25_000, 0.0005],
  ['NG', 'Natural Gas', 10_000, 0.001],
  ['ZN', '10-Year T-Note', 1000, 0.015625],
  ['ZB', '30-Year T-Bond', 1000, 0.03125],
  ['ZF', '5-Year T-Note', 1000, 0.0078125],
  ['6E', 'Euro FX Futures', 125_000, 0.00005],
  ['6B', 'British Pound Futures', 62_500, 0.0001],
  ['6J', 'Japanese Yen Futures', 12_500_000, 0.0000005],
  ['6A', 'Australian Dollar Futures', 100_000, 0.0001],
  ['6C', 'Canadian Dollar Futures', 100_000, 0.00005],
]

/* --------------------------------- crypto --------------------------------- */

const CRYPTO: [string, string, number][] = [
  // [symbol, name, tickSize]
  ['BTCUSD', 'Bitcoin', 0.01],
  ['ETHUSD', 'Ethereum', 0.01],
  ['SOLUSD', 'Solana', 0.01],
  ['XRPUSD', 'XRP', 0.0001],
  ['BNBUSD', 'BNB', 0.01],
  ['ADAUSD', 'Cardano', 0.0001],
  ['DOGEUSD', 'Dogecoin', 0.00001],
  ['LTCUSD', 'Litecoin', 0.01],
  ['AVAXUSD', 'Avalanche', 0.01],
  ['LINKUSD', 'Chainlink', 0.001],
]

/* --------------------------------- stocks --------------------------------- */

const STOCKS: [string, string, string][] = [
  // [symbol, name, quote ccy]
  ['AAPL', 'Apple Inc.', 'USD'],
  ['MSFT', 'Microsoft Corp.', 'USD'],
  ['NVDA', 'NVIDIA Corp.', 'USD'],
  ['TSLA', 'Tesla Inc.', 'USD'],
  ['AMZN', 'Amazon.com Inc.', 'USD'],
  ['GOOGL', 'Alphabet Inc.', 'USD'],
  ['META', 'Meta Platforms', 'USD'],
  ['SPY', 'SPDR S&P 500 ETF', 'USD'],
  ['QQQ', 'Invesco QQQ ETF', 'USD'],
  ['RELIANCE', 'Reliance Industries', 'INR'],
  ['TCS', 'Tata Consultancy Services', 'INR'],
  ['INFY', 'Infosys Ltd.', 'INR'],
  ['HDFCBANK', 'HDFC Bank Ltd.', 'INR'],
  ['ICICIBANK', 'ICICI Bank Ltd.', 'INR'],
  ['SBIN', 'State Bank of India', 'INR'],
]

/* --------------------------------- indices -------------------------------- */

const INDICES: [string, string, string][] = [
  // [symbol, name, quote ccy] — 1 unit per index point per lot
  ['US30', 'Dow Jones 30', 'USD'],
  ['US500', 'S&P 500', 'USD'],
  ['NAS100', 'Nasdaq 100', 'USD'],
  ['US2000', 'Russell 2000', 'USD'],
  ['GER40', 'DAX 40', 'EUR'],
  ['UK100', 'FTSE 100', 'GBP'],
  ['JP225', 'Nikkei 225', 'JPY'],
  ['IND50', 'Nifty 50', 'INR'],
]

/* ------------------------------ catalog export ----------------------------- */

export const CALC_INSTRUMENTS: CalcInstrument[] = [
  ...FX_MAJOR.map((p) => fx(p, 'Forex Majors', -2.5)),
  ...FX_CROSS.map((p) => fx(p, 'Forex Crosses', -3.5)),
  ...FX_EXOTIC.map((p) => fx(p, 'Forex Exotics', -12)),
  ...FUTURES.map(([symbol, name, multiplier, tickSize]) => ({
    symbol,
    name,
    group: 'Futures',
    klass: 'future' as InstrumentClass,
    contractSize: 1,
    multiplier,
    tickSize,
    pipSize: 0,
    quoteCurrency: 'USD',
    baseCurrency: 'USD',
    swapPoints: 0, // exchange-traded — no overnight swap
  })),
  ...CRYPTO.map(([symbol, name, tickSize]) => ({
    symbol,
    name,
    group: 'Crypto',
    klass: 'crypto' as InstrumentClass,
    contractSize: 1,
    multiplier: 1,
    tickSize,
    pipSize: 0,
    quoteCurrency: 'USD',
    baseCurrency: symbol.replace('USD', ''),
    swapPoints: -30,
  })),
  ...STOCKS.map(([symbol, name, quote]) => ({
    symbol,
    name,
    group: 'Stocks',
    klass: 'equity' as InstrumentClass,
    contractSize: 1,
    multiplier: 1,
    tickSize: 0.01,
    pipSize: 0,
    quoteCurrency: quote,
    baseCurrency: quote,
    swapPoints: 0,
  })),
  ...INDICES.map(([symbol, name, quote]) => ({
    symbol,
    name,
    group: 'Indices',
    klass: 'equity' as InstrumentClass,
    contractSize: 1,
    multiplier: 1,
    tickSize: 0.01,
    pipSize: 0,
    quoteCurrency: quote,
    baseCurrency: quote,
    swapPoints: -10,
  })),
]

export const CALC_GROUPS = [...new Set(CALC_INSTRUMENTS.map((i) => i.group))]

export function findCalcInstrument(symbol: string): CalcInstrument | null {
  const s = symbol.trim().toUpperCase()
  return CALC_INSTRUMENTS.find((i) => i.symbol === s) ?? null
}

/** Units vocabulary per instrument class. */
export function sizeUnit(inst: CalcInstrument): string {
  switch (inst.klass) {
    case 'forex':
      return 'standard lots'
    case 'future':
      return 'contracts'
    case 'crypto':
      return inst.baseCurrency || 'coins'
    default:
      return inst.group === 'Indices' ? 'lots' : 'shares'
  }
}

/** Sensible rounding for the "safe size" suggestion. */
export function safeRoundSize(lots: number, inst: CalcInstrument): number {
  if (inst.klass === 'forex') return Math.floor(lots * 100) / 100
  if (inst.klass === 'future') return Math.floor(lots)
  if (inst.klass === 'crypto') return Math.floor(lots * 1000) / 1000
  if (inst.group === 'Indices') return Math.floor(lots * 100) / 100
  return Math.floor(lots) // whole shares
}

/* ------------------------------ fx rate engine ----------------------------- */

export const ACCOUNT_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'CHF', 'SGD', 'HKD', 'SEK', 'NOK', 'DKK', 'PLN', 'MXN', 'ZAR', 'TRY', 'CNH',
]

/** Embedded fallback (approximate, late-2026) used only when the live API is unreachable. */
export const FALLBACK_RATES: Record<string, number> = {
  USD: 1, EUR: 0.924, GBP: 0.771, INR: 93.1, JPY: 160.7, AUD: 1.53, CAD: 1.36,
  CHF: 0.852, SGD: 1.34, HKD: 7.78, SEK: 10.4, NOK: 10.9, DKK: 6.89, PLN: 3.98,
  MXN: 17.6, ZAR: 18.2, TRY: 38.5, CNH: 7.15, BRL: 5.8,
}

export function quoteToAccountRate(
  rates: Record<string, number>,
  quote: string,
  account: string,
): number {
  if (quote === account) return 1
  const rQuote = rates[quote]
  const rAccount = rates[account]
  if (!rQuote || !rAccount) return 1
  return rAccount / rQuote
}

/* -------------------------------- calculator ------------------------------- */

/** Position notional value in the account currency. */
export function notionalValue(
  inst: CalcInstrument,
  lots: number,
  price: number,
  account: string,
  rates: Record<string, number>,
): number {
  if (inst.klass === 'forex') {
    // units of base currency converted at the live base→account rate
    // (price is not used — the live rate already prices the base currency)
    return lots * inst.contractSize * quoteToAccountRate(rates, inst.baseCurrency, account)
  }
  // futures / indices use the point multiplier; crypto & stocks have 1×
  return lots * inst.contractSize * price * inst.multiplier * quoteToAccountRate(rates, inst.quoteCurrency, account)
}

export interface CalcResult {
  lots: number
  riskAmount: number
  stopDistance: number
  stopPips: number | null // forex pips or futures ticks
  valuePerPipPerLot: number // account ccy (per pip / per tick / per $1 move)
  units: number
  notional: number // account ccy
  safeLots: number
}

export function computeLotSize(args: {
  inst: CalcInstrument
  balance: number
  riskPct: number
  entry: number
  stop: number
  account: string
  rates: Record<string, number>
}): CalcResult {
  const { inst, balance, riskPct, entry, stop, account, rates } = args
  const q2a = quoteToAccountRate(rates, inst.quoteCurrency, account)
  const valuePerMove = inst.multiplier * q2a // per 1.0 price move per lot
  const riskAmount = (balance * riskPct) / 100
  const stopDistance = Math.abs(entry - stop)
  const lots = stopDistance > 0 ? riskAmount / (stopDistance * valuePerMove) : 0

  const isJpyStyle = inst.pipSize > 0
  const perUnit = isJpyStyle ? inst.pipSize : inst.tickSize
  const stopUnits = perUnit > 0 ? stopDistance / perUnit : 0

  return {
    lots,
    riskAmount,
    stopDistance,
    stopPips: stopUnits > 0 ? stopUnits : null,
    valuePerPipPerLot: perUnit > 0 ? perUnit * valuePerMove : valuePerMove,
    units: lots * inst.contractSize,
    notional: notionalValue(inst, lots, entry, account, rates),
    safeLots: safeRoundSize(lots, inst),
  }
}

export function computePnl(args: {
  inst: CalcInstrument
  side: 'buy' | 'sell'
  entry: number
  exit: number
  lots: number
  account: string
  rates: Record<string, number>
}): { pnl: number; grossMove: number; valuePerMovePerLot: number } {
  const { inst, side, entry, exit, lots, account, rates } = args
  const q2a = quoteToAccountRate(rates, inst.quoteCurrency, account)
  const valuePerMovePerLot = inst.multiplier * q2a
  const dir = side === 'buy' ? 1 : -1
  const grossMove = (exit - entry) * dir
  return { pnl: grossMove * lots * valuePerMovePerLot, grossMove, valuePerMovePerLot }
}

export function computeSwap(args: {
  inst: CalcInstrument
  swapPoints: number
  lots: number
  nights: number
  account: string
  rates: Record<string, number>
}): { fee: number; pointValuePerLot: number } {
  const { inst, swapPoints, lots, nights, account, rates } = args
  const q2a = quoteToAccountRate(rates, inst.quoteCurrency, account)
  const pointValuePerLot = inst.tickSize * inst.multiplier * q2a
  return { fee: swapPoints * pointValuePerLot * lots * nights, pointValuePerLot }
}

export function computeMargin(args: {
  inst: CalcInstrument
  lots: number
  entry: number
  leverage: number
  account: string
  rates: Record<string, number>
}): { margin: number; notional: number } {
  const { inst, lots, entry, leverage, account, rates } = args
  const notional = notionalValue(inst, lots, entry, account, rates)
  return { margin: notional / leverage, notional }
}

/** Currency formatter for the calculator result panel. */
export function fmtMoney(value: number, currency: string, maxDigits = 2): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: maxDigits,
      minimumFractionDigits: value !== 0 && Math.abs(value) < 1 ? Math.min(4, maxDigits + 2) : Math.min(2, maxDigits),
    }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}
