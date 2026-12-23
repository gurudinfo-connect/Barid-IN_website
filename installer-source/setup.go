package main

import (
 "embed"
 "fmt"
 "os"
 "os/exec"
 "path/filepath"
 "strings"
 "syscall"
 "unsafe"
)

//go:embed launcher.exe
var embedded embed.FS

const websiteURL = "https://barid-in-website.onrender.com/install"
const programName = "Barid-IN"
const runName="Barid-IN.exe"

// Windows API only for simple native dialogs.
func alert(title,msg string) {
 dll:=syscall.NewLazyDLL("user32.dll"); proc:=dll.NewProc("MessageBoxW")
 t,_:=syscall.UTF16PtrFromString(title);m,_:=syscall.UTF16PtrFromString(msg)
 _,_,_=proc.Call(0,uintptr(unsafe.Pointer(m)),uintptr(unsafe.Pointer(t)),0x40)
}
func run(program string, args ...string) error {
 c:=exec.Command(program,args...);c.SysProcAttr=&syscall.SysProcAttr{HideWindow:true}
 return c.Run()
}
func localDir() string {return filepath.Join(os.Getenv("LOCALAPPDATA"),"Programs",programName)}
func shellShortcut(destination,target,desc string){
 // Build shortcuts without interpolation of untrusted values. All strings are installer constants or OS paths.
 q:=func(s string)string{return strings.ReplaceAll(s,"'","''")}
 script:=fmt.Sprintf("$sh=New-Object -ComObject WScript.Shell; $lnk=$sh.CreateShortcut('%s'); $lnk.TargetPath='%s'; $lnk.WorkingDirectory='%s'; $lnk.Description='%s'; $lnk.IconLocation='%s,0'; $lnk.Save()",q(destination),q(target),q(filepath.Dir(target)),q(desc),q(target))
 // PowerShell uses UTF-16LE encoded command so paths containing spaces stay intact.
 u:=syscall.StringToUTF16(script);bytes:=make([]byte,0,len(u)*2)
 for _,c:=range u[:len(u)-1]{bytes=append(bytes,byte(c),byte(c>>8))}
 enc:=base64Encode(bytes)
 _=run("powershell.exe","-NoProfile","-NonInteractive","-EncodedCommand",enc)
}
const b64chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
func base64Encode(b []byte) string {
 var o strings.Builder
 for i:=0;i<len(b);i+=3 { a:=uint32(b[i])<<16;n:=1
 if i+1<len(b){a|=uint32(b[i+1])<<8;n++};if i+2<len(b){a|=uint32(b[i+2]);n++}
 o.WriteByte(b64chars[(a>>18)&63]);o.WriteByte(b64chars[(a>>12)&63]);
 if n>=2{o.WriteByte(b64chars[(a>>6)&63])}else{o.WriteByte('=')}
 if n>=3{o.WriteByte(b64chars[a&63])}else{o.WriteByte('=')}
 }
 return o.String()
}
func openURL(url string) { _=exec.Command("rundll32.exe","url.dll,FileProtocolHandler",url).Start() }
func uninstall(){
 folder:=localDir();desktop:=filepath.Join(os.Getenv("USERPROFILE"),"Desktop",programName+".lnk")
 startMenu:=filepath.Join(os.Getenv("APPDATA"),"Microsoft","Windows","Start Menu","Programs",programName)
 _=os.Remove(desktop);_ =os.RemoveAll(startMenu)
 _=run("reg.exe","delete",`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Barid-IN`,"/f")
 // Running uninstaller cannot delete itself; schedule cleanup after program exits.
 cmd:=fmt.Sprintf("ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"%s\"",folder)
 _=exec.Command("cmd.exe","/C",cmd).Start()
 alert("Barid-IN", "Barid-IN shortcuts and app files have been scheduled for removal. Cloud workspace data remains unchanged.")
}
func main(){
 if strings.EqualFold(filepath.Base(os.Args[0]), "Uninstall-Barid-IN.exe") {uninstall();return}
 for _,s:=range os.Args[1:] {if strings.EqualFold(s,"/uninstall") {uninstall();return}}
 home:=os.Getenv("LOCALAPPDATA")
 if home=="" {alert(programName,"LOCALAPPDATA is missing; cannot install.");return}
 folder:=localDir();if err:=os.MkdirAll(folder,0755);err!=nil{alert(programName,"Could not create install folder: "+err.Error());return}
 exe,err:=embedded.ReadFile("launcher.exe");if err!=nil{alert(programName,"Installer package is incomplete.");return}
 if err=os.WriteFile(filepath.Join(folder,runName),exe,0755);err!=nil{alert(programName,"Installation failed: "+err.Error());return}
 // Save this installer for Add/Remove Programs -> /uninstall.
 self,err:=os.Executable();if err==nil{_ =copyFile(self,filepath.Join(folder,"Uninstall-Barid-IN.exe"))}
 readme:=`Barid-IN cloud desktop — first login instructions\r\n\r\n1. Your installer never contains a shared default password.\r\n2. Open https://barid-in-website.onrender.com/install\r\n3. Enter your company name and email; verify the emailed code.\r\n4. The site generates a unique temporary administrator password.\r\n5. Save your private FIRST-LOGIN note from the website.\r\n6. Open Barid-IN from the desktop and sign in.\r\n7. Choose your own permanent password before entering the dashboard.\r\n\r\nThe app connects to the live Barid-IN cloud database. Do not share credentials.\r\n`
 readme=strings.ReplaceAll(readme,`\r\n`,"\r\n")
 _=os.WriteFile(filepath.Join(folder,"FIRST-LOGIN-INSTRUCTIONS.txt"),[]byte(readme),0600)
 desktop:=filepath.Join(os.Getenv("USERPROFILE"),"Desktop",programName+".lnk")
 startMenu:=filepath.Join(os.Getenv("APPDATA"),"Microsoft","Windows","Start Menu","Programs",programName)
 _=os.MkdirAll(startMenu,0755)
 shellShortcut(desktop,filepath.Join(folder,runName),"Barid-IN cloud desktop")
 shellShortcut(filepath.Join(startMenu,programName+".lnk"),filepath.Join(folder,runName),"Launch Barid-IN")
 shellShortcut(filepath.Join(startMenu,"Uninstall Barid-IN.lnk"),filepath.Join(folder,"Uninstall-Barid-IN.exe"),"Remove Barid-IN")
 key:=`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Barid-IN`
 _=run("reg.exe","add",key,"/v","DisplayName","/t","REG_SZ","/d",programName,"/f")
 _=run("reg.exe","add",key,"/v","DisplayVersion","/t","REG_SZ","/d","2.1.0","/f")
 _=run("reg.exe","add",key,"/v","Publisher","/t","REG_SZ","/d","Barid-IN","/f")
 _=run("reg.exe","add",key,"/v","UninstallString","/t","REG_SZ","/d",filepath.Join(folder,"Uninstall-Barid-IN.exe")+" /uninstall","/f")
 alert(programName,"Barid-IN was installed successfully. Opening account activation in your browser. Verify your email to receive a unique temporary password and change it at first login.")
 openURL(websiteURL)
 _=exec.Command("notepad.exe",filepath.Join(folder,"FIRST-LOGIN-INSTRUCTIONS.txt")).Start()
}
func copyFile(src,dst string) error {data,e:=os.ReadFile(src);if e!=nil{return e};return os.WriteFile(dst,data,0755)}
