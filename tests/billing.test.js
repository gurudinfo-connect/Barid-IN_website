'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'barid-billing-'));
const RZP_KEY_ID = 'rzp_test_KEYID123';
const RZP_SECRET = 'rzp_secret_for_tests_only';
const WEBHOOK_SECRET = 'whsec_for_tests_only';
process.env.DATA_DIR = tmp;
process.env.COOKIE_SECRET = 'test-secret-test-secret-test-secret';
process.env.ADMIN_TOKEN = 'admin-token-for-tests';
process.env.DEMO_SESSION_HOURS = '1';
process.env.TRUST_PROXY = 'true';
process.env.DISABLE_REMINDERS = 'true';
process.env.PRICES_CONFIRMED = 'true';
process.env.BILLING_API_TOKEN = 'billing-test-token-at-least-32-chars!!';
process.env.RAZORPAY_KEY_ID = RZP_KEY_ID;
process.env.RAZORPAY_KEY_SECRET = RZP_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;

const rzpCalls = [];
const orders = new Map();
const payments = new Map();       // requests the server made to Razorpay
const alerts = [];         // owner alert texts received by the mock owner endpoint
const customerMails = [];  // emails the server sent to customers (mock Resend)
let rzpBase, ownerUrl;

const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/v1/orders' && req.method === 'POST') {
      rzpCalls.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const order = { id: 'order_' + crypto.randomBytes(7).toString('hex'), status: 'created', ...JSON.parse(body) };
      orders.set(order.id, order);
      return res.end(JSON.stringify(order));
    }
    if (req.url.startsWith('/v1/payments/pay_') && req.method === 'GET') {
      const paymentId = decodeURIComponent(req.url.slice('/v1/payments/'.length));
      const o = orders.get(payments.get(paymentId));
      if (!o) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: paymentId, order_id: o.id, amount: o.amount, currency: 'INR', status: 'captured' }));
    }
    if (req.url === '/resend/emails' && req.method === 'POST') {
      customerMails.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"id":"em_1"}');
    }
    if (req.url === '/owner' && req.method === 'POST') {
      alerts.push(JSON.parse(body).text);
      res.writeHead(200); return res.end('ok');
    }
    res.writeHead(404); res.end('{}');
  });
});

const { server } = require('../server.js');
let base;
before(() => new Promise((r) => mock.listen(0, () => {
  rzpBase = 'http://127.0.0.1:' + mock.address().port;
  process.env.RAZORPAY_BASE = rzpBase;
  ownerUrl = rzpBase + '/owner';
  process.env.OWNER_WEBHOOK_URL = ownerUrl;
  process.env.RESEND_BASE = rzpBase + '/resend';
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.RESEND_FROM = 'Barid-IN <alerts@example.com>';
  server.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; r(); });
})));
after(() => { server.close(); mock.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const J = { 'Content-Type': 'application/json' };
let ipn = 0;
const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { ...J, 'X-Forwarded-For': '10.1.0.' + (++ipn), ...headers }, body: JSON.stringify(body) });
const machine = () => 'machine-' + crypto.randomBytes(6).toString('hex');
const sign = (data, key) => crypto.createHmac('sha256', key).update(data).digest('hex');

// Helper: complete a payment the way Razorpay Checkout does, then verify it
async function payAndVerify(planId, email, machineId) {
  const o = await (await post('/api/pay/order', { planId, name: 'Pay Tester', email, organization: 'Acme Ltd', machineId })).json();
  assert.ok(o.ok, JSON.stringify(o));
  const paymentId = 'pay_' + crypto.randomBytes(6).toString('hex');
  payments.set(paymentId, o.orderId);
  const signature = sign(o.orderId + '|' + paymentId, RZP_SECRET);
  const v = await post('/api/pay/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: paymentId, razorpay_signature: signature });
  return { order: o, paymentId, verify: v, body: await v.json() };
}

test('plans endpoint lists Basic, Mid and Advanced and never leaks secrets', async () => {
  const text = await (await fetch(base + '/api/plans')).text();
  const d = JSON.parse(text);
  assert.deepEqual(d.plans.map((p) => p.id), ['basic', 'mid', 'advanced']);
  assert.equal(d.plans.find((p) => p.highlight).id, 'mid');
  assert.equal(d.trialDays, 30);
  assert.equal(d.paymentsEnabled, true);
  assert.ok(d.paymentMethods.some((m) => m.label === 'UPI'));
  assert.ok(d.paymentMethods.some((m) => m.label === 'Apple Pay'));
  assert.ok(!text.includes(RZP_SECRET) && !text.includes(WEBHOOK_SECRET));
});

test('CSP allows only Razorpay Checkout in addition to the site itself', async () => {
  const csp = (await fetch(base + '/')).headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/checkout\.razorpay\.com/);
  assert.match(csp, /frame-src https:\/\/api\.razorpay\.com https:\/\/checkout\.razorpay\.com/);
});

