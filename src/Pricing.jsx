import { useEffect, useState } from 'react';
import { Field, Link, EMAIL, minLen, Icon } from './shared.jsx';

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const dateText = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

async function api(url, data) {
  let r;
  try {
    r = await fetch(url, {
      method: data ? 'POST' : 'GET', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined,
    });
  } catch { throw new Error('Network problem. Please check your connection and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || 'Something went wrong. Please try again.');
  return j;
}

// Razorpay Checkout is loaded only when someone actually presses Pay.
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('The payment window could not load. Please check your connection and try again.'));
    document.head.appendChild(s);
  });
}

export function Pricing() {
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(() => { const id = new URLSearchParams(location.search).get('plan'); return ['basic','mid','advanced'].includes(id) ? id : 'mid'; });
  const [paying, setPaying] = useState(false);
  const [errs, setErrs] = useState({});
  const [msg, setMsg] = useState({ t: '', k: '' });
  const [busy, setBusy] = useState(false);
  const [licence, setLicence] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api('/api/plans').then((d) => {
      setData(d);
      const hl = d.plans.find((p) => p.highlight);
      if (hl && !new URLSearchParams(location.search).has('plan')) setSel(hl.id);
    }).catch(() => setData({ plans: [], paymentMethods: [], trialDays: 30, periodDays: 30 }));
  }, []);

  if (!data) return null;
  const plan = data.plans.find((p) => p.id === sel) || data.plans[0];
  if (!plan) return null;

  const submit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const d = { planId: plan.id, name: String(f.get('name') || ''), email: String(f.get('email') || ''), organization: String(f.get('organization') || '') };
    const er = {};
    if (!minLen(d.name, 2)) er.name = 'Please enter your name.';
    if (!EMAIL.test(d.email.trim())) er.email = 'Please enter a valid email address.';
    setErrs(er); setMsg({ t: '', k: '' });
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const order = await api('/api/pay/order', d);
      await loadCheckout();
      const rz = new window.Razorpay({
        key: order.keyId, amount: order.amount, currency: order.currency,
        name: 'Barid-IN', description: order.description, order_id: order.orderId,
        prefill: { name: order.name, email: order.email }, theme: { color: '#0c2250' },
        method: { upi: true, card: true, netbanking: true, wallet: true, emi: false, paylater: false },
        handler: async (resp) => {
          try {
            const v = await api('/api/pay/verify', {
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            });
            setLicence(v);
          } catch (err) { setMsg({ t: err.message, k: 'bad' }); }
          finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on('payment.failed', (r) => {
        setMsg({ t: 'Payment failed: ' + (r?.error?.description || 'please try another method.'), k: 'bad' });
        setBusy(false);
      });
      rz.open();
    } catch (err) {
      setMsg({ t: err.message, k: 'bad' }); setBusy(false);
    }
  };

  const copyKey = async () => {
    try { await navigator.clipboard.writeText(licence.licenseKey); setCopied(true); } catch { /* clipboard blocked */ }
  };

  return (
    <section className="section tint" id="pricing">
      <div className="wrap">
        <div className="head">
          <h2>Simple pricing, with a {data.trialDays}-day free trial</h2>
          <p>Install Barid-IN and use it free for {data.trialDays} days. After that, choose a plan and pay online. Prices are in Indian rupees (INR) per {data.periodDays} days.</p>
          {!data.pricesConfirmed && <p className="pricing-note" role="status"><strong>Indicative prices only — final rates are awaiting approval.</strong> Checkout will be enabled after prices and payment-gateway credentials are confirmed.</p>}
        </div>

        <div className="pricing-grid">
          <div>
            <div className="seg plan-toggle" role="tablist" aria-label="Choose a plan">
              {data.plans.map((p) => (
                <button key={p.id} type="button" role="tab" id={'plan-' + p.id} aria-selected={sel === p.id}
                  aria-controls="plan-panel" aria-pressed={sel === p.id}
                  onClick={() => { setSel(p.id); setPaying(false); setLicence(null); setMsg({ t: '', k: '' }); }}>
                  {p.name}
                </button>
              ))}
            </div>

            <article className={'plan-card' + (plan.highlight ? ' hl' : '')} id="plan-panel" role="tabpanel" aria-labelledby={'plan-' + plan.id}>
              <h3>{plan.name}</h3>
              <p className="muted">{plan.tagline}</p>
              <p className="plan-price">
                {plan.priceInr ? <>{inr(plan.priceInr)} <small>/ {data.periodDays} days</small></> : 'Price to be announced'}
              </p>
              <ul>{plan.features.map((f) => <li key={f}>{f}</li>)}</ul>

              <div className="cta-row">
                <Link className="btn btn-ghost" to="/#trial">Start {data.trialDays}-day free trial</Link>
                {plan.buyable
                  ? <button type="button" className="btn btn-primary" aria-expanded={paying} onClick={() => { setPaying(!paying); setLicence(null); }}>
                      Pay for {plan.name} <Icon n="i-arrow" />
                    </button>
                  : <Link className="btn btn-primary" to="/#contact">Contact us about {plan.name}</Link>}
              </div>

              {paying && plan.buyable && !licence && (
                <form className="form pay-form" noValidate onSubmit={submit}>
                  <Field id="p-name" name="name" label="Full name" autoComplete="name" maxLength={80} err={errs.name} />
                  <Field id="p-email" name="email" type="email" label="Email (your licence key is sent here)" autoComplete="email" maxLength={254} err={errs.email} />
                  <Field id="p-org" name="organization" label="Organisation" opt autoComplete="organization" maxLength={120} />
                  <p className={'form-status ' + msg.k} role="status" aria-live="polite">{msg.t}</p>
                  <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? 'Opening payment…' : `Pay ${inr(plan.priceInr)} securely`}</button>
                </form>
              )}

              {licence && (
                <div className="pay-done" role="status">
                  <h3>Payment received. Thank you.</h3>
                  <p>Your {plan.name} licence key:</p>
                  <code className="key">{licence.licenseKey}</code>
                  <p className="muted">Valid until {dateText(licence.expiresAt)}. Enter this key in Barid-IN when the app asks for a licence key.</p>
                  <p className="muted">{licence.emailed ? 'We have also emailed this key to you.' : 'We could not email this key. Please copy it and keep it safe.'}</p>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={copyKey}>{copied ? 'Copied' : 'Copy key'}</button>
                </div>
              )}
            </article>
          </div>

          <div>
            <h3>How you can pay</h3>
            <ul className="methods">
              {data.paymentMethods.map((m) => (
                <li key={m.label}><strong>{m.label}</strong><span>{m.note}</span></li>
              ))}
            </ul>
            <p className="pricing-note">Payments are processed by Razorpay. Barid-IN never sees or stores your card or bank details. Apple Pay appears only for eligible devices and enabled merchant accounts.</p>
            {!data.paymentsEnabled && <p className="pricing-note">Online payment is being set up. Until then, please contact us to buy a plan.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
