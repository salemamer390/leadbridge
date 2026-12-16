// LeadBridge gateway. Binds to 127.0.0.1 only.
//
//  http://localhost:3300/login    the sign-in page (each client signs in here)
//  http://localhost:3300/admin    the admin panel, its own page
//  everything else                forwarded to the signed-in client's own app
//
// Every client gets a separate app process with a separate data folder, so one
// client's LinkedIn accounts, Chrome profiles, leads and campaigns are never
// shared with another client's.
const express=require('express'),path=require('path'),http=require('http'),fs=require('fs');
const paths=require('../lib/paths'),A=require('../lib/auth'),RUN=require('../lib/client-runner'),TUN=require('../lib/tunnel');
const log=require('../lib/outreach-log');   // data/outreach-debug.log, plus the terminal for errors
const PORT=parseInt(process.env.PORT||'3300',10);
const GATE=path.join(__dirname,'gate');
const COOKIE='lb_sid';
const SESSION_MAX=12*3600;

const app=express();
app.disable('x-powered-by');

// ---------- cookies (no extra dependency)
app.use((req,res,next)=>{
 const jar={};
 const raw=req.headers.cookie||'';
 for(const part of raw.split(';')){
  const i=part.indexOf('=');
  if(i<0)continue;
  const k=part.slice(0,i).trim();
  if(!k)continue;
  try{jar[k]=decodeURIComponent(part.slice(i+1).trim());}catch{jar[k]=part.slice(i+1).trim();}
 }
 req.cookies=jar;
 next();
});
const currentSession=req=>A.getSession(req.cookies[COOKIE]);
function setSid(res,sid,maxAge){res.append('Set-Cookie',COOKIE+'='+sid+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge);}
const noStore=res=>res.set('Cache-Control','no-store');
function sendPage(res,file){noStore(res);res.sendFile(path.join(GATE,file));}
function actionGuard(req,res,next){
 if(req.get('X-LB-Action')!=='1')return res.status(403).json({error:'Invalid request.'});
 next();
}
function adminOnly(req,res,next){
 const s=currentSession(req);
 if(!s||s.role!=='admin')return res.status(401).json({error:'Sign in as the administrator.'});
 req.session=s;next();
}
// A client's browser that lost its session: pages go back to the sign-in page,
// API calls get a plain answer the app can show instead of a page of HTML.
function deny(req,res,msg,to){
 if(String(req.path||'').indexOf('/api/')===0)return res.status(401).json({error:msg});
 res.redirect(to||'/login');
}
function errorPage(res,code,title,msg){
 res.status(code).type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title>'+
  '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f5f8;'+
  'font-family:Inter,system-ui,"Segoe UI",Arial,sans-serif;color:#1f2430}'+
  '.b{background:#fff;border:1px solid #e6eaf0;border-radius:10px;padding:28px 30px;max-width:460px;text-align:center;box-shadow:0 6px 24px rgba(16,36,50,.07)}'+
  'h1{font-size:17px;margin:0 0 8px}p{font-size:13px;color:#6f7785;margin:0 0 18px;line-height:1.6}'+
  'a{display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;border-radius:6px;padding:9px 16px;font-size:12.5px;font-weight:500}</style>'+
  '</head><body><div class="b"><h1>'+title+'</h1><p>'+msg+'</p><a href="/">Try again</a></div></body></html>');
}

// ---------- the outreach pages and their assets (the admin page uses the same icon set)
app.use('/img',express.static(path.join(paths.ROOT,'public','img')));
app.use('/vendor/bootstrap-icons',express.static(path.join(paths.ROOT,'public','vendor','bootstrap-icons')));
app.use('/gate',express.static(GATE,{index:false}));

