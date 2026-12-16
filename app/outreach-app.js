// The LeadBridge outreach app itself (pages + API), unchanged.
// It is mounted by a client's own app process (app/client-server.js); the data
// folder it reads comes from lib/paths.js, which that process sets to the
// client's folder before this file loads.
const express=require('express'),path=require('path'),paths=require('../lib/paths'),origins=require('../lib/allowed-origins');
module.exports=function createOutreachApp(opts){
 opts=opts||{};
 const app=express();
 // Runs before anything else: only the gateway may reach this process.
 if(typeof opts.guard==='function')app.use(opts.guard);
 app.use(express.json({limit:'6mb'}));
 function feedGuard(req,res,next){
  if(req.method==='POST'){
   if(req.get('X-Feed-Action')!=='1')return res.status(403).json({error:'Invalid request.'});
   const o=req.get('Origin');
   // localhost and 127.0.0.1 always pass; any other address must be listed in
   // OUTREACH_ALLOWED_ORIGINS (default https://app.odirhr.com, the public link).
   if(o&&!origins.isAllowedOrigin(o))return res.status(403).json({error:'Invalid origin.'});
  }
  next();
 }
 // A client may only add as many LinkedIn accounts as the administrator allows.
 if(typeof opts.accountCap==='function')app.use('/api/outreach/accounts/connect',opts.accountCap);
 app.use(express.static(path.join(paths.ROOT,'public')));
 app.get('/',(req,res)=>res.redirect('/outreach.html'));
 require('../lib/outreach-api')(app,feedGuard);
 return app;
};
