import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

export const GET = withApi({ route: 'GET /api/tags' }, async (_req) => {
  const tags = await db.tag.findMany({ orderBy: { name: 'asc' } })
  return NextResponse.json(tags)
})

export const POST = withApi({ route: 'POST /api/tags' }, async (req) => {
  const parsed = z
    .object({ name: z.string().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
    .safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid tag payload' }, { status: 400 })
  const { name, color } = parsed.data
  const existing = await db.tag.findUnique({ where: { name } })
  if (existing) return NextResponse.json(existing)
  const tag = await db.tag.create({ data: { name, color } })
  return NextResponse.json(tag)
})

export const DELETE = withApi({ route: 'DELETE /api/tags' }, async (req) => {
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  await db.tag.delete({ where: { id } })
  return NextResponse.json({ ok: true })
})