// ---------- pages
app.get('/',(req,res)=>{
 const s=currentSession(req);
 if(!s)return res.redirect('/login');
 if(s.role==='admin')return res.redirect('/admin');
 const c=A.getClient(s.clientId);
 if(!c||!c.enabled){A.dropSession(req.cookies[COOKIE]);setSid(res,'',0);return res.redirect('/login?off=1');}
 res.redirect('/outreach.html');
});
app.get('/login',(req,res)=>sendPage(res,'login.html'));
app.get('/admin',(req,res)=>sendPage(res,'admin.html'));
app.get('/logout',(req,res)=>{A.dropSession(req.cookies[COOKIE]);setSid(res,'',0);res.redirect('/login');});
app.get('/healthz',(req,res)=>res.json({ok:true}));

// ---------- self sign-up (public): the account waits, switched off, for the admin
const signupHits=new Map();
function signupAllowed(ip){
 const now=Date.now();
 const a=(signupHits.get(ip)||[]).filter(t=>now-t<3600e3);
 signupHits.set(ip,a);
 return a.length<5;
}
function noteSignup(ip){
 const a=signupHits.get(ip)||[];
 a.push(Date.now());
 signupHits.set(ip,a);
}

app.post('/api/signup',express.json({limit:'16kb'}),actionGuard,(req,res)=>{
 const ip=String(req.ip||'');
 if(!A.adminExists())return res.status(409).json({error:'This LeadBridge is not set up yet.'});
 if(!signupAllowed(ip))return res.status(429).json({error:'Too many sign-ups from this computer. Try again later.'});
 try{
  const b=req.body||{};
  if(b.password2!==undefined&&String(b.password)!==String(b.password2))throw Error('The two passwords do not match.');
  const c=A.createSignup({name:b.name,phone:b.phone,email:b.email,password:b.password});
  noteSignup(ip);
  res.json({ok:true,user:c.user,name:c.name});
 }catch(e){res.status(400).json({error:e.message});}
});

// ---------- sign in / out
app.get('/api/session',(req,res)=>{
 const adminExists=A.adminExists();
 const s=currentSession(req);
 if(!s)return res.json({role:null,adminExists});
 if(s.role==='admin')return res.json({role:'admin',user:s.user,adminExists});
 const c=A.getClient(s.clientId);
 if(!c||!c.enabled)return res.json({role:null,adminExists,off:true});
 res.json({role:'client',user:c.user,name:c.name,adminExists});
});

app.post('/api/login',express.json({limit:'8kb'}),actionGuard,(req,res)=>{
 const user=String((req.body||{}).user||''),pw=String((req.body||{}).password||'');
 const key=user.trim().toLowerCase()+'|'+(req.ip||'');
 const left=A.throttleLeft(key);
 if(left)return res.status(429).json({error:'Too many attempts. Try again in '+Math.ceil(left/60)+' minute(s).'});
 const who=A.authenticate(user,pw,'client');
 if(!who){
  A.noteFail(key);
  if(A.needsPassword(user))return res.status(403).json({error:'This account has no password yet. Ask the administrator to set one.'});
  return res.status(401).json({error:'Wrong username or password.'});
 }
 A.clearFails(key);
 const c=A.getClient(who.clientId);
 if(!c)return res.status(403).json({error:'This account no longer exists.'});
 if(c.pending)return res.status(403).json({error:'Your account is waiting for the administrator to activate it.'});
 if(!c.enabled)return res.status(403).json({error:'This account is switched off. Contact the administrator.'});
 A.touchLogin(c.id);
 setSid(res,A.newSession({role:'client',clientId:c.id,user:c.user}),SESSION_MAX);
 res.json({role:'client',redirect:'/outreach.html',name:c.name});
});

