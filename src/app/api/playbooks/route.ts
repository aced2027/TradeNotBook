import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const ruleSchema = z.object({
  category: z.enum(['Market Context', 'Entry Triggers', 'Risk & Sizing', 'Trade Management & Exit']),
  text: z.string().min(1).max(400),
})

const playbookSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(80),
  description: z.string().max(2000),
  setup: z.string().max(1000),
  instruments: z.string().max(300),
  timeframes: z.string().max(200),
  sessions: z.string().max(300),
  riskPerTrade: z.number().min(0).max(100),
  category: z.string().max(60),
  rules: z.array(ruleSchema).max(24),
})

export const GET = withApi({ route: 'GET /api/playbooks' }, async (_req) => {
  const playbooks = await db.playbook.findMany({
    include: { rules: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json(playbooks)
})

export const POST = withApi({ route: 'POST /api/playbooks' }, async (req) => {
  const parsed = playbookSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid playbook payload', details: parsed.error.issues.slice(0, 5) }, { status: 400 })
  const p = parsed.data

  let playbookId = p.id
  if (playbookId) {
    const existing = await db.playbook.findUnique({ where: { id: playbookId } })
    if (!existing) return NextResponse.json({ error: 'Playbook not found' }, { status: 404 })
    await db.playbookRule.deleteMany({ where: { playbookId } })
    await db.playbook.update({
      where: { id: playbookId },
      data: {
        name: p.name,
        description: p.description,
        setup: p.setup,
        instruments: p.instruments,
        timeframes: p.timeframes,
        sessions: p.sessions,
        riskPerTrade: p.riskPerTrade,
        category: p.category,
      },
    })
  } else {
    if (await db.playbook.findFirst({ where: { name: p.name } })) {
      return NextResponse.json({ error: 'A playbook with this name already exists' }, { status: 409 })
    }
    const created = await db.playbook.create({
      data: {
        name: p.name,
        description: p.description,
        setup: p.setup,
        instruments: p.instruments,
        timeframes: p.timeframes,
        sessions: p.sessions,
        riskPerTrade: p.riskPerTrade,
        category: p.category,
      },
    })
    playbookId = created.id
  }

  if (p.rules.length) {
    await db.playbookRule.createMany({
      data: p.rules.map((r, i) => ({ playbookId: playbookId!, category: r.category, text: r.text, sortOrder: i })),
    })
  }

  const full = await db.playbook.findUnique({ where: { id: playbookId }, include: { rules: { orderBy: { sortOrder: 'asc' } } } })
  return NextResponse.json(full)
})

export const DELETE = withApi({ route: 'DELETE /api/playbooks' }, async (req) => {
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  await db.playbook.delete({ where: { id } })
  return NextResponse.json({ ok: true })
})
