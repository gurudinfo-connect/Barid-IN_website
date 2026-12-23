# Rebuild unsigned Windows setup

Requires Go 1.22+ on Windows or Linux.

On Linux / Git Bash:

```bash
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -H windowsgui" -o launcher.exe launcher.go
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -H windowsgui" -o Barid-IN-Setup.exe setup.go
```

Copy `Barid-IN-Setup.exe` into website `public/downloads/` and redeploy. The Go source embeds `launcher.exe`.
The installer uses the hosted frontend and launches the website activation page, not a local DB.
