import { useEffect, useState } from 'react';
import { Link, Modal, navigate } from './shared.jsx';
const KEY='baridTrialAsked';
export const openTrial=()=>navigate('/install');
export function TrialDialog(){ return null; }
export function TrialSection(){
  return <section className="trial-section" id="trial"><div className="trial-box"><h2>Install Barid-IN on your PC</h2><p>Download the secure cloud-connected Windows desktop app. Each company receives a private administrator account and a 30-day trial after email verification. On your first login, set your own password.</p><Link className="btn btn-primary" to="/install">Get Windows installer & set up account</Link></div></section>;
}
