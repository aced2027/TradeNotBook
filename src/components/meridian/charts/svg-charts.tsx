'use client'

/**
 * Meridian Desk — shared SVG chart primitives.
 * Monochrome zinc axes, emerald for positive, red for negative.
 * All charts are responsive, dark-mode aware, and export/print friendly.
 */

import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { formatMoney, formatSigned } from '@/lib/meridian/format'

export const CHART = {
  up: '#10b981',
  upSoft: 'rgba(16,185,129,0.14)',
  down: '#ef4444',
  downSoft: 'rgba(239,68,68,0.12)',
  line: '#10b981',
  axis: 'currentColor',
}

function useThemeColors() {
  return useMemo(
    () => ({
      grid: 'rgba(120,120,130,0.16)',
      text: 'currentColor', // inherits text-zinc-400 from the svg — adapts to dark mode
      neutral: '#a1a1aa',
    }),
    [],
  )
}

/* ------------------------------- Sparkline --------------------------------- */

export function Sparkline({
  values,
  width = 96,
  height = 28,
  color,
  className,
}: {
  values: number[]
  width?: number
  height?: number
  color?: string
  className?: string
}) {
  const c = useThemeColors()
  if (values.length < 2) return <div style={{ width, height }} className={cn('rounded bg-muted/40', className)} />
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (width - 2) + 1
    const y = height - 2 - ((v - min) / span) * (height - 4)
    return [x, y] as const
  })
  const positive = values[values.length - 1] >= values[0]
  const stroke = color ?? (positive ? CHART.up : CHART.down)
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = `${path} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('overflow-visible', className)} aria-hidden>
      <path d={area} fill={positive ? CHART.upSoft : CHART.downSoft} />
      <path d={path} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={1.8} fill={stroke} />
      <rect x={0} y={0} width={width} height={height} fill="transparent">
        <title>{`first ${values[0].toFixed(2)} · last ${values[values.length - 1].toFixed(2)}`}</title>
      </rect>
      <defs>
        <pattern id={`sparkgrid-${stroke.slice(1)}`} width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="none" />
        </pattern>
      </defs>
      <g stroke="none">
        <circle r={0} fill={c.neutral} />
      </g>
    </svg>
  )
}

/* ----------------------------- Equity Curve -------------------------------- */

export interface EquityPoint {
  label: string
  value: number
}

export function EquityCurveChart({
  points,
  height = 240,
  color = CHART.line,
  showDrawdown = true,
  yFormatter = (v: number) => formatMoney(v, { sign: true }),
  baselineZero = true,
  className,
}: {
  points: EquityPoint[]
  height?: number
  color?: string
  showDrawdown?: boolean
  yFormatter?: (v: number) => string
  baselineZero?: boolean
  className?: string
}) {
  const c = useThemeColors()
  const [hover, setHover] = useState<number | null>(null)
  const W = 1000
  const H = height
  const padL = 64
  const padR = 12
  const padT = 12
  const padB = 24

  if (points.length < 2) {
    return <EmptyChart height={height} label="Not enough data for an equity curve" />
  }

  const values = points.map((p) => p.value)
  const min = Math.min(...values, baselineZero ? 0 : Math.min(...values))
  const max = Math.max(...values, baselineZero ? 0 : Math.max(...values))
  const span = max - min || 1
  const x = (i: number) => padL + (i / (points.length - 1)) * (W - padL - padR)
  const y = (v: number) => padT + (1 - (v - min) / span) * (H - padT - padB)

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(min)} L${x(0).toFixed(1)},${y(min)} Z`

  // drawdown ribbon (peak → value)
  let peak = -Infinity
  const peakPath = points
    .map((p, i) => {
      peak = Math.max(peak, p.value)
      return `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(peak).toFixed(1)}`
    })
    .join(' ')

  const ticks = niceTicks(min, max, 5)
  const hovered = hover != null ? points[hover] : null

  return (
    <div className={cn('relative w-full', className)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full text-zinc-400"
        style={{ height }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = (e.target as SVGElement).closest('svg')!.getBoundingClientRect()
          const relX = ((e.clientX - rect.left) / rect.width) * W
          const idx = Math.round(((relX - padL) / (W - padL - padR)) * (points.length - 1))
          setHover(Math.max(0, Math.min(points.length - 1, idx)))
        }}
      >
        {/* grid + y axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={c.grid} strokeWidth={1} />
            <text x={padL - 8} y={y(t) + 3.5} textAnchor="end" fontSize={11} fill={c.text} className="num">
              {yFormatter(t)}
            </text>
          </g>
        ))}
        {/* zero baseline */}
        {min < 0 && max > 0 && (
          <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={c.text} strokeWidth={1} strokeDasharray="4 4" />
        )}

        {/* drawdown shading */}
        {showDrawdown && (
          <>
            <path d={peakPath} fill="none" stroke={c.grid} strokeWidth={1} strokeDasharray="3 4" />
            <path d={`${line} ${points
              .map((_, i) => '')
              .join('')}`} fill="none" />
          </>
        )}

        {/* area + line */}
        <defs>
          <linearGradient id="eqgrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
            <stop offset="100%" stopColor={color} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#eqgrad)" />
        <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />

        {/* hover */}
        {hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke={c.text} strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(points[hover].value)} r={3.5} fill={color} stroke="white" strokeWidth={1.2} />
          </g>
        )}

        {/* x labels */}
        {[0, Math.floor((points.length - 1) / 2), points.length - 1].map((i, k) => (
          <text key={k} x={x(i)} y={H - 8} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} fontSize={11} fill={c.text}>
            {points[i].label}
          </text>
        ))}
      </svg>
      {hovered && (
        <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 shadow-md">
          <div className="text-[10px] text-muted-foreground truncate max-w-52">{hovered.label}</div>
          <div className={cn('num text-xs font-semibold', hovered.value >= 0 ? 'text-emerald-500' : 'text-red-500')}>
            {yFormatter(hovered.value)}
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------ P&L Bar Chart ------------------------------- */

export function PnlBarChart({
  data,
  height = 200,
  className,
  valueFormatter = (v: number) => formatMoney(v, { sign: true }),
  maxBars,
}: {
  data: { label: string; value: number; sub?: string }[]
  height?: number
  className?: string
  valueFormatter?: (v: number) => string
  maxBars?: number
}) {
  const c = useThemeColors()
  const [hover, setHover] = useState<number | null>(null)
  const trimmed = maxBars && data.length > maxBars ? data.slice(data.length - maxBars) : data
  if (!trimmed.length) return <EmptyChart height={height} label="No data" />

  const W = 1000
  const H = height
  const padL = 56
  const padR = 10
  const padT = 10
  const padB = 26
  const maxAbs = Math.max(...trimmed.map((d) => Math.abs(d.value)), 1)
  const y = (v: number) => padT + (1 - (v + maxAbs) / (2 * maxAbs)) * (H - padT - padB)
  const bw = Math.max(2, (W - padL - padR) / trimmed.length - 2)
  const x = (i: number) => padL + (i + 0.5) * ((W - padL - padR) / trimmed.length) - bw / 2
  const ticks = niceTicks(-maxAbs, maxAbs, 4)

  return (
    <div className={cn('relative w-full', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-zinc-400" style={{ height }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={c.grid} />
            <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill={c.text} className="num">
              {valueFormatter(t)}
            </text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={c.text} strokeWidth={1} />
        {trimmed.map((d, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect
              x={x(i)}
              y={Math.min(y(d.value), y(0))}
              width={bw}
              height={Math.max(1, Math.abs(y(d.value) - y(0)))}
              rx={1.5}
              fill={d.value >= 0 ? CHART.up : CHART.down}
              opacity={hover == null || hover === i ? 1 : 0.45}
            />
            <rect x={x(i) - 2} y={padT} width={bw + 4} height={H - padT - padB} fill="transparent" />
          </g>
        ))}
        {trimmed.length > 1 &&
          [0, Math.floor((trimmed.length - 1) / 2), trimmed.length - 1].map((i, k) => (
            <text key={k} x={x(i) + bw / 2} y={H - 8} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} fontSize={10} fill={c.text}>
              {trimmed[i].label}
            </text>
          ))}
      </svg>
      {hover != null && trimmed[hover] && (
        <div className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 shadow-md text-center">
          <div className="text-[10px] text-muted-foreground">{trimmed[hover].label}{trimmed[hover].sub ? ` · ${trimmed[hover].sub}` : ''}</div>
          <div className={cn('num text-xs font-semibold', trimmed[hover].value >= 0 ? 'text-emerald-500' : 'text-red-500')}>
            {valueFormatter(trimmed[hover].value)}
          </div>
        </div>
      )}
    </div>
  )
}

/* -------------------------------- Scatter ----------------------------------- */

export function ScatterChart({
  points,
  height = 220,
  xLabel,
  yLabel,
  className,
  yFormatter = (v: number) => formatMoney(v, { sign: true }),
  xFormatter = (v: number) => String(Math.round(v)),
}: {
  points: { x: number; y: number; label?: string }[]
  height?: number
  xLabel?: string
  yLabel?: string
  className?: string
  yFormatter?: (v: number) => string
  xFormatter?: (v: number) => string
}) {
  const c = useThemeColors()
  const [hover, setHover] = useState<number | null>(null)
  if (!points.length) return <EmptyChart height={height} label="No data" />

  const W = 1000
  const H = height
  const padL = 64
  const padR = 14
  const padT = 12
  const padB = 32
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const xMin = Math.min(...xs)
  const xMax = Math.max(...xs)
  const yMin = Math.min(...ys, 0)
  const yMax = Math.max(...ys, 0)
  const xSpan = xMax - xMin || 1
  const ySpan = yMax - yMin || 1
  const X = (v: number) => padL + ((v - xMin) / xSpan) * (W - padL - padR)
  const Y = (v: number) => padT + (1 - (v - yMin) / ySpan) * (H - padT - padB)
  const yTicks = niceTicks(yMin, yMax, 5)
  const xTicks = niceTicks(xMin, xMax, 5)

  return (
    <div className={cn('relative w-full', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-zinc-400" style={{ height }}>
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={padL} x2={W - padR} y1={Y(t)} y2={Y(t)} stroke={c.grid} />
            <text x={padL - 6} y={Y(t) + 3.5} textAnchor="end" fontSize={10} fill={c.text} className="num">
              {yFormatter(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <g key={`x${t}`}>
            <text x={X(t)} y={H - 14} textAnchor="middle" fontSize={10} fill={c.text} className="num">
              {xFormatter(t)}
            </text>
          </g>
        ))}
        {yMin < 0 && <line x1={padL} x2={W - padR} y1={Y(0)} y2={Y(0)} stroke={c.text} strokeDasharray="4 4" />}
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <circle
              cx={X(p.x)}
              cy={Y(p.y)}
              r={hover === i ? 6 : 4}
              fill={p.y >= 0 ? CHART.up : CHART.down}
              fillOpacity={0.75}
              stroke={p.y >= 0 ? CHART.up : CHART.down}
              strokeWidth={1}
            />
            <rect x={X(p.x) - 8} y={Y(p.y) - 8} width={16} height={16} fill="transparent" />
          </g>
        ))}
        {yLabel && (
          <text x={12} y={padT + 4} fontSize={10} fill={c.text}>
            {yLabel}
          </text>
        )}
        {xLabel && (
          <text x={W - padR} y={H - 2} textAnchor="end" fontSize={10} fill={c.text}>
            {xLabel}
          </text>
        )}
      </svg>
      {hover != null && points[hover] && (
        <div className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 rounded-md border border-border bg-popover px-2.5 py-1.5 shadow-md text-center">
          <div className="text-[10px] text-muted-foreground">{points[hover].label ?? ''}</div>
          <div className={cn('num text-xs font-semibold', points[hover].y >= 0 ? 'text-emerald-500' : 'text-red-500')}>
            {yFormatter(points[hover].y)}
          </div>
        </div>
      )}
    </div>
  )
}

/* --------------------------------- Radar ------------------------------------ */

export function RadarChart({
  axes,
  size = 260,
  className,
}: {
  axes: { label: string; score: number; detail?: string }[]
  size?: number
  className?: string
}) {
  const c = useThemeColors()
  if (axes.length < 3) return <EmptyChart height={size} label="Not enough axes" />
  const cx = size / 2
  const cy = size / 2 + 4
  const R = size / 2 - 46
  const angle = (i: number) => (Math.PI * 2 * i) / axes.length - Math.PI / 2
  const pt = (i: number, r: number) => [cx + Math.cos(angle(i)) * r, cy + Math.sin(angle(i)) * r] as const
  const poly = axes.map((a, i) => pt(i, (Math.max(0, Math.min(100, a.score)) / 100) * R).map((v) => v.toFixed(1)).join(',')).join(' ')
  const rings = [0.25, 0.5, 0.75, 1]

  return (
    <svg viewBox={`-36 -14 ${size + 72} ${size + 26}`} className={cn('w-full max-w-[320px] mx-auto text-zinc-400', className)} style={{ maxHeight: size + 30 }}>
      {rings.map((r) => (
        <polygon
          key={r}
          points={axes.map((_, i) => pt(i, r * R).map((v) => v.toFixed(1)).join(',')).join(' ')}
          fill="none"
          stroke={c.grid}
        />
      ))}
      {axes.map((_, i) => {
        const [x, y] = pt(i, R)
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={c.grid} />
      })}
      <polygon points={poly} fill={CHART.upSoft} stroke={CHART.up} strokeWidth={2} />
      {axes.map((a, i) => {
        const [px, py] = pt(i, (Math.max(0, Math.min(100, a.score)) / 100) * R)
        return <circle key={a.label} cx={px} cy={py} r={3} fill={CHART.up} />
      })}
      {axes.map((a, i) => {
        const [lx, ly] = pt(i, R + 14)
        const anchor = Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end'
        return (
          <text key={a.label} x={lx} y={ly + 3} textAnchor={anchor} fontSize={10} fill={c.text}>
            <tspan className="fill-foreground font-semibold">{a.label}</tspan>
            <tspan x={lx} dy={12} className="num" fill={c.text}>
              {a.score}
            </tspan>
          </text>
        )
      })}
    </svg>
  )
}

/* --------------------------------- Gauge ------------------------------------ */

/**
 * Full circular ring gauge (donut): light-gray track ring, progress arc
 * starting at 12 o'clock sweeping clockwise, value centered inside the ring.
 */
export function GaugeArc({
  value,
  min = 0,
  max = 100,
  label,
  valueText,
  dangerBelow,
  className,
  size = 150,
}: {
  value: number | null
  min?: number
  max?: number
  label: string
  valueText?: string
  dangerBelow?: number
  className?: string
  size?: number
}) {
  const c = useThemeColors()
  const W = 170
  const H = 170
  const cx = W / 2
  const cy = H / 2
  const R = 62
  const SW = 10
  const pct = value == null ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min || 1)))
  const start = -Math.PI / 2 // 12 o'clock
  const end = start + 2 * Math.PI * pct // clockwise sweep
  const arcPath = (from: number, to: number) => {
    const x0 = cx + Math.cos(from) * R
    const y0 = cy + Math.sin(from) * R
    const x1 = cx + Math.cos(to) * R
    const y1 = cy + Math.sin(to) * R
    const large = to - from > Math.PI ? 1 : 0
    return `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1}`
  }
  const color =
    value == null
      ? c.neutral
      : dangerBelow != null && value < dangerBelow
        ? CHART.down
        : CHART.up
  return (
    <div className={cn('flex flex-col items-center', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: size }} className="text-zinc-400">
        {/* full-circle track */}
        <circle cx={cx} cy={cy} r={R} fill="none" stroke={c.grid} strokeWidth={SW} />
        {/* progress arc — top start, clockwise */}
        {pct > 0.005 && pct < 1 && (
          <path d={arcPath(start, end)} fill="none" stroke={color} strokeWidth={SW} strokeLinecap="round" />
        )}
        {pct >= 1 && <circle cx={cx} cy={cy} r={R} fill="none" stroke={color} strokeWidth={SW} />}
        <text x={cx} y={cy + 2} textAnchor="middle" fontSize={20} fontWeight={700} fill="currentColor" className="fill-foreground num">
          {valueText ?? (value == null ? '—' : value.toFixed(1))}
        </text>
        <text x={cx} y={cy + 17} textAnchor="middle" fontSize={8.5} fill={c.text}>
          {label}
        </text>
      </svg>
    </div>
  )
}

