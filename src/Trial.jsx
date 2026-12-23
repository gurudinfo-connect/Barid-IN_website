import { useEffect, useState } from 'react';
import { Link, Modal } from './shared.jsx';

// Website = downloads + product information. The installed Windows shortcut opens
// the hosted tool, which owns the database, user accounts, subscriptions and payments.
const LOGIN = 'https://barid-in-frontend.onrender.com/login';
const SETUP = '/downloads/Barid-IN-Setup.exe';
const cards = [
  { name: 'Basic', label: 'Core helpdesk', items: 'Tickets, requests, people, tasks, projects and reports' },
  { name: 'Mid', label: 'For growing teams', items: 'Basic features plus calls and ticket favorites' },
  { name: 'Advanced', label: 'Full workspace', items: 'Mid features plus bulk mailing and email management' },
];
const Download = ({ className = 'btn btn-primary' }) => <a href={SETUP} download="Barid-IN-Setup.exe" className={className}>Download Windows setup (.exe)</a>;

export const openTrial = () => window.dispatchEvent(new Event('open-trial'));
export function TrialDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    addEventListener('open-trial', show);
    return () => removeEventListener('open-trial', show);
  }, []);
  return <Modal open={open} onClose={() => setOpen(false)} label="Download Barid-IN for Windows" className="dlg">
    <div className="trial">
      <h2>Install Barid-IN Cloud Desktop</h2>
      <p>One Windows setup. Same live tool, tickets, features, plan restrictions and billing as the online Barid-IN application.</p>
      <p className="muted">Requires Windows 10/11 and internet access. No local database or shared admin credentials are installed.</p>
      <div className="trial-actions"><Download /><Link to="/install" className="btn btn-ghost" onClick={() => setOpen(false)}>Installation guide</Link><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Close</button></div>
    </div>
  </Modal>;
}

export function TrialSection() {
  return <section className="trial-section" id="trial">
    <div className="trial-box trial-box-wide">
      <div className="trial-tag">WINDOWS DESKTOP • CLOUD CONNECTED</div>
      <h2>Download Barid-IN from our website</h2>
      <p>Use the same online Barid-IN workspace in a desktop window. You get the current website's features, including subscription plans and payment controls, without maintaining a second database.</p>
      <div className="trial-actions"><Download /><Link to="/install" className="btn btn-ghost">Setup &amp; first-login guide</Link><a href={LOGIN} className="btn btn-ghost" target="_blank" rel="noopener noreferrer">Open web tool</a></div>
      <p className="trial-foot">30-day trial is tracked by your organisation's online account, not by reinstalling software. A Barid-IN account is required.</p>
    </div>
  </section>;
}

export function InstallPage() {
  return <main id="main" className="install-page">
    <section className="install-hero"><div className="wrap">
      <div className="trial-tag">BARID-IN • OFFICIAL WINDOWS SETUP</div>
      <h1>Download once. Always use the latest Barid-IN tool.</h1>
      <p>Barid-IN Cloud Desktop is a Windows shortcut application connected to the live hosted ticketing service. It does not install a separate PostgreSQL database, outdated frontend or server.</p>
      <div className="trial-actions"><Download className="btn btn-primary btn-lg"/><a className="btn btn-ghost btn-lg" href={LOGIN} target="_blank" rel="noopener noreferrer">Sign in online</a></div>
      <small>Windows 10/11 • 64-bit • Internet required • Setup v26.12.23.1</small>
    </div></section>
    <section className="section"><div className="wrap">
      <div className="head"><h2>Installation and first login</h2><p>A single account and online database for the browser and installed desktop tool.</p></div>
      <div className="install-steps">
        <article><b>01</b><h3>Download and run Setup</h3><p>Save <strong>Barid-IN-Setup.exe</strong>, run it and confirm the Windows installation. The setup installs Desktop and Start menu shortcuts.</p></article>
        <article><b>02</b><h3>Open first-login notes</h3><p>Setup creates <strong>FIRST-LOGIN.txt</strong> and opens it in Notepad. It explains how to obtain your own company login and access the live tool.</p></article>
        <article><b>03</b><h3>Sign in to your workspace</h3><p>Use credentials provided specifically for your organisation. If you don't have an account, <Link to="/#contact">request activation</Link> from Barid-IN.</p></article>
        <article><b>04</b><h3>Trial, plans and billing</h3><p>Your online company subscription controls the free trial, locked features and payments. Reinstalling never resets the trial.</p></article>
      </div>
    </div></section>
    <section className="section tint" id="pricing"><div className="wrap">
      <div className="head"><h2>Choose a plan after your trial</h2><p>Basic, Mid and Advanced features are unlocked by your actual subscription on the hosted application. Final prices appear at checkout.</p></div>
      <div className="install-plans">{cards.map(p=><article key={p.name}><h3>{p.name}</h3><strong>{p.label}</strong><p>{p.items}</p><span>Monthly or yearly</span></article>)}</div>
      <p className="install-payments">Payments in the online tool use Razorpay where configured, with UPI, supported credit/debit cards and net banking. Apple Pay depends on gateway and device eligibility. No payment details are stored in this installer.</p>
      <div className="trial-actions"><a href={LOGIN} className="btn btn-primary" target="_blank" rel="noopener noreferrer">Sign in and view plans</a><Link to="/#contact" className="btn btn-ghost">Request a company account</Link></div>
    </div></section>
    <section className="section"><div className="wrap install-note"><h2>Already using Barid-IN online?</h2><p>Install the desktop setup and log in with your existing account. Your existing tickets and employees stay in the same hosted database. If the web tool's menu changes, the installed tool shows the same changes on its next load.</p><a href={LOGIN} target="_blank" rel="noopener noreferrer" className="btn btn-primary">Open existing workspace</a></div></section>
  </main>;
}