// The administrator signs in only here. A client's username and password get the
// same answer as a wrong one.
app.post('/api/admin/login',express.json({limit:'8kb'}),actionGuard,(req,res)=>{
 const user=String((req.body||{}).user||''),pw=String((req.body||{}).password||'');
 const key='admin|'+user.trim().toLowerCase()+'|'+(req.ip||'');
 const left=A.throttleLeft(key);
 if(left)return res.status(429).json({error:'Too many attempts. Try again in '+Math.ceil(left/60)+' minute(s).'});
 const who=A.authenticate(user,pw,'admin');
 if(!who){A.noteFail(key);return res.status(401).json({error:'Wrong username or password.'});}
 A.clearFails(key);
 setSid(res,A.newSession({role:'admin',user:who.user}),SESSION_MAX);
 res.json({role:'admin',redirect:'/admin'});
});

app.post('/api/logout',express.json({limit:'8kb'}),actionGuard,(req,res)=>{
 A.dropSession(req.cookies[COOKIE]);
 setSid(res,'',0);
 res.json({ok:true,redirect:'/login'});
});

app.post('/api/setup',express.json({limit:'8kb'}),actionGuard,(req,res)=>{
 if(A.adminExists())return res.status(409).json({error:'The administrator account already exists.'});
 try{
  const a=A.setAdmin({user:(req.body||{}).user,password:(req.body||{}).password});
  setSid(res,A.newSession({role:'admin',user:a.user}),SESSION_MAX);
  res.json({ok:true,redirect:'/admin'});
 }catch(e){res.status(400).json({error:e.message});}
});

// ---------- admin API (its own page only; never reachable from a client session)
app.get('/api/admin/state',(req,res)=>{
 const s=currentSession(req);
 if(!s||s.role!=='admin')return res.status(401).json({adminExists:A.adminExists(),error:'Sign in as the administrator.'});
 const clients=A.listClients().map(c=>({...c,...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}));
 res.json({admin:{user:s.user},clients,adminExists:true,version:require('../package.json').version,tunnel:TUN.status()});
});

