# Barid-IN — Website setup download, verified account creation, mandatory first-password change

## What this update actually does

- `/install` has the current **Windows cloud-desktop installer** (`public/downloads/Barid-IN-Setup.exe`).
- Setup installs a user-level desktop shortcut, a Start menu shortcut, uninstall support, and instructions. It opens the **website activation page** automatically. It does not ship PostgreSQL or a demo database.
- The website securely forwards requests to the backend. It **does not** embed a database URL, install token, or administrator password in the browser or installer.
- Customer enters their name, company and email, receives a six-digit email code, and verifies it. Only then does the backend create their company, admin and 30-day trial, with zero tickets and projects.
- Backend generates a **unique random one-time password**. Website displays it **once** and lets the customer save a private `FIRST-LOGIN-PRIVATE.txt` to open with Notepad.
- On first login, the backend refuses to issue a session token until the user selects a new 12+ character password containing letters and a number. The former temporary password immediately stops working.
- Backend uses the same hosted PostgreSQL instance for all companies, with company-based isolation. It does not delete old data or call `seed`.

## Deployment order — backend FIRST, then tool frontend, then website

### 1. Back up and deploy the updated backend

Use `Barid-IN_Tool_Installer_Account_Updated.zip` in the companion download. Copy changed files into **the correct existing GitHub repository**, without overwriting newer production changes blindly.

Render backend configuration (native Node service with root directory `backend`):

- Build: `npm ci --include=dev && npm run build`
- Pre-deploy: `node dist/db/migrate.js` (if your Render plan supports pre-deploy)
- Start: `npm start`
- If pre-deploy is unavailable, use `node dist/db/migrate.js && npm start` as Start.
- Keep `RUN_SEED=false` and `SEED_DEMO=false` and **remove** any other seed script from build/pre-deploy/start.
- Set the backend `DATABASE_URL` to the existing PostgreSQL **internal** connection URL; keep it private.
- Set `JWT_SECRET` to your existing correct value; don't replace unnecessarily (it will sign out current users).
- Set `INSTALL_BRIDGE_TOKEN` to a random secret at least 32 characters long; use the **same** value on the marketing website.
- Set `INSTALL_OTP_SECRET` to a different random secret at least 32 characters long, **backend only**.
- Set `RESEND_API_KEY` and `EMAIL_FROM` (`EMAIL_FROM` must be a verified Resend sender). The backend `sendEmail()` now uses the Resend HTTPS API when a Resend key is present; otherwise it falls back to SMTP.
- Example secret generation in PowerShell: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` (run twice for distinct secrets).

**Why Resend?** Render Free blocks outbound SMTP ports 25, 465 and 587. HTTPS email APIs work without needing a paid SMTP-capable instance. Do not use an SMTP-only setup on Render Free for verification codes.

The new migration `031_install_activation.sql` adds a one-time password flag to users and a verification-code table. It **does not add sample records**. Ensure migration 030 has already populated the standard admin/HR/employee roles.

### 2. Deploy the updated tool frontend

Build: `npm ci && npm run build`; deploy to existing `https://barid-in-frontend.onrender.com` domain. Its `VITE_API_URL` must target the newly deployed backend `/api/v1` endpoint (not an old demo backend). This update adds an automatic first-login change-password form.

### 3. Deploy the updated marketing website

On Render web service, from the website repository root:

- Build: `npm ci && npm run build`
- Start: `npm start`
- `NODE_ENV=production`
- `TRUST_PROXY=true`
- `SITE_URL=https://barid-in-website.onrender.com`
- `COOKIE_SECRET` = random secret of 32+ characters (keep existing valid value where possible)
- `APP_URL=https://barid-in-frontend.onrender.com/login`
- `INSTALL_API_URL=https://YOUR-ACTUAL-BACKEND.onrender.com/api/v1` (replace with **your actual backend host**; not the website and not the frontend)
- `INSTALL_BRIDGE_TOKEN` = same secret set on the backend
- `CONTACT_EMAIL` = your support mailbox (optional)

**Do not put `INSTALL_OTP_SECRET`, `RESEND_API_KEY`, `DATABASE_URL` or `JWT_SECRET` on the marketing website.** Never commit `.env` or plaintext credentials to GitHub. **Do not configure install secrets in `VITE_` environment variables.**

When the backend or secure bridge settings are missing, `/install` still provides the app download but accurately shows **activation unavailable** instead of pretending to create a customer account.

### 4. Acceptance tests on your LIVE sites

1. Open `https://barid-in-website.onrender.com/install` and confirm 200 status / page shows download plus registration.
2. Download the `.exe`; compare its SHA-256 to the manifest delivered with the ZIP. Windows may show a SmartScreen warning because this custom executable is currently **unsigned**. For public distribution, obtain a Windows code-signing certificate.
3. Run setup on Windows 10/11 x64 (actual Windows install **has not been tested in this environment**). Verify desktop shortcut, Start menu and Add/Remove Programs entry, and that `/install` opens.
4. Register a **new** email and company. Confirm the 6-digit OTP actually arrives in the mail inbox. Wrong codes must fail.
5. Verify the OTP. Confirm only one administrator company/trial was created and the **random** temporary password appears once. Save the private text file.
6. Open the desktop app. Sign in with the temporary password. Verify you **cannot reach the dashboard yet**, and must change your password.
7. Sign in using the new password. Verify 0 demo tickets, 0 demo projects, 1 administrator. Test Payments and feature limits using the same cloud backend.
8. Sign out, then verify the old temporary password no longer logs in. Check the same new account works in web and desktop.
9. Verify no password, database URL or backend-only secret is present in website static assets, source maps, install notes or application logs.

### Notes

- The frontend/website source packages were syntax-tested, but npm dependency downloads were unavailable in this editing environment, so full npm build, database transaction testing, and Windows installer runtime testing were **not completed**. Do not publish without running these acceptance tests.
- The initial `FIRST-LOGIN-PRIVATE.txt` is generated in the user's own browser **after** email verification. Neither the installer nor the website's backend stores it as a public file. The installer opens a *separate* instructions note in Notepad.
- Website account activation is self-service, so use a verified sending domain, production rate limits and an email abuse-monitoring policy. Rate limiting here is per-process plus per-email; add an edge/WAF/IP limiter for larger deployments.
- Existing demo data is not removed from the old database; new companies start with new IDs and no demo tickets.
- The existing Netlify function implementation was not upgraded for installer account provisioning; use **Render's Node web service** for this package's activation API.
