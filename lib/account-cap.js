// The administrator's cap on how many LinkedIn accounts a client may add.
// The gateway writes data/account-limit.json; it is read on every add so a change
// in the admin panel applies straight away.
const fs=require('fs'),paths=require('./paths'),S=require('./outreach-store');
function limitNow(){
 try{const j=JSON.parse(fs.readFileSync(paths.dataFile('account-limit.json'),'utf8'));const n=Number(j.accounts);return Number.isFinite(n)&&n>=0?Math.floor(n):null;}catch{return null;}
}
// The accounts that hold a slot. An account in state 'connecting' is the one being
// added right now: it is already in the list from the moment the password is
// submitted, so counting it made the limit read as full while that same sign-in was
// still waiting for its verification code (1.0.46).
function usedNow(){
 try{return (S.load().accounts||[]).filter(a=>a.state!=='connecting').length;}catch{return 0;}
}
function accountCap(req,res,next){
 const limit=limitNow();
 if(limit===null)return next();
 const used=usedNow();
 if(used>=limit){
  return res.status(403).json({error:'This account may have '+limit+' LinkedIn account'+(limit===1?'':'s')+' and '+used+(used===1?' is':' are')+' already added. Ask the administrator to raise the limit.'});
 }
 next();
}
module.exports={limitNow,usedNow,accountCap};
