/** Shared rules for the bazaar kiosk (/kiosk): cart limits and timeouts. Pure logic, no browser or server APIs. */

export const KIOSK_MAX_PER_BOOK = 10;
export const KIOSK_MAX_LINES = 30;
/** Browsing or building a cart: no touch for this long and the kiosk asks "Still there?" */
export const KIOSK_IDLE_MS = 90_000;
/** How long the "Still there?" prompt waits before wiping the screen */
export const KIOSK_WARNING_MS = 15_000;
/** The QR screen: the customer is busy on their phone, so give them longer than a touch timeout */
export const KIOSK_QR_TIMEOUT_MS = 5 * 60_000;
/** How long "Thank you" stays up after a payment before the kiosk resets for the next customer */
export const KIOSK_THANKS_MS = 10_000;
export const KIOSK_POLL_MS = 2_000;

export type KioskBook = {
  id: string;
  title: string;
  author: string;
  price: number;
  image: string;
  stock: number;
};
export type KioskLine = KioskBook & { quantity: number };

const clamp = (quantity: number, stock: number) => Math.max(1, Math.min(quantity, stock, KIOSK_MAX_PER_BOOK));

/** Adds one copy (never more than the stock or the per-book limit). Returns the same array when nothing can be added. */
export function addLine(lines: KioskLine[], book: KioskBook): KioskLine[] {
  const existing = lines.find((l) => l.id === book.id);
  if (existing) {
    const next = clamp(existing.quantity + 1, book.stock);
    return next === existing.quantity ? lines : lines.map((l) => (l.id === book.id ? { ...l, ...book, quantity: next } : l));
  }
  if (lines.length >= KIOSK_MAX_LINES || book.stock < 1) return lines;
  return [...lines, { ...book, quantity: 1 }];
}

/** Sets a quantity; zero or less removes the line. */
export function setLineQuantity(lines: KioskLine[], id: string, quantity: number): KioskLine[] {
  if (quantity < 1) return lines.filter((l) => l.id !== id);
  return lines.map((l) => (l.id === id ? { ...l, quantity: clamp(quantity, l.stock) } : l));
}

export const lineCount = (lines: KioskLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0);
/** Total in cents, so sums never drift on floating point. */
export const totalCents = (lines: KioskLine[]) => lines.reduce((sum, l) => sum + Math.round(l.price * 100) * l.quantity, 0);
export const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Applies fresh prices and stock from the server. Returns the updated cart and whether anything the customer
 * saw changed (so the kiosk can ask them to look again before showing the QR code).
 */
export function applyFreshLines(
  lines: KioskLine[],
  fresh: { id: string; price: number; stock: number; title: string; author: string; image: string }[]
): { lines: KioskLine[]; changed: boolean } {
  const byId = new Map(fresh.map((f) => [f.id, f]));
  let changed = false;
  const next = lines.flatMap((l) => {
    const f = byId.get(l.id);
    if (!f) {
      changed = true;
      return [];
    }
    const quantity = clamp(l.quantity, f.stock);
    if (quantity !== l.quantity || Math.round(f.price * 100) !== Math.round(l.price * 100)) changed = true;
    return [{ ...l, ...f, quantity }];
  });
  return { lines: next, changed };
}
