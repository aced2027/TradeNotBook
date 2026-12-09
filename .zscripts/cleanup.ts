import { db } from '@/lib/db'
async function main() {
  // find imported test trades by exact prices
  const imported = await db.trade.findMany({ where: { OR: [
    { AND: [{ symbol: 'ES' }, { entryPrice: 6000.25 }, { exitPrice: 6010.50 }] },
    { AND: [{ symbol: 'GC' }, { entryPrice: 2650.0 }, { exitPrice: 2655.75 }] }
  ] } })
  console.log('Found imported trades:', imported.map(t => `${t.id} ${t.symbol}`))
  for (const t of imported) {
    await db.trade.delete({ where: { id: t.id } })
  }
  const total = await db.trade.count()
  console.log('CLEANUP DONE. Total trades:', total)
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1) })