app.post('/api/admin/clients/create',express.json({limit:'16kb'}),actionGuard,adminOnly,(req,res)=>{
 try{
  const b=req.body||{};
  const c=A.createClient({name:b.name,user:b.user,password:b.password,accountLimit:b.accountLimit});
  RUN.setLimit(c,A.limitOf(c));
  res.json({ok:true,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/clients/toggle',express.json({limit:'16kb'}),actionGuard,adminOnly,async(req,res)=>{
 try{
  const id=String((req.body||{}).id||'');
  const on=!!(req.body||{}).enabled;
  const c=A.setEnabled(id,on);
  RUN.setLimit(c,A.limitOf(c));
  if(on){try{await RUN.ensure(c);}catch(e){/* the panel shows it is not running; nothing else to do here */}}
  else{await RUN.stop(id);}
  res.json({ok:true,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/clients/update',express.json({limit:'16kb'}),actionGuard,adminOnly,(req,res)=>{
 try{
  const b=req.body||{};
  const c=A.updateClient({id:String(b.id||''),name:b.name,password:b.password||undefined,accountLimit:b.accountLimit});
  RUN.setLimit(c,A.limitOf(c));
  res.json({ok:true,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

// Approve a self sign-up: from here the client can sign in and add accounts.
app.post('/api/admin/clients/activate',express.json({limit:'16kb'}),actionGuard,adminOnly,async(req,res)=>{
 try{
  const c=A.activateClient(String((req.body||{}).id||''));
  RUN.setLimit(c,A.limitOf(c));
  try{await RUN.ensure(c);}catch(e){/* shown as not running in the panel */}
  res.json({ok:true,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

// How many LinkedIn accounts this client may have. Takes effect on their next add.
app.post('/api/admin/clients/limit',express.json({limit:'16kb'}),actionGuard,adminOnly,(req,res)=>{
 try{
  const b=req.body||{};
  const c=A.setAccountLimit(String(b.id||''),b.accountLimit);
  const written=RUN.setLimit(c,A.limitOf(c));
  res.json({ok:true,written,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/clients/delete',express.json({limit:'16kb'}),actionGuard,adminOnly,async(req,res)=>{
 try{
  const id=String((req.body||{}).id||'');
  const c=A.deleteClient(id);
  await RUN.stop(id).catch(()=>{});
  RUN.clearFailures(id);
  res.json({ok:true,deleted:{id:c.id,name:c.name,user:c.user}});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/clients/restart',express.json({limit:'16kb'}),actionGuard,adminOnly,async(req,res)=>{
 try{
  const id=String((req.body||{}).id||'');
  const c=A.getClient(id);
  if(!c)throw Error('Client not found.');
  if(!c.enabled)throw Error('Switch this client on first.');
  await RUN.restart(c);
  res.json({ok:true,client:{...A.view(c),...RUN.status(c),accountsUsed:RUN.accountsUsed(c)}});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/password',express.json({limit:'16kb'}),actionGuard,adminOnly,(req,res)=>{
 try{
  A.changeAdminPassword({current:String((req.body||{}).current||''),password:String((req.body||{}).password||'')});
  res.json({ok:true});
 }catch(e){res.status(400).json({error:e.message});}
});

// ---------- public link (tunnel). The Start button and the automatic start at
// boot run the same start() call. Nothing here can stop the local app: a tunnel
// that fails only sets the error the panel shows.
app.post('/api/admin/tunnel/config',express.json({limit:'8kb'}),actionGuard,adminOnly,(req,res)=>{
 try{
  const b=req.body||{},patch={};
  if(b.provider!==undefined)patch.provider=b.provider==='ngrok'?'ngrok':'cloudflare';
  if(b.autoStart!==undefined)patch.autoStart=!!b.autoStart;
  if(b.clearToken)patch.ngrokToken='';
  if(b.ngrokToken!==undefined){const t=String(b.ngrokToken).trim();if(t)patch.ngrokToken=t;}
  if(b.ngrokDomain!==undefined){
   const d=String(b.ngrokDomain).trim().replace(/^https?:\/\//i,'').replace(/\/.*$/,'');
   if(d&&!/^[a-z0-9.-]+$/i.test(d))throw Error('That does not look like a domain.');
   patch.ngrokDomain=d;
  }
  if(b.hostname!==undefined)patch.hostname=String(b.hostname).trim();
  TUN.saveConfig(patch);
  res.json({ok:true,tunnel:TUN.status()});
 }catch(e){res.status(400).json({error:e.message});}
});

app.post('/api/admin/tunnel/start',express.json({limit:'8kb'}),actionGuard,adminOnly,async(req,res)=>{
 try{
  const kind=(req.body||{}).provider==='ngrok'?'ngrok':'cloudflare';
  TUN.saveConfig({provider:kind});
  await TUN.start(kind,PORT);
  res.json({ok:true,tunnel:TUN.status()});
 }catch(e){res.status(502).json({error:e.message,tunnel:TUN.status()});}
});

app.post('/api/admin/tunnel/stop',express.json({limit:'8kb'}),actionGuard,adminOnly,(req,res)=>{
 try{TUN.stop();res.json({ok:true,tunnel:TUN.status()});}
 catch(e){res.status(400).json({error:e.message});}
});

// ---------- everything else goes to the signed-in client's own app
const HOP=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
app.use(async(req,res)=>{
 const s=currentSession(req);
 if(!s)return deny(req,res,'Your session ended. Sign in again.','/login');
 if(s.role==='admin')return deny(req,res,'Open the admin panel.','/admin');
 const c=A.getClient(s.clientId);
 if(!c||!c.enabled){
  A.dropSession(req.cookies[COOKIE]);
  setSid(res,'',0);
  return deny(req,res,'This account is switched off. Contact the administrator.','/login?off=1');
 }
 let target;
 try{target=await RUN.ensure(c);}
 catch(e){return errorPage(res,503,'LeadBridge is not running','The app for this account did not start. Try again in a moment, or ask the administrator to restart it.');}
 const headers={};
 for(const [k,v] of Object.entries(req.headers))if(!HOP.has(k.toLowerCase()))headers[k]=v;
 headers.host='127.0.0.1:'+target.port;
 headers['x-lb-gateway']=target.secret;
 const up=http.request({host:'127.0.0.1',port:target.port,method:req.method,path:req.originalUrl,headers},r=>{
  const h={};
  for(const [k,v] of Object.entries(r.headers))if(!HOP.has(k.toLowerCase()))h[k]=v;
  res.writeHead(r.statusCode||502,h);
  r.pipe(res);
 });
 up.on('error',()=>{
  if(!res.headersSent)errorPage(res,502,'LeadBridge is not running','The app for this account did not answer. Try again in a moment.');
  else try{res.end();}catch{}
 });
 up.setTimeout(0);
 req.pipe(up);
});

// ---------- start
const server=app.listen(PORT,'127.0.0.1',()=>{
 console.log('LeadBridge:       http://localhost:'+PORT);
 console.log('Admin panel:      http://localhost:'+PORT+'/admin');
 boot();
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port '+PORT+' is busy. Start with PORT=<another number>.':e.message);process.exit(1);});

function boot(){
 let info={};
 try{info=A.ensureStore();}catch(e){console.error('LeadBridge: could not prepare the data folder: '+e.message);}
 try{
  const f=A.ensureFolders();
  if(f.moved&&f.moved.length)console.log('LeadBridge: client folders named after the client: '+f.moved.join(', ')+'.');
 }catch(e){console.error('LeadBridge: could not name the client folders: '+e.message);}
 if(info.migrated){
  console.log('LeadBridge: moved the existing data into a client workspace (id '+info.clientId+', username '+info.user+', LinkedIn accounts allowed '+info.accountLimit+').');
  if(info.moved&&info.moved.length)console.log('LeadBridge: moved '+info.moved.join(', ')+'.');
  if(info.failed&&info.failed.length)console.log('LeadBridge: not moved: '+info.failed.join('; '));
 }
 if(!A.adminExists())console.log('LeadBridge: no administrator account yet - open http://localhost:'+PORT+'/admin to create one.');
 // Apps of clients that already have data start with the gateway, so their
 // campaigns keep running whether or not the client is looking at the screen.
 (async()=>{
  for(const c of A.listClients()){
   RUN.setLimit(c,c.accountLimit);
   if(!c.enabled||!RUN.hasData(c))continue;
   try{await RUN.start(c);console.log('LeadBridge: started the app for '+c.name+' ('+c.user+'), folder data/clients/'+c.folder+'.');}
   catch(e){console.error('LeadBridge: the app for '+c.name+' ('+c.user+') did not start: '+e.message);}
  }
 })();
 autoStartTunnel();
}

// The public link, brought up by the same call the Start public link button
// makes. Never awaited and never thrown onwards: a tunnel that cannot start is
// written to the log and shown in the panel, and the local app keeps working.
function autoStartTunnel(){
 let cfg;
 try{cfg=TUN.publicConfig();}
 catch(e){log.error('Public link: could not read the setting - '+String(e&&e.message||e));return;}
 if(!cfg.autoStart){log.info('Public link: automatic start is off in the admin panel; the tunnel was not started.');return;}
 const provider=cfg.provider==='ngrok'?'ngrok':'cloudflare';
 log.info('Public link: starting the '+provider+' tunnel automatically (the admin panel can switch this off).');
 TUN.start(provider,PORT).then(t=>{
  log.info('Public link: the '+provider+' tunnel is up at '+t.url);
 }).catch(e=>{
  log.error('Public link: the '+provider+' tunnel did not start - '+String(e&&e.message||e)+' The admin panel shows this, and Start public link can be pressed again once the cause is fixed.');
 });
}

let closing=false;
function shutdown(){
 if(closing)return;
 closing=true;
 RUN.stopAll().then(()=>process.exit(0)).catch(()=>process.exit(0));
}
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
