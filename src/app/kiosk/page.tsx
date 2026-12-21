import type { Metadata } from 'next';
import KioskClient from './KioskClient';
import { resolveVenue } from '@/lib/venue';

export const metadata: Metadata = { title: 'Self-checkout | Baytul Iqra Bookstore', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/**
 * Bazaar self-checkout for the stall iPad: search, add to cart, scan a QR code to pay on your own phone.
 * It is a public page like the rest of the shop and reads nothing but what a shopper can already see.
 */
export default async function KioskPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  // A failed venue lookup must not take the kiosk down: sales just go untagged
  const location = await searchParams.then((sp) => resolveVenue(sp.loc)).catch(() => undefined);
  return <KioskClient location={location ?? null} />;
}
