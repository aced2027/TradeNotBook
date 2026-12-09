'use client'

/**
 * TradeNotBook — Lot Size Calculator view.
 * Four tabs matching the reference design: Lot Size · Profit / Loss · Swap ·
 * Margin. Left column collects inputs, right column shows the tall result
 * card. Every instrument (forex pairs, futures, crypto, stocks, indices) is
 * supported with live FX conversion into the selected account currency.
 */

import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Calculator as CalcIcon,
  Check,
  ChevronsUpDown,
  Info,
  Minus,
  Plus,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import {
  CALC_GROUPS,
  CALC_INSTRUMENTS,
  ACCOUNT_CURRENCIES,
  computeLotSize,
  computeMargin,
  computePnl,
  computeSwap,
  findCalcInstrument,
  fmtMoney,
  safeRoundSize,
  sizeUnit,
  type CalcInstrument,
} from '@/lib/meridian/lotsize'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

const DISCLAIMER =
  'The results from this calculator are for informational purposes only and may differ from actual outcomes due to market conditions. Please use caution and consider professional advice before making trading decisions.'

const LOT_CHIPS = [0.01, 0.1, 0.5, 1, 2]

const LEVERAGES = [10, 20, 30, 50, 100, 200, 500]

/* -------------------------------- fx rates -------------------------------- */

interface RatesState {
  rates: Record<string, number>
  live: boolean
  updatedAt: string | null
  warning: string | null
}

