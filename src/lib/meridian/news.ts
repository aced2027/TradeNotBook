/**
 * TradeNotBook — News feed client types & fetch helper.
 * Shapes mirror the /api/news route response.
 */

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

export interface NewsFeedResponse {
  ok: boolean
  source: string
  fetchedAt: string
  items: NewsItem[]
  warning?: string
  error?: string
}

export async function fetchNews(
  opts?: { fresh?: boolean; signal?: AbortSignal },
): Promise<NewsFeedResponse> {
  const res = await fetch(`/api/news${opts?.fresh ? '?fresh=1' : ''}`, {
    cache: 'no-store',
    signal: opts?.signal,
  })
  const data = (await res.json()) as NewsFeedResponse
  if (!res.ok && !data.error) {
    throw new Error(`News feed request failed (HTTP ${res.status})`)
  }
  return data
}

export function timeAgo(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.floor((now - t) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d ago`
  return `${Math.floor(d / 7)}w ago`
}
