import { NextResponse } from 'next/server'
import { withApi } from '@/lib/layers/with-api'
import { RULES } from '@/lib/layers/ratelimit'

/**
 * TradeNotBook — Live financial news feed API.
 *
 * Primary source: newsdata.io /api/2/market (https://github.com/newsdataapi)
 * polled with q="stock market OR market movement OR wall street", sorted by
 * publish date (freshest first) in English. Items carry publisher images,
 * AI sentiment and exchange tickers.
 *
 * Robustness / credit management (newsdata.io free tier):
 *   - responses are cached server-side and served stale when the upstream
 *     key is exhausted / rate-limited, so the feed never dies;
 *   - if newsdata.io fails outright, we degrade gracefully to a Google News
 *     RSS poll of the same query (headlines are tone-classified by keyword).
 *
 * Only the most important headlines are returned: items are relevance-gated,
 * deduplicated, dropped when stale or malformed, scored (recency + source
 * prominence + market relevance + image) and capped at MAX_ITEMS.
 */

export const dynamic = 'force-dynamic'

/** L8: secrets come from the environment, never from source control. */
const NEWSDATA_KEY = process.env.NEWSDATA_API_KEY ?? ''
const NEWSDATA_QUERY = 'stock market OR market movement OR wall street'
const NEWSDATA_URL =
  `https://newsdata.io/api/2/market?apikey=${NEWSDATA_KEY}` +
  `&q=${encodeURIComponent(NEWSDATA_QUERY)}&sort=pubdatedesc&language=en`

const RSS_URL =
  'https://news.google.com/rss/search?q=stock+market+OR+market+movement+when:2d&hl=en-US&gl=US&ceid=US:en'

const CACHE_TTL_MS = 5 * 60 * 1000 // upstream poll at most every 5 minutes
const MAX_ITEMS = 12
const MAX_AGE_HOURS = 7 * 24 // keep the feed fresh — nothing older than a week
const FETCH_TIMEOUT_MS = 9000

export type NewsSentiment = 'positive' | 'negative' | 'neutral'

export interface NewsItem {
  id: string
  title: string
  summary: string
  url: string
  image: string | null
  sourceName: string
  sourceIcon: string | null
  publishedAt: string
  tickers: string[]
  sentiment: NewsSentiment | null
  tags: string[]
}

interface ScoredItem extends NewsItem {
  score: number
}

interface CachedPayload {
  ok: true
  source: string
  fetchedAt: string
  items: NewsItem[]
}

let cache: { at: number; payload: CachedPayload } | null = null

/* ------------------------------ image proxy ------------------------------- */

/**
 * Publisher images are hotlink-protected for non-browser clients, so the
 * client first loads the image directly (a real browser usually passes) and
 * falls back to this proxy when that fails. Only URLs that appeared in a
 * served feed may be proxied (SSRF guard); images are cached in memory.
 */
const imageCache = new Map<string, { buf: ArrayBuffer; contentType: string; at: number }>()
const IMAGE_TTL_MS = 30 * 60 * 1000
const IMAGE_MAX_BYTES = 3 * 1024 * 1024
const IMAGE_CACHE_MAX = 48

function isKnownImageUrl(u: string): boolean {
  if (imageCache.has(u)) return true
  return (cache?.payload.items.some((i) => i.image === u) ?? false)
}

async function fetchImage(url: string): Promise<{ buf: ArrayBuffer; contentType: string }> {
  const hit = imageCache.get(url)
  if (hit && Date.now() - hit.at < IMAGE_TTL_MS) return hit

  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.startsWith('image/')) throw new Error('not an image')
  const buf = await res.arrayBuffer()
  if (buf.byteLength > IMAGE_MAX_BYTES) throw new Error('too large')

  const entry = { buf, contentType, at: Date.now() }
  if (imageCache.size >= IMAGE_CACHE_MAX) {
    const oldest = [...imageCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
    if (oldest) imageCache.delete(oldest[0])
  }
  imageCache.set(url, entry)
  return entry
}

/* ------------------------------- utilities ------------------------------- */

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
}

function stripHtml(input: string): string {
  return decodeXmlEntities(input)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90)
}

