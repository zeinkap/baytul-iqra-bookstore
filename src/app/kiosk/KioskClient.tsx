"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  KIOSK_IDLE_MS,
  KIOSK_MAX_LINES,
  KIOSK_POLL_MS,
  KIOSK_QR_TIMEOUT_MS,
  KIOSK_THANKS_MS,
  KIOSK_WARNING_MS,
  addLine,
  applyFreshLines,
  formatCents,
  lineCount,
  setLineQuantity,
  totalCents,
  type KioskBook,
  type KioskLine,
} from "@/lib/kiosk";

type Stage = "browse" | "qr" | "paid";

/* Plain <img>: book covers come from several hosts and the kiosk is a single fixed screen. */
function Cover({ src, alt, className }: { src: string; alt: string; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={alt} className={className} /> : <div className={`${className} bg-gray-100`} />;
}

export default function KioskClient({ location }: { location: string | null }) {
  const [stage, setStage] = useState<Stage>("browse");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KioskBook[]>([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState<KioskLine[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{ orderId: string; image: string; total: number } | null>(null);
  const [warning, setWarning] = useState(false);
  const lastTouch = useRef(0);

  const reset = useCallback(() => {
    setStage("browse");
    setQuery("");
    setLines([]);
    setNotice(null);
    setQr(null);
    setBusy(false);
    setWarning(false);
    lastTouch.current = Date.now();
  }, []);

  // Search (debounced). An empty box shows bestsellers and new arrivals.
  useEffect(() => {
    if (stage !== "browse") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/kiosk/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (res.ok) setResults((await res.json()).books);
      } catch {
        // aborted or offline: keep what is on screen
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, stage]);

  // Any touch counts as activity and dismisses the "Still there?" prompt
  useEffect(() => {
    const touch = () => {
      lastTouch.current = Date.now();
    };
    touch();
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
    };
  }, []);

  // Inactivity while browsing: warn, then wipe the cart for the next customer
  useEffect(() => {
    if (stage !== "browse") return;
    const timer = setInterval(() => {
      const idle = Date.now() - lastTouch.current;
      const hasSomething = lines.length > 0 || query !== "";
      if (idle >= KIOSK_IDLE_MS + KIOSK_WARNING_MS) {
        if (hasSomething) reset();
        else lastTouch.current = Date.now();
        setWarning(false);
      } else setWarning(hasSomething && idle >= KIOSK_IDLE_MS);
    }, 1000);
    return () => clearInterval(timer);
  }, [stage, lines.length, query, reset]);

  // QR screen: watch for the payment, and give up after a few minutes
  useEffect(() => {
    if (stage !== "qr" || !qr) return;
    let stopped = false;
    const poll = setInterval(async () => {
      try {
        const res = await fetch(`/api/kiosk/order-status?orderId=${encodeURIComponent(qr.orderId)}`, { cache: "no-store" });
        if (!stopped && res.ok && (await res.json()).paid) setStage("paid");
      } catch {
        // try again on the next tick
      }
    }, KIOSK_POLL_MS);
    const giveUp = setTimeout(reset, KIOSK_QR_TIMEOUT_MS);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [stage, qr, reset]);

  // After payment: say thanks, then reset for the next customer
  useEffect(() => {
    if (stage !== "paid") return;
    const timer = setTimeout(reset, KIOSK_THANKS_MS);
    return () => clearTimeout(timer);
  }, [stage, reset]);

  const add = (book: KioskBook) => {
    setNotice(null);
    setLines((current) => {
      const next = addLine(current, book);
      if (next === current) setNotice(current.length >= KIOSK_MAX_LINES ? "That's a big cart! Please check out first." : "That's all we have of that book.");
      return next;
    });
  };

  /** Quote, create the order and Stripe session, then show the QR code. Used by the cart and by "Buy now". */
  const checkout = async (toBuy: KioskLine[] = lines) => {
    if (busy || toBuy.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const items = toBuy.map((l) => ({ id: l.id, quantity: l.quantity }));
      // Re-read prices and stock first so the QR code is for exactly what the customer saw
      const quoteRes = await fetch("/api/in-shop/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
      if (!quoteRes.ok) throw new Error("quote");
      const quote = (await quoteRes.json()) as { lines: KioskBook[] };
      const fresh = applyFreshLines(toBuy, quote.lines);
      if (fresh.changed) {
        setLines(toBuy === lines ? fresh.lines : applyFreshLines(lines, quote.lines).lines);
        setNotice(fresh.lines.length === 0 ? "Sorry, those books just sold out." : "Prices or stock just changed. Please check your cart.");
        return;
      }
      const res = await fetch("/api/in-shop/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, location: location ?? undefined, cancelPath: "/basket", kiosk: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setNotice(data.error ?? "Could not start checkout. Please try again.");
        return;
      }
      // Low error correction keeps the code coarse and easy to scan from a phone held at arm's length
      const image = await QRCode.toDataURL(data.url, { errorCorrectionLevel: "L", margin: 2, width: 720 });
      setQr({ orderId: data.orderId, image, total: totalCents(toBuy) });
      setStage("qr");
    } catch {
      setNotice("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const total = totalCents(lines);
  const count = lineCount(lines);

  const shell = "min-h-screen bg-slate-100 text-slate-900 antialiased [font-feature-settings:'tnum']";
  const primaryBtn = "rounded-2xl bg-emerald-700 font-semibold text-white shadow-lg shadow-emerald-900/20 transition active:scale-[0.98] active:bg-emerald-800 disabled:bg-slate-300 disabled:shadow-none";
  const ghostBtn = "rounded-2xl border border-slate-300 bg-white font-semibold text-slate-700 transition active:scale-[0.98] active:bg-slate-100";

  if (stage === "paid") {
    return (
      <div className={`${shell} flex flex-col items-center justify-center bg-emerald-700 p-8 text-center text-white`}>
        <div className="mb-8 flex h-28 w-28 items-center justify-center rounded-full bg-white text-6xl text-emerald-700 shadow-2xl">✓</div>
        <h1 className="mb-3 text-6xl font-bold tracking-tight">Payment received</h1>
        <p className="mb-2 text-2xl text-emerald-50">Thank you! Your receipt is on its way to your phone.</p>
        <p className="mb-12 text-3xl font-semibold">{formatCents(qr?.total ?? total)} paid</p>
        <button onClick={reset} className="rounded-2xl bg-white px-12 py-5 text-2xl font-semibold text-emerald-800 shadow-lg active:scale-[0.98]">New order</button>
      </div>
    );
  }

  if (stage === "qr" && qr) {
    return (
      <div className={`${shell} flex flex-col`}>
        <header className="flex items-center justify-between bg-slate-900 px-8 py-4 text-white">
          <span className="text-xl font-semibold tracking-tight">Baytul Iqra Bookstore</span>
          <span className="text-lg text-slate-300">Checkout</span>
        </header>
        <main className="flex flex-1 flex-col items-center justify-center gap-8 p-8 min-[1000px]:flex-row">
          <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr.image} alt="QR code to pay" className="w-[min(48vh,80vw)] max-w-[520px] rounded-xl" />
          </div>
          <div className="w-full max-w-md">
            <p className="text-lg font-medium uppercase tracking-wider text-slate-500">Amount due</p>
            <p className="mb-6 text-7xl font-bold tracking-tight">{formatCents(qr.total)}</p>
            <ol className="mb-8 space-y-4 text-xl text-slate-700">
              {["Open your phone camera", "Point it at this code and tap the link", "Pay with Apple Pay or card"].map((step, i) => (
                <li key={step} className="flex items-center gap-4">
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-slate-900 text-lg font-semibold text-white">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="mb-8 flex items-center gap-3 text-lg text-slate-500">
              <span className="h-3 w-3 animate-pulse rounded-full bg-amber-500" /> Waiting for payment…
            </p>
            <div className="flex gap-4">
              <button onClick={() => { setStage("browse"); setQr(null); }} className={`${ghostBtn} flex-1 py-4 text-xl`}>Back to cart</button>
              <button onClick={reset} className={`${ghostBtn} flex-1 py-4 text-xl`}>Cancel</button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`${shell} flex h-dvh flex-col overflow-hidden`}>
      <header className="flex h-16 flex-none items-center justify-between bg-slate-900 px-6 text-white">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-xl font-bold">B</span>
          <span className="text-xl font-semibold tracking-tight">Baytul Iqra Bookstore</span>
        </div>
        <span className="text-lg text-slate-300">Self-checkout{location ? ` · ${location.replace(/-/g, " ")}` : ""}</span>
      </header>

      <div className="flex min-h-0 flex-1 flex-row">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col p-4 min-[1000px]:p-6">
          <div className="relative mb-4">
            <svg aria-hidden className="pointer-events-none absolute left-5 top-1/2 h-7 w-7 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              placeholder="Search by title, author or ISBN"
              aria-label="Search books"
              className="w-full rounded-2xl border border-slate-300 bg-white py-5 pl-16 pr-6 text-2xl shadow-sm placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-600/15"
            />
          </div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">{query ? "Results" : "Popular and new"}</h2>
          <div className="min-h-0 flex-1 overflow-y-auto pb-4">
            {!searching && results.length === 0 && <p className="py-10 text-center text-xl text-slate-500">No books found. Try another word.</p>}
            <ul className="grid grid-cols-1 gap-3 min-[1000px]:grid-cols-2">
              {results.map((book) => {
                const inCart = lines.find((l) => l.id === book.id)?.quantity ?? 0;
                return (
                  <li key={book.id}>
                    <div className="flex h-full w-full gap-4 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200">
                      <div className="relative h-36 w-[6.5rem] flex-none overflow-hidden rounded-xl bg-slate-100">
                        <Cover src={book.image} alt="" className="h-full w-full object-cover" />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col py-1">
                        <p className="line-clamp-2 text-lg font-semibold leading-snug">{book.title}</p>
                        <p className="line-clamp-1 text-base text-slate-500">{book.author}</p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {inCart > 0 && <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-sm font-semibold text-emerald-800">{inCart} in cart</span>}
                          {book.stock <= 3 && <span className="rounded-full bg-amber-100 px-3 py-0.5 text-sm font-semibold text-amber-800">Only {book.stock} left</span>}
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                          <span className="text-2xl font-bold">{formatCents(Math.round(book.price * 100))}</span>
                          <div className="flex gap-2">
                            <button onClick={() => add(book)} disabled={busy} className="rounded-xl border-2 border-emerald-700 px-4 py-2 text-base font-semibold text-emerald-800 active:bg-emerald-50">+ Add</button>
                            <button onClick={() => checkout([{ ...book, quantity: 1 }])} disabled={busy} className="rounded-xl bg-emerald-700 px-4 py-2 text-base font-semibold text-white active:bg-emerald-800 disabled:bg-slate-300">Buy now</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <aside className="flex min-h-0 w-[340px] flex-none flex-col border-l border-slate-200 bg-white min-[1000px]:w-[400px]">
          <div className="flex flex-none items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-2xl font-bold tracking-tight">Order</h2>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-base font-semibold text-slate-600">{count} {count === 1 ? "item" : "items"}</span>
          </div>
          <div className="flex-none border-b border-slate-200 bg-slate-50 p-5">
            {notice && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-base text-amber-900 ring-1 ring-amber-200">{notice}</p>}
            <div className="mb-4 flex items-end justify-between">
              <span className="text-lg font-medium text-slate-500">Total</span>
              <span className="text-4xl font-bold tracking-tight">{formatCents(total)}</span>
            </div>
            <button onClick={() => checkout()} disabled={busy || lines.length === 0} className={`${primaryBtn} w-full py-5 text-2xl`}>
              {busy ? "One moment…" : "Pay with my phone"}
            </button>
            {lines.length > 0 && <button onClick={reset} className="mt-3 w-full py-3 text-lg font-medium text-slate-500 active:text-slate-800">Clear cart</button>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
            {lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-slate-400">
                <p className="text-xl font-medium">Cart is empty</p>
                <p className="text-base">Tap a book to add it</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {lines.map((l) => (
                  <li key={l.id} className="flex gap-3 py-4">
                    <Cover src={l.image} alt="" className="h-20 w-14 flex-none rounded-md object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-2">
                        <p className="line-clamp-2 text-base font-semibold leading-tight">{l.title}</p>
                        <p className="flex-none text-lg font-bold">{formatCents(Math.round(l.price * 100) * l.quantity)}</p>
                      </div>
                      <p className="text-sm text-slate-500">{formatCents(Math.round(l.price * 100))} each</p>
                      <div className="mt-2 inline-flex items-center rounded-full bg-slate-100">
                        <button aria-label={`Fewer ${l.title}`} onClick={() => setLines((c) => setLineQuantity(c, l.id, l.quantity - 1))} className="h-11 w-11 rounded-full text-2xl text-slate-700 active:bg-slate-200">−</button>
                        <span className="w-8 text-center text-lg font-semibold">{l.quantity}</span>
                        <button aria-label={`More ${l.title}`} onClick={() => setLines((c) => setLineQuantity(c, l.id, l.quantity + 1))} className="h-11 w-11 rounded-full text-2xl text-slate-700 active:bg-slate-200">+</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {warning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-8 backdrop-blur-sm">
          <div className="max-w-lg rounded-3xl bg-white p-10 text-center shadow-2xl">
            <p className="mb-3 text-4xl font-bold tracking-tight">Still there?</p>
            <p className="mb-8 text-xl text-slate-600">This screen will clear soon for the next customer.</p>
            <button onClick={() => setWarning(false)} className={`${primaryBtn} px-10 py-5 text-2xl`}>I&apos;m still here</button>
          </div>
        </div>
      )}
    </div>
  );
}
