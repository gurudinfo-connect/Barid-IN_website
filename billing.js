'use strict';
/**
 * Billing for Barid-IN: free trials, Razorpay payments, licence keys and owner reminders.
 * Zero npm dependencies (uses the global fetch of Node >= 18).
 *
 * Trial clock: kept on the SERVER (not on the customer's PC), so reinstalling or changing the
 * computer clock does not extend a trial. The machine id is HMAC-hashed before it is stored.
 *
 * Payments: Razorpay Checkout (UPI, cards, net banking, wallets, Apple Pay when enabled in the
 * Razorpay dashboard). Every payment is checked with Razorpay's signature (HMAC-SHA256) and the
 * webhook is checked the same way, so a forged request cannot create a licence.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DAY = 86_400_000;
const REMIND_BEFORE_MS = 3 * DAY;

function httpErr(status, message) {
  return Object.assign(new Error(message), { status, expose: true });
}
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL_RE = /^[^\s@<>()[\]\\,;:]+@[^\s@<>()[\]\\,;:]+\.[A-Za-z]{2,}$/;
const cleanEmail = (v) => { const e = clean(v, 254).toLowerCase(); return EMAIL_RE.test(e) ? e : ''; };
const validMachine = (id) => typeof id === 'string' && /^[A-Za-z0-9._:{}-]{8,128}$/.test(id);
const iso = (ms) => new Date(ms).toISOString();
const daysLeft = (expMs, now) => Math.max(0, Math.ceil((expMs - now) / DAY));

function loadPlans(file) {
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ids = new Set();
  for (const p of c.plans) {
    if (!/^[a-z]+$/.test(p.id) || ids.has(p.id)) throw new Error('config/plans.json: bad or duplicate plan id "' + p.id + '"');
    ids.add(p.id);
    if (p.priceInr !== null && !(Number.isInteger(p.priceInr) && p.priceInr > 0)) {
      throw new Error('config/plans.json: priceInr for "' + p.id + '" must be a whole number of rupees, or null');
    }
  }
  return c;
}

function create({ dataDir, plansFile, secret, env = process.env, log = console.log }) {
  const STORE = path.join(dataDir, 'billing.json');
  const ALERTS = path.join(dataDir, 'owner-alerts.jsonl');
  const cfg = loadPlans(plansFile);
  const periodMs = cfg.periodDays * DAY;
  // Prevent draft / market-comparison prices from accidentally becoming live charges.
  const pricesConfirmed = () => env.PRICES_CONFIRMED === 'true';
  const paymentsConfigured = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && pricesConfirmed());

  // ---------- store (single small JSON file, atomic writes) ----------
  function load() {
    try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { return { trials: {}, orders: {}, licenses: {}, payments: {} }; }
  }
  function save(db) {
    const tmp = STORE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, STORE);
  }
  const hashMachine = (id) => crypto.createHmac('sha256', secret).update('machine:' + id).digest('hex').slice(0, 32);
  const planOf = (id) => cfg.plans.find((p) => p.id === id);
  const planName = (id) => (planOf(id) ? planOf(id).name : id);

  // ---------- public plan list ----------
  function publicPlans() {
    return {
      currency: cfg.currency,
      trialDays: cfg.trialDays,
      periodDays: cfg.periodDays,
      paymentsEnabled: paymentsConfigured(),
      pricesConfirmed: pricesConfirmed(),
      paymentMethods: cfg.paymentMethods,
      plans: cfg.plans.map((p) => ({
        id: p.id, name: p.name, tagline: p.tagline, priceInr: p.priceInr, features: p.features,
        highlight: Boolean(p.highlight), buyable: p.priceInr !== null && paymentsConfigured(),
      })),
    };
  }

  // ---------- trials ----------
  function trialStart({ machineId, email }, now = Date.now()) {
    if (!validMachine(machineId)) throw httpErr(400, 'Invalid machine id.');
    const h = hashMachine(machineId);
    const db = load();
    const em = cleanEmail(email);
    if (!db.trials[h]) {
      db.trials[h] = { startedAt: now, expiresAt: now + cfg.trialDays * DAY, email: em, paid: false, reminded: {} };
      save(db);
      log('trial started');                                   // no ids or emails in logs
    } else if (!db.trials[h].email && em) {
      db.trials[h].email = em; save(db);
    }
    return accessStatus({ machineId }, now);
  }

  // ---------- what the Barid-IN app asks on launch ----------
  function accessStatus({ machineId, key }, now = Date.now()) {
    const db = load();
    const out = {};
    if (key) {
      const lic = db.licenses[String(key).trim().toUpperCase()];
      if (lic) {
        const active = lic.expiresAt > now;
        return {
          state: active ? 'licensed' : 'expired', plan: lic.plan, planName: planName(lic.plan),
          expiresAt: iso(lic.expiresAt), daysLeft: active ? daysLeft(lic.expiresAt, now) : 0,
        };
      }
      out.invalidKey = true;
    }
    if (validMachine(machineId)) {
      const t = db.trials[hashMachine(machineId)];
      if (t) {
        const active = t.expiresAt > now;
        return { ...out, state: active ? 'trial' : 'expired', expiresAt: iso(t.expiresAt), daysLeft: active ? daysLeft(t.expiresAt, now) : 0, trialDays: cfg.trialDays };
      }
    }
    return { ...out, state: 'new', trialDays: cfg.trialDays };
  }

  // ---------- licensed organisation binding (server-to-server only) ----------
  // A paid key can activate ONE company. These functions must never be exposed without
  // checking BILLING_API_TOKEN at the HTTP layer; no user can choose an arbitrary companyId.
  const validCompany = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id);
  function activateCompany({ companyId, licenseKey }, now = Date.now()) {
    if (!validCompany(companyId)) throw httpErr(400, 'Invalid company identifier.');
    const key = String(licenseKey || '').trim().toUpperCase();
    const db = load();
    const lic = db.licenses[key];
    if (!lic || lic.expiresAt <= now) throw httpErr(403, 'That licence key is invalid or expired.');
    if (lic.companyId && lic.companyId !== companyId) throw httpErr(409, 'This licence is already activated for another organisation.');
    lic.companyId = companyId;
    save(db);
    return { state: 'licensed', plan: lic.plan, planName: planName(lic.plan), expiresAt: iso(lic.expiresAt), daysLeft: daysLeft(lic.expiresAt, now) };
  }
  function companyLicenseStatus({ companyId }, now = Date.now()) {
    if (!validCompany(companyId)) throw httpErr(400, 'Invalid company identifier.');
    const db = load();
    const lic = Object.values(db.licenses).filter((l) => l.companyId === companyId).sort((a, b) => b.expiresAt - a.expiresAt)[0];
    if (!lic) return { state: 'none' };
    return { state: lic.expiresAt > now ? 'licensed' : 'expired', plan: lic.plan, planName: planName(lic.plan), expiresAt: iso(lic.expiresAt), daysLeft: daysLeft(lic.expiresAt, now) };
  }

  // ---------- Razorpay ----------
  async function rzp(method, urlPath, body) {
    const base = (env.RAZORPAY_BASE || 'https://api.razorpay.com').replace(/\/$/, '');
    const auth = Buffer.from(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET).toString('base64');
    let r;
    try {
      r = await fetch(base + urlPath, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + auth },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      log('razorpay unreachable:', e.name);
      throw httpErr(502, 'The payment service is not reachable right now. Please try again shortly.');
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      log('razorpay rejected request, status', r.status, j?.error?.code || '');   // never log keys
      throw httpErr(502, 'The payment service could not start your payment. Please try again.');
    }
    return j;
  }

  async function createOrder({ planId, name, email, organization, machineId }) {
    if (!paymentsConfigured()) throw httpErr(503, 'Payments are pending merchant setup and final price approval. Please contact us.');
    const plan = planOf(String(planId || ''));
    if (!plan) throw httpErr(400, 'Please choose a plan.');
    if (!plan.priceInr) throw httpErr(409, plan.name + ' is not available to buy yet. Please contact us.');
    const em = cleanEmail(email);
    if (!em) throw httpErr(400, 'Please enter a valid email address.');
    const nm = clean(name, 80);
    if (nm.length < 2) throw httpErr(400, 'Please enter your name.');
    const org = clean(organization, 120);
    const amount = plan.priceInr * 100;                       // Razorpay works in paise
    const receipt = 'bi_' + crypto.randomBytes(8).toString('hex');   // max 40 chars
    const order = await rzp('POST', '/v1/orders', {
      amount, currency: cfg.currency, receipt,
      notes: { planId: plan.id, email: em, name: nm, organization: org },
    });
    const db = load();
    db.orders[order.id] = {
      planId: plan.id, amount, currency: cfg.currency, email: em, name: nm, organization: org,
      machineHash: validMachine(machineId) ? hashMachine(machineId) : null,
      status: 'created', createdAt: iso(Date.now()),
    };
    save(db);
    return {
      orderId: order.id, amount, currency: cfg.currency, keyId: env.RAZORPAY_KEY_ID,
      planName: plan.name, name: nm, email: em, description: plan.name + ' plan, ' + cfg.periodDays + ' days',
    };
  }

  const sigOk = (data, sig, key) => {
    if (typeof sig !== 'string' || !key) return false;
    const exp = crypto.createHmac('sha256', key).update(data).digest('hex');
    const a = Buffer.from(sig), b = Buffer.from(exp);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  // ---------- licences ----------
  function fulfil(db, { orderId, paymentId, amount }, now = Date.now()) {
    const order = db.orders[orderId];
    if (!order) throw httpErr(404, 'Order not found.');
    if (amount != null && amount !== order.amount) throw httpErr(400, 'Amount does not match the order.');
    if (order.status === 'paid' && order.paymentId !== paymentId) throw httpErr(409, 'This order has already been paid.');
    if (db.payments[paymentId]) {                              // already handled (verify + webhook both arrive)
      const lic = db.licenses[db.payments[paymentId].licenseKey];
      return licenceReply(lic, now);
    }
    // Same customer renewing or upgrading while still licensed: extend the same key.
    let lic = Object.values(db.licenses).find((l) => l.email === order.email && l.expiresAt > now);
    if (lic) {
      lic.expiresAt += periodMs;
      lic.plan = order.planId;
      lic.renewals = (lic.renewals || 0) + 1;
      lic.reminded = {}; // reset reminders for the NEW billing cycle
    } else {
      const key = newKey();
      lic = { key, email: order.email, name: order.name, organization: order.organization, plan: order.planId, createdAt: iso(now), expiresAt: now + periodMs, renewals: 0, reminded: {} };
      db.licenses[key] = lic;
    }
    order.status = 'paid'; order.paymentId = paymentId; order.paidAt = iso(now);
    db.payments[paymentId] = { orderId, licenseKey: lic.key, at: iso(now) };
    if (order.machineHash && db.trials[order.machineHash]) db.trials[order.machineHash].paid = true;
    save(db);
    notify('payment', 'Payment received: ' + planName(order.planId) + ' from ' + order.email,
      'Plan: ' + planName(order.planId) + '\nAmount: INR ' + order.amount / 100 + '\nCustomer: ' + order.name + ' <' + order.email + '>\nOrganisation: ' + (order.organization || '-') + '\nLicence valid until: ' + iso(lic.expiresAt));
    return licenceReply(lic, now);
  }
  function licenceReply(lic, now) {
    return { licenseKey: lic.key, state: lic.expiresAt > now ? 'licensed' : 'expired', plan: lic.plan, planName: planName(lic.plan), expiresAt: iso(lic.expiresAt), daysLeft: daysLeft(lic.expiresAt, now) };
  }
  function newKey() {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const part = () => Array.from(crypto.randomBytes(4), (x) => A[x % A.length]).join('');
    return ['BIN', part(), part(), part(), part()].join('-');
  }

  async function verifyPayment({ orderId, paymentId, signature }) {
    if (!paymentsConfigured()) throw httpErr(503, 'Payments are pending merchant setup and final price approval. Please contact us.');
    if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string') throw httpErr(400, 'Payment details are missing.');
    if (!sigOk(orderId + '|' + paymentId, signature, env.RAZORPAY_KEY_SECRET)) {
      log('payment signature mismatch');
      throw httpErr(400, 'We could not verify this payment. If money was deducted, contact us with your payment ID.');
    }
    const order = load().orders[orderId];
    if (!order) throw httpErr(404, 'Order not found.');
    // Checkout's HMAC proves the browser received a Razorpay response, but a licence
    // is issued ONLY once Razorpay confirms payment.captured for THIS amount/order.
    const payment = await rzp('GET', '/v1/payments/' + encodeURIComponent(paymentId));
    if (payment.id !== paymentId || payment.order_id !== orderId || payment.status !== 'captured'
        || payment.amount !== order.amount || payment.currency !== order.currency) {
      throw httpErr(409, 'Payment is not captured for this order yet. Please retry shortly or contact support.');
    }
    const db = load(); // re-read after await to avoid racing a concurrent signed webhook
    const reply = fulfil(db, { orderId, paymentId, amount: payment.amount });
    reply.emailed = await emailKey(paymentId, db.orders[orderId].email, reply);
    return reply;
  }

  // Razorpay webhook (server-to-server). Configure it in the Razorpay dashboard for event payment.captured.
  async function handleWebhook(rawBody, sig) {
    if (!env.RAZORPAY_WEBHOOK_SECRET) throw httpErr(503, 'Webhook is not configured.');
    if (!sigOk(rawBody, sig, env.RAZORPAY_WEBHOOK_SECRET)) { log('webhook signature mismatch'); throw httpErr(400, 'Bad signature.'); }
    let evt;
    try { evt = JSON.parse(rawBody); } catch { throw httpErr(400, 'Invalid JSON.'); }
    if (evt.event !== 'payment.captured') return { ignored: true, event: evt.event };
    const p = evt.payload?.payment?.entity;
    if (!p || !p.id || !p.order_id) return { ignored: true };
    if (p.status !== 'captured' || p.currency !== cfg.currency) throw httpErr(400, 'Invalid payment state or currency.');
    const db = load();
    if (!db.orders[p.order_id]) { log('webhook for unknown order ignored'); return { ignored: true }; }
    const reply = fulfil(db, { orderId: p.order_id, paymentId: p.id, amount: p.amount });
    reply.emailed = await emailKey(p.id, db.orders[p.order_id].email, reply);
    return reply;
  }

  // Sends the licence key to the customer (once per payment). Needs RESEND_API_KEY + RESEND_FROM.
  async function emailKey(paymentId, to, reply) {
    const done = load().payments[paymentId];
    if (done && done.emailed) return true;
    const from = clean(env.RESEND_FROM, 254);
    if (!env.RESEND_API_KEY || !from) return false;
    const text = 'Thank you for choosing Barid-IN.\n\n' +
      'Your ' + reply.planName + ' licence key:\n\n    ' + reply.licenseKey + '\n\n' +
      'Valid until ' + reply.expiresAt.slice(0, 10) + '. Enter this key in Barid-IN when the app asks for a licence key.\n' +
      'Keep this email safe. You will need the key after restarts and reinstalls.';
    try {
      const r = await fetch((env.RESEND_BASE || 'https://api.resend.com') + '/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: 'Your Barid-IN licence key', text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) return false;
    } catch { return false; }
    const db = load();                                         // reload: other writes may have happened meanwhile
    if (db.payments[paymentId]) { db.payments[paymentId].emailed = true; save(db); }
    return true;
  }

  // ---------- owner reminders ----------
  async function notify(kind, subject, text) {
    try { fs.appendFileSync(ALERTS, JSON.stringify({ at: iso(Date.now()), kind, subject, text }) + '\n', { mode: 0o600 }); } catch { /* best effort */ }
    const sent = [];
    const to = clean(env.OWNER_EMAIL, 254), from = clean(env.RESEND_FROM, 254);
    if (env.RESEND_API_KEY && to && from) {
      try {
        const r = await fetch((env.RESEND_BASE || 'https://api.resend.com') + '/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject: '[Barid-IN] ' + subject, text }),
          signal: AbortSignal.timeout(10_000),
        });
        sent.push(r.ok ? 'email' : 'email-failed');
      } catch { sent.push('email-failed'); }
    }
    if (env.OWNER_WEBHOOK_URL) {
      try {
        const r = await fetch(env.OWNER_WEBHOOK_URL, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: '[Barid-IN] ' + subject + '\n' + text }),
          signal: AbortSignal.timeout(10_000),
        });
        sent.push(r.ok ? 'webhook' : 'webhook-failed');
      } catch { sent.push('webhook-failed'); }
    }
    return sent;
  }

  // Runs hourly. Each reminder is sent once per trial or licence.
  async function runReminders(now = Date.now()) {
    const db = load();
    const todo = [];
    for (const t of Object.values(db.trials)) {
      if (t.paid) continue;
      const who = t.email || 'trial user (no email given)';
      const left = t.expiresAt - now;
      if (left > 0 && left <= REMIND_BEFORE_MS && !t.reminded.ending) {
        t.reminded.ending = now;
        todo.push(['trial-ending', 'Trial ends in ' + Math.ceil(left / DAY) + ' day(s): ' + who, 'Their 30-day trial ends on ' + iso(t.expiresAt) + '. Follow up to convert them to a paid plan.']);
      }
      if (left <= 0 && !t.reminded.expired) {
        t.reminded.expired = now;
        todo.push(['trial-expired', 'Trial expired, not paid: ' + who, 'The trial ended on ' + iso(t.expiresAt) + ' and no payment has been made. The app now asks the user to pay.']);
      }
    }
    for (const l of Object.values(db.licenses)) {
      const left = l.expiresAt - now;
      if (left > 0 && left <= REMIND_BEFORE_MS && !l.reminded.renewal) {
        l.reminded.renewal = now;
        todo.push(['renewal-due', 'Licence renewal due in ' + Math.ceil(left / DAY) + ' day(s): ' + l.email, 'Plan ' + planName(l.plan) + ' ends on ' + iso(l.expiresAt) + '.']);
      }
    }
    if (todo.length) save(db);
    for (const [kind, subject, text] of todo) await notify(kind, subject, text);
    return todo.length;
  }
  function startScheduler(everyMinutes = 60) {
    const run = () => runReminders().catch((e) => log('reminder job failed:', e.message));
    setTimeout(run, 30_000).unref();
    return setInterval(run, everyMinutes * 60_000).unref();
  }

  // ---------- owner dashboard data (no licence keys, no machine ids) ----------
  function adminSummary(now = Date.now()) {
    const db = load();
    const trials = Object.values(db.trials), lic = Object.values(db.licenses);
    let recent = [];
    try { recent = fs.readFileSync(ALERTS, 'utf8').trim().split('\n').slice(-50).map((l) => JSON.parse(l)); } catch { /* none yet */ }
    return {
      paymentsEnabled: paymentsConfigured(),
      trials: {
        total: trials.length,
        active: trials.filter((t) => !t.paid && t.expiresAt > now).length,
        expired: trials.filter((t) => !t.paid && t.expiresAt <= now).length,
        converted: trials.filter((t) => t.paid).length,
      },
      licences: { total: lic.length, active: lic.filter((l) => l.expiresAt > now).length },
      payments: Object.values(db.orders).filter((o) => o.status === 'paid').map((o) => ({ plan: planName(o.planId), amount: o.amount / 100, currency: o.currency, email: o.email, paidAt: o.paidAt })),
      recentAlerts: recent,
    };
  }

  return { publicPlans, trialStart, accessStatus, activateCompany, companyLicenseStatus, createOrder, verifyPayment, handleWebhook, runReminders, startScheduler, adminSummary, paymentsConfigured, _store: STORE };
}

module.exports = { create, loadPlans };
