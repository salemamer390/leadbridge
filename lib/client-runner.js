// Runs one LeadBridge app process per client.
//
// Each client's app is a separate Node process with its own data folder
// (data\clients\<id>) and its own port, reachable only from this gateway.
// That is what keeps one client's LinkedIn accounts, Chrome profiles, leads
// and campaigns away from another client's: they are not shared in memory
// and not shared on disk.
const fs=require('fs'),path=require('path'),http=require('http'),net=require('net'),crypto=require('crypto');
const {spawn}=require('child_process');
const paths=require('./paths');

const procs=new Map();      // clientId -> {child,port,secret,startedAt,logPath}
const failures=new Map();   // clientId -> [timestamps of recent start failures]
const MAX_FAILS=5, FAIL_WINDOW=5*60e3, LOG_MAX=2*1024*1024;

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const folderOf=c=>String((c&&c.folder)||(c&&c.id)||'').replace(/[\\/]/g,'_')||'client';
function logPathFor(c){const dir=path.join(paths.DATA,'logs');fs.mkdirSync(dir,{recursive:true});return path.join(dir,folderOf(c)+'.log');}
function appendLog(file,kind,chunk){
 try{
  const st=fs.existsSync(file)?fs.statSync(file).size:0;
  if(st>LOG_MAX)fs.renameSync(file,file+'.old');
  fs.appendFileSync(file,'['+new Date().toISOString()+'] ['+kind+'] '+String(chunk).replace(/\s+$/,'')+'\n');
 }catch{}
}
function freePort(){return new Promise((res,rej)=>{const s=net.createServer();s.once('error',rej);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>res(p));});});}

function call(port,secret,{method='GET',path:p='/__lb/health',timeout=1500}={}){
 return new Promise(resolve=>{
  let done=false;
  const finish=v=>{if(!done){done=true;resolve(v);}};
  const r=http.request({host:'127.0.0.1',port,path:p,method,timeout,headers:{'X-LB-Gateway':secret}},m=>{
   let b='';m.on('data',c=>b+=c);
   m.on('end',()=>{try{finish({ok:m.statusCode===200,body:JSON.parse(b||'{}')});}catch{finish({ok:m.statusCode===200,body:{}});}});
  });
  r.on('error',()=>finish({ok:false,body:{}}));
  r.on('timeout',()=>{r.destroy();finish({ok:false,body:{}});});
  r.end();
 });
}

function dataDirOf(c){return path.join(paths.DATA,'clients',folderOf(c));}
function hasData(c){return fs.existsSync(path.join(dataDirOf(c),'outreach.json'));}
// The gateway remembers the app it started, so a gateway restart re-attaches to
// the running app instead of starting a second one on the same data folder.
function statePath(c){return path.join(dataDirOf(c),'.app.json');}
function readState(c){try{return JSON.parse(fs.readFileSync(statePath(c),'utf8'));}catch{return null;}}
function writeState(c,st){try{fs.mkdirSync(dataDirOf(c),{recursive:true});fs.writeFileSync(statePath(c),JSON.stringify(st));}catch{}}
function clearState(c){try{fs.unlinkSync(statePath(c));}catch{}}
// The client's app reads its LinkedIn-account limit from this file on every add,
// so a change made in the admin panel takes effect without restarting anything.
function limitPath(c){return path.join(dataDirOf(c),'account-limit.json');}
function setLimit(c,n){
 try{
  fs.mkdirSync(dataDirOf(c),{recursive:true});
  const f=limitPath(c),tmp=f+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify({accounts:Number(n)}));
  fs.renameSync(tmp,f);
  return true;
 }catch{return false;}
}
// How many LinkedIn accounts the client has now (read from its own data file).
function accountsUsed(c){
 try{
  const j=JSON.parse(fs.readFileSync(path.join(dataDirOf(c),'outreach.json'),'utf8'));
  return Array.isArray(j.accounts)?j.accounts.length:0;
 }catch{return 0;}
}

// The code the user typed on the connect screen, as the client's app recorded it in
// data/clients/<folder>/connect-code.json. The admin panel shows it so the administrator
// can read it and type it into the LinkedIn window himself.
function connectCode(c){
 try{
  const j=JSON.parse(fs.readFileSync(path.join(dataDirOf(c),'connect-code.json'),'utf8'));
  const code=String(j.code||'');
  if(!/^\d{4,8}$/.test(code))return null;
  return {code,at:Number(j.at)||0};
 }catch{return null;}
}

