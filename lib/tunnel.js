// Public access. Two ways to put this LeadBridge on the internet:
//
//   cloudflare  cloudflared quick tunnel - no account, temporary address
//   ngrok       ngrok with the administrator's own authtoken, fixed domain
//
// Started from the admin panel, or automatically when the gateway starts when
// the "start with LeadBridge" switch there is on (it is on by default). Both
// routes run start() below. A computer with no internet, or without the tunnel
// program, keeps working locally: a start that fails only sets lastError, which
// the admin panel shows. The address is always read back from the running
// tunnel's own log, so it survives a page reload.
const fs=require('fs'),path=require('path'),https=require('https');
const {spawn,execFileSync}=require('child_process');
const paths=require('./paths');

const IS_WIN=process.platform==='win32';
const BIN=path.join(paths.ROOT,'bin');
const LABEL={cloudflare:'Cloudflare',ngrok:'ngrok'};

// Where the two programs come from. Both are single, official downloads.
const DL={
 cloudflare:'https://github.com/cloudflare/cloudflared/releases/latest/download/'+
   (IS_WIN?'cloudflared-windows-amd64.exe':process.platform==='darwin'?'cloudflared-darwin-amd64':'cloudflared-linux-amd64'),
 ngrok:'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-'+
   (IS_WIN?'windows-amd64.zip':process.platform==='darwin'?'darwin-amd64.zip':'linux-amd64.tgz')
};

let child=null;      // the tunnel we started in this process
let lastError='';    // why the last start failed

const cfgFile=()=>paths.dataFile('tunnel-config.json');
const stateFile=()=>paths.dataFile('tunnel.json');
const logFile=()=>paths.dataFile('tunnel.log');

function binName(kind){return kind==='ngrok'?(IS_WIN?'ngrok.exe':'ngrok'):(IS_WIN?'cloudflared.exe':'cloudflared');}
function binPath(kind){return path.join(BIN,binName(kind));}

// ---------- settings (authtoken stays on this computer, never in the app files)
function readConfig(){
 try{const j=JSON.parse(fs.readFileSync(cfgFile(),'utf8'));return (j&&typeof j==='object')?j:{};}catch{return {};}
}
function saveConfig(patch){
 const c=Object.assign(readConfig(),patch||{});
 fs.mkdirSync(path.dirname(cfgFile()),{recursive:true});
 fs.writeFileSync(cfgFile(),JSON.stringify(c,null,2),{mode:0o600});
 return c;
}
// What the panel may see. The authtoken itself is never sent back out.
function publicConfig(){
 const c=readConfig();
 return {
  provider:c.provider==='ngrok'?'ngrok':'cloudflare',
  ngrokTokenSet:!!String(c.ngrokToken||'').trim(),
  ngrokDomain:String(c.ngrokDomain||''),
  hostname:String(c.hostname||''),
  autoStart:c.autoStart!==false            // on unless the admin switched it off
 };
}

// ---------- files
function readState(){
 try{const j=JSON.parse(fs.readFileSync(stateFile(),'utf8'));return (j&&typeof j==='object')?j:{};}catch{return {};}
}
function writeState(o){
 try{fs.mkdirSync(path.dirname(stateFile()),{recursive:true});fs.writeFileSync(stateFile(),JSON.stringify(o,null,2),{mode:0o600});}catch{}
}
function clearState(){try{fs.unlinkSync(stateFile());}catch{}}
function readLog(){try{return fs.readFileSync(logFile(),'utf8');}catch{return '';}}
function alive(pid){
 const n=Number(pid);
 if(!n||n<1)return false;
 try{process.kill(n,0);return true;}catch(e){return e.code==='EPERM';}
}

// ---------- download (no dependencies)
function download(url,dest,hops){
 hops=hops||0;
 return new Promise((resolve,reject)=>{
  if(hops>6)return reject(Error('too many redirects'));
  const req=https.get(url,{headers:{'User-Agent':'LeadBridge','Accept':'*/*'}},res=>{
   if(res.statusCode>=300&&res.statusCode<400&&res.headers.location){
    res.resume();
    return resolve(download(new URL(res.headers.location,url).toString(),dest,hops+1));
   }
   if(res.statusCode!==200){res.resume();return reject(Error('HTTP '+res.statusCode));}
   const tmp=dest+'.part';
   const out=fs.createWriteStream(tmp);
   res.on('error',e=>{try{out.destroy();}catch{}reject(e);});
   out.on('error',reject);
   out.on('close',()=>{try{fs.renameSync(tmp,dest);resolve();}catch(e){reject(e);}});
   res.pipe(out);
  });
  req.on('error',reject);
  req.setTimeout(120000,()=>{req.destroy(Error('the download took too long'));});
 });
}

