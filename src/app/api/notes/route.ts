import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { safeJsonArray } from '@/lib/meridian/server/serialize'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

const noteSchema = z.object({
  id: z.string().optional(),
  folderId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  contentHtml: z.string().max(200_000),
  plain: z.string().max(40_000).optional(),
  kind: z.enum(['note', 'daily', 'trade', 'session', 'recap']).optional(),
  isFavorite: z.boolean().optional(),
  isTemplate: z.boolean().optional(),
  tradeId: z.string().nullable().optional(),
  dayDate: z.string().nullable().optional(),
  sessionLog: z.array(z.object({ t: z.string().max(10), text: z.string().max(2000) })).optional(),
})

export const GET = withApi({ route: 'GET /api/notes' }, async (_req) => {
  const notes = await db.notebookNote.findMany({ orderBy: { updatedAt: 'desc' } })
  return NextResponse.json(notes)
})

export const POST = withApi({ route: 'POST /api/notes' }, async (req) => {
  const parsed = noteSchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid note payload' }, { status: 400 })
  const n = parsed.data

  // uniqueness: one daily journal note per day
  if (n.kind === 'daily' && n.dayDate) {
    const existing = await db.notebookNote.findFirst({ where: { kind: 'daily', dayDate: n.dayDate, id: { not: n.id ?? '' } } })
    if (existing && existing.id !== n.id) {
      return NextResponse.json({ error: 'A daily journal note already exists for this day' }, { status: 409 })
    }
  }

  const data = {
    folderId: n.folderId ?? null,
    title: n.title,
    contentHtml: n.contentHtml,
    plain: n.plain ?? '',
    kind: n.kind ?? 'note',
    isFavorite: n.isFavorite ?? false,
    isTemplate: n.isTemplate ?? false,
    tradeId: n.tradeId ?? null,
    dayDate: n.dayDate ?? null,
    sessionLog: JSON.stringify(n.sessionLog ?? []),
  }

  const note = n.id
    ? await db.notebookNote.update({ where: { id: n.id }, data })
    : await db.notebookNote.create({ data })

  return NextResponse.json({
    id: note.id,
    folderId: note.folderId,
    title: note.title,
    contentHtml: note.contentHtml,
    plain: note.plain,
    kind: note.kind,
    isFavorite: note.isFavorite,
    isTemplate: note.isTemplate,
    tradeId: note.tradeId,
    dayDate: note.dayDate,
    sessionLog: safeJsonArray(note.sessionLog).length ? (JSON.parse(note.sessionLog) as { t: string; text: string }[]) : [],
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  })
})

export const DELETE = withApi({ route: 'DELETE /api/notes' }, async (req) => {
  const params = new URL(req.url).searchParams
  const id = params.get('id')
  const ids = params.get('ids')

  /* single delete */
  if (id) {
    await db.notebookNote.delete({ where: { id } })
    return NextResponse.json({ ok: true, deleted: 1 })
  }

  /* bulk delete — comma-separated id list */
  if (ids) {
    const list = ids
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
    if (!list.length) return NextResponse.json({ error: 'ids required' }, { status: 400 })
    if (list.length > 500) {
      return NextResponse.json({ error: 'Bulk delete limited to 500 notes per request' }, { status: 400 })
    }
    const res = await db.notebookNote.deleteMany({ where: { id: { in: list } } })
    return NextResponse.json({ ok: true, deleted: res.count })
  }

  return NextResponse.json({ error: 'id or ids required' }, { status: 400 })
})
