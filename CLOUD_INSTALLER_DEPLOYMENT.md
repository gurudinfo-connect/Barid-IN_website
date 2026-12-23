# Barid-IN — website download to LIVE tool (one hosted database)

## A. Architecture and what changed

- Marketing/download site: https://barid-in-website.onrender.com
- Hosted app and login: https://barid-in-frontend.onrender.com/login
- API: the tool backend behind the live frontend (`/api/v1`) with its existing PostgreSQL database.
- Website `/install`: a dedicated install + pricing/plans guide. `/downloads/Barid-IN-Setup.exe`: the current native x64 Windows Setup.
- Installed tool: a Windows browser-app window that ALWAYS opens the hosted frontend, therefore it uses exactly the same features, locked menus, accounts, payment states and ticket data as the web browser. Local DB and stale frontend files are not installed.

## B. Windows installer

`installer/main_windows.go` is an auditable Windows GUI installer built entirely with Go's standard library. It adds Desktop and Start menu shortcuts (Chrome/Edge app mode when available), an Installed apps uninstall entry, a branded icon, and a `FIRST-LOGIN.txt` opened in Notepad. It also opens the live login URL. It does not embed any DB URLs, passwords, trial tokens or payment secrets. It does not call the old nonexistent `/api/trial/start` endpoint.

To rebuild (maintainers only; Go 1.22+):

**PowerShell (Windows):**

```powershell
cd installer
$env:GOOS="windows"; $env:GOARCH="amd64"; $env:CGO_ENABLED="0"
go build -trimpath -ldflags="-H=windowsgui -s -w" -o ..\public\downloads\Barid-IN-Setup.exe .
Get-FileHash ..\public\downloads\Barid-IN-Setup.exe -Algorithm SHA256
```

**Linux/macOS (cross compile):**

```bash
cd installer
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags='-H=windowsgui -s -w' -o ../public/downloads/Barid-IN-Setup.exe .
sha256sum ../public/downloads/Barid-IN-Setup.exe
```

Then update `public/downloads/release.json` with correct SHA-256 and length. A Windows runtime acceptance test and Authenticode code signature are still required.

## C. First login (security)

Do not place a common default admin email/password inside public `.exe` downloads. This would let all customers access the same company data. The installer creates Notepad instructions and opens the sign-in screen. Existing users sign in as usual. New customer accounts must be provisioned on the trusted backend with a unique company and strong initial password, delivered privately. The accompanying tool archive includes a private operator command, `cd backend && npm run provision:company` (see its instructions). Public self-registration with email verification is a distinct feature, not part of this release.

## D. Deploy the website to Render

Use the website project at repository root:

```
Build command: npm ci && npm run build
Start command: npm start
Health check: /api/health
```

Set environment variables in Render (not in git):

```
NODE_ENV=production
SITE_URL=https://barid-in-website.onrender.com
APP_URL=https://barid-in-frontend.onrender.com/login
TRUST_PROXY=true
COOKIE_SECRET=[strong random secret]
ADMIN_TOKEN=[private admin bearer token]
DATA_DIR=/data
DEMO_APP_URL=
```

Attach a persistent disk at `/data` for lead and contact records. `DEMO_APP_URL` should remain empty until a safe isolated demo account is ready. The main backend already manages Razorpay; never configure gateway secrets on this marketing site.

## E. Validation

1. `https://barid-in-website.onrender.com/install` loads and offers the official setup.
2. Setup download returns HTTP 200 and the `release.json` SHA-256; avoid CDN caches serving the old 45 MB EXE.
3. Setup on Windows adds desktop/start shortcuts, opens Notepad, and opens `https://barid-in-frontend.onrender.com/login`.
4. Same credentials in installed shortcut and browser show same tickets, users, paid-plan locks and subscription countdown.
5. After paying in test mode, verify Razorpay callback **and webhook** activate the correct company's plan. Test web/mobile payments separately.
6. Upgrade via backend and frontend deployment; no reinstallation required for feature/UI updates.

**Limitations:** Built and statically verified on Linux, not executed on Windows; unsigned binary; no public onboarding automation or auto-update binary. The website does not itself handle subscription payment or tenant creation.