function ageHours(iso: string, now: number): number {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY
  return Math.max(0, (now - t) / 3.6e6)
}

/** Accept only absolute http(s) image URLs. */
function safeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const u = raw.trim()
  if (!/^https?:\/\/.+/i.test(u)) return null
  if (/only\s+available|paid\s+plan/i.test(u)) return null
  return u
}

/** Headline must mention markets (or carry an exchange ticker) to qualify. */
const MARKET_LEXICON =
  /\b(stock|stocks|market|markets|shares?|equit(?:y|ies)|nasdaq|nyse|dow|s&p|spx|nifty|sensex|nikkei|hang\s?seng|dax|ftse|wall\s?street|index|indices|rally|rallies|selloff|sell-off|bull(?:ish)?|bear(?:ish)?|fed|fomc|earnings|revenue|profit|loss|ipo|valuation|dividend|ticker|intraday|closing|open(?:s|ed)? (?:higher|lower|flat)|price target|upgrade|downgrade)\b/i

/* ----------------------------- importance core ---------------------------- */

function dedupeAndScore(items: ScoredItem[], now: number): NewsItem[] {
  const seen = new Set<string>()
  const kept: ScoredItem[] = []

  for (const item of items) {
    if (!item.title || item.title.length < 15 || !item.url) continue
    if (!Number.isFinite(Date.parse(item.publishedAt))) continue
    // relevance gate — no market signal, no slot in the feed
    if (!MARKET_LEXICON.test(item.title) && item.tickers.length === 0) continue
    const age = ageHours(item.publishedAt, now)
    if (age > MAX_AGE_HOURS) continue
    const key = normalizeTitle(item.title)
    if (!key || seen.has(key)) continue
    seen.add(key)
    kept.push(item)
  }

  kept.sort((a, b) => b.score - a.score || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))

  return kept.slice(0, MAX_ITEMS).map(({ score: _score, ...rest }) => rest)
}

/* ------------------------------ newsdata.io ------------------------------- */

interface NewsdataResult {
  id?: string
  title?: string
  description?: string
  meta_description?: string
  url?: string
  published_at?: string
  fetched_at?: string
  ticker?: string[]
  keyword?: string[]
  media?: { image_url?: unknown } | null
  source?: { name?: string; url?: string; icon_url?: string; priority?: number }
  ai?: {
    summary?: string
    sentiment?: { label?: string }
    tag?: string[]
  }
}

/** The free plan fills paid-only fields with this placeholder — detect it. */
const PAID_PLACEHOLDER = /only available in paid plans/i

function mapNewsdata(raw: NewsdataResult[], now: number): ScoredItem[] {
  return raw.map((r, order) => {
    const publishedAt = String(r.published_at ?? r.fetched_at ?? '')
    const sentimentRaw = r.ai?.sentiment?.label
    const sentiment: NewsSentiment | null =
      sentimentRaw === 'positive' || sentimentRaw === 'negative' || sentimentRaw === 'neutral'
        ? sentimentRaw
        : null

    // summary: AI summary when the plan allows it, meta description otherwise
    const aiSummary = String(r.ai?.summary ?? '')
    const summary = stripHtml(
      PAID_PLACEHOLDER.test(aiSummary) || aiSummary.length < 40
        ? String(r.meta_description ?? r.description ?? '')
        : aiSummary,
    )

    const priority = Number(r.source?.priority ?? 0) || 0
    // tickers arrive with duplicates ("TCS","TCS","TCS") — dedupe, cap at 4
    const tickers = [...new Set((Array.isArray(r.ticker) ? r.ticker : []).map(String))]
      .filter((t) => t.length > 0 && t.length <= 10 && !PAID_PLACEHOLDER.test(t))
      .slice(0, 4)
    const image = safeImageUrl(r.media?.image_url)

    // importance: recency (≤60) + source prominence (≤25) + market relevance
    // (ticker 8, sentiment 4, image 4, substance 3) + API order (≤20).
    const age = ageHours(publishedAt, now)
    let score = 0
    if (Number.isFinite(age)) score += Math.max(0, 60 - age * 1.5)
    score += Math.min(25, priority / 40000)
    if (tickers.length) score += 8
    if (sentiment) score += 4
    if (image) score += 4
    if (summary.length > 80) score += 3
    score += Math.max(0, 20 - order * 2)

    return {
      id: String(r.id ?? r.url ?? `${order}-${publishedAt}`),
      title: stripHtml(String(r.title ?? '')),
      summary,
      url: String(r.url ?? ''),
      image,
      sourceName: String(r.source?.name ?? 'Newsdata'),
      sourceIcon: safeImageUrl(r.source?.icon_url),
      publishedAt: Number.isFinite(Date.parse(publishedAt))
        ? new Date(publishedAt).toISOString()
        : new Date(now).toISOString(),
      tickers,
      sentiment,
      tags: (Array.isArray(r.ai?.tag) ? (r.ai?.tag as string[]) : []).slice(0, 3).map(String),
      score,
    }
  })
}

