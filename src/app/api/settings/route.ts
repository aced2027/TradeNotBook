import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const settingsSchema = z.object({
  timezone: z.string(),
  revengeTradeWindowMin: z.number().int().min(0).max(1440),
  maxTradesPerDay: z.number().int().min(1).max(100),
  defaultAccountId: z.string().nullable(),
  weeklyReviewDay: z.string(),
  checklist: z.array(z.string().max(200)).max(20),
})

export const PUT = withApi({ route: 'PUT /api/settings' }, async (req) => {
  const parsed = settingsSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid settings payload' }, { status: 400 })
  const value = JSON.stringify(parsed.data)
  const existing = await db.workspaceKV.findUnique({ where: { key: 'settings' } })
  if (existing) {
    await db.workspaceKV.update({ where: { key: 'settings' }, data: { value } })
  } else {
    await db.workspaceKV.create({ data: { key: 'settings', value } })
  }
  return NextResponse.json({ ok: true })
})
