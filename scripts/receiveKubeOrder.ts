/**
 * Receives a book order into inventory: adds the ordered quantities to stock for books already in the catalog and
 * creates the books that are new (cover from the Kube Publishing site, committed to public/book-images).
 * Dry run by default (reads only); pass --apply to write.
 *
 * Usage (point DATABASE_URL at production, e.g. `set -a; . ./.env.production; set +a`):
 *   npx tsx scripts/receiveKubeOrder.ts            # preview: what would change
 *   npx tsx scripts/receiveKubeOrder.ts --apply    # write
 *
 * Run it ONCE: stock is added (incremented), so a second run adds the quantities again. Run `npm run db:backup`
 * first. Stock is added atomically, so sales that land while it runs are not overwritten. New books are created
 * with the ordered quantity as stock. Prices on new books are a starting point (about 1.6x Kube's retail price,
 * rounded to whole dollars like the rest of the catalog): check them and add cost prices in /admin/books.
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
  { title: "My Dear Heart", qty: 2 },
  { title: "The Simple Seerah Part Three", qty: 3 },
  { title: "40 Hadith on Community Service and Activism", qty: 2 },   // ordered as "40 Hadith on Community Service & Activism"
  { title: "Purification of the Heart & Soul", qty: 2 },
  { title: "The Quranic Prescription: Unlocking the Secrets to Optimal Health", qty: 3 },   // ordered as "The Quranic Prescription"
  { title: "Your friend from Palestine", qty: 2 },
  { title: "Let's Learn the 4 Quls", qty: 2 },
  { title: "The Big book of Ramadan", qty: 2 },
  { title: "Let It Go", qty: 1 },
  { title: "Bilal's Bad Day", qty: 1 },
  { title: "My Dad is always working", qty: 4 },
  { title: "The Prophet of Mercy", qty: 1 },
  { title: "The Simple Seerah Part Two", qty: 3 },
  { title: "The Simple Seerah", qty: 3 },
  { title: "The Easy Quran: A Translation in Simple English", qty: 2 },   // ordered as "The Easy Quran"
  { title: "The Muslim 100: The Lives, Thoughts and Achievements of the Most Influential Muslims in History", qty: 2 },   // ordered as "The Muslim 100 (Hardback)"
  { title: "Home Sweet Home: Building Harmonious Foundations", qty: 1 },   // ordered as "Home Sweet Home"
  { title: "The Power of Du'a", qty: 2 },
  { title: "A Year with A'isha", qty: 2 },   // ordered as "A Year with A'ishah"
  { title: "A Beautiful Ramadan", qty: 2 },
  { title: "Omar & Hana Ramadan Activity Book", qty: 2 },
  { title: "My First Book About Hajj", qty: 2 },
  { title: "My First Book About Allah", qty: 2 },
  { title: "My First Book About Salah", qty: 2 },
  { title: "Hamza attends a Janaza", qty: 2 },
  { title: "Lessons from Surah al-Kahf", qty: 1 },
  { title: "Builders of a Nation", qty: 1 },
];

type NewBook = {
  title: string;
  author: string;
  description: string;
  price: number;
  format: string | null;
  ageRange: string;
  isbn: string;
  categories: string[];
  image: string;
};

/** Books not yet in the catalog; looked up by exact title, created only if missing. */
const NEW_BOOKS: NewBook[] = [
  {
    "title": "My Dear Heart",
    "author": "Dr. Haifaa Younis",
    "description": "<p>How is your heart? This organ is a subtle creation of our Rabb, it is the seat of our faith and the only thing of true worth we will take with us to Allah. Yet how much time do we take to understand, nourish and protect it? Do we know what hinders and helps it?</p><p>In My Dear Heart, Dr. Haifaa draws on timeless wisdom from the Qur'an and sunnah and her own experiences to help you care for your heart. The thirty chapters accompany you on a journey of discovering what dwells in your heart and what affects its different states. My Dear Heart is an invitation to pause and reflect on the sicknesses that harm/tarnish it and the cures to restore its health on the path to achieving a sound heart, a qalbun saleem. In a world full of distractions and noise, this book brings our focus back to what matters; a heart that is close to Allah, at peace and pleasing to Him.</p>",
    "price": 19,
    "format": "Hardcover",
    "ageRange": "16+",
    "isbn": "9781847742919",
    "categories": [
      "Islamic Literature"
    ],
    "image": "/book-images/my-dear-heart.jpg"
  },
  {
    "title": "The Simple Seerah",
    "author": "Asim Khan & Toyris Miah",
    "description": "<p>The amazing story of The Seerah which covers the life of the Prophet Muhammad (pbuh) and the history of Islam, written in an easy-to-read format for teenagers and young adults. This book tells the story of Islam from the beginning; how an entire city tried to kill one man simply because he spoke the truth about God, calling for justice and the fair treatment of women and the poor. It is a tale of searching for truth, forming meaningful bonds beyond status or personal interest, and overcoming obstacles for the sake of the Almighty.</p><p>Having dedicated much of his life to explaining the deeper meanings of the Qur’an to non-Arabic speakers, Ustadh Asim Khan has now taken on the challenge of relating the life of the Prophet Muhammad in true storytelling fashion. This style of the Seerah is yet to be experienced in the English language and promises to transport the reader back to the time of the Prophet and his Companions.</p>",
    "price": 16,
    "format": "Paperback",
    "ageRange": "10-13",
    "isbn": "9781739909505",
    "categories": [
      "Biography & Seerah"
    ],
    "image": "/book-images/the-simple-seerah.jpg"
  },
  {
    "title": "The Simple Seerah Part Two",
    "author": "Asim Khan & Toyris Miah",
    "description": "<p>After struggling through the challenges of Prophethood in part one, and narrowly surviving an assassination attempt by the Quraysh, the Prophet is left with no choice but to leave his hometown; the place he was born, raised, and loved. Together with his best friend Abu Bakr, he migrates northwards in search of a new home.</p><p>Now begins a new chapter in Prophet Muhammad's life: building a new community. A community based on the principles of fairness, justice, kindness, and worshiping the One true God alone. Though warmly received by many in the city, there are pockets of people who don't want him there and will try to undermine him at every step. And then there remains the issue of the Quraysh who only have one thing on their mind: revenge.</p><p>For the best reading experience, we recommend reading Part One of The Simple Seerah before starting this book.</p>",
    "price": 16,
    "format": "Paperback",
    "ageRange": "10-13",
    "isbn": "9781739909512",
    "categories": [
      "Biography & Seerah"
    ],
    "image": "/book-images/the-simple-seerah-part-two.jpg"
  },
  {
    "title": "The Simple Seerah Part Three",
    "author": "Asim Khan & Toyris Miah",
    "description": "<p>Embark on a journey through the life of the Prophet Muhammad (PBUH) in this engaging continuation of The Simple Seerah series. Part Three covers crucial events following the Prophet’s migration to Madinah, focusing on key moments like the Battles of Badr and Uhud. These two defining events shaped the Muslim community, with victory at Badr and significant loss at Uhud. This book delves into the aftermath of Uhud, as the Muslims reevaluate their strategies and fortify their faith.</p><p>With its easy-to-understand language and captivating storytelling, The Simple Seerah - Part Three brings the history of Islam to life, transporting readers to the heart of these pivotal moments. The narrative is designed to make the Seerah accessible for both younger and older readers, emphasizing important lessons from the life of the Prophet (PBUH).</p>",
    "price": 16,
    "format": "Paperback",
    "ageRange": "10-13",
    "isbn": "9781739909536",
    "categories": [
      "Biography & Seerah"
    ],
    "image": "/book-images/the-simple-seerah-part-three.jpg"
  },
  {
    "title": "Purification of the Heart & Soul",
    "author": "Ibn al-Qayyim al-Jawziyyah",
    "description": "<p>This profound work by the renowned Islamic scholar Imam Ibn al-Qayyim offers timeless guidance on achieving spiritual refinement and inner peace. Purification of the Heart and Soul delves into practical steps for purifying one’s heart from negative traits such as envy, pride, and anger while cultivating virtues like sincerity, patience, and gratitude. Drawing upon Qur'anic teachings, Prophetic traditions, and wisdom from Islamic scholarship, this book is an essential guide for anyone striving to strengthen their connection with Allah and attain a state of spiritual tranquility.</p>",
    "price": 22,
    "format": "Paperback",
    "ageRange": "16+",
    "isbn": "9781910015230",
    "categories": [
      "Islamic Literature"
    ],
    "image": "/book-images/purification-of-the-heart-soul.jpg"
  },
  {
    "title": "Your friend from Palestine",
    "author": "Nabil A. Adani",
    "description": "<p>You've found a letter from a friend in Palestine! I wonder what's inside Khalid wants to know all about the world outside his country, and he wants to tell you his story too!</p><p>Your Friend From Palestine is a heartwarming and mind-opening tale about hope, solidarity, and those who dare to dream</p>",
    "price": 19,
    "format": null,
    "ageRange": "6-9",
    "isbn": "9786256309951",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/your-friend-from-palestine.jpg"
  },
  {
    "title": "Let's Learn the 4 Quls",
    "author": "Imam Suleymaan",
    "description": "<p>Let's Learn the 4 Quls: A Sound Book, aims to support the memorisation of these powerful short surahs by combining Arabic text, transliteration and translation with heart felt recitation in one book! Illustrated by Atefeh Mohammadzadeh</p>",
    "price": 18,
    "format": "Board book",
    "ageRange": "3-5",
    "isbn": "9781835920121",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/lets-learn-the-4-quls.jpg"
  },
  {
    "title": "The Big book of Ramadan",
    "author": "Alsu Sagirova",
    "description": "<p>The Big Book of Ramadan takes young readers on an inspiring journey through the holy month of Ramadan—a time when hearts soften, souls awaken, and families grow closer to Allah ﷻ.</p><p>This book is not just about fasting and prayer; it is a thoughtful blend of ancient Islamic wisdom and modern storytelling. Every page reflects the teachings of the Prophet ﷺ, highlighting values such as patience, humility, generosity, gratitude, and self-discipline.</p><p>Children will learn how Ramadan is celebrated in different parts of the world, making this book both educational and culturally enriching. The large format, engaging illustrations, and simple explanations make it ideal for shared family reading and Ramadan gifting.</p><p>A perfect companion for nurturing love for Ramadan in young hearts.</p>",
    "price": 21,
    "format": null,
    "ageRange": "6-9",
    "isbn": "9789948656906",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/the-big-book-of-ramadan.jpg"
  },
  {
    "title": "A Beautiful Ramadan",
    "author": "Adam Oozeerally & Raheema Dassu",
    "description": "<p>A Beautiful Ramadan is a thoughtfully curated hardback Islamic reflection book designed to guide you through the blessed month with daily moments of connection, remembrance, and peace. Across 30 beautifully illustrated double-page spreads, this book invites you to pause after Salah and reflect on the wisdom of Dua, the Qur’an, and authentic Hadith.</p>",
    "price": 19,
    "format": "Hardcover",
    "ageRange": "16+",
    "isbn": "9781914364044",
    "categories": [
      "Islamic Literature"
    ],
    "image": "/book-images/a-beautiful-ramadan.jpg"
  },
  {
    "title": "Omar & Hana Ramadan Activity Book",
    "author": "Omar & Hana",
    "description": "<p>Introducing the all-new Omar & Hana Ramadan Activity Book! This book has been carefully designed to help our little Muslims learn about the beautiful month of Ramadan with the help of Omar & Hana! Includes stickers!</p><p>It includes fun activities that teach young Muslims about Ramadan and Eid and most importantly, hadith, du’a and akhlaq. Join Omar & Hana on this exciting adventure during the special month of Ramadan!</p><p>Through our amazing activities, they will learn about:</p><ul><li>Special hadiths and duas relating to Ramadan</li><li>Akhlaq and manners</li><li>New words relating to Ramadan</li><li>Fun facts about Ramadan</li></ul>",
    "price": 10,
    "format": "Paperback",
    "ageRange": "3-5",
    "isbn": "9781914364020",
    "categories": [
      "Children's Books",
      "Children's Games"
    ],
    "image": "/book-images/omar-hana-ramadan-activity-book.jpg"
  },
  {
    "title": "My First Book About Allah",
    "author": "Sara Khan",
    "description": "<p>This simple but beautiful book helps children understand who Allah is. It introduces some of</p><p>His divine attributes: His Oneness, His infinite Power,</p><p>Love and Mercy, and it ends with the promise</p><p>He has made to those who believe in Him</p><p>and make Him happy. It is a book to be treasured by children,</p><p>with large, colourful illustrations and</p><p>carefully written text that children</p><p>will understand and enjoy.</p>",
    "price": 12,
    "format": "Board book",
    "ageRange": "3-5",
    "isbn": "9780860377085",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/my-first-book-about-allah.jpg"
  },
  {
    "title": "My First Book About Salah",
    "author": "Sara Khan",
    "description": "<p>In simple and easy to understand language along with stunning, full colour illustrations, this book takes the reader through the acts of how to pray and the intentions behind them. It also features facts about prayer and common questions children may ask, such as: Why do Muslims pray? Who do Muslims pray to?</p>",
    "price": 12,
    "format": "Board book",
    "ageRange": "3-5",
    "isbn": "9780860378525",
    "categories": [
      "Children's Books"
    ],
    "image": "/book-images/my-first-book-about-salah.jpg"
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
