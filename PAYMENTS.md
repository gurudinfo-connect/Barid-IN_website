# Payments, trials and owner reminders

This guide covers what was added for the 30-day free trial, the three paid plans, and online payment.

## What customers see

- **Trial:** the installer starts a 30-day free trial. The 30 days are counted on the server, so reinstalling or changing the computer clock does not extend it. The installer asks for an optional work email so you can follow up.
- **Pricing section** (`/#pricing`, also in the top menu): a Basic / Mid / Advanced toggle, each plan's features and price, and the payment methods: UPI, credit card, debit card, net banking, Apple Pay and wallets.
- **Paying:** "Pay for <plan>" opens Razorpay Checkout. After payment the customer gets a licence key on screen and by email, and enters it in Barid-IN.
- **After 30 days:** the app asks for a licence key or sends the user to the pricing section.

## Prices (config/plans.json)

Prices are in whole rupees per 30 days. The values in the file are my market-based proposal and are **placeholders until you confirm them**:

| Plan | Price | Users | Notes |
|---|---|---|---|
| Basic | ₹999 | up to 10 | incidents, requests, SLA |
| Mid | ₹2,999 | up to 50 | projects, approvals, chat (highlighted) |
| Advanced | ₹7,999 | unlimited | advanced reports, custom roles |

To change a price, edit `priceInr` and restart the server. Set `priceInr` to `null` to show "Price to be announced" with no buy button.

## 1. Razorpay account (one-time)

1. Sign up at razorpay.com and complete KYC (business details, bank account, PAN and GST as applicable).
2. Dashboard > Settings > Payment Methods: turn on **UPI, Cards, Net banking, Wallets**. For **Apple Pay**, follow Razorpay's domain verification steps for your website domain.
3. Dashboard > Account & Settings > API Keys: create a key. Use **test keys (`rzp_test_…`)** first, then live keys (`rzp_live_…`) when you go live.
4. Dashboard > Webhooks: add `https://YOUR-SITE/api/pay/webhook`, select the **payment.captured** event, and set a secret.

Put the values in the server's environment (Render, Docker or `.env`). Never commit real keys to git:

```
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
PRICES_CONFIRMED=true          # ONLY after you approve final plan prices
```

Until the key ID and secret are set, the site shows "Online payment is being set up" and no buy button works. The trial still works.

## 2. Owner reminders

The server checks every hour and tells you:

- when a trial has **3 days left** (once per trial, so follow up);
- when a trial has **expired without payment** (once);
- when a paid licence has **3 days left** (renewal);
- when a **payment is received**.

Each alert is saved to `DATA_DIR/owner-alerts.jsonl` and is also sent to whichever channels you set:

```
OWNER_EMAIL=you@yourcompany.com
RESEND_API_KEY=re_...          # https://resend.com (free tier available)
RESEND_FROM=Barid-IN <alerts@yourdomain.com>
OWNER_WEBHOOK_URL=             # optional: Slack, Teams or Discord incoming webhook
```

The customer's licence key is emailed to them with the same `RESEND_API_KEY` and `RESEND_FROM` settings, once per payment.

The latest alerts and totals are available to you at `GET /api/admin/billing` with `Authorization: Bearer $ADMIN_TOKEN`. The response contains counts and payments, never licence keys.

## 3. Connecting the Barid-IN app (required for the paywall)

The installer only opens the hosted Barid-IN app. The app itself must check access. Add this to the app when it starts (the website cannot block the app by itself):

```js
const WEBSITE = 'https://YOUR-SITE';             // this website
const res = await fetch(WEBSITE + '/api/access/status', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ machineId, licenseKey: savedLicenceKey || '' }),
});
const s = await res.json();   // s.state: 'trial' | 'licensed' | 'expired' | 'new'
if (s.state === 'trial' || s.state === 'licensed') {
  // allow use; show s.daysLeft (for example "12 days left in your trial")
} else {
  // show "Your trial has ended", ask for a licence key, and link to WEBSITE + '/#pricing'
}
```

`machineId` must be the same value the installer sent (Windows: `Win32_ComputerSystemProduct.UUID`; Mac: `IOPlatformUUID`; Linux: `/etc/machine-id`). Save the licence key the customer enters so it works after restarts.

## 4. Trial installer (Windows .exe)

`install.ps1` and `install.sh` register the trial. The Windows **.exe** installer is a compiled file and does not do this yet. To enforce the trial for .exe installs, the installer script (the NSIS `.nsi` source) needs one HTTP call to `/api/trial/start` with the machine UUID. Send that source and it can be added.

## Test before going live

```
npm test                    # runs 41 tests, including the Razorpay flow, licence email and reminders against mocks
```

Then, with test keys: buy a plan, pay with the Razorpay test UPI (`success@razorpay`) or a test card, confirm you receive the licence key and the owner alert, and check `/api/admin/billing`.

## Limits to know about

- Customers can still reinstall on a new machine to get a new trial. The server treats each machine ID as a separate trial. Limiting this fully needs a verified email or account at signup.
- Razorpay charges a fee per transaction, and fees are deducted from settlements. Check Razorpay's current pricing.
- Subscriptions (automatic monthly renewal) are not included. Customers renew by paying again, and the licence is extended by 30 days from its current expiry. Automatic recurring billing can be added with Razorpay Subscriptions.
- The Netlify function (`netlify/functions/api.mjs`) does not have the payment routes. The Docker/Render server (`server.js`) does. Deploy from `server.js` for payments.
- Data is stored in `billing.json` in `DATA_DIR`. Keep that folder on a persistent disk and back it up.

## Ticketing tool integration (included in the companion ZIP)

Set the **same private** `BILLING_API_TOKEN` (32+ random characters) on the website and ticketing tool, and point `BILLING_SITE_URL` in the ticketing backend to the HTTPS website origin. The ticketing backend uses authenticated `/api/license/activate` and `/api/license/status` requests to associate one paid licence with one organisation. The company admin enters the key in **Menu → Payments & Plans**, not on the website.

The ticketing backend starts a separate 30-day **organisation trial** (one per company in PostgreSQL); the installer records the device for owner follow-ups. An installed shortcut alone cannot reliably identify the company, so the organisation trial is authoritative for actual app access. After the 30 days, all protected API routes block until the admin activates a paid licence. In-app alerts and optional SMTP reminders go to company admins; website reminders go to OWNER_EMAIL.

**Existing prebuilt Windows `.exe`** is not rebuilt by this patch. Its source is required to embed new registration logic. Use the provided installation scripts or produce a new installer from the corresponding installer project.

**Deployment:** this implementation requires the Node `server.js` website on a host with a persistent `DATA_DIR`; the Netlify static/functions variant does not provide payments. Do not load old `.env` secrets into an untrusted project or publish them in ZIPs. Prices shown are *indicative*, and licence purchase is disabled until `PRICES_CONFIRMED=true`.
