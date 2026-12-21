/**
 * Receives the Learning Roots order into inventory: adds the ordered quantities to stock for books already in the
 * catalog and creates the books that are new (details and cover from learningroots.us, committed to public/book-images).
 * Dry run by default (reads only); pass --apply to write.
 *
 * Usage (point DATABASE_URL at production, e.g. `set -a; . ./.env.production; set +a`):
 *   npx tsx scripts/receiveLearningRootsOrder.ts            # preview: what would change
 *   npx tsx scripts/receiveLearningRootsOrder.ts --apply    # write
 *
 * Run it ONCE: stock is added (incremented), so a second run adds the quantities again. Run `npm run db:backup`
 * first. Stock is added atomically, so sales that land while it runs are not overwritten. New books are created
 * with the ordered quantity as stock. Prices on new books are a starting point (set from Learning Roots'
 * retail price and the matching existing titles, whole dollars): check them and add cost prices in /admin/books.
 * Covers are served from /book-images, so deploy this commit before (or right after) running it or the new books
 * show a missing image until the deploy finishes. The storefront cache can show old stock for up to 5 minutes.
 */
import { PrismaClient } from '@prisma/client';
import { loadEnv } from './ageRangeUtils';

loadEnv();

const prisma = new PrismaClient();

type OrderLine = { title: string; qty: number };

/** Catalog title (exact) and quantity received. */
const ORDER: OrderLine[] = [
  { title: "Miracles of the Prophets", qty: 2 },
  { title: "Super Stories of the Prophets", qty: 2 },
  { title: "Hajj & Umrah Activity Book (Big Kids)", qty: 2 },
  { title: "Ramadan Activity Book (Little Kids)", qty: 2 },
  { title: "Ramadan Activity Book (Big Kids)", qty: 2 },
  { title: "Allah is So Kind to Me", qty: 2 },
  { title: "Khadijah: Mother of History's Greatest Nation", qty: 2 },
  { title: "My Touch & Feel Alif Baa Taa", qty: 2 },
  { title: "Allah Sees You and Me", qty: 2 },
  { title: "Allah Hears You and Me", qty: 2 },
];

type NewBook = {
  title: string;
  author: string;
  description: string;
  price: number;
  format: string | null;
  ageRange: string;
  isbn: string | null;
  categories: string[];
  image: string;
};

/** Books not yet in the catalog; looked up by exact title, created only if missing. */
const NEW_BOOKS: NewBook[] = [
  {
    "title": "Miracles of the Prophets",
    "author": "Learning Roots",
    "description": "<p>Crafted especially to excite, educate and endear children aged 3-6 with true stories from the Quran.</p><p>A value-packed book with 13 stories of the miracles of the Prophets.</p><p>Over 200 pages of lively, relevant and tailored illustrations sketched to fit perfectly with accessible, relatable and engaging storytelling text.</p>",
    "price": 35,
    "format": "Hardcover",
    "ageRange": "3-6",
    "isbn": "9781915381132",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/miracles-of-the-prophets.png"
  },
  {
    "title": "Hajj & Umrah Activity Book (Big Kids)",
    "author": "Learning Roots",
    "description": "<p>An activity book with children having fun practising Islam in an environment and context they can relate to.</p><p>The activities are both practical and contextualised, so your child learns not just the do's and don'ts of Hajj & Umrah, but also how it affects their lives, their environment and the world around them.</p><p>The activities are hands-on, with things to design, to make and to use. It includes cut-outs for games and even a pull-out Hajj map that your child can personalise.</p>",
    "price": 17,
    "format": "Paperback",
    "ageRange": "9-12",
    "isbn": "9781905516896",
    "categories": [
      "Children's Books",
      "Children's Games"
    ],
    "image": "/book-images/hajj-umrah-activity-book-big-kids.jpg"
  },
  {
    "title": "Allah is So Kind to Me",
    "author": "Learning Roots",
    "description": "<p>Get to know Allah by celebrating His kindness in your life.</p><p>Cute and colourful illustrations featuring boys and girls from different cultures all enjoying Allah's kindness.</p><p>Everyday relatable actions and references from the lives of children, allowing for healthy conversations while reading. Flowing and rhyming text that's fun to read and easy to understand.</p>",
    "price": 20,
    "format": null,
    "ageRange": "0-4",
    "isbn": "9781905516957",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/allah-is-so-kind-to-me.jpg"
  },
  {
    "title": "Allah Hears You and Me",
    "author": "Learning Roots",
    "description": "<p>An interactive sound book that introduces little ones to the beautiful truth that Allah hears everything.</p><p>Press a button, hear the farm come to life, and explore familiar animals through sound. A fun, screen-free way to bring faith into everyday playtime.</p><p>Made for little hands, helping children discover Allah through simple, meaningful moments: a hands-on experience that brings together play, learning and growing iman.</p>",
    "price": 20,
    "format": "Board book",
    "ageRange": "0-4",
    "isbn": "9781915381316",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/allah-hears-you-and-me.png"
  }
];

