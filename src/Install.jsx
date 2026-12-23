const INSTALLER = '/downloads/Barid-IN-Setup.exe';
const LOGIN = 'https://barid-in-frontend.onrender.com/login';
const STEPS = [
  ['01', 'Download and run', 'Run the setup file on Windows 10 or 11.'],
  ['02', 'Enter your details', 'Type your company, name and email. Setup creates your account and saves a random first password to Notepad.'],
  ['03', 'Set your own password', 'Sign in with that password. Barid-IN asks for a new one before opening your dashboard.'],
];

export function Install() {
  return <main id="main" className="install-page">
    <section className="install-hero"><div className="wrap install-head">
      <div><span className="eyebrow">BARID-IN CLOUD DESKTOP</span><h1>Install once.<br/>Your workspace stays in sync.</h1>
      <p>Get your own private workspace with a 30-day free trial.</p>
      <div className="cta-row"><a className="btn btn-primary btn-lg" href={INSTALLER} download>Download Windows setup (.exe)</a><a className="btn btn-ghost btn-lg" href={LOGIN}>Already have an account? Sign in</a></div>
      <p className="install-detail">Windows 10 / 11 · Internet connection required</p></div>
      <div className="install-mock" aria-hidden="true"><img src="/img/dashboard.webp" alt=""/></div>
    </div></section>
    <section className="wrap install-content"><div className="install-steps"><h2>How installation works</h2>
      <div className="install-steps-grid">{STEPS.map(([n, t, d]) => <div key={n}><b>{n}</b><h3>{t}</h3><p>{d}</p></div>)}</div></div>
    </section>
  </main>;
}
