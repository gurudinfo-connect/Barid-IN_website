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
        <p>Run the ticketing tool on your own computer for 14 days.</p>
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
