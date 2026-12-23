//go:build windows

// Barid-IN Cloud Desktop installer.
// Installs a Windows desktop shortcut to the SAME live hosted product as the web UI.
// Deliberately does not create local copies of the database, payment secrets or admin passwords.
package main

import (
    "embed"
    "encoding/base64"
    "errors"
    "fmt"
    "os"
    "os/exec"
    "path/filepath"
    "strings"
    "syscall"
    "unicode/utf16"
    "unsafe"
)

const (
    appURL = "https://barid-in-frontend.onrender.com/login"
    siteURL = "https://barid-in-website.onrender.com"
    productName = "Barid-IN Cloud Desktop"
    version = "26.12.23.1"
    regKey = `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Barid-IN`
)

//go:embed assets/barid.ico
var files embed.FS

var (
    user32 = syscall.NewLazyDLL("user32.dll")
    messageBoxW = user32.NewProc("MessageBoxW")
)

const (mbOK = 0x00000000; mbYesNo = 0x00000004; iconInformation = 0x00000040; iconQuestion = 0x00000020; iconError = 0x00000010; idYes = 6)
func dialog(title, body string, flags uintptr) int {
    titleU, _ := syscall.UTF16PtrFromString(title)
    bodyU, _ := syscall.UTF16PtrFromString(body)
    n, _, _ := messageBoxW.Call(0, uintptr(unsafe.Pointer(bodyU)), uintptr(unsafe.Pointer(titleU)), flags)
    return int(n)
}
func quotedPS(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
func ps(script string) error {
    // -EncodedCommand safely passes Unicode script text without shell quoting.
    data := utf16.Encode([]rune(script))
    bytes := make([]byte, len(data)*2)
    for i, r := range data { bytes[2*i] = byte(r); bytes[2*i+1] = byte(r>>8) }
    cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", base64.StdEncoding.EncodeToString(bytes))
    if out, err := cmd.CombinedOutput(); err != nil { return fmt.Errorf("Windows shortcut operation failed: %w: %s", err, strings.TrimSpace(string(out))) }
    return nil
}
func installationDir() (string,error) {
    d := os.Getenv("LOCALAPPDATA")
    if d == "" { return "", errors.New("LOCALAPPDATA not found") }
    return filepath.Join(d, "Programs", "Barid-IN"),nil
}
func firstLoginNote() string {
    return "BARID-IN - FIRST LOGIN / INSTALLATION NOTES\r\n" +
        "Version: " + version + "\r\n\r\n" +
        "OFFICIAL WEBSITE: " + siteURL + "\r\n" +
        "LIVE TOOL LOGIN: " + appURL + "\r\n\r\n" +
        "YOUR ACCOUNT\r\n" +
        "Email / username: [your Barid-IN account email]\r\n" +
        "Password: [the private password set for your organisation]\r\n\r\n" +
        "IMPORTANT: This installer does not create a shared default administrator\r\n" +
        "account or distribute passwords to strangers. Request a personal\r\n" +
        "company account using the Contact form on the official website.\r\n" +
        "Your administrator supplies your first-login details separately.\r\n\r\n" +
        "This is a cloud-connected desktop shortcut, not a local database.\r\n" +
        "Your tickets, trial expiry, plans and payments are supplied by the\r\n" +
        "SAME online Barid-IN service as the web version. Internet required.\r\n" +
        "Payment options, Basic/Mid/Advanced locks and trial dates are not\r\n" +
        "embedded in the installer - they are shown by your online account.\r\n\r\n" +
        "If you have not received access, contact the Barid-IN team via:\r\n" + siteURL + "/#contact\r\n"
}
func shortcutScript(install string) string {
    // Use Edge or Chrome app mode (normal login, cookies, checkout, WebRTC). Else default browser.
    return fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
$dir = %s
$targetUrl = %s
$icon = Join-Path $dir 'Barid-IN.ico'
$browser = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe')
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
$target = if ($browser) { $browser } else { (Join-Path $env:WINDIR 'explorer.exe') }
$args = if ($browser) { '--app=' + $targetUrl } else { $targetUrl }
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$desktop = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell
foreach ($place in @($desktop, $startMenu)) {
    if (-not $place) { continue }
    $link = $shell.CreateShortcut((Join-Path $place 'Barid-IN.lnk'))
    $link.TargetPath = $target
    $link.Arguments = $args
    $link.Description = 'Barid-IN - live cloud helpdesk and ticketing'
    $link.WorkingDirectory = $dir
    $link.IconLocation = $icon + ',0'
    $link.Save()
}
`,quotedPS(install),quotedPS(appURL))
}
func regSet(k,v string) error {
    c := exec.Command("reg.exe", "ADD", regKey, "/v", k, "/t", "REG_SZ", "/d", v, "/f")
    if out,err:=c.CombinedOutput(); err!=nil {return fmt.Errorf("registry %s: %w (%s)",k,err,string(out))}
    return nil
}
func install() error {
    dir,err:=installationDir(); if err!=nil{return err}
    if err=os.MkdirAll(dir,0700);err!=nil{return err}
    icon,err:=files.ReadFile("assets/barid.ico"); if err!=nil{return err}
    if err=os.WriteFile(filepath.Join(dir,"Barid-IN.ico"),icon,0600);err!=nil{return err}
    if err=os.WriteFile(filepath.Join(dir,"FIRST-LOGIN.txt"),[]byte(firstLoginNote()),0600);err!=nil{return err}
    exe,err:=os.Executable();if err!=nil{return err}
    uninstallPath:=filepath.Join(dir,"Uninstall-Barid-IN.exe")
    // The uninstall executable is a copy of this installer, invoked with /uninstall.
    bytes,err:=os.ReadFile(exe);if err!=nil{return err}
    if err=os.WriteFile(uninstallPath,bytes,0700);err!=nil{return err}
    if err=ps(shortcutScript(dir));err!=nil{return err}
    for k,v:=range map[string]string{
        "DisplayName":productName,
        "DisplayVersion":version,
        "Publisher":"Barid-IN",
        "InstallLocation":dir,
        "DisplayIcon":filepath.Join(dir,"Barid-IN.ico"),
        "UninstallString":"\""+uninstallPath+"\" /uninstall",
    } { if err=regSet(k,v);err!=nil{return err} }
    // Open the real tool and first-login notes just after installation.
    _ = exec.Command("notepad.exe",filepath.Join(dir,"FIRST-LOGIN.txt")).Start()
    _ = exec.Command("rundll32.exe","url.dll,FileProtocolHandler",appURL).Start()
    return nil
}
func uninstall() error {
    dir,err:=installationDir();if err!=nil{return err}
    script:=fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) {
    if ($folder) { Remove-Item -LiteralPath (Join-Path $folder 'Barid-IN.lnk') -Force -ErrorAction SilentlyContinue }
}
`,)
    if err=ps(script);err!=nil{return err}
    _=exec.Command("reg.exe","DELETE",regKey,"/f").Run()
    // Wait for Uninstall-Barid-IN.exe to exit before deleting its own install folder.
    pending:=filepath.Join(os.TempDir(),fmt.Sprintf("barid-uninstall-%d.ps1",os.Getpid()))
    cleanup:=fmt.Sprintf("Wait-Process -Id %d -ErrorAction SilentlyContinue\nStart-Sleep -Milliseconds 700\nRemove-Item -LiteralPath %s -Recurse -Force -ErrorAction SilentlyContinue\nRemove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue\n",os.Getpid(),quotedPS(dir))
    if err=os.WriteFile(pending,[]byte(cleanup),0600);err!=nil{return err}
    return exec.Command("powershell.exe","-NoProfile","-ExecutionPolicy","Bypass","-WindowStyle","Hidden","-File",pending).Start()
}
func main() {
    if len(os.Args)>1 && strings.EqualFold(os.Args[1],"/uninstall") {
        if dialog("Uninstall Barid-IN","Remove Barid-IN desktop shortcuts and first-login notes?\n\nThis does not delete cloud tickets or your online account.",mbYesNo|iconQuestion)!=idYes{return}
        if err:=uninstall();err!=nil {dialog("Uninstall error",err.Error(),mbOK|iconError);return}
        dialog("Barid-IN","Desktop shortcut removed. Online workspace data was not touched.",mbOK|iconInformation)
        return
    }
    if dialog("Barid-IN Setup","Install Barid-IN Cloud Desktop v"+version+"?\n\nThe app opens the current live Barid-IN service and uses its existing database, 30-day trial, feature plans and payments.\n\nRequires Windows 10/11 and internet.\nNo local PostgreSQL or shared default password will be installed.",mbYesNo|iconQuestion)!=idYes{return}
    if err:=install();err!=nil {dialog("Installation failed",err.Error()+"\n\nContact the Barid-IN team via the official website.",mbOK|iconError);return}
    dialog("Barid-IN installed","Barid-IN is now on your Desktop and Start menu.\n\nYour first-login notes are open in Notepad. The live tool has opened in your browser.\n\nUse your organisation's account to sign in.",mbOK|iconInformation)
}
