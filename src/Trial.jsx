import { useEffect, useState } from 'react';
import { Modal } from './shared.jsx';

const KEY = 'baridTrialAsked';
export const openTrial = () => window.dispatchEvent(new Event('open-trial'));

/* Asks once per browser session; can be reopened from the hero button. */
export function TrialDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    addEventListener('open-trial', show);
    let asked = false;
    try { asked = !!sessionStorage.getItem(KEY); sessionStorage.setItem(KEY, '1'); } catch { /* storage blocked */ }
    if (!asked && location.pathname === '/' && !location.search.includes('demo=')) show();
    return () => removeEventListener('open-trial', show);
  }, []);
  return (
    <Modal open={open} onClose={() => setOpen(false)} label="Install the Barid-IN free trial" className="dlg">
      <div className="trial">
        <h2>Install the Barid-IN free trial?</h2>
        <p>Install Barid-IN on your Windows computer. Download the setup file and run it. First-login details open in Notepad when setup finishes.</p>
        <div className="trial-actions">
          <a className="btn btn-primary" href="/downloads/Barid-IN-Setup.exe" download>Download installer</a>
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Not now</button>
        </div>
      </div>
    </Modal>
  );
}

export function TrialSection() {
  const [on, setOn] = useState(false);
  const [os, setOs] = useState('win');
  return (
    <section className="trial-section" id="trial">
      <div className="trial-box">
        <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => setOn(!on)}>
          <span className="knob" aria-hidden="true" />
          Install Barid-IN as a 30-day free trial
        </button>
        {on && (
          <div>
            <div className="seg" role="group" aria-label="Your computer">
              <button type="button" aria-pressed={os === 'win'} onClick={() => setOs('win')}>Windows</button>
              <button type="button" aria-pressed={os === 'unix'} onClick={() => setOs('unix')}>Mac or Linux</button>
            </div>
            <ol>
              <li>{os === 'win' ? 'Download and run Barid-IN-Setup.exe.' : 'Download, unzip and run in a terminal: sh install.sh'}</li>
              <li>{os === 'win' ? 'Setup adds the Barid-IN desktop icon and shows how to sign in. Internet is needed.' : 'This adds a Barid-IN shortcut to your desktop. Internet is needed.'}</li>
            </ol>
            <a className="btn btn-primary" href={os === 'win' ? '/downloads/Barid-IN-Setup.exe' : '/downloads/Barid-IN-Trial.zip'} download>Download installer</a>
          </div>
        )}
      </div>
    </section>
  );
}
