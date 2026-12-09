'use client'

/**
 * TradeNotBook — System Ops console (the "13 layers of a production AI app"
 * view). Live window into every backend subsystem: health, request metrics,
 * rate-limit buckets, TTL caches, AI usage/cost, structured logs and SQLite
 * backups. Polls the system APIs every 5 s and cleans up on unmount.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  Database,
  Gauge,
  HardDriveDownload,
  Layers,
  Loader2,
  Plus,
  ScrollText,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type {
  BackupInfo,
  HealthStatus,
  LayerCardInfo,
  LogLevel,
  StructuredLogEntry,
  SystemMetrics,
} from '@/lib/layers/types'

const POLL_MS = 5_000

type LogFilter = 'all' | LogLevel

/* ------------------------------- formatting -------------------------------- */

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

function formatClock(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatUsd(v: number): string {
  if (v === 0) return '$0.00'
  if (v < 0.01) return `$${v.toFixed(4)}`
  return `$${v.toFixed(2)}`
}

/* ------------------------------ the 13 layers ------------------------------- */

/** Static layer map from the production guide; live chips are injected per poll. */
const LAYERS: LayerCardInfo[] = [
  {
    n: 1,
    name: 'Frontend Foundations',
    question: 'What does the user see and touch?',
    status: 'implemented',
    implemented: [
      'Next.js 16 App Router, responsive mobile-first layout',
      'Streaming-safe: AI calls go through backend routes only, no keys in client',
      'Loading/error states on every async surface',
    ],
  },
  {
    n: 2,
    name: 'APIs & Backend Logic',
    question: 'Where does the real work happen?',
    status: 'implemented',
    implemented: [
      'All 19 API routes zod-validated, correct 400/401/403/404/429/5xx codes',
      'System prompt + AI calls server-side only',
      'Generic errors out, details to structured logs',
    ],
  },
  {
    n: 3,
    name: 'Database & Storage',
    question: 'Where does data live?',
    status: 'implemented',
    implemented: [
      'Prisma + SQLite, FK cascades on all relations',
      'Indexes on entryTime, accountId, symbol, tradeId, updatedAt',
      'AI usage table (AiUsageLog) tracks cost per call',
    ],
  },
  {
    n: 4,
    name: 'Auth & Permissions',
    question: 'Who are you, and what may you do?',
    status: 'partial',
    implemented: [
      'Single-user local deployment (design decision)',
      'Identity for rate limits & logs via user-id header or IP',
      'NextAuth v4 installed — enable before any public deploy',
    ],
  },
  {
    n: 5,
    name: 'Hosting & Deployment',
    question: 'How does code become a live URL?',
    status: 'partial',
    implemented: [
      'Standalone Next.js build behind gateway',
      'Environments via .env files (.env.example committed)',
      'Preview/prod split pending host setup',
    ],
  },
  {
    n: 6,
    name: 'Cloud & Compute',
    question: 'What machines run this?',
    status: 'implemented',
    implemented: [
      'Single-node dev server, on-demand AI via z-ai SDK (no GPUs to manage)',
      'AI spend capped by quotas, not compute',
    ],
  },
  {
    n: 7,
    name: 'CI/CD & Version Control',
    question: 'How do we ship safely?',
    status: 'partial',
    implemented: [
      'GitHub Actions workflow: lint + typecheck + build on PR (ci.yml)',
      'Schema changes via versioned Prisma migrations',
    ],
  },
  {
    n: 8,
    name: 'Security & RLS',
    question: 'How do we stop leaks?',
    status: 'implemented',
    implemented: [
      'No secrets in source (moved to env)',
      'Security headers: nosniff, DENY framing, referrer policy, permissions policy',
      'Input validation on every route; AI output never rendered as raw HTML',
    ],
  },
  {
    n: 9,
    name: 'Rate Limiting',
    question: 'How do we stop one user burning the budget?',
    status: 'implemented',
    implemented: [
      'Token-bucket per identity (IP/user), global 240/min ceiling',
      'AI endpoint: 6/min burst + 50/day quota',
      '429 + Retry-After + friendly message',
    ],
  },
  {
    n: 10,
    name: 'Caching & CDN',
    question: 'How do we avoid repeating work?',
    status: 'implemented',
    implemented: [
      'Versioned TTL caches (prompt version in key)',
      'AI trade reports cached 1h, invalidated on trade edit',
      'FX rates 1h, news 5min, stale-serve on upstream failure',
    ],
  },
  {
    n: 11,
    name: 'Load Balancing & Scaling',
    question: 'What happens at 10x?',
    status: 'partial',
    implemented: [
      '/api/health readiness probe ready for any balancer',
      'Stateless request handling; in-memory stores documented as swap-to-Redis points',
      'SQLite single writer — Postgres migration path defined',
    ],
  },
  {
    n: 12,
    name: 'Error Tracking & Logs',
    question: 'How do we know it broke first?',
    status: 'implemented',
    implemented: [
      'Structured JSON logs with request ids (ring buffer 500)',
      'p50/p95 latency + error rate per route',
      'AI usage traces: model, chars, latency, est. cost',
    ],
  },
  {
    n: 13,
    name: 'Availability & Recovery',
    question: 'How do we come back?',
    status: 'implemented',
    implemented: [
      'One-click SQLite snapshots (VACUUM INTO), records kept in DB',
      'Graceful degradation: stale cache + RSS fallback',
      'Restore runbook in backup panel',
    ],
  },
]

const STATUS_META: Record<LayerCardInfo['status'], { label: string; dot: string; text: string }> = {
  implemented: { label: 'implemented', dot: 'bg-emerald-500', text: 'text-emerald-500' },
  partial: { label: 'partial', dot: 'bg-amber-500', text: 'text-amber-500' },
  planned: { label: 'planned', dot: 'bg-zinc-400', text: 'text-muted-foreground' },
}

const LEVEL_TEXT: Record<LogLevel, string> = {
  debug: 'text-zinc-400',
  info: 'text-zinc-400',
  warn: 'text-amber-500',
  error: 'text-red-500',
}

/** Derive the live metric chip for each layer card from the latest snapshot. */
function liveChips(m: SystemMetrics | null, logLines: number): Record<number, string> {
  if (!m) return {}
  const chips: Record<number, string> = {
    1: `${m.requests.total.toLocaleString()} requests served`,
    3: `${m.usage.total.calls.toLocaleString()} AI calls logged · ${formatUsd(m.usage.total.estCostUsd)}`,
  }
  const buckets = m.rateLimits.reduce((a, r) => a + r.activeBuckets, 0)
  const throttled = m.rateLimits.reduce((a, r) => a + r.totalThrottled, 0)
  chips[9] = `${buckets} active bucket${buckets === 1 ? '' : 's'} · ${throttled} throttled`
  const activeCaches = m.caches.filter((c) => c.hits + c.misses > 0)
  if (activeCaches.length > 0) {
    chips[10] = activeCaches.map((c) => `${c.name} ${Math.round(c.hitRate * 100)}%`).join(' · ')
  }
  chips[12] = `${logLines} lines in view`
  return chips
}

/* --------------------------------- shells ---------------------------------- */

function Panel({
  title,
  icon,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string
  icon?: ReactNode
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('rounded-lg border border-border bg-card', className)}>
      <header className="flex h-10 items-center justify-between gap-2 border-b border-border px-4">
        <h3 className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {icon}
          <span className="truncate">{title}</span>
        </h3>
        {action}
      </header>
      {description && (
        <p className="px-4 pt-3 text-xs leading-relaxed text-muted-foreground">{description}</p>
      )}
      <div className={cn('p-3 sm:p-4', bodyClassName)}>{children}</div>
    </section>
  )
}

