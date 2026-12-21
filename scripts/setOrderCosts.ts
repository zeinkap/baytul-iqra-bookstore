/**
 * Records what was paid for the Learning Roots order (invoice: list price less 40%, plus $28 delivery on
 * 20 copies) as costPrice and shippingCost (per copy, 28 / 20 = 1.40) on each ordered book.
 * Dry run by default; pass --apply to write. Shows current vs new values, so check for overwrites.
 *
 * Usage (point DATABASE_URL at production, e.g. `set -a; . ./.env.production; set +a`):
 *   npx tsx scripts/setOrderCosts.ts            # preview
 *   npx tsx scripts/setOrderCosts.ts --apply    # write
 */
import { PrismaClient } from '@prisma/client';
import { loadEnv } from './ageRangeUtils';

loadEnv();

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const COPIES = 20;
const DELIVERY = 28;
const SHIPPING_PER_COPY = Math.round((DELIVERY / COPIES) * 100) / 100;
const DISCOUNT = 0.4;

/** Catalog title (exact) and invoice list price. */
const LINES: { title: string; list: number }[] = [
  { title: 'Miracles of the Prophets', list: 29.99 },
  { title: 'Super Stories of the Prophets', list: 24.99 },
  { title: 'Hajj & Umrah Activity Book (Big Kids)', list: 11.99 },
  { title: "Khadijah: Mother of History's Greatest Nation", list: 19.99 },
  { title: 'Allah is So Kind to Me', list: 14.99 },
  { title: 'Ramadan Activity Book (Little Kids)', list: 11.99 },
  { title: 'Ramadan Activity Book (Big Kids)', list: 11.99 },
  { title: 'My Touch & Feel Alif Baa Taa', list: 19.99 },
  { title: 'Allah Sees You and Me', list: 14.99 },
  { title: 'Allah Hears You and Me', list: 14.99 },
];

const fmt = (n: number | null) => (n == null ? '—' : n.toFixed(2));

async function main() {
  console.log(APPLY ? 'APPLY mode' : 'DRY RUN (pass --apply to write)');
  console.log(`shipping per copy: ${SHIPPING_PER_COPY.toFixed(2)}`);
  for (const { title, list } of LINES) {
    const cost = Math.round(list * (1 - DISCOUNT) * 100) / 100;
    const books = await prisma.book.findMany({ where: { title } });
    if (books.length !== 1) { console.log(`SKIP "${title}": found ${books.length} matching books`); continue; }
    const b = books[0];
    console.log(`${APPLY ? 'SET' : 'would set'} "${title}": cost ${fmt(b.costPrice)} -> ${cost.toFixed(2)}, shipping ${fmt(b.shippingCost)} -> ${SHIPPING_PER_COPY.toFixed(2)}`);
    if (APPLY) await prisma.book.update({ where: { id: b.id }, data: { costPrice: cost, shippingCost: SHIPPING_PER_COPY } });
  }
}

main().finally(() => prisma.$disconnect());