async function fetchNewsdata(now: number): Promise<ScoredItem[]> {
  const res = await fetch(NEWSDATA_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  const data = (await res.json()) as {
    status?: string
    results?: NewsdataResult[] | { message?: string; code?: string }
  }
  if (!res.ok || data.status !== 'success' || !Array.isArray(data.results)) {
    const message =
      !Array.isArray(data.results) && data.results && 'message' in data.results
        ? String(data.results.message)
        : `HTTP ${res.status}`
    throw new Error(`newsdata.io: ${message}`)
  }
  return mapNewsdata(data.results, now)
}

/* --------------------------- sentiment inference --------------------------- */

/**
 * Keyword tone classifier for RSS headlines (the fallback source carries no
 * sentiment field). Headlines that match neither lexicon are classified as
 * neutral so every feed item lands in exactly one sentiment filter bucket.
 */
const BULLISH_RE =
  /\b(surges?|surged|soars?|soared|rally|rallies|rallying|jumps?|jumped|gains?|gained|rises?|rising|rose|climbs?|climbed|record high|all-time high|beats?|beat estimates|outperforms?|upgrades?|upgraded|bullish|rebounds?|rebound|recovers?|boom|profits?|tops? estimates|blowout|upbeat|strong(?:er|est)? (?:earnings|results|growth|demand)| optimism|optimistic)\b/i
const BEARISH_RE =
  /\b(plunges?|plunged|plummets?|plummeted|sinks?|sinking|sank|falls?|falling|fell|drops?|dropped|dropping|slumps?|slumped|crashes?|crashed|crashing|tumbles?|tumbled|loss(?:es)?|miss(?:es)?|missed|downgrades?|downgraded|bearish|selloff|sell-off|recession|fears?|warns?|warning|weak(?:er|est)? (?:earnings|results|guidance|demand|sales)|cuts? (?:guidance|outlook|forecast|jobs)|slides?|slid|turmoil|selloffs?|concerns? over)\b/i

function inferSentiment(title: string): NewsSentiment {
  if (BULLISH_RE.test(title)) return 'positive'
  if (BEARISH_RE.test(title)) return 'negative'
  return 'neutral'
}

/* ---------------------------- Google News RSS ----------------------------- */

function parseRss(xml: string, now: number): ScoredItem[] {
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? []
  return blocks.map((block, order) => {
    const pick = (tag: string): string => {
      const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))
      return m ? m[1] : ''
    }
    const sourceMatch = block.match(/<source(?:\s[^>]*)?>([\s\S]*?)<\/source>/)
    const sourceName = sourceMatch ? stripHtml(sourceMatch[1]) : 'Google News'
    let title = stripHtml(pick('title'))
    // Google News appends " - Publisher" to titles — strip the duplicate.
    if (sourceName && title.toLowerCase().endsWith(` - ${sourceName.toLowerCase()}`)) {
      title = title.slice(0, title.length - sourceName.length - 3).trim()
    }
    // Google News description embeds an <img> + anchor; harvest both.
    const descRaw = pick('description')
    const summary = stripHtml(descRaw).slice(0, 220)
    const imgMatch = descRaw.match(/<img[^>]+src=["']([^"']+)["']/i)
    const pubDateRaw = pick('pubDate')
    const publishedAt = Date.parse(pubDateRaw)
    const age = Number.isFinite(publishedAt) ? (now - publishedAt) / 3.6e6 : Number.POSITIVE_INFINITY

    // importance: recency (≤60) + Google relevancy order (≤30) + major-outlet bonus.
    let score = 0
    if (Number.isFinite(age)) score += Math.max(0, 60 - age * 2)
    score += Math.max(0, 30 - order * 2.5)
    const major = /reuters|bloomberg|cnbc|wsj|marketwatch|financial times|barron's|investing\.com|yahoo finance|forbes|associated press/i
    if (major.test(sourceName)) score += 10

    // keyword tone classification (RSS carries no sentiment field)
    const sentiment = inferSentiment(title)
    if (sentiment !== 'neutral') score += 4
    if (imgMatch) score += 4

    return {
      id: pick('guid') || `${order}-${title}`,
      title,
      summary,
      url: pick('link'),
      image: imgMatch ? safeImageUrl(imgMatch[1]) : null,
      sourceName,
      sourceIcon: null,
      publishedAt: Number.isFinite(publishedAt) ? new Date(publishedAt).toISOString() : '',
      tickers: [],
      sentiment,
      tags: [],
      score,
    }
  })
}

