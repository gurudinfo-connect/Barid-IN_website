'use strict';
/* Razorpay checkout + signed licence keys. Prices are always computed here, never taken from the browser. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PLAN_IDS = ['basic', 'mid', 'advanced'];
const env = (k) => (process.env[k] || '').trim();
const pricing = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'pricing.json'), 'utf8'));
const enabled = () => Boolean(env('RAZORPAY_KEY_ID') && env('RAZORPAY_KEY_SECRET') && env('LICENSE_PRIVATE_KEY'));
const razorpayApi = () => env('RAZORPAY_API') || 'https://api.razorpay.com';

function quote(plan, period, seats) {
  const cfg = pricing(), p = cfg.plans[plan];
  if (!p || !['monthly', 'yearly'].includes(period) || !Number.isInteger(seats) || seats < 1 || seats > 500) return null;
  const months = period === 'yearly' ? 12 : 1, charged = period === 'yearly' ? cfg.yearlyMonthsCharged : 1;
  const sub = p.pricePerAgentMonth * seats * charged;
  const gst = Math.round(sub * cfg.gstPercent) / 100;
  return { subtotal: sub, gst, total: sub + gst, months, paise: Math.round((sub + gst) * 100) };
}

function signLicense({ plan, seats, email, company, order, months }) {
  const issued = new Date(), expires = new Date(issued);
  expires.setUTCDate(expires.getUTCDate() + (months === 12 ? 366 : 31));        // one extra day of grace
  const body = Buffer.from(JSON.stringify({ v: 1, plan, seats, email, company, order, issued: issued.toISOString(), expires: expires.toISOString() }));
  const key = crypto.createPrivateKey({ key: Buffer.from(env('LICENSE_PRIVATE_KEY'), 'base64'), format: 'der', type: 'pkcs8' });
  return 'BRD-' + body.toString('base64url') + '.' + crypto.sign(null, body, key).toString('base64url');
}

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function store(dataDir) {
  const file = path.join(dataDir, 'orders.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (o) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(o)); fs.renameSync(file + '.tmp', file); };
  return { get: (id) => read()[id], all: read, put: (o) => { const all = read(); all[o.id] = o; write(all); } };
}

const buckets = new Map();
function limited(key, max, ms) {
  const now = Date.now(), b = buckets.get(key);
  if (!b || now > b.reset) { buckets.set(key, { n: 1, reset: now + ms }); return false; }
  return ++b.n > max;
}

/** Marks an order paid and issues its licence exactly once (verify and webhook can both arrive). */
function fulfil(db, order, paymentId) {
  if (order.status === 'paid') return order;
  order.status = 'paid'; order.paymentId = paymentId; order.paidAt = new Date().toISOString();
  order.license = signLicense(order);
  db.put(order);
  return order;
}

async function handle(req, res, url, h) {
  const p = url.pathname, db = store(h.dataDir);
  const ok = (o) => h.sendJson(res, 200, o), fail = (s, m) => h.sendJson(res, s, { error: m });

  if (p === '/api/pricing' && req.method === 'GET') {
    const c = pricing();
    return ok({ currency: c.currency, gstPercent: c.gstPercent, yearlyMonthsCharged: c.yearlyMonthsCharged, plans: c.plans, paymentsEnabled: enabled(), applePay: env('APPLE_PAY_ENABLED') === '1' });
  }

  if (p === '/api/pay/webhook' && req.method === 'POST') {
    const raw = await h.readBody(req, 256 * 1024);
    if (!env('RAZORPAY_WEBHOOK_SECRET') || !same(hmac(env('RAZORPAY_WEBHOOK_SECRET'), raw), req.headers['x-razorpay-signature'] || '')) return fail(400, 'Bad signature');
    const ev = JSON.parse(raw), pay = ev.payload && ev.payload.payment && ev.payload.payment.entity;
    if (ev.event === 'payment.captured' && pay) {
      const o = db.get(pay.order_id);
      if (o && pay.amount === o.paise) fulfil(db, o, pay.id);
    }
    return ok({ ok: true });
  }

  if (!p.startsWith('/api/pay/') && p !== '/api/admin/orders') return false;

  if (p === '/api/admin/orders' && req.method === 'GET') {
    const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!h.adminToken || !same(t, h.adminToken)) return fail(401, 'Unauthorised');
    return ok({ orders: Object.values(db.all()) });
  }
  if (req.method !== 'POST') return false;
  if (!h.sameOrigin(req)) return fail(403, 'Forbidden');
  if (limited('pay:' + h.ip, 30, 600000)) return fail(429, 'Too many requests. Please wait a few minutes.');
  const b = await h.readJson(req);

  if (p === '/api/pay/order') {
    if (!enabled()) return fail(503, 'Online payment is not open yet. Please contact us to subscribe.');
    const plan = String(b.plan), period = String(b.period), seats = Number(b.seats);
    const q = quote(plan, period, seats);
    const name = h.clean(b.name, 80), email = h.clean(b.email, 254).toLowerCase(), company = h.clean(b.company, 120);
    if (!q || !PLAN_IDS.includes(plan)) return fail(400, 'Please choose a plan, billing period and 1 to 500 agents.');
    if (name.length < 2 || !h.emailRe.test(email) || company.length < 2) return fail(400, 'Please enter your name, a valid email and your company.');
    const r = await fetch(razorpayApi() + '/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(env('RAZORPAY_KEY_ID') + ':' + env('RAZORPAY_KEY_SECRET')).toString('base64') },
      body: JSON.stringify({ amount: q.paise, currency: 'INR', receipt: 'bi_' + Date.now(), notes: { plan, period, seats: String(seats), email, company } }),
    });
    if (!r.ok) { h.log('razorpay order failed', r.status); return fail(502, 'The payment service is not available right now. Please try again.'); }
    const o = await r.json();
    db.put({ id: o.id, status: 'created', plan, period, seats, months: q.months, paise: q.paise, total: q.total, name, email, company, createdAt: new Date().toISOString() });
    return ok({ keyId: env('RAZORPAY_KEY_ID'), orderId: o.id, amount: q.paise, currency: 'INR', total: q.total });
  }

  if (p === '/api/pay/verify') {
    const o = db.get(String(b.orderId));
    if (!o) return fail(404, 'Order not found.');
    const sig = hmac(env('RAZORPAY_KEY_SECRET'), o.id + '|' + String(b.paymentId));
    if (!same(sig, b.signature || '')) return fail(400, 'Payment could not be verified.');
    const done = fulfil(db, o, String(b.paymentId));
    return ok({ license: done.license, plan: done.plan, seats: done.seats, email: done.email });
  }

  if (p === '/api/pay/retrieve') {                                      // lost the key: payment id + the email used at checkout
    if (limited('ret:' + h.ip, 8, 600000)) return fail(429, 'Too many attempts. Please wait.');
    const email = h.clean(b.email, 254).toLowerCase(), pid = h.clean(b.paymentId, 60);
    const o = Object.values(db.all()).find((x) => x.status === 'paid' && x.paymentId === pid && x.email === email);
    return o ? ok({ license: o.license, plan: o.plan, seats: o.seats }) : fail(404, 'We could not find a payment with those details.');
  }
  return false;
}

module.exports = { handle, quote, signLicense, hmac };
