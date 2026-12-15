// LeadBridge auth store (gateway only): one administrator, the client accounts,
// and the sign-in sessions held in memory.
//
//   data/auth.json
//   { version, admin:{user,hash,createdAt}, clients:[{id,name,user,hash,enabled,createdAt,lastLoginAt}], legacyMovedAt }
//
// Passwords are stored as scrypt hashes. The per-client app processes never read
// this file and never see another client's data.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),paths=require('./paths');
const FILE=()=>path.join(paths.DATA,'auth.json');
let db=null;

const DEFAULT_ACCOUNT_LIMIT=1;
function empty(){return {version:1,admin:null,clients:[],legacyMovedAt:null};}
// How many LinkedIn accounts a client may have. 0 means none at all.
function limitOf(c){const n=Number(c&&c.accountLimit);return Number.isFinite(n)&&n>=0?Math.floor(n):DEFAULT_ACCOUNT_LIMIT;}
function validLimit(n){const v=Number(n);return Number.isInteger(v)&&v>=0&&v<=100;}
function load(){
 if(db)return db;
 try{db=JSON.parse(fs.readFileSync(FILE(),'utf8'));}
 catch(e){if(e.code!=='ENOENT'){try{fs.copyFileSync(FILE(),FILE()+'.corrupt-'+Date.now());}catch{}}db=empty();}
 for(const k of Object.keys(empty()))if(db[k]===undefined)db[k]=empty()[k];
 if(!Array.isArray(db.clients))db.clients=[];
 return db;
}
function save(){if(!db)return;const f=FILE(),tmp=f+'.tmp';fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(tmp,JSON.stringify(db,null,1));fs.renameSync(tmp,f);}

// ---------- passwords
function hashPassword(pw){
 const salt=crypto.randomBytes(16);
 const h=crypto.scryptSync(String(pw),salt,64);
 return 'scrypt$'+salt.toString('hex')+'$'+h.toString('hex');
}
function verifyPassword(pw,stored){
 if(!stored)return false;
 const parts=String(stored).split('$');
 if(parts.length!==3||parts[0]!=='scrypt')return false;
 let want;
 try{want=Buffer.from(parts[2],'hex');}catch{return false;}
 if(!want.length)return false;
 let got;
 try{got=crypto.scryptSync(String(pw),Buffer.from(parts[1],'hex'),want.length);}catch{return false;}
 return got.length===want.length&&crypto.timingSafeEqual(got,want);
}

// ---------- sessions (memory only: a restart means signing in again)
const sessions=new Map();
const TTL=12*3600e3;
function sweep(){const now=Date.now();for(const [sid,s] of sessions)if(s.expires<now)sessions.delete(sid);}
function newSession(data){
 sweep();
 const sid=crypto.randomBytes(24).toString('hex');
 sessions.set(sid,{...data,createdAt:Date.now(),expires:Date.now()+TTL});
 return sid;
}
function getSession(sid){if(!sid)return null;const s=sessions.get(sid);if(!s)return null;if(s.expires<Date.now()){sessions.delete(sid);return null;}s.expires=Date.now()+TTL;return s;}
function dropSession(sid){if(sid)sessions.delete(sid);}
function dropClientSessions(clientId){for(const [sid,s] of sessions)if(s.clientId===clientId)sessions.delete(sid);}

// ---------- sign-in throttling (per username + caller)
const fails=new Map();
function throttleLeft(key){const f=fails.get(key);if(!f||!f.until)return 0;const left=f.until-Date.now();return left>0?Math.ceil(left/1000):0;}
function noteFail(key){const f=fails.get(key)||{n:0,until:0};f.n+=1;if(f.n>=6){f.until=Date.now()+5*60e3;f.n=0;}fails.set(key,f);}
function clearFails(key){fails.delete(key);}

// ---------- validation
const normUser=u=>String(u||'').trim().toLowerCase();
const validUser=u=>/^[a-z0-9][a-z0-9._-]{2,31}$/.test(u);
const validEmail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&e.length<=120;
// A contact number as people actually type it: +, digits, spaces, dashes, brackets.
const validPhone=p=>/^[+0-9][0-9\s()\-]{5,19}$/.test(p)&&(p.replace(/\D/g,'').length>=7);
function taken(u){const d=load();if(d.admin&&d.admin.user===u)return true;return d.clients.some(c=>c.user===u);}