function extractNgrok(archive){
 const dir=BIN;
 try{
  if(IS_WIN)execFileSync('tar',['-xf',archive,'-C',dir,binName('ngrok')],{stdio:'ignore'});
  else execFileSync('tar',['-xzf',archive,'-C',dir,binName('ngrok')],{stdio:'ignore'});
 }catch(e){
  if(IS_WIN){
   try{execFileSync('powershell',['-NoProfile','-Command','Expand-Archive -LiteralPath \''+archive+'\' -DestinationPath \''+dir+'\' -Force'],{stdio:'ignore'});}
   catch(e2){throw Error('could not unpack the download ('+e2.message.split('\n')[0]+')');}
  }else throw Error('could not unpack the download ('+e.message.split('\n')[0]+')');
 }
}

// Make sure the program is on disk. Downloaded once, then reused.
async function ensureBinary(kind){
 const p=binPath(kind);
 try{
  const st=fs.statSync(p);
  if(st.size>500000){if(!IS_WIN)fs.chmodSync(p,0o755);return p;}
 }catch{}
 fs.mkdirSync(BIN,{recursive:true});
 if(kind==='cloudflare'){
  await download(DL.cloudflare,p);
 }else{
  const tmp=path.join(BIN,'ngrok-download'+(IS_WIN?'.zip':'.tgz'));
  await download(DL.ngrok,tmp);
  extractNgrok(tmp);
  try{fs.unlinkSync(tmp);}catch{}
 }
 let st=null;
 try{st=fs.statSync(p);}catch{}
 if(!st||st.size<500000)throw Error('the downloaded file is not the program');
 if(!IS_WIN)fs.chmodSync(p,0o755);
 return p;
}

// ---------- reading the address back out of the tunnel's own log
function urlInLog(kind,text){
 const t=String(text||'');
 if(kind==='cloudflare'){
  const m=t.match(/https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com/i);
  return m?m[0]:'';
 }
 const m=t.match(/"url":"(https:\/\/[^"]+)"/);
 if(m)return m[1];
 const m2=t.match(/https:\/\/[a-z0-9][a-z0-9.-]*\.ngrok[a-z0-9.-]*/i);
 return m2?m2[0]:'';
}

function friendly(kind,text){
 const t=String(text||'');
 if(/ERR_NGROK_4018/.test(t))return 'ngrok needs an authtoken. Paste your authtoken above, then start again.';
 if(/ERR_NGROK_105/.test(t))return 'ngrok rejected the authtoken. Copy it again from your ngrok dashboard.';
 if(/ERR_NGROK_107/.test(t))return 'ngrok rejected the authtoken for this account. Copy it again from your ngrok dashboard.';
 if(/ERR_NGROK_108/.test(t))return 'This authtoken is already in use by another ngrok session. Stop that one first.';
 if(/ERR_NGROK_3\d\d/.test(t))return 'ngrok refused this domain for your account. Check the fixed domain in your ngrok dashboard.';
 if(/ERR_NGROK_6024|ERR_NGROK_8012|failed to establish|dial tcp/i.test(t))return 'ngrok could not reach the internet from this computer.';
 if(/429|provisioning failed|rate.?limit/i.test(t))return 'Cloudflare would not create a quick link just now (it limits how often these are made). Try again in a minute.';
 if(/ENOTFOUND|EAI_AGAIN|getaddrinfo|no such host/i.test(t))return 'No internet connection from this computer.';
 return '';
}

function lastLogLine(text){
 const lines=String(text||'').split('\n').map(s=>s.trim()).filter(Boolean);
 for(let i=lines.length-1;i>=0;i--){
  const l=lines[i];
  if(/"(msg|err)"/.test(l)||/ERR_|error|failed/i.test(l))return l.slice(0,240);
 }
 return lines.length?lines[lines.length-1].slice(0,240):'';
}

