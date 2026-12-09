import { db } from '@/lib/db'
async function main() {
  const es = await db.trade.count({ where: { symbol: 'ES', entryTime: { gte: new Date('2026-11-24T00:00:00Z'), lte: new Date('2026-11-25T00:00:00Z') } } })
  const gc = await db.trade.count({ where: { symbol: 'GC', entryTime: { gte: new Date('2026-11-24T00:00:00Z'), lte: new Date('2026-11-25T00:00:00Z') } } })
  const total = await db.trade.count()
  console.log('RESULT:', JSON.stringify({ imported_es_remaining: es, imported_gc_remaining: gc, total_trades: total }))
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1) })