test('trial starts once per computer and is not reset by reinstalling', async () => {
  const m = machine();
  const a = await (await post('/api/trial/start', { machineId: m, email: 'Owner.Test@Example.com' })).json();
  assert.equal(a.state, 'trial');
  assert.equal(a.daysLeft, 30);
  await new Promise((r) => setTimeout(r, 15));
  const b = await (await post('/api/trial/start', { machineId: m })).json();
  assert.equal(b.expiresAt, a.expiresAt, 'a second install must not extend the trial');
});

test('trial start rejects bad machine ids; unknown computers are "new"', async () => {
  assert.equal((await post('/api/trial/start', { machineId: 'x' })).status, 400);
  assert.equal((await post('/api/trial/start', { machineId: '<script>alert(1)</script>' })).status, 400);
  const s = await (await post('/api/access/status', { machineId: machine() })).json();
  assert.equal(s.state, 'new');
});

test('access status is trial, then expired after 30 days (server-side clock)', async () => {
  const billing = require('../billing.js');
  const b = billing.create({ dataDir: tmp, plansFile: path.join(__dirname, '..', 'config', 'plans.json'), secret: process.env.COOKIE_SECRET, env: process.env, log() {} });
  const m = machine();
  const now = Date.now();
  b.trialStart({ machineId: m }, now);
  assert.equal(b.accessStatus({ machineId: m }, now + 5 * 86_400_000).state, 'trial');
  assert.equal(b.accessStatus({ machineId: m }, now + 31 * 86_400_000).state, 'expired');
});

test('order is created on Razorpay in paise with the right plan price and server credentials', async () => {
  const before = rzpCalls.length;
  const r = await post('/api/pay/order', { planId: 'mid', name: 'Asha Rao', email: 'asha@example.com', organization: 'Acme' });
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.keyId, RZP_KEY_ID);
  assert.equal(d.amount, 2999 * 100);
  assert.match(d.orderId, /^order_/);
  assert.ok(!JSON.stringify(d).includes(RZP_SECRET), 'secret must never reach the browser');
  const call = rzpCalls[before];
  assert.equal(call.auth, 'Basic ' + Buffer.from(RZP_KEY_ID + ':' + RZP_SECRET).toString('base64'));
  assert.equal(call.body.currency, 'INR');
  assert.ok(call.body.receipt.length <= 40);
});

test('order validation: unknown plan, bad email, missing name', async () => {
  assert.equal((await post('/api/pay/order', { planId: 'gold', name: 'Asha', email: 'a@example.com' })).status, 400);
  assert.equal((await post('/api/pay/order', { planId: 'basic', name: 'Asha', email: 'not-an-email' })).status, 400);
  assert.equal((await post('/api/pay/order', { planId: 'basic', name: 'A', email: 'a@example.com' })).status, 400);
});

test('a forged payment signature creates no licence', async () => {
  const o = await (await post('/api/pay/order', { planId: 'basic', name: 'Forger', email: 'forger@example.com' })).json();
  const r = await post('/api/pay/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_fake1', razorpay_signature: sign(o.orderId + '|pay_fake1', 'wrong-secret') });
  assert.equal(r.status, 400);
  const dump = await (await fetch(base + '/api/admin/billing', { headers: { Authorization: 'Bearer admin-token-for-tests' } })).json();
  assert.ok(!dump.payments.some((x) => x.email === 'forger@example.com'), 'no payment recorded for a forged signature');
});

