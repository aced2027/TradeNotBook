import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const schema = z.object({
  id: z.string().min(1),
  passed: z.boolean(),
})

/** POST /api/rule-checks — toggle a strategy rule check for a trade. */
export const POST = withApi({ route: 'POST /api/rule-checks' }, async (req) => {
  const parsed = schema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  const { id, passed } = parsed.data
  const existing = await db.tradeRuleCheck.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Rule check not found' }, { status: 404 })
  await db.tradeRuleCheck.update({ where: { id }, data: { passed } })
  return NextResponse.json({ ok: true })
})
