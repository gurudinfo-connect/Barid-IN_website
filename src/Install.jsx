import { useState, useEffect } from 'react';
import { Link } from './shared.jsx';
const INSTALLER = '/downloads/Barid-IN-Setup.exe';
const LOGIN = 'https://barid-in-frontend.onrender.com/login';
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function Install() {
  const [configured,setConfigured] = useState(false);
  const [ready,setReady] = useState(false);
  const [phase,setPhase] = useState('request');
  const [form,setForm] = useState({ name:'', email:'', organization:'', code:'', consent:false });
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [credentials,setCredentials] = useState(null);
  useEffect(()=>{fetch('/api/config').then(r=>r.json()).then(c=>setConfigured(Boolean(c.installRegistrationEnabled))).catch(()=>{}).finally(()=>setReady(true));},[]);
  const field = (k) => (e) => setForm(f=>({...f,[k]:e.target.type==='checkbox'?e.target.checked:e.target.value}));
  const post = async (e) => {
    e.preventDefault(); setMessage('');
    if (!form.name.trim() || !form.organization.trim() || !emailRe.test(form.email)) return setMessage('Enter a valid name, company and email.');
    if (phase==='request' && !form.consent) return setMessage('Please agree to the account creation terms.');
    if (phase==='verify' && !/^\d{6}$/.test(form.code)) return setMessage('Enter the six-digit code from your email.');
    setBusy(true);
    try {
      const res=await fetch('/api/install/'+(phase==='request'?'request-code':'activate'), {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:form.name.trim(), email:form.email.trim().toLowerCase(), organization:form.organization.trim(), consent:form.consent, code:form.code})
      });
      const d=await res.json();
      if(!res.ok) throw new Error(d.error || 'Registration failed.');
      if(phase==='request'){setPhase('verify');setMessage('A six-digit verification code was sent to your email. It expires in 10 minutes.');}
      else {setCredentials({email:d.email, password:d.temporaryPassword});setPhase('done');setMessage('Workspace created. Save your temporary password and install the Windows application.');}
    } catch(x) {setMessage(x.message);} finally {setBusy(false);}
  };
  const saveNote = () => {
    if(!credentials) return;
    const text=`BARID-IN FIRST LOGIN - PRIVATE\r\n\r\nLogin: ${LOGIN}\r\nEmail: ${credentials.email}\r\nTemporary password: ${credentials.password}\r\n\r\nAfter signing in, the app will require you to create a new password.\r\nDo not share this file; delete it once your password is changed.\r\n`;
    const blob=new Blob([text],{type:'text/plain'}), url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download='Barid-IN-FIRST-LOGIN-PRIVATE.txt';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  };
  return <main id="main" className="install-page">
    <section className="install-hero"><div className="wrap install-head">
      <div><span className="eyebrow">BARID-IN CLOUD DESKTOP</span><h1>Install once.<br/>Your workspace stays in sync.</h1>
      <p>Download the Windows app, verify your email and get your own private 30-day trial workspace. You choose a permanent password at your first sign-in.</p>
      <div className="cta-row"><a className="btn btn-primary btn-lg" href={INSTALLER} download>Download Windows setup (.exe)</a><a className="btn btn-ghost btn-lg" href={LOGIN}>Already have an account? Sign in</a></div>
      <p className="install-detail">Windows 10 / 11 · 64-bit · Online connection required · Cloud-hosted data · No local PostgreSQL installation.</p></div>
      <div className="install-mock" aria-hidden="true"><div className="install-mock-head"><span className="install-dots">● ● ●</span> BARID-IN DESKTOP</div><img src="/img/dashboard.webp" alt=""/><div className="install-mock-foot">Same dashboard · Same payments · Same data</div></div>
    </div></section>
    <section className="wrap install-content"><div className="install-steps"><h2>How installation works</h2>
      <div className="install-steps-grid"><div><b>01</b><h3>Download & install</h3><p>Run the setup file and finish the Windows installation. The app uses our hosted service rather than a second local database.</p></div>
      <div><b>02</b><h3>Activate your company</h3><p>Enter your company and work email below. Verify the six-digit email code to generate a unique administrator password.</p></div>
      <div><b>03</b><h3>Set your own password</h3><p>Sign in with the temporary password. Barid-IN blocks dashboard access until you create your new private password.</p></div></div></div>
      <div className="install-onboard"><div className="install-intro"><span className="eyebrow">PRIVATE ACTIVATION</span><h2>Create a new Barid-IN workspace</h2><p>Each company receives its own administrator account and 30-day trial. No sample tickets, employees or projects are added.</p>
        <p className="install-tip">Your setup file never contains a public default password. Credentials are created securely after email verification.</p></div>
        <div className="install-form-card">
        {!ready ? <p>Checking registration service…</p> : !configured ? <><h3>Activation currently unavailable</h3><p>The site administrator must enable the secure registration service before new accounts can be created. You may download the app, but it will need an activated account before sign-in.</p><Link className="btn btn-ghost" to="/#contact">Contact support</Link></> : phase==='done' ? <>
          <h3>Your workspace is ready</h3><p className="install-status">{message}</p>
          <label className="install-label">Administrator email<input readOnly value={credentials?.email||''}/></label>
          <label className="install-label">One-time temporary password<input readOnly value={credentials?.password||''} onFocus={e=>e.target.select()}/></label>
          <div className="install-buttons"><button type="button" className="btn btn-primary" onClick={saveNote}>Save private login note (.txt)</button><button type="button" className="btn btn-ghost" onClick={()=>navigator.clipboard?.writeText(credentials.password)}>Copy password</button></div>
          <a className="btn btn-primary btn-block" href={LOGIN}>Open Barid-IN and change password</a>
          <p className="install-note">The temporary password is only shown here once. Store it privately; do not share it in email or commit it to GitHub.</p>
          </> : <form onSubmit={post}>
          <h3>{phase==='request'?'Register your company':'Verify your email'}</h3><p>{phase==='request'?'Use your real company details to start the free trial.':'Enter the code sent to '+form.email+'.'}</p>
          <label className="install-label">Full name<input autoComplete="name" maxLength={100} required value={form.name} disabled={phase==='verify'} onChange={field('name')}/></label>
          <label className="install-label">Company / organisation<input autoComplete="organization" maxLength={120} required value={form.organization} disabled={phase==='verify'} onChange={field('organization')}/></label>
          <label className="install-label">Work email<input type="email" autoComplete="email" maxLength={254} required value={form.email} disabled={phase==='verify'} onChange={field('email')}/></label>
          {phase==='verify' ? <label className="install-label">Six-digit verification code<input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={form.code} onChange={field('code')} placeholder="000000" /></label> :
            <label className="install-consent"><input type="checkbox" checked={form.consent} onChange={field('consent')} required/><span>I agree to create a Barid-IN account and receive an email verification code. See the <Link to="/privacy">privacy policy</Link>.</span></label>}
          {message && <p className="install-status" role="status">{message}</p>}
          <button disabled={busy} className="btn btn-primary btn-block" type="submit">{busy?'Processing…':phase==='request'?'Send verification code':'Verify & generate first password'}</button>
          {phase==='verify' && <button type="button" className="btn btn-ghost" onClick={()=>{setPhase('request');setMessage('');setForm(f=>({...f,code:''}));}}>Change details / request a new code</button>}
          </form>}
        </div></div>
      <div className="install-final"><h2>After installation</h2><p>Open the Barid-IN desktop shortcut. Sign in using the verified administrator email and the one-time password. On the first login, choose a new password (minimum 12 characters with letters and numbers). Your existing cloud features, billing plans and data are then available.</p><a href={INSTALLER} download className="btn btn-ghost">Download the setup again</a></div>
    </section>
  </main>;
}
