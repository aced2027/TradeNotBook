/**
 * Meridian Desk — instrument catalog used by the Log Trade modal to prefill
 * multiplier / tick / pip conventions.
 */
import type { InstrumentClass } from './types'

export interface InstrumentPreset {
  symbol: string
  label: string
  cls: InstrumentClass
  multiplier: number
  tickSize: number
  pipSize: number
}

export const INSTRUMENT_PRESETS: InstrumentPreset[] = [
  { symbol: 'ES', label: 'E-mini S&P 500', cls: 'future', multiplier: 50, tickSize: 0.25, pipSize: 0 },
  { symbol: 'NQ', label: 'E-mini Nasdaq 100', cls: 'future', multiplier: 20, tickSize: 0.25, pipSize: 0 },
  { symbol: 'CL', label: 'Crude Oil', cls: 'future', multiplier: 1000, tickSize: 0.01, pipSize: 0 },
  { symbol: 'GC', label: 'Gold', cls: 'future', multiplier: 100, tickSize: 0.1, pipSize: 0 },
  { symbol: 'EURUSD', label: 'Euro / USD', cls: 'forex', multiplier: 100000, tickSize: 0.00001, pipSize: 0.0001 },
  { symbol: 'GBPUSD', label: 'Pound / USD', cls: 'forex', multiplier: 100000, tickSize: 0.00001, pipSize: 0.0001 },
  { symbol: 'SPY', label: 'SPDR S&P 500 ETF', cls: 'equity', multiplier: 1, tickSize: 0.01, pipSize: 0 },
  { symbol: 'AAPL', label: 'Apple Inc.', cls: 'equity', multiplier: 1, tickSize: 0.01, pipSize: 0 },
  { symbol: 'TSLA', label: 'Tesla Inc.', cls: 'equity', multiplier: 1, tickSize: 0.01, pipSize: 0 },
  { symbol: 'BTCUSD', label: 'Bitcoin', cls: 'crypto', multiplier: 1, tickSize: 0.5, pipSize: 0 },
  { symbol: 'ETHUSD', label: 'Ethereum', cls: 'crypto', multiplier: 1, tickSize: 0.5, pipSize: 0 },
]

export function lookupPreset(symbol: string): InstrumentPreset | null {
  const s = symbol.trim().toUpperCase()
  return INSTRUMENT_PRESETS.find((p) => p.symbol === s) ?? null
}

export const TIMEFRAME_OPTIONS = ['1m', '2m', '5m', '15m', '30m', '1h', '4h', 'Daily', 'Weekly']

export const SETUP_OPTIONS = [
  'Opening range break',
  'VWAP 2σ fade',
  'EMA pullback continuation',
  'Asian range breakout',
  'Weekly consolidation break',
  'Momentum continuation',
  'Failed breakout reversal',
  'Gap fill',
  'Trend day pullback',
]