async function fetchGoogleNews(now: number): Promise<ScoredItem[]> {
  const res = await fetch(RSS_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: 'no-store',
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko)',
    },
  })
  if (!res.ok) throw new Error(`Google News RSS: HTTP ${res.status}`)
  return parseRss(await res.text(), now)
}

/* -------------------------------- handler --------------------------------- */

export const GET = withApi({ route: 'GET /api/news', rule: RULES.proxy }, async (req) => {
  const now = Date.now()
  const url = new URL(req.url)

  /* image proxy: /api/news?img=<encoded url> (feed allow-listed URLs only) */
  const imgParam = url.searchParams.get('img')
  if (imgParam) {
    if (!/^https?:\/\/.+/i.test(imgParam) || !isKnownImageUrl(imgParam)) {
      return new NextResponse('Not found', { status: 404 })
    }
    try {
      const { buf, contentType } = await fetchImage(imgParam)
      return new NextResponse(buf, {
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=1800, immutable',
        },
      })
    } catch {
      return new NextResponse('Not found', { status: 404 })
    }
  }

  const bypassCache = url.searchParams.get('fresh') === '1'

  if (!bypassCache && cache && now - cache.at < CACHE_TTL_MS) {
    return NextResponse.json(cache.payload, { headers: { 'Cache-Control': 'no-store' } })
  }

  let items: ScoredItem[]
  let source: string
  let warning: string | null = null

  try {
    // no API key configured → go straight to the RSS fallback (L8/L13)
    if (!NEWSDATA_KEY) throw new Error('NEWSDATA_API_KEY not configured — using RSS fallback')
    items = await fetchNewsdata(now)
    source = 'newsdata.io'
    if (items.length === 0) throw new Error('newsdata.io returned no usable results')
  } catch (primaryError) {
    warning = primaryError instanceof Error ? primaryError.message : String(primaryError)
    try {
      items = await fetchGoogleNews(now)
      source = 'Google News'
    } catch (fallbackError) {
      const fallbackMessage =
        fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
      // every source failed — serve the last good payload stale if we can
      if (cache) {
        return NextResponse.json(
          {
            ...cache.payload,
            warning: `Live sources unreachable — showing the cached feed. (${warning} | ${fallbackMessage})`,
          },
          { headers: { 'Cache-Control': 'no-store' } },
        )
      }
      return NextResponse.json(
        {
          ok: false,
          error: `All news sources failed. newsdata.io: ${warning} | Google News: ${fallbackMessage}`,
        },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  }

  const payload: CachedPayload = {
    ok: true,
    source,
    fetchedAt: new Date(now).toISOString(),
    items: dedupeAndScore(items, now),
  }

  if (payload.items.length > 0) {
    cache = { at: now, payload }
  }

  return NextResponse.json(
    warning ? { ...payload, warning } : payload,
    { headers: { 'Cache-Control': 'no-store' } },
  )
})