test('valid payment issues a licence key; repeating verify returns the same key', async () => {
  const m = machine();
  const { verify, body, order: { orderId: payOrder }, paymentId: payId } = await payAndVerify('mid', 'buyer@example.com', m);
  assert.equal(verify.status, 200);
  assert.equal(body.state, 'licensed');
  assert.match(body.licenseKey, /^BIN(-[A-Z2-9]{4}){4}$/);
  assert.equal(body.plan, 'mid');
  const days = Math.round((new Date(body.expiresAt) - Date.now()) / 86_400_000);
  assert.ok(days >= 29 && days <= 30, 'licence lasts one 30-day period');
  // the same payment verified again (e.g. browser retry) returns the same key and does not double-charge
  const retry = await post('/api/pay/verify', { razorpay_order_id: payOrder, razorpay_payment_id: payId, razorpay_signature: sign(payOrder + '|' + payId, RZP_SECRET) });
  assert.equal((await retry.json()).licenseKey, body.licenseKey);
  const acc = await (await post('/api/access/status', { licenseKey: body.licenseKey.toLowerCase() })).json();
  assert.equal(acc.state, 'licensed', 'keys are case-insensitive');
  assert.equal(acc.planName, 'Mid');
});

test('the licence key is emailed to the customer exactly once per payment', async () => {
  const { body, paymentId } = await payAndVerify('basic', 'customer.mail@example.com', machine());
  assert.equal(body.emailed, true);
  const mail = customerMails.find((m) => m.to[0] === 'customer.mail@example.com');
  assert.ok(mail && mail.text.includes(body.licenseKey), 'the email contains the licence key');
  assert.equal(customerMails.filter((m) => m.to[0] === 'customer.mail@example.com').length, 1);
});

