// Outreach data store: accounts, lead lists, campaigns, unibox threads. One JSON file, atomic writes.
const fs=require('fs'),path=require('path'),paths=require('./paths');
const FILE=()=>process.env.OUTREACH_DATA_FILE||paths.dataFile('outreach.json');
const DEFAULT_SCHEDULE=()=>({1:{on:true,from:9,to:19},2:{on:true,from:9,to:19},3:{on:true,from:9,to:19},4:{on:true,from:9,to:19},5:{on:true,from:9,to:19},6:{on:false,from:9,to:19},0:{on:false,from:9,to:19}});
const DEFAULT_LIMITS=()=>({connPerDay:25,msgPerDay:30,weekly:100,gapMin:2,viewPerDay:40,followPerDay:40,likePerDay:40,inmailPerDay:40});
let db=null,timer=null,dirty=false;
function empty(){return {version:1,seq:0,accounts:[],accountsArchive:[],lists:[],campaigns:[],threads:[],tags:[],events:[],settings:{}};}
function load(){if(db)return db;try{db=JSON.parse(fs.readFileSync(FILE(),'utf8'));}catch(e){if(e.code!=='ENOENT'){try{fs.copyFileSync(FILE(),FILE()+'.corrupt-'+Date.now());}catch{}}db=empty();}
 for(const k of Object.keys(empty()))if(db[k]===undefined)db[k]=empty()[k];return db;}
function flush(){if(!db)return;if(timer){clearTimeout(timer);timer=null;}dirty=false;const f=FILE(),tmp=f+'.tmp';fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(tmp,JSON.stringify(db));fs.renameSync(tmp,f);}
function save(now){dirty=true;if(now)return flush();if(!timer)timer=setTimeout(()=>{timer=null;try{flush();}catch(e){console.error('outreach save failed: '+e.message);}},400);}
function id(prefix){const d=load();d.seq+=1;return prefix+Date.now().toString(36)+d.seq.toString(36);}
function event(type,accountId,campaignId){const d=load();d.events.push({t:Date.now(),type,accountId,campaignId});if(d.events.length>30000)d.events.splice(0,d.events.length-30000);}
function reset(){db=null;if(timer){clearTimeout(timer);timer=null;}}
process.on('exit',()=>{try{if(dirty)flush();}catch{}});
module.exports={load,save,flush,id,event,reset,DEFAULT_SCHEDULE,DEFAULT_LIMITS,FILE};