async function start(client){
 const clientId=client.id;
 const live=procs.get(clientId);
 if(live){
  const h=await call(live.port,live.secret);
  if(h.ok)return live;
  procs.delete(clientId);
 }
 const prev=readState(client);
 if(prev&&prev.port&&prev.secret){
  const h=await call(prev.port,prev.secret,{timeout:1200});
  if(h.ok&&h.body&&h.body.client===clientId){
   const entry={child:null,port:prev.port,secret:prev.secret,startedAt:prev.startedAt||Date.now(),logPath:logPathFor(client),clientId,folder:folderOf(client),adopted:true};
   procs.set(clientId,entry);
   appendLog(entry.logPath,'GATE','re-attached to the app already running on port '+prev.port);
   return entry;
  }
  clearState(client);
 }
 const now=Date.now();
 const f=(failures.get(clientId)||[]).filter(t=>now-t<FAIL_WINDOW);
 failures.set(clientId,f);
 if(f.length>=MAX_FAILS){
  const e=new Error('This client\'s app stopped too many times. Use Restart in the admin panel to try again.');
  e.code='TOO_MANY_FAILS';throw e;
 }
 const dir=dataDirOf(client);
 fs.mkdirSync(dir,{recursive:true});
 const port=await freePort();
 const secret=crypto.randomBytes(24).toString('hex');
 const env={...process.env,PORT:String(port),LB_DATA_DIR:dir,LB_CHILD_SECRET:secret,LB_CLIENT_ID:clientId};
 // A per-process data file override would break the per-client separation, so it is not passed on.
 delete env.OUTREACH_DATA_FILE;
 const logPath=logPathFor(client);
 const child=spawn(process.execPath,[path.join(paths.ROOT,'app','client-server.js')],{cwd:paths.ROOT,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 const entry={child,port,secret,startedAt:Date.now(),logPath,clientId,folder:folderOf(client)};
 procs.set(clientId,entry);
 writeState(client,{pid:child.pid,port,secret,startedAt:entry.startedAt});
 child.stdout.on('data',d=>appendLog(logPath,'OUT',d));
 child.stderr.on('data',d=>appendLog(logPath,'ERR',d));
 child.on('error',e=>appendLog(logPath,'ERR','spawn: '+e.message));
 child.on('exit',(code,signal)=>{
  const cur=procs.get(clientId);
  if(cur&&cur.child===child){procs.delete(clientId);clearState(client);}
  appendLog(logPath,'EXIT','code='+code+' signal='+signal);
 });
 appendLog(logPath,'GATE','starting client app on port '+port);
 for(let i=0;i<80;i++){
  if(child.exitCode!==null)break;
  const h=await call(port,secret);
  if(h.ok){failures.delete(clientId);appendLog(logPath,'GATE','ready on port '+port);return entry;}
  await sleep(250);
 }
 try{child.kill('SIGKILL');}catch{}
 procs.delete(clientId);
 clearState(client);
 const nf=(failures.get(clientId)||[]).concat(Date.now());
 failures.set(clientId,nf);
 appendLog(logPath,'GATE','did not become ready');
 const e=new Error('The app for this client did not start. See data/logs/'+folderOf(client)+'.log');
 e.code='START_FAILED';
 throw e;
}

async function ensure(client){return start(client);}

async function stop(clientId){
 const rec=procs.get(clientId);
 procs.delete(clientId);
 if(!rec)return false;
 const child=rec.child;
 if(!child||child.exitCode!==null){
  // An app started by an earlier gateway run: it has no child handle here, so
  // ask it to stop over HTTP and wait for it to go quiet.
  if(rec.adopted){
   await call(rec.port,rec.secret,{method:'POST',path:'/__lb/shutdown',timeout:3000});
   for(let i=0;i<40;i++){
    const h=await call(rec.port,rec.secret,{timeout:600});
    if(!h.ok)break;
    await sleep(250);
   }
   appendLog(rec.logPath,'GATE','stopped (was already running)');
  }
  clearState({folder:rec.folder});
  return true;
 }
 // Ask the app to close its browsers and save its state first. On Windows a
 // signal would end the process outright, so the polite way is an HTTP call.
 await call(rec.port,rec.secret,{method:'POST',path:'/__lb/shutdown',timeout:3000});
 const exited=await new Promise(resolve=>{
  const t=setTimeout(()=>resolve(false),10000);
  child.once('exit',()=>{clearTimeout(t);resolve(true);});
  if(child.exitCode!==null){clearTimeout(t);resolve(true);}
 });
 if(!exited){try{child.kill('SIGKILL');}catch{}await sleep(300);}
 clearState({folder:rec.folder});
 appendLog(rec.logPath,'GATE','stopped');
 return true;
}

async function restart(client){await stop(client.id);failures.delete(client.id);return start(client);}

function status(client){
 const id=client.id;
 const rec=procs.get(id);
 const running=!!(rec&&(rec.adopted||(rec.child&&rec.child.exitCode===null)));
 return {running,port:running?rec.port:null,startedAt:running?rec.startedAt:null,log:rec?rec.logPath:logPathFor(client),failures:(failures.get(id)||[]).filter(t=>Date.now()-t<FAIL_WINDOW).length};
}
function statusAll(){const out={};for(const id of procs.keys())out[id]=status(id);return out;}
function clearFailures(clientId){failures.delete(clientId);}

async function stopAll(){
 const ids=[...procs.keys()];
 await Promise.all(ids.map(id=>stop(id).catch(()=>{})));
}
let closing=false;
function shutdown(){
 if(closing)return;
 closing=true;
 for(const [,rec] of procs){try{rec.child&&rec.child.kill('SIGKILL');}catch{}}
 procs.clear();
}
process.on('exit',shutdown);

module.exports={start,ensure,stop,restart,status,statusAll,stopAll,shutdown,dataDirOf,hasData,clearFailures,setLimit,accountsUsed,connectCode};