function useFxRates(): RatesState {
  const [state, setState] = useState<RatesState>({
    rates: {},
    live: false,
    updatedAt: null,
    warning: 'Loading live FX rates…',
  })
  useEffect(() => {
    let cancelled = false
    fetch('/api/fx-rates')
      .then((r) => r.json())
      .then((d: { ok?: boolean; live?: boolean; rates?: Record<string, number>; updatedAt?: string | null; warning?: string | null }) => {
        if (cancelled) return
        if (d.ok && d.rates) {
          setState({
            rates: d.rates,
            live: Boolean(d.live),
            updatedAt: d.updatedAt ?? null,
            warning: d.warning ?? null,
          })
        } else {
          setState((s) => ({ ...s, warning: 'FX rates unavailable — cross-currency results may be approximate.' }))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState((s) => ({ ...s, warning: 'FX rates unavailable — cross-currency results may be approximate.' }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [])
  return state
}

/* ------------------------------ shared pieces ------------------------------ */

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p>}
    </div>
  )
}

function NumberInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  min = 0,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  ariaLabel: string
  min?: number
}) {
  return (
    <Input
      type="number"
      inputMode="decimal"
      value={value}
      min={min}
      step="any"
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 bg-background"
    />
  )
}

function InstrumentPicker({
  value,
  onChange,
}: {
  value: CalcInstrument | null
  onChange: (i: CalcInstrument) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full h-10 justify-between font-normal bg-background"
        >
          {value ? (
            <span className="flex items-center gap-2 min-w-0">
              <span className="font-semibold">{value.symbol}</span>
              <span className="text-muted-foreground truncate text-xs">{value.name}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Select Instrument</span>
          )}
          <ChevronsUpDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[340px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search instrument…" />
          <CommandList>
            <CommandEmpty>No instrument found.</CommandEmpty>
            {CALC_GROUPS.map((group) => (
              <CommandGroup key={group} heading={group}>
                {CALC_INSTRUMENTS.filter((i) => i.group === group).map((inst) => (
                  <CommandItem
                    key={inst.symbol}
                    value={`${inst.symbol} ${inst.name}`}
                    onSelect={() => {
                      onChange(inst)
                      setOpen(false)
                    }}
                  >
                    <Check className={cn('h-3.5 w-3.5 mr-1', value?.symbol === inst.symbol ? 'opacity-100' : 'opacity-0')} />
                    <span className="font-semibold text-xs w-20 shrink-0">{inst.symbol}</span>
                    <span className="text-xs text-muted-foreground truncate">{inst.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function LotStepper({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const num = parseFloat(value) || 0
  const step = (dir: 1 | -1) => {
    const next = Math.max(0, Math.round((num + dir * 0.01) * 100) / 100)
    onChange(String(next))
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => step(-1)} aria-label="Decrease lot size">
          <Minus className="h-4 w-4" />
        </Button>
        <Input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Lot size"
          className="h-10 text-center font-display font-bold text-base bg-background"
        />
        <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => step(1)} aria-label="Increase lot size">
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        {LOT_CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(String(c))}
            className={cn(
              'h-7 px-2.5 rounded-md border text-xs font-semibold num transition-colors',
              parseFloat(value) === c
                ? 'border-foreground bg-foreground text-background'
                : 'border-border text-muted-foreground hover:text-foreground hover:bg-accent',
            )}
          >
            {c}
          </button>
        ))}
      </div>
    </div>
  )
}

function BuySellToggle({ value, onChange }: { value: 'buy' | 'sell'; onChange: (v: 'buy' | 'sell') => void }) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as 'buy' | 'sell')}
      className="grid grid-cols-2 gap-2 w-full"
    >
      <ToggleGroupItem
        value="buy"
        aria-label="Buy"
        className={cn('h-10 gap-1.5 data-[state=on]:bg-emerald-500/15 data-[state=on]:text-emerald-600 dark:data-[state=on]:text-emerald-400 data-[state=on]:border-emerald-500/50 border')}
      >
        <ArrowUp className="h-3.5 w-3.5" /> Buy
      </ToggleGroupItem>
      <ToggleGroupItem
        value="sell"
        aria-label="Sell"
        className={cn('h-10 gap-1.5 data-[state=on]:bg-rose-500/15 data-[state=on]:text-rose-600 dark:data-[state=on]:text-rose-400 data-[state=on]:border-rose-500/50 border')}
      >
        <ArrowDown className="h-3.5 w-3.5" /> Sell
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

function ResultCard({
  label,
  calculated,
  children,
  hint = 'Enter values and click Calculate',
}: {
  label: string
  calculated: boolean
  children: React.ReactNode
  hint?: string
}) {
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden flex flex-col">
      <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 p-6 min-h-[260px]">
        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </div>
        {calculated ? (
          children
        ) : (
          <>
            <div className="font-display text-4xl font-extrabold text-muted-foreground/30">—</div>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </>
        )}
      </div>
    </div>
  )
}

function DetailRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-border/60 last:border-0">
      <span className="text-[11px] text-muted-foreground">{k}</span>
      <span className="text-xs font-semibold num text-right">{v}</span>
    </div>
  )
}

/* ------------------------------- main view -------------------------------- */

export function CalculatorView() {
  const fx = useFxRates()
  const [tab, setTab] = useState('lot-size')

  return (
    <div className="flex-1 overflow-y-auto meridian-scroll p-3 sm:p-4 lg:p-6 space-y-4">
      {/* header row */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-lg font-bold leading-tight flex items-center gap-2">
            <CalcIcon className="h-4 w-4 text-muted-foreground" />
            Lot Size Calculator
          </h1>
          <p className="text-xs text-muted-foreground">
            Forex · Futures · Crypto · Stocks · Indices — sized to your risk
          </p>
        </div>
        <Badge variant="secondary" className="gap-1.5 text-[11px] font-medium">
          <span className={cn('h-1.5 w-1.5 rounded-full', fx.live ? 'bg-emerald-500' : 'bg-amber-500')} />
          {fx.live ? 'Live FX rates' : 'Fallback FX rates'}
          {fx.updatedAt ? ` · ${fx.updatedAt.slice(0, 16)}` : ''}
        </Badge>
      </div>

      {fx.warning && (
        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
          <Info className="h-3 w-3 shrink-0" /> {fx.warning}
        </p>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="lot-size" className="text-xs px-3">Lot Size</TabsTrigger>
          <TabsTrigger value="pnl" className="text-xs px-3">Profit / Loss</TabsTrigger>
          <TabsTrigger value="swap" className="text-xs px-3">Swap</TabsTrigger>
          <TabsTrigger value="margin" className="text-xs px-3">Margin</TabsTrigger>
        </TabsList>

        <TabsContent value="lot-size" forceMount className="mt-4 data-[state=inactive]:hidden">
          <LotSizeTab fx={fx} />
        </TabsContent>
        <TabsContent value="pnl" forceMount className="mt-4 data-[state=inactive]:hidden">
          <PnlTab fx={fx} />
        </TabsContent>
        <TabsContent value="swap" forceMount className="mt-4 data-[state=inactive]:hidden">
          <SwapTab fx={fx} />
        </TabsContent>
        <TabsContent value="margin" forceMount className="mt-4 data-[state=inactive]:hidden">
          <MarginTab fx={fx} />
        </TabsContent>
      </Tabs>

      <p className="text-[11px] text-muted-foreground leading-relaxed max-w-3xl border-t border-border pt-3">
        {DISCLAIMER}
      </p>
    </div>
  )
}

/* ------------------------------- Lot Size tab ------------------------------ */

function LotSizeTab({ fx }: { fx: RatesState }) {
  const [balance, setBalance] = useState('')
  const [riskPct, setRiskPct] = useState('')
  const [account, setAccount] = useState('USD')
  const [inst, setInst] = useState<CalcInstrument | null>(null)
  const [entry, setEntry] = useState('')
  const [stop, setStop] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ReturnType<typeof computeLotSize> | null>(null)

  const reset = () => {
    setBalance(''); setRiskPct(''); setInst(null); setEntry(''); setStop('')
    setError(null); setResult(null)
  }

  const calculate = () => {
    setError(null)
    const b = parseFloat(balance)
    const r = parseFloat(riskPct)
    const e = parseFloat(entry)
    const s = parseFloat(stop)
    if (!inst) return setError('Select an instrument.')
    if (!Number.isFinite(b) || b <= 0) return setError('Enter a valid account balance.')
    if (!Number.isFinite(r) || r <= 0 || r > 100) return setError('Enter a risk percentage between 0 and 100.')
    if (!Number.isFinite(e) || e <= 0) return setError('Enter a valid entry price.')
    if (!Number.isFinite(s) || s <= 0) return setError('Enter a valid stop-loss price.')
    if (e === s) return setError('Entry and stop prices cannot be the same.')
    setResult(computeLotSize({ inst, balance: b, riskPct: r, entry: e, stop: s, account, rates: fx.rates }))
  }

  const unit = result && inst ? sizeUnit(inst) : ''

  return (
    <CalcShell
      title="Lot Size"
      subtitle="Find the optimal lot size for your risk and account balance."
      onReset={reset}
      onCalculate={calculate}
      error={error}
      result={
        <ResultCard label="Lot Size" calculated={!!result}>
          {result && inst && (
            <>
              <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight break-all">
                {result.lots >= 100 ? result.lots.toFixed(1) : result.lots >= 1 ? result.lots.toFixed(3) : result.lots.toFixed(4)}
              </div>
              <div className="text-xs text-muted-foreground">{unit}</div>
              <div className="mt-4 w-full text-left space-y-0.5">
                <DetailRow k="Risk amount" v={fmtMoney(result.riskAmount, account)} />
                <DetailRow
                  k={inst.pipSize > 0 ? 'Stop distance (pips)' : inst.klass === 'future' ? 'Stop distance (ticks)' : 'Stop distance'}
                  v={result.stopPips !== null ? `${result.stopPips.toFixed(inst.klass === 'future' ? 0 : 1)}` : result.stopDistance.toFixed(4)}
                />
                <DetailRow
                  k={inst.pipSize > 0 ? 'Value per pip / lot' : inst.klass === 'future' ? 'Value per tick / lot' : 'Value per $1 move / lot'}
                  v={fmtMoney(result.valuePerPipPerLot, account, 4)}
                />
                {inst.klass === 'forex' && <DetailRow k="Units" v={`${Math.round(result.units).toLocaleString()} ${inst.baseCurrency}`} />}
                <DetailRow k="Notional value" v={fmtMoney(result.notional, account)} />
                <DetailRow
                  k="Safe size (rounded down)"
                  v={`${result.safeLots} ${inst.klass === 'forex' ? 'lots' : inst.klass === 'future' ? 'contracts' : inst.klass === 'crypto' ? inst.baseCurrency : 'shares'}`}
                />
              </div>
            </>
          )}
        </ResultCard>
      }
    >
      <Field label="Account Balance">
        <NumberInput value={balance} onChange={setBalance} placeholder="Account Balance" ariaLabel="Account balance" />
      </Field>
      <Field label="Risk Percentage">
        <NumberInput value={riskPct} onChange={setRiskPct} placeholder="Percentage (1 for 1%)" ariaLabel="Risk percentage" />
      </Field>
      <Field label="Account Currency">
        <Select value={account} onValueChange={setAccount}>
          <SelectTrigger className="h-10 bg-background" aria-label="Account currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {ACCOUNT_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Instrument">
        <InstrumentPicker value={inst} onChange={setInst} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry Price">
          <NumberInput value={entry} onChange={setEntry} placeholder="Enter Entry Price" ariaLabel="Entry price" />
        </Field>
        <Field label="Stop / Exit Price">
          <NumberInput value={stop} onChange={setStop} placeholder="Enter Stop Price" ariaLabel="Stop loss price" />
        </Field>
      </div>
    </CalcShell>
  )
}

/* ------------------------------ Profit / Loss tab --------------------------- */

function PnlTab({ fx }: { fx: RatesState }) {
  const [inst, setInst] = useState<CalcInstrument | null>(null)
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [entry, setEntry] = useState('')
  const [exit, setExit] = useState('')
  const [lots, setLots] = useState('1')
  const [account, setAccount] = useState('USD')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ReturnType<typeof computePnl> | null>(null)

  const reset = () => {
    setInst(null); setSide('buy'); setEntry(''); setExit(''); setLots('1')
    setError(null); setResult(null)
  }

  const calculate = () => {
    setError(null)
    const e = parseFloat(entry)
    const x = parseFloat(exit)
    const l = parseFloat(lots)
    if (!inst) return setError('Select an instrument.')
    if (!Number.isFinite(e) || e <= 0) return setError('Enter a valid entry price.')
    if (!Number.isFinite(x) || x <= 0) return setError('Enter a valid exit price.')
    if (!Number.isFinite(l) || l <= 0) return setError('Enter a valid lot size.')
    setResult(computePnl({ inst, side, entry: e, exit: x, lots: l, account, rates: fx.rates }))
  }

  const positive = (result?.pnl ?? 0) > 0

  return (
    <CalcShell
      title="Profit / Loss"
      subtitle="See your potential P&L before you place the trade."
      onReset={reset}
      onCalculate={calculate}
      error={error}
      result={
        <ResultCard label="Estimated Profit" calculated={!!result}>
          {result && (
            <>
              <div className={cn('font-display text-4xl sm:text-5xl font-extrabold tracking-tight', positive ? 'text-emerald-500' : 'text-rose-500')}>
                {result.pnl >= 0 ? '+' : ''}{fmtMoney(result.pnl, account)}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                {positive ? <TrendingUp className="h-3.5 w-3.5 text-emerald-500" /> : <TrendingDown className="h-3.5 w-3.5 text-rose-500" />}
                {side === 'buy' ? 'Buy' : 'Sell'} trade
              </div>
              <div className="mt-4 w-full text-left space-y-0.5">
                <DetailRow k="Price move" v={`${result.grossMove >= 0 ? '+' : ''}${result.grossMove.toFixed(inst?.pipSize === 0.01 ? 3 : 5)}`} />
                <DetailRow k="Value per 1.0 move / lot" v={fmtMoney(result.valuePerMovePerLot, account, 4)} />
                <DetailRow k="Lot size" v={lots} />
              </div>
            </>
          )}
        </ResultCard>
      }
    >
      <Field label="Instrument">
        <InstrumentPicker value={inst} onChange={setInst} />
      </Field>
      <Field label="Trade Type">
        <BuySellToggle value={side} onChange={setSide} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry Price">
          <NumberInput value={entry} onChange={setEntry} placeholder="Enter Entry Price" ariaLabel="Entry price" />
        </Field>
        <Field label="Exit Price">
          <NumberInput value={exit} onChange={setExit} placeholder="Enter Exit Price" ariaLabel="Exit price" />
        </Field>
      </div>
      <Field label="Account Currency">
        <Select value={account} onValueChange={setAccount}>
          <SelectTrigger className="h-10 bg-background" aria-label="Account currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {ACCOUNT_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Lot Size">
        <LotStepper value={lots} onChange={setLots} />
      </Field>
    </CalcShell>
  )
}

/* --------------------------------- Swap tab -------------------------------- */

function SwapTab({ fx }: { fx: RatesState }) {
  const [platform, setPlatform] = useState('MT4 / MT5 / cTrader')
  const [inst, setInst] = useState<CalcInstrument | null>(null)
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [lots, setLots] = useState('1')
  const [swapPoints, setSwapPoints] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [account, setAccount] = useState('USD')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ fee: number; pointValuePerLot: number; nights: number } | null>(null)

  const pickInstrument = (i: CalcInstrument) => {
    setInst(i)
    // auto-fill from the typical broker rate (long side default)
    setSwapPoints(String(i.swapPoints))
    setResult(null)
  }

  const nights = useMemo(() => {
    if (!from || !to) return null
    const d1 = Date.parse(from)
    const d2 = Date.parse(to)
    if (!Number.isFinite(d1) || !Number.isFinite(d2) || d2 < d1) return null
    return Math.round((d2 - d1) / 86_400_000)
  }, [from, to])

  const reset = () => {
    setInst(null); setSide('buy'); setLots('1'); setSwapPoints(''); setFrom(''); setTo('')
    setError(null); setResult(null)
  }

  const calculate = () => {
    setError(null)
    const l = parseFloat(lots)
    const sp = parseFloat(swapPoints)
    if (!inst) return setError('Select an instrument.')
    if (!Number.isFinite(l) || l <= 0) return setError('Enter a valid lot size.')
    if (!Number.isFinite(sp)) return setError('Enter valid swap points (can be negative).')
    if (nights === null) return setError('Select a valid trade period (To must be on/after From).')
    const r = computeSwap({ inst, swapPoints: sp, lots: l, nights, account, rates: fx.rates })
    setResult({ ...r, nights })
  }

  return (
    <CalcShell
      title="Swap"
      subtitle="Estimate the overnight swap fee for holding a position."
      onReset={reset}
      onCalculate={calculate}
      error={error}
      result={
        <ResultCard label="Swap Fee" calculated={!!result}>
          {result && (
            <>
              <div className={cn('font-display text-4xl sm:text-5xl font-extrabold tracking-tight', result.fee <= 0 ? 'text-rose-500' : 'text-emerald-500')}>
                {result.fee >= 0 ? '+' : ''}{fmtMoney(result.fee, account)}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                over {result.nights} night{result.nights === 1 ? '' : 's'}
              </div>
              <div className="mt-4 w-full text-left space-y-0.5">
                <DetailRow k="Value per point / lot" v={fmtMoney(result.pointValuePerLot, account, 4)} />
                <DetailRow k="Swap points / night" v={swapPoints} />
                <DetailRow k="Lot size" v={lots} />
                <DetailRow k="Direction" v={side === 'buy' ? 'Buy (long)' : 'Sell (short)'} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-3 leading-snug">
                Most brokers charge triple swap on Wednesdays — not included here.
              </p>
            </>
          )}
        </ResultCard>
      }
    >
      <Field label="Platform">
        <Select value={platform} onValueChange={setPlatform}>
          <SelectTrigger className="h-10 bg-background" aria-label="Platform">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="MT4 / MT5 / cTrader">MT4 / MT5 / cTrader</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Instrument">
        <InstrumentPicker value={inst} onChange={pickInstrument} />
      </Field>
      <Field label="Trade Type">
        <BuySellToggle value={side} onChange={setSide} />
      </Field>
      <Field label="Lot Size">
        <LotStepper value={lots} onChange={setLots} />
      </Field>
      <Field
        label="Swap Points"
        hint="Swap points are auto-filled from a typical broker rate. You can overwrite them before calculating."
      >
        <NumberInput value={swapPoints} onChange={setSwapPoints} placeholder="Swap Points" ariaLabel="Swap points per night" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Trade period from" className="h-10 bg-background" />
        </Field>
        <Field label="To">
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Trade period to" className="h-10 bg-background" />
        </Field>
      </div>
      <Field label="Account Currency">
        <Select value={account} onValueChange={setAccount}>
          <SelectTrigger className="h-10 bg-background" aria-label="Account currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {ACCOUNT_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </CalcShell>
  )
}

/* -------------------------------- Margin tab ------------------------------- */

function MarginTab({ fx }: { fx: RatesState }) {
  const [inst, setInst] = useState<CalcInstrument | null>(null)
  const [lots, setLots] = useState('1')
  const [entry, setEntry] = useState('')
  const [leverage, setLeverage] = useState('100')
  const [account, setAccount] = useState('USD')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ReturnType<typeof computeMargin> | null>(null)

  const reset = () => {
    setInst(null); setLots('1'); setEntry(''); setLeverage('100')
    setError(null); setResult(null)
  }

  const calculate = () => {
    setError(null)
    const e = parseFloat(entry)
    const l = parseFloat(lots)
    if (!inst) return setError('Select an instrument.')
    if (!Number.isFinite(e) || e <= 0) return setError('Enter a valid entry price.')
    if (!Number.isFinite(l) || l <= 0) return setError('Enter a valid lot size.')
    setResult(computeMargin({ inst, lots: l, entry: e, leverage: parseInt(leverage, 10), account, rates: fx.rates }))
  }

  return (
    <CalcShell
      title="Margin"
      subtitle="Estimate the margin required to open a position."
      onReset={reset}
      onCalculate={calculate}
      error={error}
      result={
        <ResultCard label="Required Margin" calculated={!!result}>
          {result && (
            <>
              <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight break-all">
                {fmtMoney(result.margin, account)}
              </div>
              <div className="text-xs text-muted-foreground mt-1">at 1:{leverage} leverage</div>
              <div className="mt-4 w-full text-left space-y-0.5">
                <DetailRow k="Notional value" v={fmtMoney(result.notional, account)} />
                <DetailRow k="Lot size" v={lots} />
                <DetailRow k="Leverage" v={`1:${leverage}`} />
              </div>
            </>
          )}
        </ResultCard>
      }
    >
      <Field label="Instrument">
        <InstrumentPicker value={inst} onChange={setInst} />
      </Field>
      <Field label="Lot Size">
        <LotStepper value={lots} onChange={setLots} />
      </Field>
      <Field label="Entry Price">
        <NumberInput value={entry} onChange={setEntry} placeholder="Enter Entry Price" ariaLabel="Entry price" />
      </Field>
      <Field label="Leverage">
        <Select value={leverage} onValueChange={setLeverage}>
          <SelectTrigger className="h-10 bg-background" aria-label="Leverage">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LEVERAGES.map((lv) => (
              <SelectItem key={lv} value={String(lv)}>1:{lv}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Account Currency">
        <Select value={account} onValueChange={setAccount}>
          <SelectTrigger className="h-10 bg-background" aria-label="Account currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {ACCOUNT_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </CalcShell>
  )
}

/* ------------------------------- shell layout ------------------------------- */

function CalcShell({
  title,
  subtitle,
  onReset,
  onCalculate,
  error,
  result,
  children,
}: {
  title: string
  subtitle: string
  onReset: () => void
  onCalculate: () => void
  error: string | null
  result: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_minmax(320px,40%)] items-start">
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-base">{title}</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
        <div className="space-y-3.5">{children}</div>
        {error && (
          <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5" role="alert">
            <Info className="h-3.5 w-3.5 shrink-0" /> {error}
          </p>
        )}
        <div className="flex items-center gap-2 pt-1">
          <Button type="button" variant="outline" className="gap-1.5" onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
          <Button type="button" className="gap-1.5 font-semibold" onClick={onCalculate}>
            <Search className="h-3.5 w-3.5" /> Calculate
          </Button>
        </div>
      </div>
      {result}
    </div>
  )
}