function KpiCard({
  label,
  value,
  sub,
  loading,
}: {
  label: string
  value: string
  sub?: string
  loading?: boolean
}) {
  return (
    <div className="flex min-h-[84px] flex-col justify-between gap-1 rounded-lg border border-border bg-card p-3">
      <span className="text-[9px] font-semibold uppercase leading-tight tracking-wider text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          'num text-xl font-bold leading-none tracking-tight',
          loading && 'text-muted-foreground/50',
        )}
      >
        {loading ? '—' : value}
      </span>
      <span className="num truncate text-[10px] text-muted-foreground">{sub ?? '\u00A0'}</span>
    </div>
  )
}

function StatusBadge({ status }: { status: LayerCardInfo['status'] }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wider',
        meta.text,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} aria-hidden />
      {meta.label}
    </span>
  )
}

function LayerCard({ layer, live }: { layer: LayerCardInfo; live?: string }) {
  return (
    <section className="flex flex-col rounded-lg border border-border bg-card">
      <header className="flex items-start gap-2.5 border-b border-border px-3 py-2.5">
        <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border text-[10px] font-semibold text-muted-foreground">
          {layer.n}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-xs font-semibold leading-tight">{layer.name}</h3>
            <StatusBadge status={layer.status} />
          </div>
          <p className="mt-1 text-[10px] italic leading-snug text-muted-foreground">
            {layer.question}
          </p>
        </div>
      </header>
      <div className="flex flex-1 flex-col gap-2.5 p-3">
        <ul className="space-y-1">
          {layer.implemented.map((point) => (
            <li
              key={point}
              className="flex gap-1.5 text-[11px] leading-snug text-muted-foreground"
            >
              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-foreground/30" aria-hidden />
              <span className="min-w-0">{point}</span>
            </li>
          ))}
        </ul>
        {live && (
          <div className="num mt-auto truncate rounded border border-border bg-background/40 px-2 py-1 text-[10px] text-muted-foreground">
            <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" aria-hidden />
            {live}
          </div>
        )}
      </div>
    </section>
  )
}

