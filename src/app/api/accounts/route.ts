import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const createSchema = z.object({
  name: z.string().min(1).max(80),
  broker: z.string().max(80),
  startingBalance: z.number().nonnegative(),
})

export const GET = withApi({ route: 'GET /api/accounts' }, async (_req) => {
  const accounts = await db.account.findMany({ orderBy: { createdAt: 'asc' } })
  return NextResponse.json(accounts)
})

export const POST = withApi({ route: 'POST /api/accounts' }, async (req) => {
  const parsed = createSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid account payload' }, { status: 400 })
  const { name, broker, startingBalance } = parsed.data
  if (await db.account.findFirst({ where: { name } })) {
    return NextResponse.json({ error: 'An account with this name already exists' }, { status: 409 })
  }
  const account = await db.account.create({ data: { name, broker, startingBalance } })
  return NextResponse.json({
    id: account.id,
    name: account.name,
    broker: account.broker,
    currency: account.currency,
    startingBalance: account.startingBalance,
    isActive: account.isActive,
    createdAt: account.createdAt.toISOString(),
  })
})

export const PATCH = withApi({ route: 'PATCH /api/accounts' }, async (req) => {
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const body = await req.json()
  const data: Record<string, string | number> = {}
  if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim()
  if (typeof body.broker === 'string') data.broker = body.broker
  if (typeof body.startingBalance === 'number' && body.startingBalance >= 0) data.startingBalance = body.startingBalance
  await db.account.update({ where: { id }, data })
  return NextResponse.json({ ok: true })
})

export const DELETE = withApi({ route: 'DELETE /api/accounts' }, async (req) => {
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const count = await db.trade.count({ where: { accountId: id } })
  await db.account.delete({ where: { id } })
  return NextResponse.json({ ok: true, deletedTrades: count })
})