async function main() {
  const apply = process.argv.includes('--apply');
  const newByTitle = new Map(NEW_BOOKS.map((b) => [b.title, b]));
  const existing = await prisma.book.findMany({ select: { id: true, title: true, stock: true } });
  const byTitle = new Map(existing.map((b) => [b.title, b]));

  const adds: { id: string; title: string; from: number; qty: number }[] = [];
  const creates: { book: NewBook; qty: number }[] = [];
  const problems: string[] = [];

  for (const line of ORDER) {
    const found = byTitle.get(line.title);
    const isNew = newByTitle.get(line.title);
    if (found) adds.push({ id: found.id, title: found.title, from: found.stock, qty: line.qty });
    else if (isNew) creates.push({ book: isNew, qty: line.qty });
    else problems.push(`Not in the catalog and not in NEW_BOOKS: "${line.title}"`);
  }
  // Also catch a "new" book that is already in the catalog (so a re-run does not fail halfway on the unique title/ISBN)
  const isbns = new Set((await prisma.book.findMany({ where: { isbn: { not: null } }, select: { isbn: true } })).map((b) => b.isbn));
  for (const c of creates) if (c.book.isbn && isbns.has(c.book.isbn)) problems.push(`ISBN already used: ${c.book.title} (${c.book.isbn})`);
  const cats = new Set((await prisma.category.findMany({ select: { name: true } })).map((c) => c.name));
  for (const c of creates) for (const n of c.book.categories) if (!cats.has(n)) problems.push(`Unknown category "${n}" for ${c.book.title}`);

  console.log(`Database: ${(process.env.DATABASE_URL ?? '').replace(/\/\/.*@/, '//***@')}`);
  console.log(`\nAdd to stock (${adds.length} books, ${adds.reduce((s, a) => s + a.qty, 0)} copies):`);
  for (const a of adds) console.log(`  ${a.title}: ${a.from} -> ${a.from + a.qty}  (+${a.qty})`);
  console.log(`\nCreate new (${creates.length} books, ${creates.reduce((s, c) => s + c.qty, 0)} copies):`);
  for (const c of creates) console.log(`  ${c.book.title}  $${c.book.price}  stock ${c.qty}  [${c.book.categories.join(', ')}]`);
  if (problems.length) {
    console.error('\nProblems, nothing written:\n  ' + problems.join('\n  '));
    process.exitCode = 1;
    return;
  }
  if (!apply) {
    console.log('\nDry run. Run again with --apply to write.');
    return;
  }

  await prisma.$transaction([
    ...adds.map((a) => prisma.book.update({ where: { id: a.id }, data: { stock: { increment: a.qty } } })),
    ...creates.map((c) =>
      prisma.book.create({
        data: {
          title: c.book.title,
          author: c.book.author,
          description: c.book.description,
          price: c.book.price,
          images: [c.book.image],
          stock: c.qty,
          isBestseller: false,
          format: c.book.format,
          ageRange: c.book.ageRange,
          isbn: c.book.isbn,
          categories: { connect: c.book.categories.map((name) => ({ name })) },
        },
      })
    ),
  ]);
  console.log(`\nDone: stock added to ${adds.length} books, ${creates.length} books created.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
