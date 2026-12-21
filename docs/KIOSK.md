# Bazaar kiosk (`/kiosk`)

Self-checkout for the stall iPad. Open `https://www.baytuliqra.com/kiosk` (optionally `?loc=<venue>`; otherwise the current venue setting is used) in Safari and use Guided Access / Add to Home Screen for a locked full-screen view.

Flow: search (title, author or ISBN) → add to cart → "Pay with my phone" → the iPad shows a QR code for a Stripe Checkout session → the customer pays with Apple Pay or card on their own phone.

Each book also has a "Buy now" button that skips the cart and goes straight to the QR code.

- Orders are tagged device `kiosk` (Admin → Insights lists them as their own device, apart from phones that scanned a label).
- The name field on Stripe Checkout is optional for kiosk sales (Stripe always collects an email in payment mode and cannot make it optional; Apple Pay fills it in).
- Reuses `/api/in-shop/quote` and `/api/in-shop/buy`, so prices are in-shop prices, and the Stripe webhook marks the order paid and decrements stock exactly like a QR-scan sale.
- `/api/kiosk/search` returns only shelf fields of in-stock books. `/api/kiosk/order-status` returns a single `paid` boolean. No admin, cost or customer data is exposed.
- Resets: "Still there?" after 90 s without a touch, wipe 15 s later; QR screen resets after 5 min; "Thank you" resets after 10 s once the payment is seen.
- A Stripe session left on screen can still be paid for up to ~30 min (Stripe's minimum expiry); the webhook then handles it normally.