/* ------------------------------ Multi-Line ----------------------------------- */

export function MultiLineChart({
  series,
  height = 240,
  yFormatter = (v: number) => formatMoney(v, { sign: true }),
  className,
}: {
  series: { name: string; color: string; points: { label: string; value: number }[] }[]
  height?: number
  yFormatter?: (v: number) => string
  className?: string
}) {
  const c = useThemeColors()
  const W = 1000
  const H = height
  const padL = 64
  const padR = 12
  const padT = 12
  const padB = 24
  const all = series.flatMap((s) => s.points.map((p) => p.value))
  if (!all.length) return <EmptyChart height={height} label="No data" />
  const n = Math.max(...series.map((s) => s.points.length))
  const min = Math.min(...all, 0)
  const max = Math.max(...all, 0)
  const span = max - min || 1
  const x = (i: number) => padL + (n > 1 ? (i / (n - 1)) * (W - padL - padR) : (W - padL - padR) / 2)
  const y = (v: number) => padT + (1 - (v - min) / span) * (H - padT - padB)
  const ticks = niceTicks(min, max, 5)
  const PALETTE = ['#10b981', '#a1a1aa', '#f59e0b', '#ef4444', '#71717a', '#d4d4d8']

  return (
    <div className={cn('w-full', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-zinc-400" style={{ height }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={c.grid} />
            <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill={c.text} className="num">
              {yFormatter(t)}
            </text>
          </g>
        ))}
        {min < 0 && <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke={c.text} strokeDasharray="4 4" />}
        {series.map((s, si) => {
          const path = s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
          return <path key={s.name} d={path} fill="none" stroke={s.color || PALETTE[si % PALETTE.length]} strokeWidth={2} strokeLinejoin="round" />
        })}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 justify-center mt-1">
        {series.map((s, si) => (
          <div key={s.name} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color || PALETTE[si % PALETTE.length] }} />
            {s.name}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------ Mini Area ------------------------------------- */

export function MiniAreaChart({
  values,
  height = 56,
  className,
}: {
  values: number[]
  height?: number
  className?: string
}) {
  const c = useThemeColors()
  if (values.length < 2) return <div className={cn('h-14 rounded-md bg-muted/40', className)} />
  const W = 300
  const H = height
  const cumValues = values.reduce<number[]>((acc, v, i) => {
    acc.push((acc[i - 1] ?? 0) + v)
    return acc
  }, [])
  const min = Math.min(...cumValues, 0)
  const max = Math.max(...cumValues, 0)
  const span = max - min || 1
  const x = (i: number) => (i / (values.length - 1)) * (W - 8) + 4
  const y = (v: number) => 4 + (1 - (v - min) / span) * (H - 8)
  const line = cumValues.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(values.length - 1)},${y(min)} L${x(0)},${y(min)} Z`
  const color = cumValues[cumValues.length - 1] >= 0 ? CHART.up : CHART.down
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn('w-full text-zinc-400', className)} style={{ height }}>
      <path d={area} fill={color === CHART.up ? CHART.upSoft : CHART.downSoft} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.6} />
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke={c.grid} strokeDasharray="3 3" />
    </svg>
  )
}

/* ------------------------------- Heatmap -------------------------------------- */

export function HeatmapGrid({
  cells,
  columns,
  className,
  formatValue = (v: number) => formatSigned(v, 0),
}: {
  cells: { label: string; sublabel?: string; value: number | null; title?: string }[]
  columns: number
  className?: string
  formatValue?: (v: number) => string
}) {
  const maxAbs = Math.max(...cells.map((c) => Math.abs(c.value ?? 0)), 1)
  return (
    <div className={cn('grid gap-1', className)} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {cells.map((cell, i) => {
        const intensity = cell.value == null ? 0 : Math.min(1, Math.abs(cell.value) / maxAbs)
        const positive = (cell.value ?? 0) >= 0
        return (
          <div
            key={i}
            title={cell.title ?? `${cell.label}: ${cell.value == null ? 'no data' : formatValue(cell.value)}`}
            className="rounded-md border border-border/60 px-1.5 py-1.5 text-center min-h-14 flex flex-col items-center justify-center"
            style={{
              background:
                cell.value == null
                  ? undefined
                  : positive
                    ? `rgba(16,185,129,${0.08 + intensity * 0.5})`
                    : `rgba(239,68,68,${0.08 + intensity * 0.5})`,
            }}
          >
            <div className="text-[10px] text-muted-foreground truncate w-full">{cell.label}</div>
            <div className="num text-[11px] font-semibold truncate w-full">
              {cell.value == null ? '—' : formatValue(cell.value)}
            </div>
            {cell.sublabel && <div className="text-[9px] text-muted-foreground">{cell.sublabel}</div>}
          </div>
        )
      })}
    </div>
  )
}

/* --------------------------------- Shared ------------------------------------- */

export function EmptyChart({ height, label }: { height: number; label: string }) {
  return (
    <div
      className="w-full rounded-md border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground meridian-grid-bg"
      style={{ height }}
    >
      {label}
    </div>
  )
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= pad
    max += pad
  }
  const span = max - min
  const step0 = span / count
  const mag = Math.pow(10, Math.floor(Math.log10(step0)))
  const norm = step0 / mag
  const step = (norm >= 5 ? 5 : norm >= 2.5 ? 2.5 : norm >= 2 ? 2 : norm >= 1 ? 1 : 0.5) * mag
  const start = Math.ceil(min / step) * step
  const ticks: number[] = []
  for (let t = start; t <= max + step * 0.01; t += step) ticks.push(Math.round(t * 1e6) / 1e6)
  if (!ticks.length) ticks.push(min, max)
  return ticks
}

export function ChartCard({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('rounded-lg border border-border bg-card', className)}>
      <header className="flex items-center justify-between gap-2 px-4 h-10 border-b border-border">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
        {action}
      </header>
      <div className={cn('p-3', bodyClassName)}>{children}</div>
    </section>
  )
}
