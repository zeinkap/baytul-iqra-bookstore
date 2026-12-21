import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { unitPrice } from '@/lib/pricing';

export const dynamic = 'force-dynamic';

/**
 * Book lookup for the bazaar kiosk. Only books that can be bought right now, and only the fields a shopper
 * sees on the shelf (no cost price, shipping cost or description). Prices are the in-person prices.
 * With no search text it returns bestsellers and newest books, so the screen is never empty.
 */
export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
    const digits = q.replace(/[-\s]/g, '');
    const where = q
      ? {
          stock: { gt: 0 },
          OR: [
            { title: { contains: q, mode: 'insensitive' as const } },
            { author: { contains: q, mode: 'insensitive' as const } },
            ...(/^\d{4,13}X?$/i.test(digits) ? [{ isbn: { startsWith: digits.toUpperCase() } }] : []),
          ],
        }
      : { stock: { gt: 0 } };

    const books = await prisma.book.findMany({
      where,
      select: { id: true, title: true, author: true, price: true, inShopPrice: true, images: true, stock: true },
      orderBy: q ? { title: 'asc' } : [{ isBestseller: 'desc' }, { createdAt: 'desc' }],
      take: 24,
    });
    return NextResponse.json({
      books: books.map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        price: unitPrice(b, 'in-shop'),
        image: b.images[0] ?? '',
        stock: b.stock,
      })),
    });
  } catch (error) {
    console.error('Kiosk search failed:', error);
    return NextResponse.json({ error: 'Search failed' }, { status: 500 });
  }
}
