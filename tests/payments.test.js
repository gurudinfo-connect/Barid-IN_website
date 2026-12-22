const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PRIV = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest('hex');
let site, mock, base, orders = [];

test.before(async () => {
  mock = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => { const o = JSON.parse(b); orders.push(o); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: 'order_' + orders.length })); });
  });
  await new Promise((r) => mock.listen(0, r));
  const port = 20000 + Math.floor(Math.random() * 10000);
  base = 'http://127.0.0.1:' + port;
  site = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { ...process.env, PORT: port, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'pay-')), ADMIN_TOKEN: 'adm', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'sec', RAZORPAY_WEBHOOK_SECRET: 'whs', LICENSE_PRIVATE_KEY: PRIV, RAZORPAY_API: 'http://127.0.0.1:' + mock.address().port } });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
test.after(() => { site.kill(); mock.close(); });

const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const buyer = { name: 'Asha Rao', email: 'Asha@Example.com', company: 'Acme Ltd' };

function check(key) {
  const [b, s] = key.slice(4).split('.');
  const body = Buffer.from(b, 'base64url');
  return crypto.verify(null, body, publicKey, Buffer.from(s, 'base64url')) ? JSON.parse(body) : null;
}

test('pricing is public and lists three plans', async () => {
  const d = await (await fetch(base + '/api/pricing')).json();
  assert.deepStrictEqual(Object.keys(d.plans), ['basic', 'mid', 'advanced']);
  assert.strictEqual(d.paymentsEnabled, true);
});

test('amount is computed on the server and bad input is rejected', async () => {
  const r = await post('/api/pay/order', { plan: 'mid', period: 'monthly', seats: 2, amount: 1, ...buyer });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(orders[0].amount, 235764);           // 999 x 2 + 18% GST, in paise
  assert.strictEqual((await post('/api/pay/order', { plan: 'gold', period: 'monthly', seats: 2, ...buyer })).status, 400);
  assert.strictEqual((await post('/api/pay/order', { plan: 'basic', period: 'monthly', seats: 0, ...buyer })).status, 400);
});

test('payment must carry a valid Razorpay signature, then a signed licence is issued once', async () => {
  const bad = await post('/api/pay/verify', { orderId: 'order_1', paymentId: 'pay_1', signature: 'nope' });
  assert.strictEqual(bad.status, 400);
  const sig = hmac('sec', 'order_1|pay_1');
  const ok = await (await post('/api/pay/verify', { orderId: 'order_1', paymentId: 'pay_1', signature: sig })).json();
  const lic = check(ok.license);
  assert.strictEqual(lic.plan, 'mid'); assert.strictEqual(lic.seats, 2); assert.strictEqual(lic.email, 'asha@example.com');
  assert.ok(Date.parse(lic.expires) > Date.now() + 30 * 864e5);
  const again = await (await post('/api/pay/verify', { orderId: 'order_1', paymentId: 'pay_1', signature: sig })).json();
  assert.strictEqual(again.license, ok.license);
  const tampered = ok.license.replace(/^BRD-./, 'BRD-A');
  assert.strictEqual(check(tampered), null);
});

test('webhook fulfils an order and rejects bad signatures', async () => {
  await post('/api/pay/order', { plan: 'advanced', period: 'yearly', seats: 1, ...buyer });
  assert.strictEqual(orders[1].amount, Math.round(1499 * 10 * 118));
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9', order_id: 'order_2', amount: orders[1].amount } } } });
  assert.strictEqual((await post('/api/pay/webhook', body, { 'X-Razorpay-Signature': 'bad' })).status, 400);
  assert.strictEqual((await post('/api/pay/webhook', body, { 'X-Razorpay-Signature': hmac('whs', body) })).status, 200);
  const all = await (await fetch(base + '/api/admin/orders', { headers: { Authorization: 'Bearer adm' } })).json();
  assert.strictEqual(all.orders.find((o) => o.id === 'order_2').status, 'paid');
  assert.strictEqual((await fetch(base + '/api/admin/orders')).status, 401);
});

test('a lost key can be retrieved only with the payment id and the email', async () => {
  assert.strictEqual((await post('/api/pay/retrieve', { email: 'asha@example.com', paymentId: 'pay_1' })).status, 200);
  assert.strictEqual((await post('/api/pay/retrieve', { email: 'other@example.com', paymentId: 'pay_1' })).status, 404);
});