test('webhook: wrong signature is refused, correct signature fulfils once', async () => {
  const o = await (await post('/api/pay/order', { planId: 'advanced', name: 'Hook Tester', email: 'hook@example.com' })).json();
  const paymentId = 'pay_hook_' + crypto.randomBytes(4).toString('hex');
  payments.set(paymentId, o.orderId);
  const evt = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: o.orderId, amount: 799900, currency: 'INR', status: 'captured' } } } });
  const bad = await fetch(base + '/api/pay/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'deadbeef' }, body: evt });
  assert.equal(bad.status, 400);
  const good = await fetch(base + '/api/pay/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sign(evt, WEBHOOK_SECRET) }, body: evt });
  assert.equal(good.status, 200);
  const first = await good.json();
  assert.match(first.licenseKey, /^BIN-/);
  // the browser verify for the same payment must return the same licence, not a second one
  const v = await post('/api/pay/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(o.orderId + '|' + paymentId, RZP_SECRET) });
  assert.equal((await v.json()).licenseKey, first.licenseKey);
});

test('webhook with a changed amount is refused', async () => {
  const o = await (await post('/api/pay/order', { planId: 'basic', name: 'Amount Test', email: 'amt@example.com' })).json();
  const evt = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_amt_1', order_id: o.orderId, amount: 100, currency: 'INR', status: 'captured' } } } });
  const r = await fetch(base + '/api/pay/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sign(evt, WEBHOOK_SECRET) }, body: evt });
  assert.equal(r.status, 400);
});

test('renewing while licensed extends the same key by one period', async () => {
  const first = (await payAndVerify('basic', 'renew@example.com', machine())).body;
  const second = (await payAndVerify('basic', 'renew@example.com', machine())).body;
  assert.equal(second.licenseKey, first.licenseKey);
  const diff = (new Date(second.expiresAt) - new Date(first.expiresAt)) / 86_400_000;
  assert.ok(Math.round(diff) === 30, 'renewal adds 30 days');
});

test('unknown licence key is flagged, and the admin summary needs the token and hides keys', async () => {
  const s = await (await post('/api/access/status', { licenseKey: 'BIN-AAAA-BBBB-CCCC-DDDD', machineId: machine() })).json();
  assert.equal(s.invalidKey, true);
  assert.equal((await fetch(base + '/api/admin/billing')).status, 401);
  const r = await fetch(base + '/api/admin/billing', { headers: { Authorization: 'Bearer admin-token-for-tests' } });
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.ok(!/BIN-[A-Z2-9]{4}-/.test(text), 'licence keys must not appear in the admin summary');
  assert.ok(JSON.parse(text).payments.length >= 1);
});

test('owner is reminded before a trial ends and once when it expires unpaid', async () => {
  const billing = require('../billing.js');
  const b = billing.create({ dataDir: tmp, plansFile: path.join(__dirname, '..', 'config', 'plans.json'), secret: process.env.COOKIE_SECRET, env: process.env, log() {} });
  const now = Date.now();
  b.trialStart({ machineId: machine(), email: 'soon@example.com' }, now - 27 * 86_400_000);   // ends in ~3 days
  const before = alerts.length;
  await b.runReminders(now);
  const ending = alerts.slice(before).filter((t) => t.includes('Trial ends in'));
  assert.ok(ending.some((t) => t.includes('soon@example.com')), 'owner gets a "trial ends soon" reminder');
  await b.runReminders(now);                                                                      // no duplicate
  assert.equal(alerts.slice(before).filter((t) => t.includes('soon@example.com')).length, 1);
  await b.runReminders(now + 4 * 86_400_000);                                                     // now expired, unpaid
  assert.ok(alerts.slice(before).some((t) => t.includes('Trial expired, not paid: soon@example.com')));
  await b.runReminders(now + 5 * 86_400_000);
  assert.equal(alerts.slice(before).filter((t) => t.includes('Trial expired, not paid: soon@example.com')).length, 1, 'expired reminder is sent once');
});

test('payment is announced to the owner', async () => {
  const before = alerts.length;
  await payAndVerify('basic', 'announce@example.com', machine());
  await new Promise((r) => setTimeout(r, 300));                     // owner alerts are sent in the background
  assert.ok(alerts.slice(before).some((t) => t.includes('Payment received') && t.includes('announce@example.com')));
});

test('without Razorpay keys the site says payments are not switched on', async () => {
  // configuration is read on each call, so flip it briefly
  const k = process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_ID;
  try {
    const d = await (await fetch(base + '/api/plans')).json();
    assert.equal(d.paymentsEnabled, false);
    assert.equal(d.plans.every((p) => p.buyable === false), true);
    const r = await post('/api/pay/order', { planId: 'basic', name: 'Asha Rao', email: 'asha@example.com' });
    assert.equal(r.status, 503);
  } finally { process.env.RAZORPAY_KEY_ID = k; }
});


test('paid licence activates for one company only; status endpoint requires server token', async () => {
  const { body } = await payAndVerify('mid', 'company@example.com', machine());
  const cid = crypto.randomUUID(), other = crypto.randomUUID();
  const postServer = (endpoint, data, token = process.env.BILLING_API_TOKEN) =>
    post('/api/license/' + endpoint, data, { Authorization: 'Bearer ' + token });
  assert.equal((await post('/api/license/status', { companyId: cid })).status, 401);
  assert.equal((await postServer('status', { companyId: cid }, 'wrong')).status, 401);
  assert.equal((await (await postServer('status', { companyId: cid })).json()).state, 'none');
  const good = await postServer('activate', { companyId: cid, licenseKey: body.licenseKey });
  assert.equal(good.status, 200);
  assert.equal((await good.json()).plan, 'mid');
  assert.equal((await (await postServer('status', { companyId: cid })).json()).state, 'licensed');
  assert.equal((await postServer('activate', { companyId: other, licenseKey: body.licenseKey })).status, 409);
});

test('draft plan prices never activate checkout even when Razorpay credentials exist', async () => {
  process.env.PRICES_CONFIRMED = 'false';
  try {
    const d = await (await fetch(base + '/api/plans')).json();
    assert.equal(d.pricesConfirmed, false);
    assert.equal(d.plans.some(p => p.buyable), false);
    assert.equal((await post('/api/pay/order', { planId: 'basic', name: 'Test Buyer', email: 'person@example.com' })).status, 503);
  } finally { process.env.PRICES_CONFIRMED = 'true'; }
});