// ---------- admin
function adminExists(){return !!load().admin;}
function setAdmin({user,password}){
 const d=load();
 if(d.admin)throw Error('The administrator account already exists.');
 const u=normUser(user);
 if(!validUser(u))throw Error('The username must be 3-32 characters: letters, numbers, dot, dash or underscore.');
 if(String(password||'').length<8)throw Error('The password must be at least 8 characters.');
 d.admin={user:u,hash:hashPassword(password),createdAt:Date.now()};
 save();
 return d.admin;
}
function changeAdminPassword({current,password}){
 const d=load();
 if(!d.admin)throw Error('There is no administrator account yet.');
 if(!verifyPassword(current,d.admin.hash))throw Error('The current password is not correct.');
 if(String(password||'').length<8)throw Error('The new password must be at least 8 characters.');
 d.admin.hash=hashPassword(password);save();
}

// ---------- clients
function view(c){return {id:c.id,name:c.name,user:c.user,enabled:!!c.enabled,pending:!!c.pending,phone:c.phone||'',email:c.email||'',signup:!!c.signup,createdAt:c.createdAt||null,lastLoginAt:c.lastLoginAt||null,hasPassword:!!c.hash,accountLimit:limitOf(c)};}
function listClients(){return load().clients.map(view);}
function getClient(id){return load().clients.find(c=>c.id===id)||null;}
function createClient({name,user,password,accountLimit}){
 const d=load();
 const nm=String(name||'').trim().slice(0,60);
 const u=normUser(user);
 if(!nm)throw Error('Enter a client name.');
 if(!validUser(u))throw Error('The username must be 3-32 characters: letters, numbers, dot, dash or underscore.');
 if(taken(u))throw Error('That username is already used.');
 if(String(password||'').length<8)throw Error('The password must be at least 8 characters.');
 const lim=accountLimit===undefined||accountLimit===null||accountLimit===''?DEFAULT_ACCOUNT_LIMIT:Number(accountLimit);
 if(!validLimit(lim))throw Error('The LinkedIn account limit must be a whole number from 0 to 100.');
 const c={id:'cl-'+crypto.randomBytes(5).toString('hex'),name:nm,user:u,hash:hashPassword(password),enabled:true,createdAt:Date.now(),lastLoginAt:null,accountLimit:lim};
 d.clients.push(c);save();
 return c;
}
function updateClient({id,name,password,accountLimit}){
 const d=load();const c=d.clients.find(x=>x.id===id);
 if(!c)throw Error('Client not found.');
 if(name!==undefined){const nm=String(name||'').trim().slice(0,60);if(!nm)throw Error('Enter a client name.');c.name=nm;}
 if(accountLimit!==undefined&&accountLimit!==null&&accountLimit!==''){
  const lim=Number(accountLimit);
  if(!validLimit(lim))throw Error('The LinkedIn account limit must be a whole number from 0 to 100.');
  c.accountLimit=lim;
 }
 if(password){if(String(password).length<8)throw Error('The password must be at least 8 characters.');c.hash=hashPassword(password);dropClientSessions(c.id);}
 save();return c;
}
function setAccountLimit(id,limit){
 const c=getClient(id);
 if(!c)throw Error('Client not found.');
 const lim=Number(limit);
 if(!validLimit(lim))throw Error('The LinkedIn account limit must be a whole number from 0 to 100.');
 c.accountLimit=lim;
 save();
 return c;
}
function setEnabled(id,on){
 const c=getClient(id);
 if(!c)throw Error('Client not found.');
 c.enabled=!!on;
 if(c.enabled&&c.pending){c.pending=false;c.activatedAt=Date.now();}
 if(!c.enabled)dropClientSessions(c.id);
 save();return c;
}
function activateClient(id){
 const c=getClient(id);
 if(!c)throw Error('Client not found.');
 c.pending=false;
 c.enabled=true;
 c.activatedAt=Date.now();
 save();return c;
}
function deleteClient(id){
 const d=load();const c=d.clients.find(x=>x.id===id);
 if(!c)throw Error('Client not found.');
 d.clients=d.clients.filter(x=>x.id!==id);
 dropClientSessions(id);
 save();return c;
}
function touchLogin(id){
 const c=getClient(id);
 if(!c)return;
 c.lastLoginAt=Date.now();
 save();
}

