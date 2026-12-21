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
        <p>Run the ticketing tool on your own computer for 30 days.</p>
        <ol>
          <li>Install and start Docker Desktop.</li>
          <li>Download the installer and unzip it.</li>
          <li>Run install.bat (Windows) or install.sh (Mac/Linux).</li>
        </ol>
        <div className="trial-actions">
          <a className="btn btn-primary" href="/downloads/Barid-IN-Trial.zip" download>Download installer</a>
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
              <li>Install and start {os === 'win' ? 'Docker Desktop' : 'Docker (Desktop on Mac, Engine with Compose on Linux)'}.</li>
              <li>Download the installer and unzip it.</li>
              <li>{os === 'win' ? 'Double-click install.bat.' : 'In a terminal, open the folder and run: sh install.sh'}</li>
              <li>The tool opens at http://localhost:3100. Your login is saved in LOGIN.txt.</li>
            </ol>
            <a className="btn btn-primary" href="/downloads/Barid-IN-Trial.zip" download>Download installer</a>
          </div>
        )}
      </div>
    </section>
  );
}
