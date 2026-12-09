import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withApi } from '@/lib/layers/with-api'

export const dynamic = 'force-dynamic'

export const POST = withApi({ route: 'POST /api/folders' }, async (req) => {
  const parsed = z.object({ name: z.string().min(1).max(60) }).safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: 'Invalid folder name' }, { status: 400 })
  const { name } = parsed.data
  if (await db.notebookFolder.findFirst({ where: { name } })) {
    return NextResponse.json({ error: 'Folder already exists' }, { status: 409 })
  }
  const count = await db.notebookFolder.count()
  const folder = await db.notebookFolder.create({ data: { name, sortOrder: count } })
  return NextResponse.json({ id: folder.id, name: folder.name, icon: folder.icon, sortOrder: folder.sortOrder, isSystem: folder.isSystem })
})

export const DELETE = withApi({ route: 'DELETE /api/folders' }, async (req) => {
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const folder = await db.notebookFolder.findUnique({ where: { id } })
  if (!folder) return NextResponse.json({ error: 'Folder not found' }, { status: 404 })
  if (folder.isSystem) return NextResponse.json({ error: 'System folders cannot be deleted' }, { status: 400 })
  await db.notebookNote.updateMany({ where: { folderId: id }, data: { folderId: null } })
  await db.notebookFolder.delete({ where: { id } })
  return NextResponse.json({ ok: true })
})
