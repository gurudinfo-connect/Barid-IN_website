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
        <p>Install Barid-IN on your computer. Download the setup for your system and run it.</p>
        <div className="trial-actions">
          <a className="btn btn-primary" href="/downloads/Barid-IN-Basic-Setup.exe" download>Download for Windows</a>
          <a className="btn btn-ghost" href="/downloads/Barid-IN-Trial.zip" download>Download for Mac or Linux</a>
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
              <li>{os === 'win' ? 'Download Barid-IN-Basic-Setup.exe and double-click it. Docker Desktop must be installed and running.' : 'Download and unzip Barid-IN-Trial.zip, then run in a terminal: sh install.sh'}</li>
              <li>Setup installs Barid-IN and adds the Barid-IN icon to your desktop.</li>
            </ol>
            {os === 'win'
              ? <a className="btn btn-primary" href="/downloads/Barid-IN-Basic-Setup.exe" download>Download Windows installer</a>
              : <a className="btn btn-primary" href="/downloads/Barid-IN-Trial.zip" download>Download Mac or Linux installer</a>}
          </div>
        )}
      </div>
    </section>
  );
}
