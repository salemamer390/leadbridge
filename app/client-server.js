// One client's LeadBridge app, as its own process.
// Started by the gateway (lib/client-runner.js) with:
//   LB_DATA_DIR     this client's folder (data\clients\<id>) - its own outreach.json,
//                   Chrome profiles, thumbnails and debug log
//   PORT            a private 127.0.0.1 port
//   LB_CHILD_SECRET shared secret; every request must carry it, so the app can
//                   only be reached through the LeadBridge login page
const paths=require('../lib/paths');
const DATA=process.env.LB_DATA_DIR;
const SECRET=process.env.LB_CHILD_SECRET||'';
if(!DATA){console.error('LeadBridge client app: LB_DATA_DIR is not set.');process.exit(2);}
if(!SECRET){console.error('LeadBridge client app: LB_CHILD_SECRET is not set.');process.exit(2);}
paths.setDataDir(DATA);

const PORT=parseInt(process.env.PORT||'0',10);
const CLIENT=process.env.LB_CLIENT_ID||'';
const createApp=require('./outreach-app');
const E=require('../lib/outreach-engine');
const S=require('../lib/outreach-store');
const log=require('../lib/outreach-log');
const CAP=require('../lib/account-cap'); // the administrator's LinkedIn account limit

function guard(req,res,next){
 if(req.get('X-LB-Gateway')===SECRET)return next();
 res.status(403).json({error:'This page must be opened through the LeadBridge sign-in page.'});
}
const app=createApp({guard,accountCap:CAP.accountCap});
app.get('/__lb/health',(req,res)=>res.json({ok:true,pid:process.pid,client:CLIENT,data:DATA}));
app.get('/api/outreach/account-limit',(req,res)=>{
 const limit=CAP.limitNow(),used=CAP.usedNow();
 res.json({limit,used,left:limit===null?null:Math.max(0,limit-used)});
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
