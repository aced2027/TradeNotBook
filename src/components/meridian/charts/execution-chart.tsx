'use client'

/**
 * Meridian Desk — lightweight-charts wrapper with a full bar-replay engine.
 *
 * Replay menu features:
 *  - Play / pause / step / jump-to-start / jump-to-end controls
 *  - Speed selector (0.5x – 8x) and scrub slider across all bars
 *  - Blind mode: stop/target levels stay hidden until price actually touches them
 *  - Keyboard shortcuts: Space (play/pause), ← → (step), Home/End (jump)
 *  - Live readout at the replay head: OHLC, points, $ P&L and R multiple
 *  - Execution markers and price levels reveal progressively as bars arrive
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  createSeriesMarkers,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type IPriceLine,
  type CandlestickData,
  type HistogramData,
  type UTCTimestamp,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts'
import {
  Eye,
  EyeOff,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  X,
  Zap,
} from 'lucide-react'
import type { MetricTrade } from '@/lib/meridian/types'
import { syntheticCandles } from '@/lib/meridian/calc'
import { formatMoney, formatPrice, formatSigned, pnlColorClass } from '@/lib/meridian/format'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface ExecutionMark {
  time: string
  price: number
  side: 'BUY' | 'SELL'
  kind: string
}

const SPEEDS = [0.5, 1, 2, 4, 8] as const
/** Milliseconds per bar at 1x speed. */
const BASE_INTERVAL_MS = 900

type LineKey = 'entry' | 'stop' | 'target'