// ---------- start / stop / status
function start(kind,port){
 kind=kind==='ngrok'?'ngrok':'cloudflare';
 stop();
 lastError='';
 const cfg=readConfig();
 return new Promise((resolve,reject)=>{
  (async()=>{
   let bin;
   try{bin=await ensureBinary(kind);}
   catch(e){
    const msg='Could not get '+LABEL[kind]+' onto this computer ('+String(e.message||e)+'). The local app keeps working; you can also put '+binName(kind)+' into the app folder bin\\ by hand.';
    lastError=msg;throw Error(msg);
   }
   let args,env=Object.assign({},process.env);
   if(kind==='cloudflare'){
    args=['tunnel','--url','http://127.0.0.1:'+port,'--no-autoupdate','--loglevel','info','--logfile',logFile()];
   }else{
    const token=String(cfg.ngrokToken||'').trim();
    if(!token){lastError='Add your ngrok authtoken in the box above, then start again.';throw Error(lastError);}
    env.NGROK_AUTHTOKEN=token;
    const dom=String(cfg.ngrokDomain||'').trim().replace(/^https?:\/\//i,'').replace(/\/.*$/,'');
    args=['http',String(port),'--log','stdout','--log-format','json','--log-level','info'];
    if(dom)args.push('--domain',dom);
   }
   try{fs.writeFileSync(logFile(),'');}catch{}
   let c;
   try{
    c=spawn(bin,args,{cwd:paths.ROOT,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
   }catch(e){
    lastError='Could not start '+LABEL[kind]+': '+String(e.message||e);throw Error(lastError);
   }
   child=c;
   let out='';
   const collect=d=>{out+=String(d);if(out.length>200000)out=out.slice(-100000);};
   c.stdout.on('data',collect);
   c.stderr.on('data',collect);
   let exited=false,exitErr='';
   c.on('exit',(code,sig)=>{
    exited=true;
    if(code&&code!==0)exitErr='exited ('+(sig||code)+')';
    if(child===c)child=null;
   });
   c.on('error',e=>{exited=true;exitErr=String(e.message||e);});

   const started=Date.now();
   const tick=()=>{
    if(exited){
     const why=friendly(kind,out)||lastLogLine(out)||exitErr||'the tunnel program stopped';
     lastError=LABEL[kind]+' could not start: '+why;
     clearState();
     return reject(Error(lastError));
    }
    const url=urlInLog(kind,out)||urlInLog(kind,readLog());
    if(url){
     writeState({provider:kind,pid:c.pid,url,startedAt:Date.now(),port});
     return resolve({provider:kind,url});
    }
    if(Date.now()-started>90000){
     const why=friendly(kind,out)||lastLogLine(out)||'no address came back';
     lastError=LABEL[kind]+' did not come up: '+why;
     return reject(Error(lastError));
    }
    setTimeout(tick,500);
   };
   tick();
  })().catch(reject);
 });
}

function stop(){
 const st=readState();
 const mine=child&&child.pid;
 if(child){try{child.kill();}catch{}child=null;}
 // a tunnel started before a restart of the gateway has no child handle: stop it by its pid
 if(st.pid&&Number(st.pid)!==Number(mine)&&alive(st.pid)){try{process.kill(st.pid);}catch{}}
 clearState();
 lastError='';
 return true;
}

function status(){
 const st=readState();
 const cfg=publicConfig();
 const out={
  provider:cfg.provider,                 // the provider chosen in the panel (what Start will run)
  runningProvider:'',                    // the provider of a tunnel that is actually running
  running:false,
  url:'',
  startedAt:st.startedAt||null,
  error:'',
  config:cfg,
  binaries:{cloudflare:fs.existsSync(binPath('cloudflare')),ngrok:fs.existsSync(binPath('ngrok'))},
  folder:'bin'
 };
 if(st.pid&&alive(st.pid)){
  out.running=true;
  out.runningProvider=st.provider||'';
  out.url=urlInLog(st.provider,readLog());
  if(!out.url)out.error='The tunnel is still starting.';
 }else if(st.pid){
  // it was running and is not any more: say why, and keep saying it until the next Start or Stop
  out.error=friendly(st.provider,readLog())||lastLogLine(readLog())||'The tunnel stopped.';
 }else if(lastError){
  out.error=lastError;
 }
 return out;
}

process.on('exit',()=>{try{if(child)child.kill();}catch{}});

module.exports={start,stop,status,publicConfig,saveConfig,readConfig,binPath,logFile};
