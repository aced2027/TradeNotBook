'use client'

/**
 * TradeNotBook — News view (sidebar menu, right below Lot Size).
 *
 * Professional live markets feed: featured top story with a cover image,
 * a responsive card grid with publisher images, sentiment quick-filters
 * with a live distribution meter, live/pause auto-refresh and NEW badges
 * for freshly arrived headlines. Data comes from the shared news store
 * (newsdata.io primary, Google News RSS fallback) — see /api/news.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Info,
  Newspaper,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { timeAgo, type NewsItem } from '@/lib/meridian/news'
import { useNews, useNewsCounts, type NewsFilter } from '@/lib/meridian/news-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const POLL_MS = 60_000

const SENTIMENT_STYLES: Record<string, string> = {
  positive: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  negative: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400',
  neutral: 'border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400',
}

const FILTER_META: { id: NewsFilter; label: string; dot: string }[] = [
  { id: 'all', label: 'All', dot: 'bg-foreground/60' },
  { id: 'positive', label: 'Bullish', dot: 'bg-emerald-500' },
  { id: 'negative', label: 'Bearish', dot: 'bg-rose-500' },
  { id: 'neutral', label: 'Neutral', dot: 'bg-zinc-400' },
]

export function NewsView() {
  const filter = useNews((s) => s.filter)
  const setFilter = useNews((s) => s.setFilter)
  const data = useNews((s) => s.data)
  const loading = useNews((s) => s.loading)
  const refreshing = useNews((s) => s.refreshing)
  const error = useNews((s) => s.error)
  const ensure = useNews((s) => s.ensure)
  const refresh = useNews((s) => s.refresh)

  const counts = useNewsCounts()

  const [live, setLive] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [newIds, setNewIds] = useState<Set<string>>(new Set())

  const seenRef = useRef<Set<string>>(new Set())
  const lastFetchRef = useRef(0)
  const liveRef = useRef(live)

  useEffect(() => {
    liveRef.current = live
  }, [live])

  /* ------------------------------ data loading ----------------------------- */

  const absorb = useCallback((res: { items: NewsItem[] }) => {
    lastFetchRef.current = Date.now()
    const incoming = res.items.map((i) => i.id)
    const arrived =
      seenRef.current.size > 0 ? incoming.filter((id) => !seenRef.current.has(id)) : []
    incoming.forEach((id) => seenRef.current.add(id))
    setNewIds(new Set(arrived))
  }, [])

  /* warm / refresh the shared cache whenever the view mounts */
  useEffect(() => {
    ensure().then(() => {
      const d = useNews.getState().data
      if (d) absorb(d)
    })
  }, [ensure, absorb])

  /* 1-second ticker so "Xs ago" stamps stay live while on the view */
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  /* poll while the view is mounted, live & tab visible; catch up on focus */
  useEffect(() => {
    const id = setInterval(() => {
      if (!liveRef.current || document.visibilityState !== 'visible') return
      if (Date.now() - lastFetchRef.current < POLL_MS - 2000) return
      ensure().then(() => {
        const d = useNews.getState().data
        if (d) absorb(d)
      })
    }, POLL_MS)
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        liveRef.current &&
        Date.now() - lastFetchRef.current > POLL_MS
      ) {
        ensure().then(() => {
          const d = useNews.getState().data
          if (d) absorb(d)
        })
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ensure, absorb])

  const doRefresh = useCallback(() => {
    if (refreshing) return
    refresh().then(() => {
      const d = useNews.getState().data
      if (d) absorb(d)
    })
  }, [refreshing, refresh, absorb])

  /* -------------------------------- derived -------------------------------- */

  const items = useMemo(() => {
    const all = data?.items ?? []
    if (filter === 'all') return all
    return all.filter((i) => i.sentiment === filter)
  }, [data, filter])

  const chips = useMemo(
    () =>
      FILTER_META.map((f) => ({
        ...f,
        count:
          f.id === 'all'
            ? counts.total
            : f.id === 'positive'
              ? counts.positive
              : f.id === 'negative'
                ? counts.negative
                : counts.neutral,
      })),
    [counts],
  )

  /* sentiment distribution meter (share of the feed per tone) */
  const meter = useMemo(() => {
    const { total, positive, negative, neutral } = counts
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0)
    return { positive: pct(positive), negative: pct(negative), neutral: pct(neutral) }
  }, [counts])

  /* -------------------------------- render --------------------------------- */

  return (
    <div className="flex-1 overflow-y-auto meridian-scroll" data-testid="news-view">
      <div className="mx-auto max-w-6xl p-3 sm:p-4 lg:p-6 space-y-4">
        {/* control bar */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                live ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400',
              )}
            />
            {data ? `Updated ${timeAgo(data.fetchedAt, now)}` : 'Connecting…'}
          </span>
          {data && (
            <Badge variant="secondary" className="text-[10px] font-medium h-4 px-1.5">
              {data.source}
            </Badge>
          )}
          {data?.warning && (
            <span
              className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 min-w-0"
              title={data.warning}
            >
              <Info className="h-3 w-3 shrink-0" />
              <span className="truncate">degraded source</span>
            </span>
          )}
          <span className="num ml-auto text-[11px] text-muted-foreground">
            {counts.hasSentiment && filter !== 'all' ? `${items.length} shown` : `${items.length} headlines`}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant={live ? 'secondary' : 'outline'}
              size="sm"
              className="h-7 gap-1.5 px-2 text-[11px]"
              onClick={() => setLive((v) => !v)}
              title={live ? 'Pause auto-refresh' : 'Resume auto-refresh'}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  live ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400',
                )}
              />
              <span>{live ? 'Live' : 'Paused'}</span>
            </Button>
            <Button
              size="sm"
              className="h-7 gap-1.5 px-2 text-[11px]"
              onClick={doRefresh}
              disabled={refreshing}
              title="Refresh feed"
            >
              <RefreshCw className={cn('h-3 w-3', refreshing && 'animate-spin')} />
              <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </Button>
          </div>
        </div>

        {/* sentiment quick-filters + distribution meter */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter headlines by sentiment"
          >
            {chips.map((c) => {
              const active = filter === c.id
              return (
                <button
                  key={c.id}
                  onClick={() => setFilter(c.id)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 h-7 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-foreground/40 bg-foreground text-background'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/25',
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', c.dot)} />
                  {c.label}
                  <span className={cn('num text-[10px]', active ? 'opacity-70' : 'text-muted-foreground/70')}>
                    {c.count}
                  </span>
                </button>
              )
            })}
          </div>
          {counts.hasSentiment && (
            <div className="flex items-center gap-2 min-w-[180px] max-w-xs flex-1 sm:flex-none sm:w-48">
              <div
                className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={`Sentiment mix: ${meter.positive}% bullish, ${meter.negative}% bearish, ${meter.neutral}% neutral`}
              >
                <div className="bg-emerald-500" style={{ width: `${meter.positive}%` }} />
                <div className="bg-rose-500" style={{ width: `${meter.negative}%` }} />
                <div className="bg-zinc-400" style={{ width: `${meter.neutral}%` }} />
              </div>
              <span className="num text-[10px] text-muted-foreground whitespace-nowrap">
                {meter.positive}% bull
              </span>
            </div>
          )}
        </div>

        {/* feed */}
        <div className="space-y-4">
          {loading && !data ? (
            <div className="space-y-4" aria-label="Loading news feed">
              {/* hero skeleton */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <Skeleton className="w-full aspect-[16/7] rounded-none" />
                <div className="p-4 space-y-2.5">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
              {/* grid skeleton */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="rounded-xl border border-border bg-card overflow-hidden">
                    <Skeleton className="w-full aspect-video rounded-none" />
                    <div className="p-3.5 space-y-2">
                      <Skeleton className="h-3 w-32" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-3 w-3/4" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : error && items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border flex flex-col items-center justify-center gap-3 text-center p-10 my-10">
              <div className="rounded-full border border-border bg-card p-3.5">
                <TriangleAlert className="h-5 w-5 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold">News feed unavailable</h3>
                <p className="text-xs text-muted-foreground max-w-[32ch] mx-auto">{error}</p>
              </div>
              <Button size="sm" onClick={doRefresh} disabled={refreshing}>
                <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} /> Try again
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border flex flex-col items-center justify-center gap-3 text-center p-10 my-10">
              <div className="rounded-full border border-border bg-card p-3.5">
                <Newspaper className="h-5 w-5 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold">
                  {filter === 'all' ? 'No important headlines right now' : 'Nothing in this filter'}
                </h3>
                <p className="text-xs text-muted-foreground max-w-[36ch]">
                  {filter === 'all'
                    ? 'The feed only surfaces high-relevance market stories. Check back shortly.'
                    : 'No headlines match this sentiment at the moment — try All.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              <HeroStory item={items[0]} isNew={newIds.has(items[0].id)} now={now} />
              {items.length > 1 && (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {items.slice(1).map((item) => (
                    <StoryCard key={item.id} item={item} isNew={newIds.has(item.id)} now={now} />
                  ))}
                </div>
              )}
            </>
          )}

          {!loading && items.length > 0 && (
            <p className="text-[10px] text-muted-foreground text-center pt-1 pb-2">
              Ranked by recency · source prominence · market relevance. Headlines open on the
              publisher&apos;s site.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------- sub-components ---------------------------- */

function SourceAvatar({ item, size = 20 }: { item: NewsItem; size?: number }) {
  const [failed, setFailed] = useState(false)
  const letter = item.sourceName.charAt(0).toUpperCase() || 'N'
  if (item.sourceIcon && !failed) {
    return (
      <img
        src={item.sourceIcon}
        alt=""
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="rounded-[4px] object-cover border border-border shrink-0"
        style={{ height: size, width: size }}
      />
    )
  }
  return (
    <div
      className="rounded-[4px] bg-foreground/5 dark:bg-white/10 border border-border flex items-center justify-center text-[9px] font-bold shrink-0"
      style={{ height: size, width: size }}
    >
      {letter}
    </div>
  )
}

/** Fallback chain for a publisher image, tried in order until one loads. */
function imageStages(image: string, cdnWidth: number): string[] {
  const encoded = encodeURIComponent(image)
  return [
    image, // 1. direct — a real browser usually passes hotlink checks
    // 2. wsrv.nl public image CDN — resized webp, fetches with its own infra
    `https://wsrv.nl/?url=${encoded}&w=${cdnWidth}&h=${Math.round(
      (cdnWidth * 9) / 16,
    )}&fit=cover&we&output=webp`,
    `/api/news?img=${encoded}`, // 3. our server-side proxy (sandbox network)
  ]
}

/**
 * Publisher image with layered loading. Hotlink-protected or unreachable
 * publishers fall through the chain (direct → CDN → server proxy) and a
 * watchdog advances hanging connections instead of waiting for the
 * browser's own timeout. The last resort is a subtle branded tile.
 */
function Thumb({
  item,
  className,
  size,
  cdnWidth = 240,
  eager = false,
}: {
  item: NewsItem
  className?: string
  size?: number
  /** CDN re-render width hint — larger for the hero card. */
  cdnWidth?: number
  /** Hero images load eagerly (above the fold). */
  eager?: boolean
}) {
  const stages = useMemo(
    () => (item.image ? imageStages(item.image, cdnWidth) : []),
    [item.image, cdnWidth],
  )
  const [stage, setStage] = useState(() => (item.image ? 0 : stages.length))
  const [loaded, setLoaded] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)

  /* watchdog — a hung connection (e.g. unreachable host) advances the chain */
  useEffect(() => {
    if (stage >= stages.length || loaded) return
    const t = setTimeout(() => {
      const el = imgRef.current
      if (!el || !(el.complete && el.naturalWidth > 0)) {
        setStage((s) => s + 1)
      }
    }, 6000)
    return () => clearTimeout(t)
  }, [stage, loaded, stages.length])

  if (stage >= stages.length || stages.length === 0) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-muted/70 dark:bg-white/5 border border-border/60 shrink-0',
          className,
        )}
        style={size ? { width: size, height: size } : undefined}
        aria-hidden
      >
        <Newspaper className="h-5 w-5 text-muted-foreground/40" />
      </div>
    )
  }

  return (
    <img
      ref={imgRef}
      src={stages[stage]}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setStage((s) => s + 1)}
      className={cn('object-cover bg-muted/70 shrink-0', className)}
      style={size ? { width: size, height: size } : undefined}
    />
  )
}

