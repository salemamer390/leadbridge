// One client's LeadBridge app, as its own process.
// Started by the gateway (lib/client-runner.js) with:
//   LB_DATA_DIR     this client's folder (data\clients\<id>) - its own outreach.json,
//                   Chrome profiles, thumbnails and debug log
//   PORT            a private 127.0.0.1 port
//   LB_CHILD_SECRET shared secret; every request must carry it, so the app can
//                   only be reached through the LeadBridge login page
const path=require('path'),paths=require('../lib/paths');
const DATA=process.env.LB_DATA_DIR;
const SECRET=process.env.LB_CHILD_SECRET||'';
if(!DATA){console.error('LeadBridge client app: LB_DATA_DIR is not set.');process.exit(2);}
if(!SECRET){console.error('LeadBridge client app: LB_CHILD_SECRET is not set.');process.exit(2);}
paths.setDataDir(DATA);

const PORT=parseInt(process.env.PORT||'0',10);
const CLIENT=process.env.LB_CLIENT_ID||'';
const fs=require('fs');
const createApp=require('./outreach-app');
const E=require('../lib/outreach-engine');
const S=require('../lib/outreach-store');
const log=require('../lib/outreach-log');

// The administrator's cap on how many LinkedIn accounts this client may add.
// The gateway writes data/account-limit.json; it is read on every add so a change
// in the admin panel applies straight away.
function limitNow(){
 try{const j=JSON.parse(fs.readFileSync(path.join(DATA,'account-limit.json'),'utf8'));const n=Number(j.accounts);return Number.isFinite(n)&&n>=0?Math.floor(n):null;}catch{return null;}
}
function accountCap(req,res,next){
 const limit=limitNow();
 if(limit===null)return next();
 let used=0;
 try{used=(S.load().accounts||[]).length;}catch{}
 if(used>=limit){
  return res.status(403).json({error:'This account may have '+limit+' LinkedIn account'+(limit===1?'':'s')+' and '+used+(used===1?' is':' are')+' already added. Ask the administrator to raise the limit.'});
 }
 next();
}

function guard(req,res,next){
 if(req.get('X-LB-Gateway')===SECRET)return next();
 res.status(403).json({error:'This page must be opened through the LeadBridge sign-in page.'});
}
const app=createApp({guard,accountCap});
app.get('/__lb/health',(req,res)=>res.json({ok:true,pid:process.pid,client:CLIENT,data:DATA}));
app.get('/api/outreach/account-limit',(req,res)=>{
 let used=0;try{used=(S.load().accounts||[]).length;}catch{}
 res.json({limit:limitNow(),used,left:limitNow()===null?null:Math.max(0,limitNow()-used)});
});

let closing=false;
async function shutdown(){
 if(closing)return;
 closing=true;
 try{await E.stop();}catch(e){log.error('shutdown: engine stop failed',e);}
 try{S.flush();}catch(e){}
 setTimeout(()=>process.exit(0),150).unref();
}
// The gateway asks for this instead of sending a signal, so the browsers are
// closed and the data is written before the process ends.
app.post('/__lb/shutdown',(req,res)=>{res.json({ok:true});setTimeout(shutdown,30);});
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);

const s=app.listen(PORT,'127.0.0.1',()=>{
 log('CLIENT APP listening client='+CLIENT+' port='+PORT+' data='+DATA);
 console.log('LeadBridge client app: client='+CLIENT+' port='+PORT+' data='+DATA);
});
s.on('error',e=>{console.error('LeadBridge client app failed: '+e.message);process.exit(1);});
