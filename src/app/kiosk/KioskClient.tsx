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
  const [qr, setQr] = useState<{ orderId: string; image: string } | null>(null);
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

  const checkout = async () => {
    if (busy || lines.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const items = lines.map((l) => ({ id: l.id, quantity: l.quantity }));
      // Re-read prices and stock first so the QR code is for exactly what the customer saw
      const quoteRes = await fetch("/api/in-shop/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
      if (!quoteRes.ok) throw new Error("quote");
      const quote = (await quoteRes.json()) as { lines: KioskBook[] };
      const fresh = applyFreshLines(lines, quote.lines);
      if (fresh.changed) {
        setLines(fresh.lines);
        setNotice(fresh.lines.length === 0 ? "Sorry, those books just sold out." : "Prices or stock just changed. Please check your cart.");
        return;
      }
      const res = await fetch("/api/in-shop/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, location: location ?? undefined, cancelPath: "/basket" }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setNotice(data.error ?? "Could not start checkout. Please try again.");
        return;
      }
      // Low error correction keeps the code coarse and easy to scan from a phone held at arm's length
      const image = await QRCode.toDataURL(data.url, { errorCorrectionLevel: "L", margin: 2, width: 720 });
      setQr({ orderId: data.orderId, image });
      setStage("qr");
    } catch {
      setNotice("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const total = totalCents(lines);

  if (stage === "paid") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-emerald-50 p-8 text-center">
        <div className="text-7xl mb-6">✅</div>
        <h1 className="text-5xl font-bold text-emerald-800 mb-4">Thank you!</h1>
        <p className="text-2xl text-emerald-900 mb-10">Payment received. Your receipt is on its way to your phone.</p>
        <button onClick={reset} className="rounded-2xl bg-emerald-700 px-10 py-5 text-2xl font-semibold text-white">Start a new order</button>
      </div>
    );
  }

  if (stage === "qr" && qr) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white p-8 text-center">
        <h1 className="text-4xl font-bold text-gray-900 mb-2">Scan to pay {formatCents(total)}</h1>
        <p className="text-xl text-gray-600 mb-6">Point your phone camera at the code, then pay with Apple Pay or card.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr.image} alt="QR code to pay" className="w-[min(70vh,80vw)] max-w-[620px] rounded-2xl border-4 border-gray-900" />
        <p className="mt-6 text-lg text-gray-500">Waiting for payment…</p>
        <div className="mt-6 flex gap-4">
          <button onClick={() => { setStage("browse"); setQr(null); }} className="rounded-2xl border-2 border-gray-300 px-8 py-4 text-xl font-semibold text-gray-800">Back to cart</button>
          <button onClick={reset} className="rounded-2xl border-2 border-gray-300 px-8 py-4 text-xl font-semibold text-gray-800">Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-gray-50">
      <section className="flex-1 p-6 lg:p-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-1">Baytul Iqra Bookstore</h1>
        <p className="text-lg text-gray-600 mb-4">Find a book, add it to your cart, then pay on your phone.</p>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Search by title, author or ISBN"
          aria-label="Search books"
          className="w-full rounded-2xl border-2 border-gray-300 bg-white px-6 py-5 text-2xl text-gray-900 focus:border-emerald-600 focus:outline-none"
        />
        <h2 className="mt-5 mb-3 text-lg font-semibold text-gray-700">{query ? "Results" : "Popular and new"}</h2>
        {!searching && results.length === 0 && <p className="text-xl text-gray-500">No books found. Try another word.</p>}
        <ul className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {results.map((book) => (
            <li key={book.id} className="flex gap-4 rounded-2xl bg-white p-4 shadow-sm">
              <Cover src={book.image} alt="" className="h-32 w-24 flex-none rounded-lg object-cover" />
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="text-xl font-semibold leading-tight text-gray-900">{book.title}</p>
                <p className="text-base text-gray-600">{book.author}</p>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="text-2xl font-bold text-gray-900">{formatCents(Math.round(book.price * 100))}</span>
                  <button onClick={() => add(book)} className="rounded-xl bg-emerald-700 px-6 py-3 text-lg font-semibold text-white active:bg-emerald-800">Add</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <aside className="lg:w-[420px] lg:min-h-screen flex-none border-t lg:border-t-0 lg:border-l border-gray-200 bg-white p-6 flex flex-col">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">Your cart ({lineCount(lines)})</h2>
        {lines.length === 0 ? (
          <p className="text-lg text-gray-500">Your cart is empty.</p>
        ) : (
          <ul className="flex-1 space-y-4 overflow-y-auto">
            {lines.map((l) => (
              <li key={l.id} className="flex gap-3">
                <Cover src={l.image} alt="" className="h-20 w-14 flex-none rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-semibold leading-tight text-gray-900">{l.title}</p>
                  <p className="text-sm text-gray-600">{formatCents(Math.round(l.price * 100))} each</p>
                  <div className="mt-1 flex items-center gap-3">
                    <button aria-label={`Fewer ${l.title}`} onClick={() => setLines((c) => setLineQuantity(c, l.id, l.quantity - 1))} className="h-11 w-11 rounded-full border-2 border-gray-300 text-2xl">−</button>
                    <span className="w-6 text-center text-xl font-semibold">{l.quantity}</span>
                    <button aria-label={`More ${l.title}`} onClick={() => setLines((c) => setLineQuantity(c, l.id, l.quantity + 1))} className="h-11 w-11 rounded-full border-2 border-gray-300 text-2xl">+</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {notice && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-base text-amber-900">{notice}</p>}
        <div className="mt-4 border-t border-gray-200 pt-4">
          <div className="mb-4 flex items-center justify-between text-2xl font-bold text-gray-900"><span>Total</span><span>{formatCents(total)}</span></div>
          <button
            onClick={checkout}
            disabled={busy || lines.length === 0}
            className="w-full rounded-2xl bg-emerald-700 py-5 text-2xl font-semibold text-white disabled:bg-gray-300 active:bg-emerald-800"
          >
            {busy ? "One moment…" : "Pay with my phone"}
          </button>
          {lines.length > 0 && <button onClick={reset} className="mt-3 w-full py-3 text-lg text-gray-600 underline">Clear cart</button>}
        </div>
      </aside>

      {warning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8">
          <div className="rounded-3xl bg-white p-10 text-center">
            <p className="mb-6 text-3xl font-bold text-gray-900">Still there?</p>
            <p className="mb-8 text-xl text-gray-600">This screen will clear soon for the next customer.</p>
            <button onClick={() => setWarning(false)} className="rounded-2xl bg-emerald-700 px-10 py-5 text-2xl font-semibold text-white">I&apos;m still here</button>
          </div>
        </div>
      )}
    </div>
  );
}
