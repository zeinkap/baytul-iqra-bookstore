import { describe, expect, it } from 'vitest';
import { addLine, applyFreshLines, formatCents, setLineQuantity, totalCents, KIOSK_MAX_PER_BOOK } from '@/lib/kiosk';

const book = { id: 'a', title: 'A', author: 'X', price: 9.99, image: '', stock: 3 };

describe('kiosk cart', () => {
  it('adds copies up to the stock', () => {
    let lines = addLine([], book);
    lines = addLine(lines, book);
    lines = addLine(lines, book);
    expect(lines[0].quantity).toBe(3);
    expect(addLine(lines, book)).toBe(lines);
  });

  it('never exceeds the per-book limit', () => {
    let lines = addLine([], { ...book, stock: 50 });
    for (let i = 0; i < 20; i++) lines = addLine(lines, { ...book, stock: 50 });
    expect(lines[0].quantity).toBe(KIOSK_MAX_PER_BOOK);
  });

  it('removes a line at zero and totals in cents', () => {
    const lines = setLineQuantity([{ ...book, quantity: 3 }], 'a', 2);
    expect(totalCents(lines)).toBe(1998);
    expect(formatCents(1998)).toBe('$19.98');
    expect(setLineQuantity(lines, 'a', 0)).toEqual([]);
  });

  it('flags changed prices, stock and removed books', () => {
    const lines = [{ ...book, quantity: 3 }];
    expect(applyFreshLines(lines, [{ ...book }]).changed).toBe(false);
    expect(applyFreshLines(lines, [{ ...book, price: 12 }]).changed).toBe(true);
    const lowStock = applyFreshLines(lines, [{ ...book, stock: 1 }]);
    expect(lowStock.changed).toBe(true);
    expect(lowStock.lines[0].quantity).toBe(1);
    expect(applyFreshLines(lines, []).lines).toEqual([]);
  });
});