// ---------- sign in
function authenticate(user,password){
 const u=normUser(user);
 const d=load();
 if(d.admin&&d.admin.user===u&&verifyPassword(password,d.admin.hash))return {role:'admin',user:u};
 const c=d.clients.find(x=>x.user===u);
 if(c&&c.hash&&verifyPassword(password,c.hash))return {role:'client',user:u,clientId:c.id};
 return null;
}

// ---------- self sign-up from the sign-in page
// The person fills in their own details; the account waits, switched off, until
// the administrator activates it. Their email is the username they sign in with.
function createSignup({name,phone,email,password}){
 const d=load();
 const nm=String(name||'').trim().replace(/\s+/g,' ').slice(0,60);
 const ph=String(phone||'').trim();
 const em=normUser(email);
 if(nm.length<2)throw Error('Enter your name.');
 if(!ph)throw Error('Enter your contact number.');
 if(!validPhone(ph))throw Error('Enter a valid contact number (at least 7 digits).');
 if(!em)throw Error('Enter your email address.');
 if(!validEmail(em))throw Error('Enter a valid email address.');
 if(String(password||'').length<8)throw Error('The password must be at least 8 characters.');
 if(taken(em))throw Error('An account with this email already exists.');
 const c={id:'cl-'+crypto.randomBytes(5).toString('hex'),name:nm,user:em,email:em,phone:ph,hash:hashPassword(password),
  enabled:false,pending:true,signup:true,accountLimit:DEFAULT_ACCOUNT_LIMIT,createdAt:Date.now(),lastLoginAt:null};
 d.clients.push(c);save();
 return c;
}

// A client the admin created from old data has no password until the admin sets one.
function needsPassword(user){const u=normUser(user);const c=load().clients.find(x=>x.user===u);return !!(c&&!c.hash);}

// ---------- first run: move the data an older LeadBridge kept in data\ itself
// into the first client's own folder, so existing accounts/campaigns are kept.
function ensureStore(){
 const d=load();
 if(d.legacyMovedAt)return {migrated:false};
 const clientsDir=path.join(paths.DATA,'clients');
 let anyClientData=false;
 try{for(const id of fs.readdirSync(clientsDir))if(fs.existsSync(path.join(clientsDir,id,'outreach.json')))anyClientData=true;}catch{}
 const legacy=path.join(paths.DATA,'outreach.json');
 if(!fs.existsSync(legacy)||anyClientData)return {migrated:false};
 const id='cl-'+crypto.randomBytes(5).toString('hex');
 const dir=path.join(clientsDir,id);
 fs.mkdirSync(dir,{recursive:true});
 const moved=[],failed=[];
 for(const name of ['outreach.json','outreach.json.tmp','outreach-profiles','thumbs','outreach-debug.log','outreach-debug.log.old']){
  const from=path.join(paths.DATA,name);
  if(!fs.existsSync(from))continue;
  try{fs.renameSync(from,path.join(dir,name));moved.push(name);}
  catch(e){try{fs.cpSync(from,path.join(dir,name),{recursive:true});failed.push(name+': copied');}catch(e2){failed.push(name+': '+e2.message);}}
 }
 let user='owner';
 if(d.admin&&d.admin.user)user=d.admin.user;
 if(taken(user)){let i=2;while(taken(user+i))i++;user=user+i;}
 let had=0;
 try{const j=JSON.parse(fs.readFileSync(path.join(dir,'outreach.json'),'utf8'));had=(j.accounts||[]).length;}catch{}
 d.clients.push({id,name:'My workspace',user,hash:null,enabled:true,createdAt:Date.now(),lastLoginAt:null,legacy:true,accountLimit:Math.max(DEFAULT_ACCOUNT_LIMIT,had)});
 d.legacyMovedAt=Date.now();
 save();
 return {migrated:true,clientId:id,moved,failed,user,accountLimit:Math.max(DEFAULT_ACCOUNT_LIMIT,had)};
}

module.exports={FILE,load,save,adminExists,setAdmin,changeAdminPassword,verifyPassword,hashPassword,DEFAULT_ACCOUNT_LIMIT,limitOf,validLimit,setAccountLimit,createSignup,activateClient,validEmail,validPhone,
 newSession,getSession,dropSession,dropClientSessions,
 throttleLeft,noteFail,clearFails,
 listClients,getClient,createClient,updateClient,setEnabled,deleteClient,touchLogin,view,
 authenticate,needsPassword,ensureStore};