function fmtUtcStamp(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

export function ExecutionChart({
  trade,
  executions,
  height = 320,
  dark,
  className,
}: {
  trade: Pick<
    MetricTrade,
    | 'id'
    | 'symbol'
    | 'entryPrice'
    | 'exitPrice'
    | 'stopLoss'
    | 'takeProfit'
    | 'entryTime'
    | 'exitTime'
    | 'tickSize'
    | 'side'
    | 'quantity'
    | 'multiplier'
  >
  executions?: ExecutionMark[]
  height?: number
  dark?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null)
  const linesRef = useRef<Record<LineKey, IPriceLine | null>>({ entry: null, stop: null, target: null })
  const barRef = useRef(0)
  const lastIdxRef = useRef(-1)
  const justEnteredRef = useRef(false)

  // ---- replay state -------------------------------------------------------
  const [replayOn, setReplayOn] = useState(false)
  const [barIndex, setBarIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<number>(2)
  const [blind, setBlind] = useState(false)

  // ---- data ---------------------------------------------------------------
  const candles = useMemo(() => {
    const from = new Date(trade.entryTime)
    const to = trade.exitTime ? new Date(trade.exitTime) : new Date(Date.now())
    const vol = Math.max(trade.tickSize * 8, trade.entryPrice * 0.0006)
    return syntheticCandles(trade.id, trade.entryPrice, trade.exitPrice, from, to, vol, 100)
  }, [trade])

  const candleData = useMemo<CandlestickData[]>(
    () =>
      candles.map((c) => ({
        time: Math.floor(new Date(c.time).getTime() / 1000) as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    [candles],
  )

  const volumeData = useMemo<HistogramData[]>(() => {
    const vol = Math.max(trade.tickSize * 8, trade.entryPrice * 0.0006)
    return candles.map((c, i) => ({
      time: Math.floor(new Date(c.time).getTime() / 1000) as UTCTimestamp,
      value: 250 + ((c.high - c.low) / Math.max(vol, 1e-9)) * 550 + ((i * 53) % 17) * 30,
      color: c.close >= c.open ? 'rgba(16,185,129,0.45)' : 'rgba(239,68,68,0.45)',
    }))
  }, [candles, trade.tickSize, trade.entryPrice])

  /** Execution markers snapped BACK to the last candle at-or-before their time. */
  const markersAll = useMemo<SeriesMarker<Time>[]>(() => {
    const times = candleData.map((d) => Number(d.time))
    return (executions ?? []).map((e) => {
      const t = Math.floor(new Date(e.time).getTime() / 1000)
      let snapped = times[0] ?? t
      for (const ct of times) {
        if (ct <= t) snapped = ct
        else break
      }
      return {
        time: snapped as UTCTimestamp,
        position: e.side === 'BUY' ? ('belowBar' as const) : ('aboveBar' as const),
        color: e.side === 'BUY' ? '#10b981' : '#ef4444',
        shape: e.side === 'BUY' ? ('arrowUp' as const) : ('arrowDown' as const),
        text: e.kind,
      }
    })
  }, [executions, candleData])

  const total = Math.max(candleData.length, 1)

  // ---- navigation helpers --------------------------------------------------
  const goto = useCallback(
    (i: number) => {
      const c = Math.max(0, Math.min(total - 1, i))
      barRef.current = c
      setBarIndex(c)
    },
    [total],
  )

  const stepBy = useCallback(
    (d: number) => {
      setPlaying(false)
      goto(barRef.current + d)
    },
    [goto],
  )

  const startReplay = useCallback(() => {
    justEnteredRef.current = true
    setReplayOn(true)
    goto(0)
    setPlaying(true)
  }, [goto])

  const exitReplay = useCallback(() => {
    setPlaying(false)
    setReplayOn(false)
  }, [])

  const togglePlay = useCallback(() => {
    if (!replayOn) {
      startReplay()
      return
    }
    if (barRef.current >= total - 1) {
      // replay finished — pressing play restarts from the entry bar
      goto(0)
      setPlaying(true)
      return
    }
    setPlaying((p) => !p)
  }, [replayOn, total, goto, startReplay])

  // ---- chart lifecycle ------------------------------------------------------
  useEffect(() => {
    if (!ref.current) return
    const textColor = dark ? 'rgba(160,160,170,0.9)' : 'rgba(90,90,100,0.9)'
    const gridColor = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'
    const chart = createChart(ref.current, {
      height,
      layout: {
        background: { color: 'transparent' },
        textColor,
        fontFamily: 'var(--font-jetbrains-mono), monospace',
        attributionLogo: false,
      },
      grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
      rightPriceScale: { borderColor: gridColor },
      timeScale: { borderColor: gridColor, timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 },
    })
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
      borderVisible: false,
    })
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    })
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } })

    chartRef.current = chart
    candleRef.current = series
    volumeRef.current = volume
    markersRef.current = createSeriesMarkers(series, [])
    linesRef.current = { entry: null, stop: null, target: null }
    lastIdxRef.current = -1

    const resize = () => {
      if (ref.current) chart.applyOptions({ width: ref.current.clientWidth })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(ref.current)

    return () => {
      observer.disconnect()
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      volumeRef.current = null
      markersRef.current = null
      linesRef.current = { entry: null, stop: null, target: null }
      lastIdxRef.current = -1
    }
  }, [dark, height])

  // ---- draw the current replay frame ---------------------------------------
  useEffect(() => {
    const chart = chartRef.current
    const series = candleRef.current
    const volume = volumeRef.current
    const markers = markersRef.current
    if (!chart || !series || !volume || !markers || candleData.length === 0) return

    const idx = replayOn ? Math.min(barIndex, candleData.length - 1) : candleData.length - 1
    const visibleCandles = replayOn ? candleData.slice(0, idx + 1) : candleData
    series.setData(visibleCandles)
    volume.setData(replayOn ? volumeData.slice(0, idx + 1) : volumeData)

    const headTime = Number(visibleCandles[visibleCandles.length - 1].time)
    markers.setMarkers(replayOn ? markersAll.filter((m) => Number(m.time) <= headTime) : markersAll)

    // price lines — entry is always known; stop/target reveal rules in blind mode
    const touched = (price: number) => {
      for (let i = 0; i <= idx; i++) {
        const c = candles[i]
        if (c.low - 1e-9 <= price && price <= c.high + 1e-9) return true
      }
      return false
    }
    const desired = new Set<LineKey>(['entry'])
    if (trade.stopLoss != null && (!replayOn || !blind || touched(trade.stopLoss))) desired.add('stop')
    if (trade.takeProfit != null && (!replayOn || !blind || touched(trade.takeProfit))) desired.add('target')

    for (const k of ['stop', 'target'] as LineKey[]) {
      if (!desired.has(k) && linesRef.current[k]) {
        series.removePriceLine(linesRef.current[k]!)
        linesRef.current[k] = null
      }
    }
    if (desired.has('entry') && !linesRef.current.entry) {
      linesRef.current.entry = series.createPriceLine({
        price: trade.entryPrice,
        color: '#71717a',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        title: `ENTRY ${trade.entryPrice}`,
      })
    }
    if (desired.has('stop') && !linesRef.current.stop) {
      linesRef.current.stop = series.createPriceLine({
        price: trade.stopLoss!,
        color: '#ef4444',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: `STOP ${trade.stopLoss}`,
      })
    }
    if (desired.has('target') && !linesRef.current.target) {
      linesRef.current.target = series.createPriceLine({
        price: trade.takeProfit!,
        color: '#10b981',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: `TARGET ${trade.takeProfit}`,
      })
    }

    if (replayOn) {
      if (justEnteredRef.current) {
        // fixed window: normal candle width + blank future space to the right
        chart.timeScale().setVisibleLogicalRange({ from: -2, to: Math.min(total + 8, 62) })
        justEnteredRef.current = false
      } else if (idx !== lastIdxRef.current && idx > 50) {
        chart.timeScale().scrollToRealTime()
      }
    } else {
      chart.timeScale().fitContent()
    }
    lastIdxRef.current = idx
  }, [candleData, volumeData, markersAll, barIndex, replayOn, blind, trade, candles, dark, height])

  // ---- autoplay --------------------------------------------------------------
  useEffect(() => {
    if (!playing || !replayOn) return
    const id = window.setInterval(() => {
      if (barRef.current >= total - 1) {
        setPlaying(false)
        return
      }
      goto(barRef.current + 1)
    }, BASE_INTERVAL_MS / speed)
    return () => window.clearInterval(id)
  }, [playing, replayOn, speed, total, goto])

  // ---- keyboard shortcuts -----------------------------------------------------
  useEffect(() => {
    if (!replayOn) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepBy(1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepBy(-1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        setPlaying(false)
        goto(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setPlaying(false)
        goto(total - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [replayOn, togglePlay, stepBy, goto, total])

  // ---- live readout at the replay head ----------------------------------------
  const head = replayOn ? candles[Math.min(barIndex, candles.length - 1)] : null
  const dir = trade.side === 'LONG' ? 1 : -1
  const pts = head ? (head.close - trade.entryPrice) * dir : 0
  const qty = trade.quantity > 0 ? trade.quantity : 0
  const mult = trade.multiplier > 0 ? trade.multiplier : 1
  const pnl = pts * qty * mult
  const riskPerUnit = trade.stopLoss != null ? Math.abs(trade.entryPrice - trade.stopLoss) : 0
  const rMult = riskPerUnit > 0 && qty > 0 ? pnl / (riskPerUnit * qty * mult) : null

  const iconBtn =
    'h-8 w-8 shrink-0 [&_svg]:h-3.5 [&_svg]:w-3.5'

  return (
    <div
      className={cn(
        'relative w-full rounded-md overflow-hidden border border-border bg-card',
        className,
      )}
    >
      {/* header strip: symbol + replay status | live OHLC + P&L readout */}
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-b border-border px-2.5 py-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-[9px] uppercase tracking-wider text-muted-foreground">
          <span className="font-semibold text-foreground/80">{trade.symbol}</span>
          {replayOn ? (
            <>
              <span className="num">bar replay · {fmtUtcStamp(head?.time ?? '')}</span>
              <span className="hidden sm:inline sm:normal-case sm:tracking-normal">
                space play/pause · ←→ step · home/end jump
              </span>
            </>
          ) : (
            <span>synthetic candles pinned to recorded fills</span>
          )}
        </div>
        {replayOn && head && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <div className="num flex gap-1.5 text-[9px] text-muted-foreground">
              <span>O {formatPrice(head.open, trade.tickSize)}</span>
              <span>H {formatPrice(head.high, trade.tickSize)}</span>
              <span>L {formatPrice(head.low, trade.tickSize)}</span>
              <span className="font-semibold text-foreground/80">
                C {formatPrice(head.close, trade.tickSize)}
              </span>
            </div>
            <div className={cn('num text-[10px] font-semibold', pnlColorClass(pts))}>
              {formatSigned(pts, trade.tickSize >= 1 ? 1 : 2)} pts
              {qty > 0 && <span className="ml-1.5">{formatMoney(pnl, { sign: true })}</span>}
              {rMult != null && <span className="ml-1.5">{formatSigned(rMult, 2)}R</span>}
            </div>
          </div>
        )}
      </div>

      {/* chart canvas */}
      <div ref={ref} className="w-full" style={{ height }} />

      {/* replay menu / toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-2.5 py-2">
        {!replayOn ? (
          <>
            <Button
              size="sm"
              className="h-8 gap-1.5 px-3 text-[11px]"
              onClick={startReplay}
              title="Replay this trade bar-by-bar from entry"
            >
              <Play className="h-3.5 w-3.5" />
              Bar replay
            </Button>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {candleData.length} bars · re-watch the tape from your entry fill
            </span>
          </>
        ) : (
          <>
            {/* transport cluster */}
            <div role="group" aria-label="Replay transport controls" className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className={iconBtn}
                onClick={() => {
                  setPlaying(false)
                  goto(0)
                }}
                title="Jump to entry (Home)"
                aria-label="Jump to entry"
              >
                <SkipBack />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={iconBtn}
                onClick={() => stepBy(-1)}
                title="Step back one bar (←)"
                aria-label="Step back one bar"
              >
                <StepBack />
              </Button>
              <Button
                size="icon"
                className="h-8 w-8 shrink-0 [&_svg]:h-4 [&_svg]:w-4"
                onClick={togglePlay}
                title={playing ? 'Pause (Space)' : barIndex >= total - 1 ? 'Restart (Space)' : 'Play (Space)'}
                aria-label={playing ? 'Pause replay' : 'Play replay'}
              >
                {playing ? <Pause /> : <Play />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={iconBtn}
                onClick={() => stepBy(1)}
                title="Step forward one bar (→)"
                aria-label="Step forward one bar"
              >
                <StepForward />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={iconBtn}
                onClick={() => {
                  setPlaying(false)
                  goto(total - 1)
                }}
                title="Jump to end (End)"
                aria-label="Jump to end"
              >
                <SkipForward />
              </Button>
            </div>

            {/* scrub slider + counter */}
            <div className="flex min-w-[140px] flex-1 items-center gap-2.5">
              <Slider
                value={[Math.min(barIndex, total - 1)]}
                max={total - 1}
                step={1}
                onValueChange={([v]) => {
                  setPlaying(false)
                  goto(v)
                }}
                className="flex-1"
                aria-label="Replay position"
              />
              <span className="num shrink-0 text-[10px] tabular-nums text-muted-foreground">
                {String(Math.min(barIndex, total - 1) + 1).padStart(3, '0')} / {total}
              </span>
            </div>

            {/* speed */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="num h-8 shrink-0 gap-1 px-2 text-[11px]"
                  title="Replay speed"
                  aria-label="Replay speed"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {speed}×
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-20">
                <DropdownMenuLabel className="text-[11px] uppercase tracking-wider">
                  Speed
                </DropdownMenuLabel>
                {SPEEDS.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() => setSpeed(s)}
                    className={cn('num text-xs', s === speed && 'font-semibold')}
                  >
                    {s}×
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* blind mode */}
            <Button
              variant={blind ? 'secondary' : 'ghost'}
              size="sm"
              className={cn(
                'h-8 shrink-0 gap-1.5 px-2 text-[10px] uppercase tracking-wider',
                blind && 'font-semibold',
              )}
              onClick={() => setBlind((b) => !b)}
              title="Blind mode — hide stop/target lines until price touches them"
              aria-pressed={blind}
            >
              {blind ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              Blind
            </Button>

            {/* exit replay */}
            <Button
              variant="ghost"
              size="icon"
              className={iconBtn}
              onClick={exitReplay}
              title="Exit replay"
              aria-label="Exit replay"
            >
              <X />
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
