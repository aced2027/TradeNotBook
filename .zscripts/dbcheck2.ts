import { db } from '@/lib/db'
async function main() {
  const notes = await db.notebookNote.findMany({ where: { title: { contains: 'Untitled' } }, orderBy: { createdAt: 'asc' } })
  console.log('RESULT:', JSON.stringify(notes.map(n => ({ title: n.title, created: n.createdAt.toISOString(), kind: n.kind, plain: (n.plain || '').slice(0, 100) })), null, 1))
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1) })
