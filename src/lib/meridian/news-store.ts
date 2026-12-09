'use client'

/**
 * TradeNotBook — shared Market News state.
 *
 * Backs the News view (sidebar menu, below Lot Size): one fetch is shared
 * everywhere, the view keeps polling while it is the active view and the
 * tab is visible, and the chosen sentiment filter survives view switches.
 */

import { useMemo } from 'react'
import { create } from 'zustand'
import { fetchNews, type NewsFeedResponse, type NewsItem, type NewsSentiment } from './news'

/** Sentiment filter values used by the view chips. */
export type NewsFilter = 'all' | NewsSentiment

interface NewsState {
  data: NewsFeedResponse | null
  loading: boolean
  refreshing: boolean
  error: string | null
  fetchedAtMs: number

  /* sentiment quick-filter (persists across view switches) */
  filter: NewsFilter

  ensure: () => Promise<void>
  refresh: () => Promise<void>
  setFilter: (f: NewsFilter) => void
}

/** Upstream polls at most every 3 minutes — mirror that on the client. */
const STALE_MS = 3 * 60 * 1000

export const useNews = create<NewsState>((set, get) => ({
  data: null,
  loading: false,
  refreshing: false,
  error: null,
  fetchedAtMs: 0,

  filter: 'all',

  /** Load the feed if missing or stale (view mount + background poll). */
  ensure: async () => {
    const { data, fetchedAtMs, loading } = get()
    if (loading) return
    if (data && Date.now() - fetchedAtMs < STALE_MS) return
    set({ loading: true })
    try {
      const res = await fetchNews()
      set(
        res.ok
          ? { data: res, error: null, fetchedAtMs: Date.now() }
          : { error: res.error ?? 'News feed unavailable', fetchedAtMs: Date.now() },
      )
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Failed to load the news feed' })
    } finally {
      set({ loading: false })
    }
  },

  /** Hard refresh (bypasses the server-side cache). */
  refresh: async () => {
    if (get().refreshing) return
    set({ refreshing: true })
    try {
      const res = await fetchNews({ fresh: true })
      set(
        res.ok
          ? { data: res, error: null, fetchedAtMs: Date.now() }
          : { error: res.error ?? 'News feed unavailable' },
      )
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Failed to refresh the news feed' })
    } finally {
      set({ refreshing: false })
    }
  },

  setFilter: (f) => set({ filter: f }),
}))

/** Stable empty list — selectors must return the same reference when the feed
 * is not loaded yet, otherwise zustand re-renders on every poll of the store. */
const EMPTY_ITEMS: NewsItem[] = []

/** Sentiment counts for the view chips. */
export function useNewsCounts() {
  const items = useNews((s) => (s.data ? s.data.items : EMPTY_ITEMS))
  return useMemo(() => {
    let positive = 0
    let negative = 0
    let neutral = 0
    for (const i of items) {
      if (i.sentiment === 'positive') positive++
      else if (i.sentiment === 'negative') negative++
      else if (i.sentiment === 'neutral') neutral++
    }
    return {
      total: items.length,
      positive,
      negative,
      neutral,
      hasSentiment: positive + negative + neutral > 0,
    }
  }, [items])
}
