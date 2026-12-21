import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Has this kiosk order been paid yet? The kiosk polls this while the QR code is on screen. It answers one
 * boolean and nothing else (no items, name, email or amounts), and only for in-shop orders.
 */
export async function GET(req: NextRequest) {
  const orderId = req.nextUrl.searchParams.get('orderId') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return NextResponse.json({ error: 'Invalid order' }, { status: 400 });
  try {
    const order = await prisma.order.findFirst({ where: { id: orderId, source: 'in-shop' }, select: { paidAt: true } });
    if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ paid: order.paidAt !== null });
  } catch (error) {
    console.error('Kiosk order status failed:', error);
    return NextResponse.json({ error: 'Failed to check the order' }, { status: 500 });
  }
}
