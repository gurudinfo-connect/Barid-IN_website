import { useEffect, useState } from 'react';

const inr = (n) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const loadRazorpay = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve();
  const s = document.createElement('script');
  s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = resolve; s.onerror = () => reject(new Error('Could not load the payment window.'));
  document.head.appendChild(s);
});
const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
};

export function PricingSection() {
  const [cfg, setCfg] = useState(null);
  const [plan, setPlan] = useState('mid');
  const [yearly, setYearly] = useState(false);
  const [f, setF] = useState({ seats: 5, name: '', email: '', company: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const [lost, setLost] = useState({ open: false, email: '', paymentId: '' });
  useEffect(() => { fetch('/api/pricing').then((r) => r.json()).then(setCfg).catch(() => {}); }, []);
  if (!cfg) return null;

  const p = cfg.plans[plan], seats = Math.min(500, Math.max(1, Number(f.seats) || 1));
  const charged = yearly ? cfg.yearlyMonthsCharged : 1;
  const sub = p.pricePerAgentMonth * seats * charged, gst = Math.round(sub * cfg.gstPercent) / 100;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const pay = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const o = await post('/api/pay/order', { plan, period: yearly ? 'yearly' : 'monthly', seats, name: f.name, email: f.email, company: f.company });
      await loadRazorpay();
      const rz = new window.Razorpay({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency,
        name: 'Barid-IN', description: `${p.name} plan, ${seats} agent${seats > 1 ? 's' : ''}, ${yearly ? 'yearly' : 'monthly'}`,
        prefill: { name: f.name, email: f.email }, theme: { color: '#1d4ed8' },
        handler: async (r) => {
          try { setDone(await post('/api/pay/verify', { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature })); }
          catch (x) { setErr(x.message + ' If money was deducted, contact us with your payment id ' + r.razorpay_payment_id + '.'); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.open();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const retrieve = async (e) => {
    e.preventDefault(); setErr('');
    try { setDone(await post('/api/pay/retrieve', { email: lost.email, paymentId: lost.paymentId })); } catch (x) { setErr(x.message); }
  };
  const copy = () => navigator.clipboard && navigator.clipboard.writeText(done.license);
  const methods = ['UPI', 'Credit cards', 'Debit cards', 'Net banking', ...(cfg.applePay ? ['Apple Pay'] : [])];

  return (
    <section className="pricing" id="pricing" aria-labelledby="pr-t">
      <div className="pricing-box">
        <h2 id="pr-t">Pricing</h2>
        <p className="pr-sub">Every plan starts with a 30-day free trial. Pay per agent. Subscriptions do not renew automatically.</p>

        <div className="pr-toggles">
          <div className="seg" role="group" aria-label="Plan">
            {Object.entries(cfg.plans).map(([id, x]) => <button key={id} type="button" aria-pressed={plan === id} onClick={() => setPlan(id)}>{x.name}</button>)}
          </div>
          <button type="button" role="switch" aria-checked={yearly} className="switch" onClick={() => setYearly(!yearly)}>
            <span className="knob" aria-hidden="true" />Yearly billing ({12 - cfg.yearlyMonthsCharged} months free)
          </button>
        </div>

        <div className="pr-card">
          <h3>{p.name}</h3><p>{p.tagline}</p>
          <div className="pr-price"><b>{inr(p.pricePerAgentMonth)}</b> per agent / month{yearly && <> · billed yearly</>}</div>
          <ul>{p.features.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>

        {done ? (
          <div className="pr-done" role="status">
            <h3>Payment received. Thank you!</h3>
            <p>Your {cfg.plans[done.plan].name} licence for {done.seats} agent{done.seats > 1 ? 's' : ''}. In Barid-IN, click Subscribe, paste this key and activate.</p>
            <textarea readOnly rows={4} value={done.license} aria-label="Your licence key" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-primary" onClick={copy}>Copy key</button>
          </div>
        ) : (
          <form className="pr-form" onSubmit={pay}>
            <label>Agents<input type="number" min="1" max="500" value={f.seats} onChange={set('seats')} required /></label>
            <label>Your name<input value={f.name} onChange={set('name')} required autoComplete="name" /></label>
            <label>Work email<input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></label>
            <label>Company<input value={f.company} onChange={set('company')} required autoComplete="organization" /></label>
            <div className="pr-total">Subtotal {inr(sub)} + GST {cfg.gstPercent}% {inr(gst)} = <b>{inr(sub + gst)}</b></div>
            {err && <div className="pr-err" role="alert">{err}</div>}
            {cfg.paymentsEnabled
              ? <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Opening payment…' : `Pay ${inr(sub + gst)}`}</button>
              : <a className="btn btn-primary btn-lg" href="#contact">Contact us to subscribe</a>}
          </form>
        )}

        <ul className="pr-methods" aria-label="Payment methods">{methods.map((m) => <li key={m}>{m}</li>)}</ul>
        <p className="pr-note">Payments are processed securely by Razorpay. We never see your card or bank details.</p>
        <button type="button" className="pr-link" onClick={() => setLost({ ...lost, open: !lost.open })}>Lost your licence key?</button>
        {lost.open && !done && (
          <form className="pr-form" onSubmit={retrieve}>
            <label>Email used at checkout<input type="email" value={lost.email} onChange={(e) => setLost({ ...lost, email: e.target.value })} required /></label>
            <label>Payment id (starts with pay_)<input value={lost.paymentId} onChange={(e) => setLost({ ...lost, paymentId: e.target.value })} required /></label>
            <button className="btn btn-ghost">Show my key</button>
          </form>
        )}
      </div>
    </section>
  );
}
