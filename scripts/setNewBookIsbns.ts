/**
 * Fills in the ISBN on the four books created from the Learning Roots order (they were created without one).
 * Only books that exist and still have no ISBN are touched. Dry run by default; pass --apply to write.
 *
 * Usage (point DATABASE_URL at production, e.g. `set -a; . ./.env.production; set +a`):
 *   npx tsx scripts/setNewBookIsbns.ts            # preview
 *   npx tsx scripts/setNewBookIsbns.ts --apply    # write
 *
 * ISBNs are the Learning Roots publisher ISBN-13s (Hajj & Umrah is the edition learningroots.us sells).
 */
import { PrismaClient } from '@prisma/client';
import { loadEnv } from './ageRangeUtils';
import { normalizeIsbn } from '../src/lib/isbn';

loadEnv();

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const ISBNS: { title: string; isbn: string }[] = [
  { title: 'Miracles of the Prophets', isbn: '9781915381132' },
  { title: 'Hajj & Umrah Activity Book (Big Kids)', isbn: '9781905516896' },
  { title: 'Allah is So Kind to Me', isbn: '9781905516957' },
  { title: 'Allah Hears You and Me', isbn: '9781915381316' },
];

async function main() {
  console.log(APPLY ? 'APPLY mode' : 'DRY RUN (pass --apply to write)');
  for (const { title, isbn } of ISBNS) {
    const valid = normalizeIsbn(isbn);
    if (!valid) { console.log(`SKIP invalid ISBN ${isbn} for "${title}"`); continue; }
    const books = await prisma.book.findMany({ where: { title } });
    if (books.length !== 1) { console.log(`SKIP "${title}": found ${books.length} matching books`); continue; }
    const book = books[0];
    if (book.isbn) { console.log(`SKIP "${title}": already has ISBN ${book.isbn}`); continue; }
    console.log(`${APPLY ? 'SET' : 'would set'} "${title}" -> ${valid}`);
    if (APPLY) await prisma.book.update({ where: { id: book.id }, data: { isbn: valid } });
  }
}

main().finally(() => prisma.$disconnect());