function NewsBadges({ item }: { item: NewsItem }) {
  if (!item.sentiment && item.tickers.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {item.sentiment && (
        <Badge
          variant="outline"
          className={cn('text-[10px] capitalize h-4 px-1.5', SENTIMENT_STYLES[item.sentiment])}
        >
          {item.sentiment}
        </Badge>
      )}
      {item.tickers.slice(0, 3).map((t) => (
        <Badge key={t} variant="outline" className="num text-[10px] font-semibold h-4 px-1.5">
          {t}
        </Badge>
      ))}
    </div>
  )
}

function MetaLine({
  item,
  isNew,
  now,
}: {
  item: NewsItem
  isNew: boolean
  now: number
}) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground min-w-0">
      <SourceAvatar item={item} />
      <span className="font-semibold text-foreground truncate max-w-[16ch]">{item.sourceName}</span>
      <span aria-hidden>·</span>
      <span className="num shrink-0">{timeAgo(item.publishedAt, now)}</span>
      {isNew && (
        <Badge className="h-4 px-1.5 text-[9px] font-bold bg-emerald-500 text-white border-0 shrink-0">
          NEW
        </Badge>
      )}
    </div>
  )
}

/** Featured top story — full-width cover image, prominent headline. */
function HeroStory({ item, isNew, now }: { item: NewsItem; isNew: boolean; now: number }) {
  return (
    <article
      className={cn(
        'rounded-xl border bg-card overflow-hidden transition-colors',
        isNew ? 'border-emerald-500/50' : 'border-border hover:border-foreground/20',
      )}
    >
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group/hero grid lg:grid-cols-[1.5fr_1fr] block"
        aria-label={`${item.title} — opens on ${item.sourceName}`}
      >
        <div className="relative min-h-[200px] sm:min-h-[260px]">
          <Thumb item={item} className="absolute inset-0 h-full w-full" cdnWidth={896} eager />
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 to-transparent pointer-events-none" />
          <div className="absolute top-2.5 left-2.5 flex gap-1.5">
            <Badge className="h-5 px-2 text-[10px] font-bold bg-black/70 text-white border-0 backdrop-blur-sm">
              Top story
            </Badge>
            {isNew && (
              <Badge className="h-5 px-2 text-[10px] font-bold bg-emerald-500 text-white border-0 backdrop-blur-sm">
                NEW
              </Badge>
            )}
          </div>
        </div>
        <div className="p-4 sm:p-5 space-y-2.5 flex flex-col justify-center">
          <MetaLine item={item} isNew={false} now={now} />
          <h2 className="font-display font-bold text-lg sm:text-xl leading-snug transition-colors group-hover/hero:text-emerald-600 dark:group-hover/hero:text-emerald-400">
            {item.title}
          </h2>
          {item.summary && (
            <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed line-clamp-4">
              {item.summary}
            </p>
          )}
          <NewsBadges item={item} />
        </div>
      </a>
    </article>
  )
}

/** Standard story — cover image on top, text below. */
function StoryCard({ item, isNew, now }: { item: NewsItem; isNew: boolean; now: number }) {
  return (
    <article
      className={cn(
        'rounded-xl border bg-card overflow-hidden transition-colors flex flex-col',
        isNew ? 'border-emerald-500/50' : 'border-border hover:border-foreground/20',
      )}
    >
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group/card flex flex-col flex-1"
        aria-label={`${item.title} — opens on ${item.sourceName}`}
      >
        <Thumb item={item} className="w-full aspect-video border-b border-border/60" cdnWidth={480} />
        <div className="p-3.5 space-y-2 flex-1 flex flex-col">
          <MetaLine item={item} isNew={isNew} now={now} />
          <h3 className="font-semibold text-[13.5px] leading-snug transition-colors group-hover/card:text-emerald-600 dark:group-hover/card:text-emerald-400 line-clamp-2">
            {item.title}
          </h3>
          {item.summary && (
            <p className="text-[11.5px] text-muted-foreground leading-relaxed line-clamp-2">
              {item.summary}
            </p>
          )}
          <div className="mt-auto pt-0.5">
            <NewsBadges item={item} />
          </div>
        </div>
      </a>
    </article>
  )
}
