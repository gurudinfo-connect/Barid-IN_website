package main

import (
 "os"
 "os/exec"
 "path/filepath"
 "strings"
)

const appURL="https://barid-in-frontend.onrender.com/login"
func main(){
 paths:=[]string{
  filepath.Join(os.Getenv("PROGRAMFILES(X86)"),"Microsoft","Edge","Application","msedge.exe"),
  filepath.Join(os.Getenv("PROGRAMFILES"),"Microsoft","Edge","Application","msedge.exe"),
  filepath.Join(os.Getenv("LOCALAPPDATA"),"Microsoft","Edge","Application","msedge.exe"),
 }
 for _,p :=range paths {if strings.TrimSpace(p)!="" { if st,err:=os.Stat(p);err==nil && !st.IsDir(){ if exec.Command(p,"--app="+appURL).Start()==nil {return} }}}
 _=exec.Command("rundll32.exe","url.dll,FileProtocolHandler",appURL).Start()
}
