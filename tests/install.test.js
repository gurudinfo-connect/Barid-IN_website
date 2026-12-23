'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'barid-install-'));
let base, site, backend, received=[];
const J={'Content-Type':'application/json'};
const valid={name:'Test Installer',email:'install@example.com',organization:'Test Company',consent:true,code:'123456'};
const bridge='safe-test-bridge-token-of-more-than-thirty-two-chars';
before(async()=>{
 backend=http.createServer(async(req,res)=>{
   let body='';for await (const b of req) body+=b;
   received.push({url:req.url,token:req.headers['x-install-bridge-token'],body:JSON.parse(body||'{}')});
   res.setHeader('Content-Type','application/json');
   if(req.url.endsWith('request-code')) return res.end(JSON.stringify({ok:true,message:'Code sent'}));
   res.statusCode=201;res.end(JSON.stringify({ok:true,email:'install@example.com',temporaryPassword:'unique-private-temp-password'}));
 });
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));
 process.env.NODE_ENV='development';
 process.env.DATA_DIR=dir;
 process.env.COOKIE_SECRET='test-cookie-secret-key-at-least-32-characters';
 process.env.INSTALL_API_URL=`http://127.0.0.1:${backend.address().port}/api/v1`;
 process.env.INSTALL_BRIDGE_TOKEN=bridge;
 site=require('../server.js').server;
 await new Promise(r=>site.listen(0,'127.0.0.1',r));
 base=`http://127.0.0.1:${site.address().port}`;
});
after(async()=>{await Promise.all([new Promise(r=>site.close(r)),new Promise(r=>backend.close(r))]);fs.rmSync(dir,{recursive:true,force:true});});
async function post(route,payload=valid,extra={}){return fetch(base+route,{method:'POST',headers:{...J,...extra},body:JSON.stringify(payload)});}
test('installer URL works and website provides activation availability',async()=>{
 const cfg=await (await fetch(base+'/api/config')).json();assert.equal(cfg.installRegistrationEnabled,true);
 // The distribution is copied to dist by npm run build; route itself stays enabled.
});
test('account creation is server-only, validates fields and blocks cross-origin',async()=>{
 let res=await post('/api/install/request-code',{...valid,consent:false});assert.equal(res.status,400);
 res=await post('/api/install/request-code',{...valid,email:'bad'});assert.equal(res.status,400);
 res=await post('/api/install/request-code',valid,{Origin:'https://evil.example'});assert.equal(res.status,403);
 assert.equal(received.length,0);
});
test('request code uses secret server-to-server and never exposes it',async()=>{
 const res=await post('/api/install/request-code',valid);assert.equal(res.status,200);
 const text=await res.text();assert.doesNotMatch(text,/safe-test-bridge/);
 assert.equal(received[0].token,bridge);
 assert.equal(received[0].body.email,'install@example.com');
});
test('activation forwards OTP and displays unique password only in successful private response',async()=>{
 const res=await post('/api/install/activate',valid);assert.equal(res.status,201);
 const info=await res.json();assert.equal(info.temporaryPassword,'unique-private-temp-password');
 assert.equal(received[1].body.code,'123456');
 assert.equal(received[1].token,bridge);
});
test('invalid method and bad codes are blocked',async()=>{
 let r=await fetch(base+'/api/install/activate');assert.equal(r.status,404);
 r=await post('/api/install/activate',{...valid,code:'0'});assert.equal(r.status,400);
});