/* ---------------------------------- view ----------------------------------- */

export function SystemView() {
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null)
  const [logs, setLogs] = useState<StructuredLogEntry[]>([])
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [logFilter, setLogFilter] = useState<LogFilter>('all')
  const [creating, setCreating] = useState(false)

  /* keep the polling loop reading the current filter without re-subscribing */
  const logFilterRef = useRef(logFilter)
  useEffect(() => {
    logFilterRef.current = logFilter
  }, [logFilter])

  /* ------------------------------ data loading ----------------------------- */

  const fetchHealth = useCallback(async (signal?: AbortSignal) => {
    try {
      /* 503 still carries the HealthStatus body when db is down */
      const res = await fetch('/api/health', { signal, cache: 'no-store' })
      const body = (await res.json()) as HealthStatus
      if (!signal?.aborted) setHealth(body)
    } catch {
      /* offline tolerant — keep last known state */
    }
  }, [])

  const fetchMetrics = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/system/metrics', { signal, cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as SystemMetrics
      if (!signal?.aborted) setMetrics(body)
    } catch {
      /* keep last known state */
    }
  }, [])

  const fetchLogs = useCallback(async (level: LogFilter, signal?: AbortSignal) => {
    try {
      const qs = level === 'all' ? 'limit=50' : `level=${level}&limit=50`
      const res = await fetch(`/api/system/logs?${qs}`, { signal, cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as { logs: StructuredLogEntry[] }
      if (!signal?.aborted) setLogs(body.logs)
    } catch {
      /* keep last known state */
    }
  }, [])

  const fetchBackups = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/system/backups', { signal, cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as { backups: BackupInfo[] }
      if (!signal?.aborted) setBackups(body.backups)
    } catch {
      /* keep last known state */
    }
  }, [])

  /* poll every 5 s; abort in-flight requests on unmount */
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const tick = () => {
      void fetchHealth(signal)
      void fetchMetrics(signal)
      void fetchLogs(logFilterRef.current, signal)
      void fetchBackups(signal)
    }
    tick()
    const id = setInterval(tick, POLL_MS)
    return () => {
      controller.abort()
      clearInterval(id)
    }
  }, [fetchHealth, fetchMetrics, fetchLogs, fetchBackups])

  /* immediate refetch when the log level filter changes */
  useEffect(() => {
    const controller = new AbortController()
    void fetchLogs(logFilter, controller.signal)
    return () => controller.abort()
  }, [logFilter, fetchLogs])

  /* ------------------------------ backups (13) ------------------------------ */

  const createSnapshot = useCallback(async () => {
    setCreating(true)
    try {
      const res = await fetch('/api/system/backups', { method: 'POST' })
      if (!res.ok) throw new Error(`Server responded ${res.status}`)
      const body = (await res.json()) as { backup: BackupInfo }
      toast({
        title: 'Snapshot created',
        description: `${body.backup.filename} · ${formatBytes(body.backup.sizeBytes)}`,
      })
      await Promise.all([fetchBackups(), fetchMetrics(), fetchHealth()])
    } catch (e) {
      toast({
        title: 'Could not create snapshot',
        description: e instanceof Error ? e.message : 'Please try again.',
        variant: 'destructive',
      })
    } finally {
      setCreating(false)
    }
  }, [fetchBackups, fetchMetrics, fetchHealth])

  /* -------------------------------- derived --------------------------------- */

  const live = useMemo(() => liveChips(metrics, logs.length), [metrics, logs.length])

  const implementedCount = useMemo(
    () => LAYERS.filter((l) => l.status === 'implemented').length,
    [],
  )
  const partialCount = useMemo(() => LAYERS.filter((l) => l.status === 'partial').length, [])

  const cacheHitRate = useMemo(() => {
    if (!metrics || metrics.caches.length === 0) return null
    const hits = metrics.caches.reduce((a, c) => a + c.hits, 0)
    const misses = metrics.caches.reduce((a, c) => a + c.misses, 0)
    const total = hits + misses
    return total === 0 ? null : hits / total
  }, [metrics])

  const routes = useMemo(() => {
    if (!metrics) return []
    return [...metrics.routes].sort((a, b) => {
      const at = a.lastAt ? Date.parse(a.lastAt) : 0
      const bt = b.lastAt ? Date.parse(b.lastAt) : 0
      return bt - at || b.count - a.count
    })
  }, [metrics])

  const loading = !metrics
  const healthy = health?.status === 'ok'
  const uptimeSec = health?.uptimeSec ?? metrics?.uptimeSec ?? 0
  const version = health?.version ?? metrics?.version ?? '—'

  /* --------------------------------- render --------------------------------- */

  return (
    <div className="meridian-scroll flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6">
      <div className="mx-auto w-full max-w-7xl space-y-4">
        {/* header row */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              System Ops
            </h2>
            <span className="text-[11px] text-muted-foreground">13-layer production console</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1">
              <span className="relative flex h-2 w-2 shrink-0">
                {healthy && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-50" />
                )}
                <span
                  className={cn(
                    'relative inline-flex h-2 w-2 rounded-full',
                    health == null ? 'bg-zinc-400' : healthy ? 'bg-emerald-500' : 'bg-amber-500',
                  )}
                />
              </span>
              <span
                className={cn(
                  'text-[10px] font-semibold uppercase tracking-wider',
                  health == null
                    ? 'text-muted-foreground'
                    : healthy
                      ? 'text-emerald-500'
                      : 'text-amber-500',
                )}
              >
                {health == null ? 'checking' : healthy ? 'healthy' : 'degraded'}
              </span>
              {health && (
                <span className="num text-[10px] text-muted-foreground">
                  db {health.db} · {health.memoryMb} MB
                </span>
              )}
            </div>
            <span className="num rounded-md border border-border bg-card px-2.5 py-1 text-[10px] text-muted-foreground">
              v{version}
            </span>
            <span className="num rounded-md border border-border bg-card px-2.5 py-1 text-[10px] text-muted-foreground">
              up {formatUptime(uptimeSec)}
            </span>
          </div>
        </div>

        {/* KPI strip */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Activity className="h-3 w-3" />
            Live KPIs — refreshed every 5s
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="Total requests"
              value={metrics ? metrics.requests.total.toLocaleString() : '—'}
              sub={metrics ? `${metrics.requests.errors} errors` : undefined}
              loading={loading}
            />
            <KpiCard
              label="Error rate"
              value={metrics ? `${(metrics.requests.errorRate * 100).toFixed(2)}%` : '—'}
              sub={metrics ? `${metrics.throttled.total429} throttled (429)` : undefined}
              loading={loading}
            />
            <KpiCard
              label="p95 latency"
              value={metrics ? `${metrics.latency.p95Ms} ms` : '—'}
              sub={metrics ? `p50 ${metrics.latency.p50Ms} ms` : undefined}
              loading={loading}
            />
            <KpiCard
              label="In-flight"
              value={metrics ? String(metrics.requests.inFlight) : '—'}
              sub="concurrent right now"
              loading={loading}
            />
            <KpiCard
              label="AI calls today"
              value={metrics ? metrics.usage.today.calls.toLocaleString() : '—'}
              sub={metrics ? `~${formatUsd(metrics.usage.today.estCostUsd)} est. cost` : undefined}
              loading={loading}
            />
            <KpiCard
              label="Cache hit rate"
              value={cacheHitRate == null ? '—' : `${Math.round(cacheHitRate * 100)}%`}
              sub={cacheHitRate == null ? 'no activity yet' : 'all caches'}
              loading={loading}
            />
          </div>
        </section>

        {/* the 13 layers */}
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3 w-3" />
              The 13 layers
            </div>
            <span className="num text-[10px] text-muted-foreground">
              {implementedCount} implemented · {partialCount} partial ·{' '}
              {LAYERS.length - implementedCount - partialCount} planned
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {LAYERS.map((layer) => (
              <LayerCard key={layer.n} layer={layer} live={live[layer.n]} />
            ))}
          </div>
        </section>

        {/* request log (layer 12, live) */}
        <Panel
          title="Request log"
          icon={<ScrollText className="h-3.5 w-3.5" />}
          action={
            <div className="flex items-center gap-1">
              {(['all', 'info', 'warn', 'error'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLogFilter(f)}
                  className={cn(
                    'rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors',
                    logFilter === f
                      ? 'border-border bg-foreground text-background'
                      : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
          }
          bodyClassName="p-0 sm:p-0"
        >
          <div className="grid grid-cols-[52px_38px_minmax(0,1fr)_30px_44px] items-center gap-x-2 border-b border-border px-3 py-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground sm:grid-cols-[60px_42px_84px_minmax(0,1fr)_34px_50px] sm:px-4">
            <span>Time</span>
            <span>Lvl</span>
            <span className="hidden sm:block">Req id</span>
            <span>Route</span>
            <span className="text-right">Code</span>
            <span className="text-right">Ms</span>
          </div>
          <div className="meridian-scroll max-h-96 overflow-y-auto">
            {logs.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                No requests logged yet — interact with the app.
              </p>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="grid grid-cols-[52px_38px_minmax(0,1fr)_30px_44px] items-center gap-x-2 border-b border-border/50 px-3 py-1.5 last:border-b-0 hover:bg-sidebar-accent/40 sm:grid-cols-[60px_42px_84px_minmax(0,1fr)_34px_50px] sm:px-4"
                >
                  <span className="num text-[10px] text-muted-foreground">
                    {formatClock(entry.ts)}
                  </span>
                  <span
                    className={cn(
                      'text-[9px] font-semibold uppercase tracking-wider',
                      LEVEL_TEXT[entry.level],
                    )}
                  >
                    {entry.level}
                  </span>
                  <span className="num hidden truncate text-[10px] text-muted-foreground sm:block" title={entry.requestId}>
                    {entry.requestId}
                  </span>
                  <span className="truncate text-[11px]" title={`${entry.method} ${entry.route} — ${entry.message}`}>
                    {entry.route}
                  </span>
                  <span
                    className={cn(
                      'num text-right text-[11px] font-semibold',
                      entry.status == null
                        ? 'text-muted-foreground'
                        : entry.status >= 500
                          ? 'text-red-500'
                          : entry.status >= 400
                            ? 'text-amber-500'
                            : 'text-foreground',
                    )}
                  >
                    {entry.status ?? '—'}
                  </span>
                  <span className="num text-right text-[10px] text-muted-foreground">
                    {entry.latencyMs == null ? '—' : `${entry.latencyMs}`}
                  </span>
                </div>
              ))
            )}
          </div>
        </Panel>

        {/* bottom row: AI usage + backups */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* AI usage (layer 3/12) */}
          <Panel title="AI usage" icon={<Zap className="h-3.5 w-3.5" />}>
            {metrics && metrics.usage.byRoute.length > 0 ? (
              <>
                <div className="grid grid-cols-[minmax(0,1fr)_44px_56px_56px] items-center gap-x-2 border-b border-border pb-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span>Route</span>
                  <span className="text-right">Calls</span>
                  <span className="text-right">Avg ms</span>
                  <span className="text-right">Est cost</span>
                </div>
                <ul>
                  {metrics.usage.byRoute.map((r) => (
                    <li
                      key={r.route}
                      className="grid grid-cols-[minmax(0,1fr)_44px_56px_56px] items-center gap-x-2 border-b border-border/50 py-1.5 text-[11px] last:border-b-0"
                    >
                      <span className="truncate" title={r.route}>
                        {r.route}
                      </span>
                      <span className="num text-right">{r.calls}</span>
                      <span className="num text-right text-muted-foreground">
                        {Math.round(r.avgLatencyMs)}
                      </span>
                      <span className="num text-right">{formatUsd(r.estCostUsd)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                No AI calls recorded yet — generate a trade report to populate this panel.
              </p>
            )}
            {metrics && (
              <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-2.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Today
                </span>
                <span className="num text-[11px]">
                  {metrics.usage.today.calls} calls · {metrics.usage.today.failures} failures · ~
                  {formatUsd(metrics.usage.today.estCostUsd)} est.
                </span>
              </div>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
              Costs are estimates derived from the AI usage log (per-call model, characters and
              latency) — not billing data.
            </p>
          </Panel>

          {/* backups (layer 13) */}
          <Panel
            title="Backups"
            icon={<Database className="h-3.5 w-3.5" />}
            action={
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 px-2.5 text-[11px]"
                onClick={() => void createSnapshot()}
                disabled={creating}
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                {creating ? 'Creating…' : 'Create snapshot'}
              </Button>
            }
          >
            {backups.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No snapshots yet — create the first SQLite snapshot (VACUUM INTO).
              </p>
            ) : (
              <ul className="space-y-1">
                {backups.map((b) => (
                  <li
                    key={b.id}
                    className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2.5 py-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="num truncate text-[11px]" title={b.filename}>
                        {b.filename}
                      </div>
                      <div className="num text-[10px] text-muted-foreground">
                        {formatBytes(b.sizeBytes)} · {b.kind} · {formatDateTime(b.createdAt)}
                      </div>
                    </div>
                    <a
                      href={`/api/system/backups?download=${encodeURIComponent(b.filename)}`}
                      download
                      aria-label={`Download ${b.filename}`}
                      title="Download snapshot"
                      className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <HardDriveDownload className="h-3.5 w-3.5" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-3 rounded-md border border-border">
              <summary className="cursor-pointer select-none px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground">
                Restore runbook
              </summary>
              <ol className="space-y-1.5 border-t border-border px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <li className="num">1. Download a snapshot from the list above.</li>
                <li className="num">2. Stop the server.</li>
                <li className="num">3. Replace db/custom.db with the snapshot file.</li>
                <li className="num">4. Restart — verify via /api/health.</li>
              </ol>
            </details>
          </Panel>
        </div>

        {/* per-route metrics (layer 12) */}
        <Panel title="Route metrics" icon={<Gauge className="h-3.5 w-3.5" />} bodyClassName="p-0 sm:p-0">
          <div className="grid grid-cols-[minmax(0,1fr)_40px_40px_44px_36px_58px] items-center gap-x-2 border-b border-border px-3 py-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground sm:grid-cols-[minmax(0,1fr)_52px_52px_52px_52px_48px_64px] sm:px-4">
            <span>Route</span>
            <span className="text-right">Count</span>
            <span className="hidden text-right sm:block">p50 ms</span>
            <span className="text-right">p95 ms</span>
            <span className="hidden text-right sm:block">Avg ms</span>
            <span className="text-right">Err</span>
            <span className="text-right">Last seen</span>
          </div>
          <div className="meridian-scroll max-h-80 overflow-y-auto">
            {routes.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                No route traffic recorded yet.
              </p>
            ) : (
              routes.map((r) => (
                <div
                  key={r.route}
                  className="grid grid-cols-[minmax(0,1fr)_40px_40px_44px_36px_58px] items-center gap-x-2 border-b border-border/50 px-3 py-1.5 text-[11px] last:border-b-0 hover:bg-sidebar-accent/40 sm:grid-cols-[minmax(0,1fr)_52px_52px_52px_52px_48px_64px] sm:px-4"
                >
                  <span className="num truncate text-[10px]" title={r.route}>
                    {r.route}
                  </span>
                  <span className="num text-right">{r.count}</span>
                  <span className="num hidden text-right text-muted-foreground sm:block">
                    {r.p50Ms}
                  </span>
                  <span className="num text-right font-semibold">{r.p95Ms}</span>
                  <span className="num hidden text-right text-muted-foreground sm:block">
                    {Math.round(r.avgMs)}
                  </span>
                  <span
                    className={cn(
                      'num text-right',
                      r.errors > 0 ? 'text-red-500' : 'text-muted-foreground',
                    )}
                  >
                    {r.errors}
                  </span>
                  <span className="num text-right text-[10px] text-muted-foreground">
                    {r.lastAt ? formatClock(r.lastAt) : '—'}
                  </span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </div>
  )
}
