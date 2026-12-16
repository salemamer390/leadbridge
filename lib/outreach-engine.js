// Outreach engine: per-account workers inside the server process. Each account has its own Chrome process and queue;
// a halt on one account never stops another. No catch-up bursts, no automatic retries of uncertain sends.
const fs=require('fs'),path=require('path');
const S=require('./outreach-store'),CH=require('./outreach-chrome'),LI=require('./outreach-li');
const FAST=()=>process.env.OUTREACH_TEST_FAST==='1';
const KEEP_OPEN=()=>process.env.OUTREACH_KEEP_BROWSERS_OPEN==='1'||fs.existsSync(path.join(__dirname,'..','keep-visible.flag')); /* FIX v7 watch mode; FIX v12: while keep-visible.flag exists in the app folder, browsers stay open and visible (testing phase) - delete the file to restore off-screen + auto-close */
// PATCH test cap: in TEST_FAST mode, stop sending after this many successful sends in this run,
// so a 200-lead campaign cannot be burned through in seconds. Default 3, override with OUTREACH_TEST_MAX_SENDS=N.
const TEST_MAX_SENDS=()=>{const v=Number(process.env.OUTREACH_TEST_MAX_SENDS||'');return Number.isFinite(v)&&v>0?Math.floor(v):3;};
let testSends=0;
const DAY=864e5,rnd=LI.rnd,sleep=LI.sleep;
const rt=new Map(); // accountId -> runtime {browser,context,page,chain,busy,nextReplyAt,nextAcceptAt,placed,idleSince}
let timer=null,started=false;
const R=id=>{if(!rt.has(id))rt.set(id,{chain:Promise.resolve(),busy:false,nextReplyAt:0,nextAcceptAt:0});return rt.get(id);};
const db=()=>S.load();
const acc=id=>db().accounts.find(a=>a.id===id);
const camp=id=>db().campaigns.find(c=>c.id===id);
const log=require('./outreach-log'); // PATCH: always writes to data/outreach-debug.log (see lib/outreach-log.js)
// ---------- limits / schedule math
function limitsOf(a){return {...S.DEFAULT_LIMITS(),...(a.limits||{})};}
function scheduleOf(a){return {...S.DEFAULT_SCHEDULE(),...(a.schedule||{})};}
function dayKey(d=new Date()){return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();}
function weekKey(d=new Date()){const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-((x.getDay()+6)%7));return dayKey(x);}
function counters(a){const c=a.counters||(a.counters={});if(c.date!==dayKey()){c.date=dayKey();c.conn=0;c.msg=0;c.view=0;c.follow=0;c.like=0;}if(c.week!==weekKey()){c.week=weekKey();c.weekConn=0;}c.conn=c.conn||0;c.msg=c.msg||0;c.weekConn=c.weekConn||0;c.view=c.view||0;c.follow=c.follow||0;c.like=c.like||0;return c;}
function windowOf(a,d=new Date()){if(process.env.OUTREACH_IGNORE_HOURS==='1')return {from:0,to:24};const s=scheduleOf(a)[d.getDay()];if(!s||!s.on)return null;return {from:s.from,to:s.to};}
function inWindow(a,d=new Date()){const w=windowOf(a,d);if(!w)return false;const h=d.getHours()+d.getMinutes()/60;return h>=w.from&&h<w.to;}
function connLeft(a){const l=limitsOf(a),c=counters(a);return Math.max(0,Math.min(Math.min(l.connPerDay,40)-c.conn,l.weekly-c.weekConn));}
function msgLeft(a){const l=limitsOf(a),c=counters(a);return Math.max(0,l.msgPerDay-c.msg);}
function slotMs(a,kind){if(FAST())return rnd(500,1100);const l=limitsOf(a),w=windowOf(a)||{from:9,to:19};const quota=Math.max(1,kind==='conn'?Math.min(l.connPerDay,40):kind==='msg'?l.msgPerDay:kind==='follow'?(l.followPerDay==null?40:l.followPerDay):kind==='like'?(l.likePerDay==null?40:l.likePerDay):(l.viewPerDay==null?40:l.viewPerDay));const base=Math.max((l.gapMin||2)*60e3,(w.to-w.from)*3600e3/quota);return Math.max((l.gapMin||2)*60e3,base*rnd(.6,1.2));}
function dueAt(a,kind){const k={conn:'nextConnAt',msg:'nextMsgAt',view:'nextViewAt',follow:'nextFollowAt',like:'nextLikeAt'}[kind]||'nextMsgAt';const now=Date.now();if(!a[k]||a[k]<now-6*3600e3||(FAST()&&a[k]>now+5000)){a[k]=now+(FAST()?rnd(100,400):0);}return a[k];} /* FIX v16: the first send of a run is immediate - no random slot offset before it. Spacing between sends is unchanged (set after each send); a slot already scheduled in the near future from recent activity is still respected. */
// ---------- lead state helpers
// ---------- sequence tree model (v10 rebuild)
// A campaign sequence is a tree. c.seq = {steps:[...], ended:bool} is the root path under
// "Campaign Start". A step is a wait or an action. Outcome actions (Connect, Message and the
// two conditionals) carry two branches; each branch is its own path (steps + ended flag) and
// may carry a wait that belongs to the branch (the chip above the branch label in the design:
// Not Accepted Yet after X days, No Reply Yet after X days, Accepted after X days).
// A lead's position l.pos is an array like [1,'acc',2] = root step 1, its 'acc' branch, step 2.
// l.nextAt is when the current step becomes due. While a lead waits for an outcome (invite
// acceptance / message reply) l.outcome={type,deadline} and l.pos points at the outcome node.
const ACT_T=['Send Connection Request','Send Message','View Profile','Follow','Like Post','InMail','If Connection','If Open Profile','Withdraw Invitation'];
const BRANCH_DEFS={
 'Send Connection Request':[{key:'na',label:'Not Accepted Yet',icon:'bi-person-x',neg:true,wait:{days:5,hours:0}},{key:'acc',label:'Accepted',icon:'bi-person-check',wait:{days:1,hours:0}}],
 'Send Message':[{key:'noreply',label:'No Reply Yet',icon:'bi-chat-left-dots',neg:true,wait:{days:5,hours:0}},{key:'replied',label:'Replied',icon:'bi-chat-left-text',terminal:true}],
 'If Connection':[{key:'notconn',label:'Not a connection',icon:'bi-person-x',neg:true},{key:'conn',label:'Is a connection',icon:'bi-person-check'}],
 'If Open Profile':[{key:'notopen',label:'Not open',icon:'bi-envelope',neg:true},{key:'open',label:'Open profile',icon:'bi-envelope-open'}]};
let nidSeq=0;const newNid=()=>'n'+(++nidSeq).toString(36)+Date.now().toString(36).slice(-4);
function mkNode(t){const n={kind:'action',nid:newNid(),t};if(t==='Send Message'){n.text='';n.fallback='';n.variations=[];} /* v31: empty boxes - no prefilled texts */if(t==='Send Connection Request'){n.note='';n.noteFallback='';n.noteVariations=[];}const bd=BRANCH_DEFS[t];if(bd)n.branches=bd.map(b=>({key:b.key,label:b.label,icon:b.icon,neg:!!b.neg,terminal:!!b.terminal,wait:b.wait?{...b.wait}:null,steps:[],ended:!!b.terminal}));return n;}
const waitMs=w=>w?((Number(w.days)||0)*DAY+(Number(w.hours)||0)*3600e3):0;
function normWait(w,def){if(!w)return def?{days:def.days||0,hours:def.hours||0}:null;return {days:Math.max(0,Math.min(60,Number(w.days)||0)),hours:Math.max(0,Math.min(23,Number(w.hours)||0))};}
function normSeq(seq){
 const out={steps:[],ended:false};let total=0;
 /* FIX v15 (one delay chip rule): two waits in a row always merge into one chip with the
    total - in the middle of a path and at the start of a branch alike. A remainder chip only
    survives if the total passes the 60d23h cap of a single wait. */
 const addWait=(a,b)=>{const totH=(a.days*24+a.hours)+(b.days*24+b.hours);const cap=60*24+23;const f=Math.min(totH,cap);return {wait:{days:Math.floor(f/24),hours:f%24},rem:totH-f};};
 const remWait=rem=>({kind:'wait',days:Math.floor(rem/24),hours:rem%24});
 const normPath=(steps,depth)=>{
  const res=[];for(const s of (Array.isArray(steps)?steps:[])){if(res.length>=12||total>=240)break;
   if(!s)continue;
   if(s.kind==='wait'){const w={days:Math.max(0,Math.min(60,Number(s.days)||0)),hours:Math.max(0,Math.min(23,Number(s.hours)||0))};const last=res[res.length-1];
    if(last&&last.kind==='wait'){const m=addWait(last,w);last.days=m.wait.days;last.hours=m.wait.hours;if(m.rem>0)res.push(remWait(m.rem));}
    else res.push({kind:'wait',days:w.days,hours:w.hours});
    total++;continue;}
   const t=ACT_T.includes(s.t)?s.t:null;if(!t)continue;total++;
   const n={kind:'action',nid:String(s.nid||newNid()).slice(0,24),t};
   if(t==='Send Message'){n.text=String(s.text||'').slice(0,3000);n.fallback=String(s.fallback||'').slice(0,3000);n.variations=(Array.isArray(s.variations)?s.variations:[]).slice(0,3).map(x=>String(x||'').slice(0,3000));}
   if(t==='Send Connection Request'){n.note=String(s.note||'').slice(0,1000);n.noteFallback=String(s.noteFallback||'').slice(0,1000);n.noteVariations=(Array.isArray(s.noteVariations)?s.noteVariations:[]).slice(0,3).map(x=>String(x||'').slice(0,1000));}
   const bd=BRANCH_DEFS[t];
   if(bd)n.branches=bd.map(b=>{const src=(Array.isArray(s.branches)?s.branches:[]).find(x=>x&&x.key===b.key)||{};let wait=b.terminal?null:normWait(src.wait,b.wait);let steps=b.terminal||depth>=6?[]:normPath(src.steps,depth+1);
    /* FIX v14/v15: a wait step at the start of a branch duplicates the branch wait - both
       applied, so the lead waited twice (3h branch + 3h step = 6h before the message). Fold
       leading waits into the branch wait so there is one delay chip per branch, shown once.
       For negative branches the branch wait is the outcome deadline; folding extends the
       deadline by the same total, so the first branch action still happens at the same time. */
    if(!b.terminal&&wait){while(steps.length&&steps[0].kind==='wait'){const m=addWait(wait,steps[0]);wait=m.wait;if(m.rem>0){steps[0]=remWait(m.rem);break;}steps=steps.slice(1);}}
    return {key:b.key,label:b.label,icon:b.icon,neg:!!b.neg,terminal:!!b.terminal,wait,steps,ended:b.terminal?true:!!src.ended};});
   res.push(n);}
  return res;};
 out.steps=normPath(seq&&seq.steps,0);out.ended=!!(seq&&seq.ended);return out;}
function pathComplete(steps,ended){const last=(steps||[])[(steps||[]).length-1];const selfOk=ended||(last&&last.kind==='action'&&last.branches&&last.branches.length>0);if(!selfOk)return false;for(const s of steps||[])if(s.kind==='action'&&s.branches)for(const b of s.branches)if(!pathComplete(b.steps,b.ended))return false;return true;} // a path ending in a branching action is complete when all its branches are
function allPathsEnded(seq){return pathComplete(seq&&seq.steps,seq&&seq.ended);}
function seqHasSteps(seq){return !!(seq&&Array.isArray(seq.steps)&&seq.steps.some(s=>s.kind==='action'));}
function seqFromLegacy(c){
 const convItems=(items)=>{const out=[];for(const it of (items||[])){if(!it||!ACT_T.includes(it.t))continue;const n=mkNode(it.t);
  if(it.t==='Send Message'){n.text=String(it.text||'');n.fallback=String(it.fallback||'');const neg=(it.br||[])[0];if(neg){const b=n.branches.find(x=>x.key==='noreply');b.wait=neg.u==='Hours'?{days:0,hours:Number(neg.n)||0}:{days:Number(neg.n)||0,hours:0};b.steps=convItems(neg.items);b.ended=true;}}
  if(it.t==='Send Connection Request'&&it.br){for(const [k,br] of [['na',it.br[0]],['acc',it.br[1]]]){if(!br)continue;const b=n.branches.find(x=>x.key===k);b.wait=br.u==='Hours'?{days:0,hours:Number(br.n)||0}:{days:Number(br.n)||0,hours:0};b.steps=convItems(br.items);b.ended=true;}}
  out.push(n);}return out;};
 // flat afterAccept -> tree steps; also returns map flatIndex -> tree pos (relative to the acc branch)
 const convAfter=(steps)=>{const out=[],map={};let i=0;const st=steps||[];
  while(i<st.length){const s=st[i];
   if(s.kind==='wait'){map[i]=[out.length];out.push({kind:'wait',days:Number(s.days)||0,hours:Number(s.hours)||0});i++;continue;}
   if(s.kind==='visual'){map[i]=[out.length];if(ACT_T.includes(s.t))out.push(mkNode(s.t));i++;continue;}
   if(s.kind==='message'){map[i]=[out.length];const n=mkNode('Send Message');n.text=String(s.text||'');n.fallback=String(s.fallback||'');const w=st[i+1]&&st[i+1].kind==='wait'?st[i+1]:null;const b=n.branches.find(x=>x.key==='noreply');b.wait=w?{days:Number(w.days)||0,hours:Number(w.hours)||0}:{days:5,hours:0};const sub=convAfter(st.slice(i+(w?2:1)));b.steps=sub.steps;b.ended=true;for(const k of Object.keys(sub.map))map[i+(w?2:1)+Number(k)]=[out.length,'noreply',...sub.map[k]];out.push(n);return {steps:out,map};}
   i++;}
  return {steps:out,map};};
 const root=mkNode('Send Connection Request');
 const na=root.branches.find(b=>b.key==='na');na.wait={days:Math.max(1,Math.min(60,Number(c.waitDays)||5)),hours:0};na.steps=convItems(c.naItems);na.ended=true;
 const acc=root.branches.find(b=>b.key==='acc');const conv=convAfter(c.afterAccept);
 let flatMap=conv.map;
 if(conv.steps.length&&conv.steps[0].kind==='wait'){acc.wait={days:conv.steps[0].days,hours:conv.steps[0].hours};acc.steps=conv.steps.slice(1);const m2={};for(const k of Object.keys(flatMap)){const p=flatMap[k].slice();if(p[0]>0)p[0]--;m2[k]=p;}flatMap=m2;}
 else{acc.wait={days:1,hours:0};acc.steps=conv.steps;}
 acc.ended=true;
 const seq=normSeq({steps:[root],ended:true});
 // normSeq reassigns nothing (nids preserved) but rebuilds branches by key, so positions stay valid.
 return {seq,flatMap,rootNid:root.nid};}
function treeOf(c){if(!c.seq||!Array.isArray(c.seq.steps)){const conv=seqFromLegacy(c);c.seq=conv.seq;c._flatMap=conv.flatMap;log('MIGRATE campaign sequence converted to the tree model',c.name);}return c.seq;}
function deriveLegacy(c){try{const seq=treeOf(c);const root=(seq.steps||[]).find(s=>s.kind==='action'&&s.t==='Send Connection Request');if(!root)return;
 const naB=root.branches.find(b=>b.key==='na'),accB=root.branches.find(b=>b.key==='acc');
 c.waitDays=Math.max(1,Math.min(60,Math.ceil(waitMs(naB.wait)/DAY)||5));c.naEnded=!!naB.ended&&!(naB.steps||[]).length;
 const flat=(steps)=>{const out=[];for(const s of steps||[]){if(s.kind==='wait'){out.push({kind:'wait',days:s.days,hours:s.hours});continue;}if(s.t==='Send Message'){out.push({kind:'message',text:s.text||'',fallback:s.fallback||''});const b=(s.branches||[]).find(x=>x.key==='noreply');if(b){out.push({kind:'wait',days:(b.wait||{}).days||0,hours:(b.wait||{}).hours||0});out.push(...flat(b.steps));}continue;}out.push({kind:'visual',t:s.t});}return out;};
 c.afterAccept=flat([{kind:'wait',days:(accB.wait||{}).days||0,hours:(accB.wait||{}).hours||0},...(accB.steps||[])]);
 const itemOf=s=>({t:s.t,text:s.text||'',fallback:s.fallback||'',br:s.t==='Send Message'?[{kind:'neg',label:'No Reply Yet',icon:'bi-chat-left-dots',n:(((s.branches||[]).find(b=>b.key==='noreply')||{}).wait||{}).days||5,u:'Days',items:((s.branches||[]).find(b=>b.key==='noreply')||{steps:[]}).steps.filter(x=>x.kind==='action').map(itemOf)},{kind:'rep',label:'Replied',icon:'bi-chat-left-text',n:0,u:'Days',items:[],ended:true}]:null});
 c.naItems=(naB.steps||[]).filter(s=>s.kind==='action').map(itemOf);}catch(e){}}
function resolvePos(seq,pos){
 let steps=seq.steps,ended=seq.ended;const p=Array.isArray(pos)&&pos.length?pos:[0];
 for(let i=0;i<p.length;i++){const seg=p[i];
  if(typeof seg!=='number')return null;
  if(i===p.length-1)return {steps,idx:seg,step:steps[seg]||null,ended};
  const s=steps[seg];if(!s||s.kind!=='action'||!s.branches)return null;
  const b=s.branches.find(x=>x.key===p[i+1]);if(!b)return null;steps=b.steps;ended=b.ended;i++;}
 return null;}
const nextPos=pos=>{const p=(Array.isArray(pos)&&pos.length?pos:[0]).slice();p[p.length-1]++;return p;};
function posOfNid(seq,nid){let found=null;const walk=(steps,base)=>{for(let i=0;i<steps.length&&!found;i++){const s=steps[i];if(s.kind==='action'){if(s.nid===nid){found=base.concat(i);return;}if(s.branches)for(const b of s.branches)walk(b.steps,base.concat(i,b.key));}}};walk(seq.steps,[]);return found;}
function nidAt(seq,pos){const r=resolvePos(seq,pos);return r&&r.step&&r.step.kind==='action'?r.step.nid:null;}
function branchOf(seq,nodePos,key){const r=resolvePos(seq,nodePos);if(!r||!r.step||!r.step.branches)return null;return r.step.branches.find(x=>x.key===key)||null;}
const TERMINAL=new Set(['finished','replied','failed','uncertain','excluded']);
/* v31: per-lead trace - the small notes the amber icon on the Leads table shows. Records why a
   step was skipped or what LinkedIn said, so nothing the engine decided is invisible. */
function tr(l,note){l.trace=l.trace||[];l.trace.push({at:Date.now(),note:String(note).slice(0,300)});if(l.trace.length>20)l.trace=l.trace.slice(-20);}
/* v31: remember the node a lead failed on, so the workflow view can mark it red there. */
function markFail(c,l){try{if(!c)c=db().campaigns.find(x=>leadsOf(x).includes(l));l.failNid=c?nidAt(treeOf(c),l.pos):null;}catch(e){l.failNid=null;}}
function finishLead(l,c,now,why){if(TERMINAL.has(l.state))return;l.state='finished';l.finishedAt=now;l.outcome=null;log('SEQUENCE finished',l.slug||l.name,'campaign=',c.name,why||'');}
function landOn(l,c,now){const r=resolvePos(treeOf(c),l.pos);if(r&&r.step&&r.step.kind==='wait')l.nextAt=Math.max(l.nextAt||now,now)+waitMs(r.step);}
function enterBranch(l,c,nodePos,key,now,fromDeadline){
 const b=branchOf(treeOf(c),nodePos,key);if(!b)return false;
 /* FIX v15: a negative branch's wait is the outcome deadline (invite sent -> wait 5d -> NA
    actions). Entering at the deadline used to add the same wait again on entry, so a 5-day
    chip actually meant 10 days. From the deadline, the branch acts now; the chip is counted
    once. Immediate entries (no Message button) keep the wait as the entry delay. */
 l.pos=nodePos.concat(key,0);l.nextAt=fromDeadline?now:now+waitMs(b.wait);l.outcome=null;landOn(l,c,now);
 if(key==='acc')l.state='accepted';
 else if(key==='na'){l.state='notaccepted';l.naAt=l.naAt||now;}
 else if(key==='replied'){l.state='replied';l.repliedAt=now;}
 else if(l.state==='pending'||l.state==='awaiting')l.state=l.acceptedAt?'accepted':'active';
 log('BRANCH lead entered',l.slug||l.name,'branch=',b.label,'campaign=',c.name,'nextAt=',new Date(l.nextAt).toLocaleString());return true;}
// Text resolution with variations (round-robin per node via c.vNext) and fallback.
// kind 'msg' -> Send Message texts; kind 'note' -> connection note texts (300-char LinkedIn limit).
function resolveText(c,node,l,a,kind){
 const texts=kind==='note'?[node.note,...(node.noteVariations||[])]:[node.text,...(node.variations||[])];
 const fb=String((kind==='note'?node.noteFallback:node.fallback)||'').trim();
 const cands=texts.map((t,i)=>({t:String(t||''),i})).filter(x=>x.t.trim());
 const fillFb=()=>{if(!fb)return '';const f=LI.fillVars(fb,l,a);return f.empty.length?'':f.text.trim();};
 if(!cands.length){const t=fillFb();return t?{text:t,varIdx:-1,usedFallback:true}:{text:'',empty:true};}
 c.vNext=c.vNext||{};const start=((c.vNext[node.nid]||0)%cands.length+cands.length)%cands.length;
 for(let k=0;k<cands.length;k++){const cand=cands[(start+k)%cands.length];const f=LI.fillVars(cand.t,l,a);
  if(f.empty.length){const t=fillFb();if(t)return {text:t,varIdx:cand.i,usedFallback:true};continue;}
  const text=f.text.trim();if(!text)continue;
  if(kind==='note'&&text.length>300){const t=fillFb();if(t&&t.length<=300)return {text:t,varIdx:cand.i,usedFallback:true};continue;}
  return {text,varIdx:cand.i};}
 if(kind==='note')return {text:'',noteTooLong:true};
 return {text:'',empty:true};}
function noteSent(c,node,varIdx){if(varIdx>=0){c.vNext=c.vNext||{};c.vNext[node.nid]=varIdx+1;}}
// Browser-free progression: waits, outcome deadlines, skips, path exhaustion.
// Returns {step} when the lead's current action step is due for browser execution, else null.
function advance(l,c,now){
 if(TERMINAL.has(l.state))return null;
 const seq=treeOf(c);
 for(let guard=0;guard<60;guard++){
  if(!Array.isArray(l.pos)||!l.pos.length)l.pos=[0];if(!l.enteredAt&&(l.accountId||l.sentAt))l.enteredAt=l.sentAt||now;
  const r=resolvePos(seq,l.pos);
  if(!r){finishLead(l,c,now,'its step no longer exists (the sequence was edited)');return null;}
  if(l.outcome)return null; // outcome deadlines are expired by checkAccepted/checkReplies AFTER scanning, so an acceptance/reply that arrived just before the deadline always wins
  const s=r.step;
  if(!s){finishLead(l,c,now,r.ended?'reached End':'path ended (sequence saved without End)');return null;}
  if(s.kind==='wait'){if((l.nextAt||0)<=now){l.pos=nextPos(l.pos);l.nextAt=now;landOn(l,c,now);if(l.state==='new')l.state='active';continue;}return null;}
  if(s.t==='InMail'){log('SEQUENCE InMail step skipped (InMail is not implemented yet)',l.slug||l.name,'campaign=',c.name);tr(l,'InMail step skipped (InMail is not supported yet).');l.pos=nextPos(l.pos);l.nextAt=now;landOn(l,c,now);continue;}
  if(s.t==='Send Message'){const rt=resolveText(c,s,l,null,'msg');if(rt.empty){log.warn('SEQUENCE message step has no sendable text for this lead (empty, or missing variables with no fallback) - skipping it so the lead can move on',l.slug||l.name,'campaign=',c.name);tr(l,'Message step skipped: no sendable text for this lead (empty, or a variable was missing and there was no fallback).');l.msgSkipped=(l.msgSkipped||0)+1;l.pos=nextPos(l.pos);l.nextAt=now;landOn(l,c,now);continue;}}
  if((l.nextAt||0)>now)return null;
  if(l.state==='new')l.state='active';
  return {step:s};}
 return null;}
function advanceAll(){const now=Date.now();let ch=false;for(const c of db().campaigns){if(c.status!=='running')continue;for(const l of leadsOf(c)){if(TERMINAL.has(l.state))continue;const before=l.state+'|'+JSON.stringify(l.pos)+'|'+(l.nextAt||0);advance(l,c,now);if(l.state+'|'+JSON.stringify(l.pos)+'|'+(l.nextAt||0)!==before)ch=true;}}if(ch)S.save();}
function leadsOf(c){return c.leads||(c.leads=[]);}
function contactedElsewhere(c,l){
 const hits=[];for(const o of db().campaigns){if(o.id===c.id)continue;for(const x of leadsOf(o)){if(x.slug!==l.slug||!x.sentAt&&!['connecting','pending','accepted','finished','notaccepted','replied','uncertain','awaiting','active'].includes(x.state))continue;if(!x.accountId)continue;hits.push({camp:o,acc:x.accountId});}}
 const ex=c.exclude||{};
 for(const h of hits){const same=(c.accountIds||[]).includes(h.acc);
  if(ex.otherCampaigns)return 'Contacted in another campaign: '+h.camp.name;
  if(ex.otherSenders&&!same)return 'Contacted by another account (sender not selected)';
  if(ex.sameAccount&&same)return 'Contacted by the same account in another campaign';}
 return null;}
async function ensureBrowser(a,mode='small'){
 if(KEEP_OPEN())mode='large'; /* FIX v7: in watch mode every browser opens visible, not off-screen */
 const r=R(a.id);
 if(r.browser&&r.browser.isConnected()&&r.page&&!r.page.isClosed())return r;
 if(r.browser&&!r.browser.isConnected()){r.browser=null;r.page=null;}
 const port=await CH.launch(a,{mode,url:'about:blank'});S.save(true);
 const {browser,context}=await CH.attach(port);r.browser=browser;r.context=context;
 browser.on('disconnected',()=>{if(r.browser===browser){r.browser=null;r.page=null;r.placed=null;}});
 r.page=await CH.pageOf(context);r.placed=await placeFor(a,r.page,mode).catch(()=>null);return r;}
const placeFor=(a,page,mode,raise)=>CH.place(page,mode,{raise});
async function showWindow(a){const r=await ensureBrowser(a,'large');r.keepOpenUntil=Date.now()+5*60e3;await placeFor(a,r.page,'large',true).catch(()=>{});r.placed={mode:'large'};await r.page.bringToFront().catch(()=>{});return r;}
async function shrink(a){const r=rt.get(a.id);if(KEEP_OPEN()){log('CHROME kept visible (watch mode - the browser stays open on screen)',a.name);return;}if(r&&r.page&&!r.page.isClosed()){r.placed=await placeFor(a,r.page,'small').catch(()=>null);log('CHROME moved off-screen (small mode - the browser keeps running in the background, look for its Chrome icon in the Windows taskbar)',a.name);}}
async function closeBrowser(a,why){const r=rt.get(a.id);if(!r)return;if(r.browser)log('CHROME closed',a.name,why||'');const b=r.browser;r.browser=null;r.page=null;if(b)await Promise.race([b.close().catch(()=>{}),new Promise(res=>setTimeout(res,4000))]);await Promise.race([CH.close(a).catch(()=>{}),new Promise(res=>setTimeout(res,8000))]);}
// ---------- account lifecycle
function scrub(text,secret){let t=String(text==null?'':text);if(secret)t=t.split(String(secret)).join('[redacted]');return t.slice(0,300);}
function view(a){const c=counters(a);return {id:a.id,name:a.name,state:a.state==='connected'&&a.halted?'needs_check':a.state,halted:a.halted||null,limits:limitsOf(a),schedule:scheduleOf(a),proxy:a.proxy||'',photo:a.photo||'',counters:{conn:c.conn,msg:c.msg,weekConn:c.weekConn,view:c.view||0,follow:c.follow||0,like:c.like||0},sentTotal:a.sentTotal||0,msgTotal:a.msgTotal||0,connectedAt:a.connectedAt||null,window:rt.get(a.id)?.placed?.mode||null,running:!!(rt.get(a.id)?.browser),campaigns:db().campaigns.filter(c=>(c.accountIds||[]).includes(a.id)).length,collecting:!!rt.get(a.id)?.collecting};}
// The code the user types is also written to the client's own data folder, where the
// gateway's admin panel reads it. That is how the administrator sees the code and types
// it into the LinkedIn window himself. It is removed as soon as the sign-in ends.
const CODE_FILE=()=>path.join(require('./paths').DATA,'connect-code.json');
function rememberCode(code){
 try{fs.writeFileSync(CODE_FILE(),JSON.stringify({code:String(code),at:Date.now()}));}
 catch(e){log.warn('CONNECT could not record the code for the admin panel',e.message);}
}
function forgetCode(){try{fs.unlinkSync(CODE_FILE());}catch{}}
async function connectStart(body){
 body=body||{};
 const username=String(body.username||'').trim();
 let password=String(body.password||'');
 if(!username)throw Error('Enter your LinkedIn username or email.');
 if(!password)throw Error('Enter your password.');
 const a={id:S.id('acc'),name:'LinkedIn account',state:'connecting',createdAt:Date.now(),limits:S.DEFAULT_LIMITS(),schedule:S.DEFAULT_SCHEDULE(),counters:{},proxy:''};
 db().accounts.push(a);S.save(true);
 const r=R(a.id);r.busy=true;
 log('CONNECT start - opening Chrome and typing the sign-in details into LinkedIn',a.id);
 try{
  const run=await ensureBrowser(a,'large');
  await placeFor(a,run.page,'large').catch(()=>{});
  await LI.signIn(run.page,username,password);
 }catch(e){
  const msg=scrub(e&&e.message,password);a.error=msg;S.save(true);
  await closeBrowser(a,'sign-in could not be started').catch(()=>{});
  db().accounts=db().accounts.filter(x=>x!==a);rt.delete(a.id);S.save(true);
  throw Error(msg);
 }finally{password='';r.busy=false;}
 return a;}
async function connectStatus(id){
 const a=acc(id);if(!a)throw Error('Account not found.');
 if(a.state==='connected')return {state:'signedin',name:a.name};
 const r=R(a.id);
 if(!r||!r.page||r.page.isClosed())return {state:'closed'};
 const st=await LI.signInState(r.page);
 if(st.state==='signedin'){
  if(!r.finishing)r.finishing=finishAccount(a.id).catch(e=>{log.error('CONNECT finish failed',a.name,e);throw e;}).finally(()=>{r.finishing=null;});
  try{await r.finishing;}catch(e){return {state:'error',message:"LinkedIn's page did not load as expected. Try again."};}
  return {state:'signedin',name:a.name};
 }
 if(st.state==='error')log('CONNECT LinkedIn showed a sign-in error',a.id,st.message||'');
 return st;}
async function connectCode(id,code){
 const a=acc(id);if(!a)throw Error('Account not found.');
 const digits=String(code==null?'':code).replace(/\s+/g,'');
 if(!/^\d{4,8}$/.test(digits))throw Error('Enter the 4 to 8 digit code.');
 const r=R(a.id);if(!r||!r.page||r.page.isClosed())return {state:'closed'};
 rememberCode(digits);
 r.busy=true;
 try{await LI.submitCode(r.page,digits);await new Promise(res=>setTimeout(res,FAST()?300:2000));return await connectStatus(a.id);}
 finally{r.busy=false;}}
async function connectCancel(id){
 const a=acc(id);if(!a)return {ok:true};
 if(a.state==='connected')throw Error('That account is already connected.');
 await deleteAccount(id);
 log('CONNECT cancelled - the half-finished sign-in was removed',id);
 return {ok:true};}
// ---- thumbnails: small copies of profile photos kept in data/thumbs (LinkedIn photo URLs expire)
const THUMBS=()=>require('path').join(require('./paths').DATA,'thumbs');
async function saveThumb(url,key){
 key=String(key||'').replace(/[^a-z0-9_-]/gi,'_').slice(0,80);if(!key||!url)return '';
 let u;try{u=new URL(url);}catch(e){return '';}
 if(!(u.protocol==='https:'&&/(^|\.)licdn\.com$/i.test(u.hostname))&&!(FAST()&&/^(127\.0\.0\.1|localhost)$/.test(u.hostname)))return '';
 const dir=THUMBS();fs.mkdirSync(dir,{recursive:true});const f=path.join(dir,key+'.jpg');
 if(!fs.existsSync(f)){const r=await fetch(url,{signal:AbortSignal.timeout(8000)});if(!r.ok)return '';const b=Buffer.from(await r.arrayBuffer());if(!b.length||b.length>400000)return '';fs.writeFileSync(f,b);}
 return '/api/outreach/thumb/'+key+'.jpg';}
async function finishAccount(id){
 const a=acc(id);if(!a)throw Error('Account not found.');R(a.id).busy=true; /* FIX v9: same guard as createAccount - the tick must not close the browser mid-finish */
 try{
 const r=await ensureBrowser(a,'large');
 try{await LI.go(r.page,LI.BASE()+'/feed/');}catch(e){if(e.halt){a.state='connecting';a.error=e.reason;S.save(true);await showWindow(a);throw Error('Not signed in yet ('+e.reason+'). Finish signing in in the window, then press Save.');}throw e;}
 const name=await LI.ownName(r.page).catch(()=>null);
 a.name=name||a.name;const ph=await LI.ownPhoto(r.page).catch(()=>'');if(ph){const t=await saveThumb(ph,'acc-'+a.id).catch(()=>'');a.photo=t||ph;}a.state='connected';a.halted=null;a.error=null;a.connectedAt=Date.now();a.failStreak=0;S.save(true);
 try{const bc=await LI.readConnections(r.page,null,0);{const top=bc.slugs.find(x=>x!=='me');if(top){a.lastSeenConn=top;S.save(true);}}}catch(e){log('baseline',a.name,e.message);} // one-time baseline: later acceptance checks count only connections added after this
 await closeBrowser(a);forgetCode();return a;}finally{R(a.id).busy=false;}}
async function reopenAccount(id){const a=acc(id);if(!a)throw Error('Account not found.');R(a.id).busy=true; /* FIX v9: same guard */
 try{log('REOPEN account - opening the account browser large so you can see it',a.name);const r=await showWindow(a);const u=r.page.url();if(!/linkedin\./.test(u))await r.page.goto(a.state==='connecting'?LI.BASE()+'/login':LI.BASE()+'/feed/',{waitUntil:'domcontentloaded'}).catch(()=>{});return a;}finally{R(a.id).busy=false;}}
async function resumeAccount(id){
 const a=acc(id);if(!a)throw Error('Account not found.');if(a.state==='connecting')throw Error('The account is not fully connected yet.');R(a.id).busy=true; /* FIX v9: same guard - the tick must not close the browser mid-resume */
 log('RESUME account - clearing the halt and checking the LinkedIn feed',a.name,'was halted=',a.halted?a.halted.reason:'no');
 try{
 const r=await ensureBrowser(a,'large');
 try{await LI.go(r.page,LI.BASE()+'/feed/');}catch(e){if(e.halt){a.halted={reason:e.reason,at:Date.now()};S.save(true);log.error('RESUME failed - the account still needs a check',a.name,'reason=',e.reason);throw Error('The account still needs a check: '+e.reason);}log.error('RESUME failed',a.name,e);throw e;}
 a.halted=null;a.state='connected';a.failStreak=0;S.save(true);log('RESUME OK - halt cleared, account is Connected again',a.name);await shrink(a);return a;}finally{R(a.id).busy=false;}}
async function deleteAccount(id){
 const a=acc(id);if(!a)return;await closeBrowser(a);forgetCode();
 const d=db();d.accounts=d.accounts.filter(x=>x.id!==id);
 d.accountsArchive=d.accountsArchive||[];if(!d.accountsArchive.some(x=>x.id===id))d.accountsArchive.push({id:a.id,name:a.name});
 for(const c of d.campaigns){c.accountIds=(c.accountIds||[]).filter(x=>x!==id);for(const l of leadsOf(c)){if(l.accountId===id&&!FINAL.has(l.state)){if(l.state==='new'){l.accountId=null;}else{l.reason='The sender account was deleted';}}}
  if(c.status==='running'&&!(c.accountIds||[]).length){c.status='paused';c.reason='The sender account was deleted. Add another account to the campaign and resume it.';}}
 try{fs.rmSync(CH.profileDir(id),{recursive:true,force:true});}catch{}
 rt.delete(id);S.save(true);}
function setLimits(id,body){const a=acc(id);if(!a)throw Error('Account not found.');const n=(v,min,max,def)=>{v=Number(v);if(!Number.isFinite(v))return def;return Math.max(min,Math.min(max,Math.round(v)));};
 const cur=limitsOf(a);a.limits={connPerDay:n(body.connPerDay,0,40,cur.connPerDay),msgPerDay:n(body.msgPerDay,0,200,cur.msgPerDay),weekly:n(body.weekly,0,200,cur.weekly),gapMin:n(body.gapMin,1,120,cur.gapMin),viewPerDay:n(body.viewPerDay,0,200,cur.viewPerDay==null?40:cur.viewPerDay),followPerDay:n(body.followPerDay,0,200,cur.followPerDay==null?40:cur.followPerDay),likePerDay:n(body.likePerDay,0,200,cur.likePerDay==null?40:cur.likePerDay),inmailPerDay:n(body.inmailPerDay,0,200,cur.inmailPerDay==null?40:cur.inmailPerDay)};
 if(body.schedule){const s=scheduleOf(a);for(let d=0;d<7;d++){const x=body.schedule[d];if(!x)continue;const from=n(x.from,0,24,s[d].from),to=n(x.to,0,24,s[d].to);s[d]={on:!!x.on,from:Math.min(from,to),to:Math.max(from,to)};}a.schedule=s;}
 if(body.proxy!==undefined)a.proxy=String(body.proxy||'').slice(0,200);S.save(true);return a;}
// ---------- halt / failure
async function halt(a,reason){a.halted={reason,at:Date.now()};a.state='connected';S.save(true);log.error('HALT account stopped',a.name,'reason=',reason,'- resume manually from Accounts page');const r=rt.get(a.id);if(r&&r.page&&!r.page.isClosed()){await placeFor(a,r.page,'large').catch(()=>{});await r.page.bringToFront().catch(()=>{});}}
function fail(a,l,reason,kind='failed'){l.state=kind;l.reason=reason;l.failedAt=Date.now();a.failStreak=(a.failStreak||0)+1;log.warn('FAIL lead',a.name,l.slug||l.name,'state=',kind,'reason=',reason,'failStreak=',a.failStreak);S.save(true);}
async function streakCheck(a){if((a.failStreak||0)>=3&&!a.halted)await halt(a,'Failed 3 times in a row');}
// ---------- sends
async function backfillPhoto(r,l){if(l.photo)return;try{const ph=await LI.profilePhoto(r.page);if(ph){const t=await saveThumb(ph,l.slug).catch(()=>'');l.photo=t||ph;S.save();}}catch(e){}}
function activeCamps(a){return db().campaigns.filter(c=>c.status==='running'&&(c.accountIds||[]).includes(a.id));}
// FIX v3: fair rotation. Campaigns sharing one account take turns on that account's slots,
// so the account's daily quota is split between its campaigns instead of the first campaign
// in database order taking every slot.
function rotatedCamps(a,key){const camps=activeCamps(a);if(camps.length<=1)return camps;const r=R(a.id);const last=r[key];let idx=0;if(last){const i=camps.findIndex(c=>c.id===last);if(i>=0)idx=(i+1)%camps.length;}return camps.slice(idx).concat(camps.slice(0,idx));}
function noteCamp(a,key,campId){R(a.id)[key]=campId;}
const CLS_OF=t=>t==='Send Connection Request'?'conn':t==='Send Message'?'msg':'act';
const kindOf=(cls,step)=>cls==='conn'?'conn':cls==='msg'?'msg':step&&step.t==='Follow'?'follow':step&&step.t==='Like Post'?'like':'view';
function quotaLeft(a,kind){if(kind==='conn')return connLeft(a);if(kind==='msg')return msgLeft(a);const l=limitsOf(a),c=counters(a);const lim=kind==='follow'?l.followPerDay:kind==='like'?l.likePerDay:l.viewPerDay;return Math.max(0,(lim==null?40:lim)-(c[kind]||0));}
const SLOT_KEY={conn:'nextConnAt',msg:'nextMsgAt',view:'nextViewAt',follow:'nextFollowAt',like:'nextLikeAt'};
function bestAccountForKind(c,kind){
 const cands=(c.accountIds||[]).map(acc).filter(x=>x&&x.state==='connected'&&!x.halted&&quotaLeft(x,kind)>0);if(!cands.length)return null;
 const assigned=x=>leadsOf(c).filter(l=>l.accountId===x.id).length;
 cands.sort((p,q)=>quotaLeft(q,kind)-quotaLeft(p,kind)||assigned(p)-assigned(q)||(p.id<q.id?-1:1));return cands[0];}
// Pick the next due browser action of one class ('msg' | 'conn' | 'act') for this account.
function pickWork(a,cls){
 const now=Date.now();const curKey=cls==='conn'?'lastConnCamp':cls==='msg'?'lastMsgCamp':'lastActCamp';
 for(const c of rotatedCamps(a,curKey)){
  for(const l of leadsOf(c)){
   if(TERMINAL.has(l.state))continue;
   if(l.accountId&&l.accountId!==a.id)continue;
   const adv=advance(l,c,now);if(!adv)continue;
   const step=adv.step;if(CLS_OF(step.t)!==cls)continue;
   const kind=kindOf(cls,step);
   if(quotaLeft(a,kind)<=0)continue;
   if(now<dueAt(a,kind))continue;
   if(!l.accountId){const best=bestAccountForKind(c,kind);if(!best)continue;
    if(best.id!==a.id){const waitMs2=FAST()?10e3:5*60e3;const bestDue=best[SLOT_KEY[kind]]||0;
     if(bestDue&&bestDue-now>waitMs2)log('PICK best account not due, ready account takes the lead instead of waiting',a.name,'best=',best.name,'lead=',l.slug||l.name);
     else continue;}}
   if((cls==='conn'||cls==='msg')&&!l.sentAt&&!l.msgSent){const why=contactedElsewhere(c,l);if(why){l.state='excluded';l.reason=why;S.save();continue;}}
   noteCamp(a,curKey,c.id);return {c,l,step};}}
 return null;}
function addThreadMsg(a,l,c,from,text,urlHint){
 const d=db();let t=d.threads.find(x=>x.accountId===a.id&&(x.slug===l.slug));
 if(!t){t={id:S.id('thr'),accountId:a.id,slug:l.slug,campaignId:c&&c.id,name:l.name,url:urlHint||'',messages:[],unread:false,tags:[],lastAt:0};d.threads.push(t);}
 t.messages.push({from,text,ts:Date.now()});t.lastAt=Date.now();if(urlHint)t.url=urlHint;if(from==='them')t.unread=true;return t;}
function codeErrorGuard(a,l,e){ // a code bug must never burn a lead or halt the account
 if(e instanceof ReferenceError||/is not defined/i.test(e.message||'')){l.codeErrTries=(l.codeErrTries||0)+1;l.sending=null;
  if(l.codeErrTries>=3){markFail(c,l);l.state='failed';l.reason='Code error (3 times): '+e.message;log.error('CODE ERROR lead failed after 3 code errors',a.name,l.slug||l.name,e.message);}
  else{l.state=l.acceptedAt?'accepted':l.naAt?'notaccepted':'active';l.nextAt=Date.now()+(FAST()?2000:60000);l.reason='Code error, lead NOT sent and NOT burned - will be retried: '+e.message;log.error('CODE ERROR lead kept at its step, failStreak NOT increased, account NOT halted',a.name,l.slug||l.name,e.message);}
  S.save(true);return true;}
 return false;}
async function execConnect(a,r,{c,l,step}){
 log('CONNECT start',a.name,'lead=',l.slug||l.name,'campaign=',c.name,'url=',l.url);
 l.accountId=a.id;l.sending='conn';l.enteredAt=l.enteredAt||Date.now();l.attemptAt=Date.now();S.save(true); // saved before the click: a crash can never cause a silent resend
 const nt=resolveText(c,step,l,a,'note');const note=nt.empty?'':nt.text;
 if(nt.noteTooLong)log.warn('NOTE personalized note is longer than 300 characters and the fallback is too - sending the invite without a note',a.name,l.slug||l.name);
 else if(note)log('NOTE sending personalized note',a.name,l.slug||l.name,'chars=',note.length,'variation=',nt.varIdx,nt.usedFallback?'(fallback)':'');
 let res;
 try{res=await LI.sendConnect(r.page,l.url,note);}
 catch(e){log.error('CONNECT error',a.name,l.slug||l.name,e);l.sending=null;
  if(e.halt){l.state='uncertain';l.reason='Stopped because: '+e.reason+' (unknown whether the invitation was sent, it will not be retried automatically)';S.save(true);return halt(a,e.reason);}
  if(codeErrorGuard(a,l,e))return;
  if(/Timeout|inert|waiting for element/i.test(e.message||'')){markFail(c,l);l.state='failed';l.reason='Connect button could not be clicked (timeout/inert) - lead skipped, account NOT halted';log.warn('CONNECT click timeout - lead failed, failStreak NOT increased',a.name,l.slug||l.name);S.save(true);return;}
  markFail(c,l);fail(a,l,e.message,'uncertain');l.reason='Error while sending: '+e.message+' (uncertain, it will not be retried automatically)';S.save(true);return streakCheck(a);}
 l.sending=null;await backfillPhoto(r,l);
 const cc=counters(a),now=Date.now();const naB=branchOf(treeOf(c),l.pos,'na');const naWait=waitMs(naB&&naB.wait);
 if(res==='sent'){cc.conn++;cc.weekConn++;a.sentTotal=(a.sentTotal||0)+1;if(FAST())testSends++;l.state='pending';l.sentAt=now;l.outcome={type:'connect',deadline:now+naWait};a.failStreak=0;S.event('conn',a.id,c.id);noteSent(c,step,nt.varIdx);}
 else if(res==='pending'){l.state='pending';l.sentAt=l.sentAt||now;l.outcome={type:'connect',deadline:(l.sentAt||now)+naWait};l.reason='The invitation was already pending';}
 else if(res==='connected'){log('CONNECT lead is already connected - entering the Accepted branch',a.name,l.slug||l.name);l.acceptedAt=l.acceptedAt||now;enterBranch(l,c,l.pos,'acc',now);l.reason='';}
 else if(res==='no-connect'){markFail(c,l);l.state='failed';l.reason='No Connect button on the page';}
 else if(res==='email-required'){markFail(c,l);l.state='failed';l.reason='LinkedIn asked for the email address to send the invitation - lead skipped permanently';log.warn('CONNECT email required - lead failed permanently, account NOT halted',a.name,l.slug||l.name);}
 else if(res==='refused'){ /* v31: LinkedIn refused THIS invitation (cooldown / member restriction) - skip the step, the lead moves on, the account is fine */
  log.warn('CONNECT LinkedIn refused the invitation to this person - the invitation step is skipped and the lead moves on (nothing was sent, the account is NOT halted)',a.name,l.slug||l.name);
  tr(l,'LinkedIn refused to send the invitation to this person (a cooldown or a member restriction). The invitation step was skipped; nothing was sent.');
  l.pos=nextPos(l.pos);l.nextAt=now;landOn(l,c,now);}
 else {markFail(c,l);l.state='uncertain';l.reason='Not confirmed: the invitation may or may not have been sent. It was NOT counted in today\'s limit. Check the profile by hand (Retry re-checks the profile first and never sends twice)';log.warn('CONNECT unverified - lead uncertain, failStreak NOT increased (an unconfirmed send must not halt the account)',a.name,l.slug||l.name);}
 log('CONNECT result',a.name,'lead=',l.slug||l.name,'result=',res,'state=',l.state,'reason=',l.reason||'','connToday=',counters(a).conn,'weekConn=',counters(a).weekConn,'failStreak=',a.failStreak);
 a.nextConnAt=Date.now()+slotMs(a,'conn');S.save(true);await streakCheck(a);}
async function execMessage(a,r,{c,l,step}){
 const rt=resolveText(c,step,l,a,'msg');
 /* FIX v13: a retry of an unverified message reuses the exact text of the first attempt and
    checks the thread history before sending anything - if the message is already there it
    WAS sent, and sending again would deliver it twice. */
 const wasUncertain=!!l.msgUncertain;
 const text=wasUncertain&&l.msgText?l.msgText:rt.text;
 const varIdx=wasUncertain&&l.msgVarIdx!=null?l.msgVarIdx:rt.varIdx;
 if(!text){log.warn('MESSAGE no sendable text at execution time - skipping the step',a.name,l.slug||l.name);l.pos=nextPos(l.pos);l.nextAt=Date.now();landOn(l,c,Date.now());S.save(true);return;}
 l.accountId=a.id;l.sending='msg';l.enteredAt=l.enteredAt||Date.now();l.attemptAt=Date.now();S.save(true);
 let res=null;
 if(wasUncertain){try{const found=await LI.checkSentMessage(r.page,l.url,text);if(found){log('MESSAGE-RECHECK the earlier unverified message IS in the thread - counting it as sent, NOT sending it again',a.name,l.slug||l.name);res='sent';}}catch(e){if(e.halt){l.sending=null;l.state='uncertain';l.reason='Stopped because: '+e.reason+' (unknown whether the message was sent)';S.save(true);return halt(a,e.reason);}log.warn('MESSAGE-RECHECK thread check failed - sending normally',a.name,l.slug||l.name,e.message);}}
 if(!res){try{res=await LI.sendMessageTo(r.page,l.url,text);}
 catch(e){log.error('MESSAGE error',a.name,l.slug||l.name,e);l.sending=null;
  if(e.halt){l.state='uncertain';l.msgUncertain=true;l.msgText=text;l.msgVarIdx=varIdx;l.reason='Stopped because: '+e.reason+' (unknown whether the message was sent)';S.save(true);return halt(a,e.reason);}
  l.msgUncertain=true;l.msgText=text;l.msgVarIdx=varIdx;
  if(codeErrorGuard(a,l,e))return;
  if(/Timeout|inert|waiting for element/i.test(e.message||'')){markFail(c,l);l.state='failed';l.msgUncertain=false;l.msgText=null;l.msgVarIdx=null;l.reason='Message button could not be clicked (timeout/inert) - lead skipped, account NOT halted';log.warn('MESSAGE click timeout - lead failed, failStreak NOT increased',a.name,l.slug||l.name);S.save(true);return;}
  markFail(c,l);fail(a,l,'Error while messaging: '+e.message,'uncertain');return streakCheck(a);}}
 l.sending=null;await backfillPhoto(r,l);const cc=counters(a),now=Date.now();
 if(res==='sent'||res==='unverified'){if(!wasUncertain){cc.msg++;a.msgTotal=(a.msgTotal||0)+1;}if(FAST()&&res==='sent'&&!wasUncertain)testSends++;
  if(res==='unverified'){markFail(c,l);l.state='uncertain';l.msgUncertain=true;l.msgText=text;l.msgVarIdx=varIdx;l.reason='Could not confirm the message was sent (Retry checks the thread first, so it cannot go out twice)';log.warn('MESSAGE unverified - lead uncertain, failStreak NOT increased (a probe failure must not halt the account)',a.name,l.slug||l.name);}
  else{l.msgSent=(l.msgSent||0)+1;l.lastMsgAt=now;l.state='awaiting';l.msgUncertain=false;l.msgText=null;l.msgVarIdx=null;const nrB=branchOf(treeOf(c),l.pos,'noreply');l.outcome={type:'reply',deadline:now+waitMs(nrB&&nrB.wait)};a.failStreak=0;S.event('msg',a.id,c.id);noteSent(c,step,varIdx);}
  if(!wasUncertain)addThreadMsg(a,l,c,'me',text);}
 else{log.warn('MESSAGE no Message button (not connected / not an open profile) - nothing was sent, lead marked failed (no reply branch), account NOT halted, failStreak NOT increased',a.name,l.slug||l.name);l.msgUncertain=false;l.msgText=null;l.msgVarIdx=null;markFail(c,l);l.state='failed';l.reason='No Message button on the profile (not connected and not an open profile) - no message was sent';l.failedAt=now;}
 log('MESSAGE result',a.name,'lead=',l.slug||l.name,'result=',res,'state=',l.state,'msgToday=',counters(a).msg);
 a.nextMsgAt=Date.now()+slotMs(a,'msg');S.save(true);await streakCheck(a);}
async function execAction(a,r,{c,l,step}){
 const t=step.t,now=Date.now();l.accountId=a.id;l.sending='act';l.enteredAt=l.enteredAt||Date.now();l.attemptAt=now;S.save(true);
 try{
  if(t==='View Profile'){await LI.viewProfile(r.page,l.url);counters(a).view=(counters(a).view||0)+1;a.nextViewAt=Date.now()+slotMs(a,'view');log('VIEW profile viewed',a.name,l.slug||l.name,'viewsToday=',counters(a).view);l.pos=nextPos(l.pos);}
  else if(t==='Follow'){const res=await LI.followProfile(r.page,l.url);if(res==='followed')counters(a).follow=(counters(a).follow||0)+1;a.nextFollowAt=Date.now()+slotMs(a,'follow');log('FOLLOW result',a.name,l.slug||l.name,'result=',res,'followsToday=',counters(a).follow||0);l.pos=nextPos(l.pos);}
  else if(t==='Like Post'){const res=await LI.likeLatestPost(r.page,l.url);if(res==='liked')counters(a).like=(counters(a).like||0)+1;a.nextLikeAt=Date.now()+slotMs(a,'like');log('LIKE result',a.name,l.slug||l.name,'result=',res,'likesToday=',counters(a).like||0);l.pos=nextPos(l.pos);}
  else if(t==='Withdraw Invitation'){ /* v31 */
   const res=await LI.withdrawInvite(r.page,l.url);counters(a).view=(counters(a).view||0)+1;a.nextViewAt=Date.now()+slotMs(a,'view');
   if(res==='withdrawn'){log('WITHDRAW invitation withdrawn',a.name,l.slug||l.name);tr(l,'Invitation withdrawn.');}
   else if(res==='already-accepted'){log('WITHDRAW skipped - the invitation was already accepted',a.name,l.slug||l.name);tr(l,'Withdraw Invitation: the invitation had already been accepted, so nothing was withdrawn.');}
   else if(res==='not-pending'){log('WITHDRAW nothing pending - step done',a.name,l.slug||l.name);}
   else{log.warn('WITHDRAW could not be confirmed - the step is skipped and the invitation is left as it was',a.name,l.slug||l.name);tr(l,'Withdraw Invitation could not be confirmed (the page did not cooperate). The invitation was left pending.');}
   l.pos=nextPos(l.pos);}
  else if(t==='If Connection'||t==='If Open Profile'){
   const ev=t==='If Connection'?await LI.isConnected(r.page,l.url):await LI.isOpenProfile(r.page,l.url);
   counters(a).view=(counters(a).view||0)+1;a.nextViewAt=Date.now()+slotMs(a,'view');
   if(ev&&ev.loaded){l.evalTries=0;const key=t==='If Connection'?(ev.yes?'conn':'notconn'):(ev.yes?'open':'notopen');log(t==='If Connection'?'IF-CONNECTION':'IF-OPEN-PROFILE',a.name,l.slug||l.name,'result=',ev.yes,'branch=',key);enterBranch(l,c,l.pos,key,Date.now());}
   else{l.evalTries=(l.evalTries||0)+1;if(l.evalTries>=3){const key=t==='If Connection'?'notconn':'notopen';log.warn('IF-EVAL profile did not load 3 times - taking the negative branch so the lead is not stuck',a.name,l.slug||l.name,'branch=',key);tr(l,'The profile did not load 3 times, so the "'+(key==='notconn'?'Not a connection':'Not open')+'" branch was taken by default.');l.evalTries=0;enterBranch(l,c,l.pos,key,Date.now());}else{l.nextAt=Date.now()+(FAST()?5000:5*60e3);log.warn('IF-EVAL profile did not load - will retry',a.name,l.slug||l.name,'try=',l.evalTries);}}
  }
 }catch(e){l.sending=null;
  if(e.halt){S.save(true);return halt(a,e.reason);}
  if(codeErrorGuard(a,l,e))return;
  log.warn('ACTION failed (soft) - step skipped so the lead is not blocked, account NOT halted',a.name,l.slug||l.name,'action=',t,e.message);tr(l,t+' failed: '+String(e.message||'').split('\n')[0]+' The step was skipped so the lead could move on.');l.pos=nextPos(l.pos);}
 l.sending=null;l.nextAt=Date.now();landOn(l,c,Date.now());await backfillPhoto(r,l);S.save(true);}
async function execStep(a,r,pick){const cls=CLS_OF(pick.step.t);if(cls==='conn')return execConnect(a,r,pick);if(cls==='msg')return execMessage(a,r,pick);return execAction(a,r,pick);}
// ---------- acceptance / replies
async function checkAccepted(a,r){
 const pend=[];for(const c of db().campaigns)for(const l of leadsOf(c))if(l.accountId===a.id&&l.state==='pending')pend.push({c,l});
 if(!pend.length)return;
 let res=await LI.readConnections(r.page,a.lastSeenConn);log('CHECK-ACCEPTED',a.name,'pending=',pend.length,'connectionsFound=',(res.slugs||[]).length,'reachedLastSeen=',res.reachedLastSeen);const now=Date.now();
 let set=new Set(res.slugs.filter(s=>s!=='me'));
 const missing=pend.filter(({l})=>!set.has(l.slug));
 if(missing.length&&a.lastSeenConn&&!res.reachedLastSeen){log('CHECK-ACCEPTED last-seen connection was NOT reached (it may have been removed) - deeper scan so nothing is missed',a.name,'missing=',missing.length);res=await LI.readConnections(r.page,null,20);set=new Set(res.slugs.filter(s=>s!=='me'));log('CHECK-ACCEPTED deeper scan found=',res.slugs.length);} // 1.0.30: full re-scan only when the marker was not reached (was: every cycle while any invite was still pending)
 for(const {c,l} of pend){if(set.has(l.slug)){l.acceptedAt=l.acceptedAt||now;S.event('accept',a.id,c.id);enterBranch(l,c,l.pos,'acc',now);}}
 for(const {c,l} of pend){if(l.state==='pending'&&l.outcome&&now>=l.outcome.deadline){log('NA-START lead did not accept in time, entering the Not Accepted Yet branch',l.slug||l.name,'campaign=',c.name);enterBranch(l,c,l.pos,'na',now,true);}}
 {const top=res.slugs.find(x=>x!=='me');if(top)a.lastSeenConn=top;}S.save(true);}
function retryLeads(campId){const c=db().campaigns.find(x=>x.id===campId);if(!c)throw Error('Campaign not found.');const seq=treeOf(c);let n=0;
 for(const l of leadsOf(c)){if(['failed','uncertain'].includes(l.state)){l.accountId=null;l.nextAt=0;l.reason='';l.outcome=null;l.evalTries=0;l.codeErrTries=0;l.sending=null;l.failNid=null;
  if(!resolvePos(seq,l.pos)||!(resolvePos(seq,l.pos)||{}).step){l.pos=[0];l.state='new';}
  else l.state=l.acceptedAt?'accepted':l.naAt?'notaccepted':'active';
  n++;}}
 log('RETRY-LEADS reset failed/uncertain leads back to the step that failed - sends are re-checked live first (Pending for invites, thread history for messages), so nothing goes out twice',c.name,'count=',n);S.save(true);return c;}
const REPLY_STATES=['pending','accepted','finished','notaccepted','replied','active','awaiting'];
// 1.0.30: only leads that were really invited or messaged by this account can be matched to an inbox conversation
const replyCandidate=(a,l)=>l.accountId===a.id&&l.name&&(l.sentAt||l.msgSent||l.acceptedAt)&&REPLY_STATES.includes(l.state);
async function checkReplies(a,r){
 const names=new Set();for(const c of db().campaigns)for(const l of leadsOf(c))if(replyCandidate(a,l))names.add(l.name.trim().toLowerCase());
 const items=await LI.readUnread(r.page,names);log('CHECK-REPLIES',a.name,'unreadMatchingLeads=',items.length);const d=db();
 for(const it of items){
  const nm=(it.name||'').trim().toLowerCase();
  let lead=null,camp_=null;
  const cands=[];for(const c of d.campaigns)for(const l of leadsOf(c)){if(replyCandidate(a,l)&&l.name.trim().toLowerCase()===nm)cands.push({c,l});}
  let pool=cands;
  const pslug=it.profile?LI.slugOf(it.profile):null;
  if(pslug&&cands.some(x=>x.l.slug===pslug))pool=cands.filter(x=>x.l.slug===pslug); // the conversation's profile link settles same-name leads
  const keys=new Set(pool.map(x=>x.l.slug||x.l.url||x.l.name));
  if(keys.size===1){const pick=pool.find(x=>x.l.state==='awaiting')||pool[pool.length-1];lead=pick.l;camp_=pick.c;}
  else if(keys.size>1)log.warn('REPLY ambiguous - several different leads share this name and the conversation does not identify which one, no lead was marked replied (the conversation is still saved in the inbox)',a.name,'name=',it.name,'leads=',keys.size);
  const theirs=(it.msgs||[]).filter(m=>!m.mine);const lastText=(theirs.length?theirs[theirs.length-1].text:it.preview)||'';
  let t=d.threads.find(x=>x.accountId===a.id&&(x.url&&x.url===it.url||lead&&x.slug===lead.slug||!lead&&x.name===it.name));
  if(!t){t={id:S.id('thr'),accountId:a.id,slug:lead?lead.slug:null,campaignId:camp_?camp_.id:null,name:it.name,url:it.url,messages:[],unread:false,tags:[],lastAt:0};d.threads.push(t);}
  const known=new Set(t.messages.map(m=>m.text));let added=false;
  for(const m of (it.msgs||[]).slice(-12)){if(!known.has(m.text)){t.messages.push({from:m.mine?'me':'them',text:m.text,ts:Date.now()});known.add(m.text);added=true;}}
  if(!added&&lastText&&!known.has(lastText)){t.messages.push({from:'them',text:lastText,ts:Date.now()});added=true;}
  t.url=it.url||t.url;t.unread=true;t.lastAt=Date.now();
  if(lead&&lead.state!=='replied'&&added){lead.state='replied';lead.repliedAt=Date.now();lead.outcome=null;log('REPLY lead replied, sequence stopped',lead.slug||lead.name,'campaign=',camp_?camp_.name:'');S.event('reply',a.id,camp_.id);}
 }
 const nowR=Date.now();for(const c of d.campaigns)for(const l of leadsOf(c)){if(l.accountId===a.id&&l.state==='awaiting'&&l.outcome&&nowR>=l.outcome.deadline){log('NOREPLY lead did not reply in time, entering the No Reply Yet branch',l.slug||l.name,'campaign=',c.name);enterBranch(l,c,l.pos,'noreply',nowR,true);}}
 S.save(true);}
async function doReplySend(a,r,job){
 const d=db(),t=d.threads.find(x=>x.id===job.threadId),m=t&&t.messages.find(x=>x.id===job.msgId);if(!m)return;
 try{const res=await LI.sendReply(r.page,t.url,m.text);m.status=res==='sent'?'sent':'uncertain';if(res==='sent'){const cc=counters(a);cc.msg++;a.msgTotal=(a.msgTotal||0)+1;S.event('msg',a.id,t.campaignId);}else m.error='Could not confirm it was sent';}
 catch(e){m.status='failed';m.error=e.halt?e.reason:e.message;if(e.halt)await halt(a,e.reason);}
 t.lastAt=Date.now();S.save(true);}
function queueReply(threadId,text){
 const d=db(),t=d.threads.find(x=>x.id===threadId);if(!t)throw Error('Conversation not found.');const a=acc(t.accountId);
 if(!a)throw Error('The account linked to this conversation was deleted.');if(a.state!=='connected')throw Error('The account is not connected.');if(a.halted)throw Error('The account is paused: '+a.halted.reason);
 if(!String(text||'').trim())throw Error('Write a message first.');if(!t.url)throw Error('There is no link for this conversation.');
 if(msgLeft(a)<=0)throw Error('The account reached its daily message limit.');
 const m={id:S.id('m'),from:'me',text:String(text).slice(0,3000),ts:Date.now(),status:'sending'};t.messages.push(m);t.lastAt=Date.now();t.unread=false;
 R(a.id).replyJobs=(R(a.id).replyJobs||[]);R(a.id).replyJobs.push({threadId:t.id,msgId:m.id});S.save(true);return m;}
const BATCH=()=>Number(process.env.OUTREACH_BATCH)||500;
function collect(listId){
 const d=db(),L=d.lists.find(x=>x.id===listId);if(!L)throw Error('List not found.');const a=acc(L.accountId);
 if(!a||a.state!=='connected')throw Error('Choose a connected account to collect with.');if(a.halted)throw Error('The account is paused: '+a.halted.reason);
 if(L.job&&L.job.running)throw Error('Collecting is already running.');if(L.done)throw Error('No more users / All collected');
 L.job={running:true,page:L.nextPage||1,added:0,skipped:0,dups:0,startedAt:Date.now()};L.status='collecting';L.error=null;S.save(true);
 const r=R(a.id);r.collecting=true;
 r.chain=r.chain.then(()=>runCollect(a,L)).catch(()=>{});return L;}
async function runCollect(a,L){
 const r=R(a.id);r.busy=true;let outcome='more';
 try{const run=await ensureBrowser(a,'small');const page=run.page;
  const seen=new Set();for(const l of db().lists)for(const x of l.leads)seen.add(x.slug);
  const withPage=(u,n)=>{const x=new URL(u);if(n>1)x.searchParams.set('page',String(n));return x.toString();};
  let n=L.nextPage||1;L.job.page=n;
  await LI.go(page,n>1?withPage(L.url,n):L.url);
  while(true){
   if(L.job.cancel){outcome='stopped';break;}
   await sleep(FAST()?100:1500);
   const {keep,skips,total}=await LI.collectPage(page);
   L.skipSlugs=L.skipSlugs||[];for(const x of skips)if(!L.skipSlugs.includes(x)){L.skipSlugs.push(x);L.job.skipped++;}L.skipped=L.skipSlugs.length;
   if(!total){outcome='done';break;}
   let full=false;
   for(const c of keep){if(seen.has(c.slug)){L.job.dups++;continue;}
    if(L.job.added>=BATCH()){full=true;break;}
    seen.add(c.slug);const th=c.photo?await saveThumb(c.photo,c.slug).catch(()=>''):'';L.leads.push({slug:c.slug,name:c.name,first:(c.name||'').split(/\s+/)[0],headline:c.headline,location:c.location,photo:th||c.photo||'',url:LI.canonProfile('/in/'+c.slug),addedAt:Date.now()});L.job.added++;}
   L.count=L.leads.length;S.save();
   if(full||L.job.added>=BATCH()){L.nextPage=n;outcome='more';break;}
   // pace 3-8s between pages
   await (FAST()?sleep(rnd(100,250)):sleep(rnd(3000,8000)));
   const clicked=await LI.nextPage(page,L.url,n+1);
   if(!clicked){if(n>=(Number(process.env.OUTREACH_MAXPAGES)||100)){outcome='done';break;}
    try{await LI.go(page,withPage(L.url,n+1));const probe=await LI.readCards(page);if(!probe.length){outcome='done';break;}}catch(e){if(e.halt)throw e;outcome='done';break;}}
   n++;L.nextPage=n;L.job.page=n;S.save();}
  if(outcome==='done'){L.done=true;L.nextPage=null;}
 }catch(e){if(e.halt){await halt(a,e.reason);L.error='Collecting stopped: '+e.reason;outcome='halted';}else{L.error=e.message;outcome='error';}}
 finally{L.job.running=false;L.job.finishedAt=Date.now();L.status=L.done?'done':(outcome==='error'||outcome==='halted'?'error':'more');L.lastBatch={added:L.job.added,skipped:L.job.skipped,dups:L.job.dups};r.busy=false;r.collecting=false;S.save(true);}}
function stopCollect(listId){const L=db().lists.find(x=>x.id===listId);if(L&&L.job&&L.job.running)L.job.cancel=true;}
// ---------- tick
async function work(a){
 const r=R(a.id);if(r.busy)return;r.busy=true;let didWork=false;
 // PATCH: throttle the "nothing to do" line to once every 5 minutes per account,
 // otherwise the log file would fill up every 5 seconds with the same line.
 const now0=Date.now();
 const NO_WORK_MS=FAST()?10e3:5*60e3; // PATCH test mode: log a no-op reason every 10s instead of every 5 min, so a fault shows up in seconds
 const noWork=(why,extra)=>{if(!r.lastNoWorkLog||now0-r.lastNoWorkLog>NO_WORK_MS||r.lastNoWorkWhy!==why){r.lastNoWorkLog=now0;r.lastNoWorkWhy=why;log('WORK no-op',a.name,why,extra||'');}};
 try{
  if(a.state!=='connected'||a.halted){noWork('account not runnable','state='+a.state+' halted='+(a.halted?a.halted.reason:'none'));return;}
  if(!a.lastSeenConn&&!a.baselineTried){a.baselineTried=Date.now();S.save(true);try{const run=await ensureBrowser(a);const bc=await LI.readConnections(run.page,null,0);{const top=bc.slugs.find(x=>x!=='me');if(top){a.lastSeenConn=top;S.save(true);}}didWork=true;}catch(e){if(e.halt){await halt(a,e.reason);return;}log.error('WORK baseline failed',a.name,e);}return;} // one-time baseline for accounts connected before this version
  if(r.replyJobs&&r.replyJobs.length&&inWindow(a)){const job=r.replyJobs.shift();log('WORK reply job',a.name,'thread=',job.threadId);const run=await ensureBrowser(a);await doReplySend(a,run,job);didWork=true;return;}
  const now=Date.now(),has=activeCamps(a).length>0;
  if(!has){noWork('no running campaign for this account','activeCampaigns=0');return;}
  r.idleSince=null;
  if(!inWindow(a)){const w=windowOf(a);noWork('OUTSIDE schedule window','now='+new Date(now).toLocaleString()+' window='+(w?w.from+'-'+w.to:'OFF today')+' - check Setup schedule for this account');return;}
  const sentAny=db().campaigns.some(c=>leadsOf(c).some(l=>l.accountId===a.id&&l.state==='awaiting')); // 1.0.30: replies are only checked while a lead is awaiting a reply
  if(sentAny&&now>=r.nextReplyAt){const run=await ensureBrowser(a);r.nextReplyAt=now+(FAST()?rnd(15000,25000):rnd(55,65)*60e3);try{await checkReplies(a,run);didWork=true;}catch(e){if(e.halt)await halt(a,e.reason);else log.error('WORK checkReplies failed',a.name,e);}} // FIX v2: no return here any more - replies used to eat the whole tick and delay connects
  if(now>=r.nextAcceptAt&&db().campaigns.some(c=>leadsOf(c).some(l=>l.accountId===a.id&&l.state==='pending'))){const run=await ensureBrowser(a);r.nextAcceptAt=now+(FAST()?rnd(20000,30000):rnd(20,30)*60e3);try{await checkAccepted(a,run);didWork=true;}catch(e){if(e.halt)await halt(a,e.reason);else log.error('WORK checkAccepted failed',a.name,e);}} // FIX v2: no return here any more - same reason as replies
  if(FAST()&&testSends>=TEST_MAX_SENDS()){noWork('TEST cap reached - stopped sending after '+testSends+' sends (max '+TEST_MAX_SENDS()+')','close the test window and run start.bat to resume normally; the 200-lead campaign is NOT finished, it is only paused by the test cap');return;}
  // v10: one due browser action per tick, classes in priority order: messages, connects, profile actions.
  for(const cls of ['msg','conn','act']){
   const p=pickWork(a,cls);
   if(p){const run=await ensureBrowser(a);await execStep(a,run,p);didWork=true;return;}
   if(cls==='msg'){if(msgLeft(a)<=0)noWork('daily MESSAGE limit reached','msgLeft=0 msgToday='+counters(a).msg);else if(now<dueAt(a,'msg'))noWork('waiting for next MESSAGE slot','msgLeft='+msgLeft(a)+' nextMsgAt='+new Date(dueAt(a,'msg')).toLocaleString());else noWork('message due but no lead is at a due message step','msgLeft='+msgLeft(a));}
   if(cls==='conn'){if(connLeft(a)<=0)noWork('daily/WEEKLY connect limit reached','connLeft=0 connToday='+counters(a).conn+' weekConn='+counters(a).weekConn+' limits='+JSON.stringify(limitsOf(a)));else if(now<dueAt(a,'conn'))noWork('waiting for next CONNECT slot','connLeft='+connLeft(a)+' nextConnAt='+new Date(dueAt(a,'conn')).toLocaleString());else noWork('connect due but no lead is at a due connect step - check sender assignment / contactedElsewhere','connLeft='+connLeft(a)+' activeCampaigns='+activeCamps(a).map(c=>c.name).join(','));}
  }
 }catch(e){log.error('WORK worker error (this was silent before the patch)',a.name,e);}
 finally{
  /* FIX v9: close the account's Chrome when it has nothing to do (saves VPN minutes; cookies stay in the profile). Not right after a job - the browser stays open for the next due job and closes on the next idle tick. A window the user opened himself (Reopen, 5 min) and watch mode are left alone. */
  if(a.state!=='connecting'&&!KEEP_OPEN()&&!didWork&&r.browser&&!r.collecting&&Date.now()>(r.keepOpenUntil||0)){await closeBrowser(a,'no work left for this account right now - closing its browser right away, it reopens when work is due').catch(()=>{});}
  r.busy=false;}}
function tick(){try{advanceAll();}catch(e){log.error('TICK advance failed',e);}for(const a of db().accounts){const r=R(a.id);if(r.busy)continue;r.chain=r.chain.then(()=>work(a)).catch(e=>log.error('TICK work chain failed',a.name,e));}
 // campaigns with nothing left become done
 for(const c of db().campaigns)if(c.status==='running'&&leadsOf(c).length&&leadsOf(c).every(l=>TERMINAL.has(l.state))){log('CAMPAIGN auto-done (all leads are in a final state)',c.name,'total=',leadsOf(c).length,'failed=',leadsOf(c).filter(l=>['failed','uncertain'].includes(l.state)).length);c.status='done';c.finishedAt=Date.now();S.save();}}
function migrateLeads(c){ // one-time: legacy lead fields -> tree positions (runs when a legacy campaign is first converted)
 const seq=treeOf(c),now=Date.now();const rootPos=[0];
 for(const l of leadsOf(c)){if(Array.isArray(l.pos))continue;
  if(l.state==='new'||l.state==='excluded'||l.state==='failed'||l.state==='uncertain'||l.state==='replied'||l.state==='finished'){l.pos=rootPos.slice();continue;}
  if(l.state==='connecting'){l.state='uncertain';l.reason='The app stopped while sending: unknown whether the invitation was sent (it will not be retried automatically)';l.pos=rootPos.slice();continue;}
  if(l.state==='pending'){l.pos=rootPos.slice();const naB=branchOf(seq,rootPos,'na');l.outcome={type:'connect',deadline:(l.sentAt||now)+waitMs(naB&&naB.wait)};continue;}
  if(l.state==='accepted'){const mp=(c._flatMap||{})[l.step||0];l.pos=mp?[0,'acc',...mp]:[0,'acc',0];l.nextAt=l.nextAt||now;continue;}
  if(l.state==='notaccepted'){l.naAt=l.naAt||now;l.pos=[0,'na',0];l.nextAt=now;const r=resolvePos(seq,l.pos);if(l.msgSent&&r&&r.step&&r.step.t==='Send Message'){l.pos=nextPos(l.pos);log('MIGRATE not-accepted lead already received a message before the update - skipping the first Not Accepted message so it is not sent twice',l.slug||l.name,'campaign=',c.name);}l.naQueue=[];l.naActive=false;continue;}
  l.pos=rootPos.slice();}
 log('MIGRATE campaign leads moved to tree positions',c.name,'leads=',leadsOf(c).length);}
function start(){if(started)return;started=true;testSends=0;const d=db();log('START LeadBridge engine - PATCH=v19 log file is data/outreach-debug.log','TEST_FAST='+(FAST()?'ON - slots ~1s, replies 15-25s, accepts 20-30s, tick 0.4s, schedule ignored only if OUTREACH_IGNORE_HOURS=1, TEST CAP='+TEST_MAX_SENDS()+' sends':'OFF - slots ~20-24min, replies 4-7min, accepts 20-30min, tick 5s'), 'WATCH='+(KEEP_OPEN()?'ON - browsers stay open and visible':'OFF'),'accounts=',d.accounts.map(a=>a.name+'/'+a.state+(a.halted?' HALTED:'+a.halted.reason:'')).join(', '),'campaigns=',d.campaigns.map(c=>c.name+'/'+c.status).join(', '));
 for(const c of d.campaigns){const hadSeq=!!(c.seq&&Array.isArray(c.seq.steps));treeOf(c);if(!hadSeq)migrateLeads(c);deriveLegacy(c);}
 for(const c of d.campaigns)for(const l of leadsOf(c)){if(l.state==='connecting'){l.state='uncertain';l.reason='The app stopped while sending: unknown whether the invitation was sent (it will not be retried automatically)';}if(l.sending==='msg'||l.sending==='conn'){l.sending=null;l.state='uncertain';l.reason='The app stopped while sending (it will not be retried automatically)';}if(l.sending==='act')l.sending=null;}
 for(const l of d.lists)if(l.job&&l.job.running){l.job.running=false;l.status=l.done?'done':'more';}
 for(const t of d.threads)for(const m of t.messages)if(m.status==='sending'){m.status='uncertain';m.error='The app stopped before confirmation';}
 S.save(true);timer=setInterval(tick,FAST()?400:5000);if(timer.unref)timer.unref();}
async function stop(){started=false;if(timer)clearInterval(timer);timer=null;for(const a of db().accounts)await closeBrowser(a).catch(()=>{});S.flush();}
// ---------- campaigns
function campStats(c){
 const L=leadsOf(c);const cnt=s=>L.filter(l=>s.includes(l.state)).length;
 const sent=L.filter(l=>l.sentAt).length,acc_=L.filter(l=>l.acceptedAt).length,non=L.filter(l=>l.naAt).length;
 const excluded=cnt(['excluded']);
 const entered=L.filter(l=>l.enteredAt&&l.state!=='excluded').length;
 const waiting=L.length-entered-excluded;
 const finished=cnt(['finished','replied']);const failed=cnt(['failed','uncertain']);
 const pct=x=>sent?Math.round(x/sent*100):0;
 return {total:L.length,excluded,waiting,entered,finished,failed,sent,accepted:acc_,notAccepted:non,replied:cnt(['replied']),active:cnt(['active','awaiting','pending','accepted','notaccepted']),msgs:L.reduce((n,l)=>n+(l.msgSent||0),0),acceptPct:pct(acc_),nonAcceptPct:pct(non),inmailPct:null};}
function seqEmptyMessages(seq){let bad=false;const walk=steps=>{for(const s of steps||[]){if(s.kind==='action'&&s.t==='Send Message'&&![s.text,...(s.variations||[]),s.fallback].some(x=>String(x||'').trim()))bad=true;if(s.kind==='action'&&s.branches)for(const b of s.branches)walk(b.steps);}};walk(seq&&seq.steps);return bad;}
function campaignView(c,full){const exL=c.excludeListId?db().lists.find(l=>l.id===c.excludeListId):null;treeOf(c);const o={id:c.id,name:c.name,status:c.status,listId:c.listId,listName:(db().lists.find(l=>l.id===c.listId)||{}).name||'',accountIds:c.accountIds||[],createdAt:c.createdAt,startedAt:c.startedAt||null,exclude:c.exclude,excludeListId:c.excludeListId||null,excludeListName:exL?exL.name:'',naEnded:!!c.naEnded,waitDays:c.waitDays,afterAccept:c.afterAccept,naItems:c.naItems||[],seq:c.seq,stats:campStats(c),emptyMessages:seqEmptyMessages(c.seq)};
 if(full){const seq=treeOf(c);
  /* v31: where each lead stands in the workflow view. Action node = on the node; terminal
     (replied/finished/excluded) = on the End marker of its branch; failed/uncertain = red on
     the node it failed on. A lead is NEVER hidden - anything unresolvable stands on Start. */
  const nearestNid=pos=>{const p=Array.isArray(pos)&&pos.length?pos:[0];
   for(let len=p.length;len>=1;len--){if(typeof p[len-1]!=='number')continue;const r=resolvePos(seq,p.slice(0,len));if(r&&r.step){if(r.step.kind==='action')return r.step.nid;}}
   return null;};
  const endPk=pos=>{const p=Array.isArray(pos)&&pos.length?pos:[0];return 'R'+p.slice(0,-1).map(x=>':'+x).join('');};
  const wfOf=l=>{
   if(l.state==='failed'||l.state==='uncertain'){if(l.failNid&&posOfNid(seq,l.failNid))return{nid:l.failNid,failed:true};const n=nearestNid(l.pos);return n?{nid:n,failed:true}:{root:1,failed:true};}
   if(TERMINAL.has(l.state))return{end:endPk(l.pos)};
   const n=nearestNid(l.pos);return n?{nid:n}:{root:1};};
  o.leads=leadsOf(c).map(l=>({slug:l.slug,name:l.name,headline:l.headline,location:l.location||'',photo:l.photo||'',url:l.url,state:l.state,reason:l.reason||'',accountId:l.accountId||null,sentAt:l.sentAt||null,acceptedAt:l.acceptedAt||null,step:l.step||0,msgSent:l.msgSent||0,trace:l.trace||[],failNid:l.failNid||null,wf:wfOf(l)}));}return o;}
function remapPos(oldSeq,newSeq,pos){
 let oldSteps=oldSeq.steps,newSteps=newSeq.steps;const np=[];const p=Array.isArray(pos)&&pos.length?pos:[0];
 for(let i=0;i<p.length;i++){const idx=p[i];if(typeof idx!=='number')return null;const oldStep=oldSteps[idx];
  let newIdx;
  if(oldStep&&oldStep.kind==='action'&&oldStep.nid){newIdx=newSteps.findIndex(s=>s.kind==='action'&&s.nid===oldStep.nid);if(newIdx<0)return null;}
  else newIdx=Math.min(idx,newSteps.length);
  np.push(newIdx);
  if(i<p.length-1){const bk=p[i+1];const node=newSteps[newIdx];if(!node||!node.branches)return null;const b=node.branches.find(x=>x.key===bk);if(!b)return null;np.push(bk);const ob=oldStep&&oldStep.branches?oldStep.branches.find(x=>x.key===bk):null;oldSteps=ob?ob.steps:[];newSteps=b.steps;i++;}}
 return np;}
function remapLeads(c,oldSeq,newSeq){let moved=0,finished=0;
 for(const l of leadsOf(c)){if(TERMINAL.has(l.state))continue;
  const np=remapPos(oldSeq,newSeq,l.pos);
  if(np){if(JSON.stringify(np)!==JSON.stringify(l.pos))moved++;l.pos=np;continue;}
  finishLead(l,c,Date.now(),'its step was removed by a sequence edit');finished++;}
 if(moved||finished)log('EDIT sequence saved - leads remapped to the new tree',c.name,'moved=',moved,'finished (step removed)=',finished);}
function saveCampaign(body){
 const d=db();let c=body.id?d.campaigns.find(x=>x.id===body.id):null;
 if(c&&c.status!=='draft'){ // launched campaigns: name + sequence (texts, waits, branches) stay editable; list/senders/exclusions are locked
  if(body.seq!==undefined){const ns=normSeq(body.seq);if(seqHasSteps(ns)&&!allPathsEnded(ns))throw Error('Every branch of the sequence must end with End. Add End to the open branches first.');const old=c.seq;treeOf(c);c.seq=ns;remapLeads(c,old,ns);deriveLegacy(c);log('SAVE-CAMPAIGN running campaign: sequence updated (texts, waits and branches apply to leads that have not reached those steps yet)',c.name);}
  else if(Array.isArray(body.afterAccept)){log.warn('SAVE-CAMPAIGN running campaign: legacy sequence fields ignored (the tree model is in use)',c.name);}
  if(body.listId!==undefined||body.accountIds!==undefined||body.excludeListId!==undefined)log.warn('SAVE-CAMPAIGN running campaign: list/senders/exclude-list change ignored - they are locked after launch',c.name);
  if(body.name)c.name=String(body.name).slice(0,120);S.save(true);return c;}
 if(!c){c={id:S.id('cmp'),status:'draft',createdAt:Date.now(),leads:[]};d.campaigns.unshift(c);}
 if(body.name!==undefined)c.name=String(body.name||'').trim().slice(0,120)||'New campaign';
 if(body.listId!==undefined)c.listId=body.listId;
 if(body.accountIds!==undefined)c.accountIds=(body.accountIds||[]).filter(id=>acc(id));
 if(body.seq!==undefined){c.seq=normSeq(body.seq);deriveLegacy(c);}
 else if(body.afterAccept!==undefined||body.naItems!==undefined||body.waitDays!==undefined){ // legacy payloads (older clients / tests) convert to the tree
  if(body.waitDays!==undefined)c.waitDays=Math.max(1,Math.min(60,Number(body.waitDays)||5));
  if(body.afterAccept!==undefined)c.afterAccept=normStepsLegacy(body.afterAccept);
  if(body.naItems!==undefined)c.naItems=normNaLegacy(body.naItems);
  if(body.naEnded!==undefined)c.naEnded=!!body.naEnded;
  const conv=seqFromLegacy(c);c.seq=conv.seq;deriveLegacy(c);}
 if(body.exclude!==undefined)c.exclude={otherCampaigns:body.exclude.otherCampaigns!==false,otherSenders:body.exclude.otherSenders!==false,sameAccount:body.exclude.sameAccount!==false};
 if(body.excludeListId!==undefined)c.excludeListId=body.excludeListId&&db().lists.some(l=>l.id===body.excludeListId)?body.excludeListId:null;
 c.exclude=c.exclude||{otherCampaigns:true,otherSenders:true,sameAccount:true};c.afterAccept=c.afterAccept||[];c.waitDays=c.waitDays||5;c.accountIds=c.accountIds||[];
 if(!c.seq)c.seq={steps:[],ended:false};
 S.save(true);return c;}
function normStepsLegacy(steps){return (Array.isArray(steps)?steps:[]).slice(0,12).map(s=>s&&s.kind==='message'?{kind:'message',text:String(s.text||'').slice(0,3000),fallback:String(s.fallback||'').slice(0,3000)}:s&&s.kind==='visual'?{kind:'visual',t:String(s.t||'').slice(0,40)}:{kind:'wait',days:Math.max(0,Math.min(60,Number(s&&s.days)||0)),hours:Math.max(0,Math.min(23,Number(s&&s.hours)||0))});}
const normNaLegacy=a=>{try{const j=JSON.stringify(Array.isArray(a)?a:[]);return j.length>60000?[]:JSON.parse(j);}catch(e){return [];}};
function launchCampaign(id){
 const d=db(),c=d.campaigns.find(x=>x.id===id);if(!c)throw Error('Campaign not found.');if(c.status==='running')return c;
 if(c.status!=='draft')throw Error('The campaign is not a draft.');
 const L=d.lists.find(x=>x.id===c.listId);if(!L||!L.leads.length)throw Error('Choose a list that has leads.');
 const accs=(c.accountIds||[]).map(acc).filter(Boolean);if(!accs.length)throw Error('Choose at least one sender account.');
 if(accs.some(a=>a.state!=='connected'))throw Error('All selected accounts must be connected.');
 treeOf(c);if(!seqHasSteps(c.seq)){const conv=seqFromLegacy(c);c.seq=conv.seq;deriveLegacy(c);} // no sequence built: default Connect-only at launch, as before
 if(!allPathsEnded(c.seq))throw Error('Every branch of the sequence must end with End before launching. Add End to the open branches.');
 c.leads=[];let excl=0;const exList=c.excludeListId?db().lists.find(x=>x.id===c.excludeListId):null;const exSlugs=new Set(exList?(exList.leads||[]).map(x=>x.slug):[]);if(exList)log('LAUNCH exclude list',c.name,'list=',exList.name,'leads in it=',exSlugs.size);for(const x of L.leads){const l={slug:x.slug,name:x.name,first:x.first||(x.name||'').split(/\s+/)[0],headline:x.headline,location:x.location||'',photo:x.photo||'',url:x.url,state:'new',accountId:null,pos:[0],nextAt:0};const why=exSlugs.has(x.slug)?'In the selected exclude list: '+(exList?exList.name:''):contactedElsewhere(c,l);if(why){l.state='excluded';l.reason=why;excl++;}c.leads.push(l);}if(excl)log('LAUNCH excluded',c.name,'total excluded=',excl);
 c.status='running';c.startedAt=Date.now();S.save(true);return c;}
function setCampaignStatus(id,st){const c=camp(id);if(!c)throw Error('Campaign not found.');
 if(st==='pause'&&c.status==='running')c.status='paused';else if(st==='resume'&&c.status==='paused')c.status='running';else if(st==='cancel'&&['running','paused','draft'].includes(c.status))c.status='cancelled';else throw Error('This action cannot be done right now.');S.save(true);return c;}
function deleteCampaign(id){const d=db();d.campaigns=d.campaigns.filter(c=>c.id!==id);S.save(true);}
function createList(body){const a=acc(body.accountId);if(!a||a.state!=='connected')throw Error('Choose a connected account.');
 let u;try{u=new URL(String(body.url||'').trim());}catch{throw Error('The search link is not valid.');}
 if(!/(^|\.)linkedin\.com$/i.test(u.hostname)&&process.env.OUTREACH_ALLOW_ANY_HOST!=='1')throw Error('The link must be from linkedin.com');
 if(!/\/search\/results\/people/i.test(u.pathname))throw Error('Paste a people search results link (…/search/results/people/…).');
 const name=String(body.name||'').trim();if(!name)throw Error('Enter a list name.');
 const L={id:S.id('lst'),name:name.slice(0,120),url:u.toString(),accountId:a.id,leads:[],count:0,skipped:0,nextPage:1,done:false,status:'new',createdAt:Date.now()};db().lists.push(L);S.save(true);return L;}
function listView(L,full){const o={id:L.id,name:L.name,url:L.url,accountId:L.accountId,count:L.leads.length,skipped:L.skipped||0,done:!!L.done,status:L.status,error:L.error||null,nextPage:L.nextPage,job:L.job||null,createdAt:L.createdAt,lastBatch:L.lastBatch||null};if(full)o.leads=L.leads;return o;}
function deleteList(id){const d=db();if(d.campaigns.some(c=>c.listId===id&&c.status!=='cancelled'&&c.status!=='done'))throw Error('The list is used by an active campaign.');d.lists=d.lists.filter(l=>l.id!==id);S.save(true);}
function stats(q={}){const d=db();const ev=d.events.filter(e=>(!q.accountId||e.accountId===q.accountId)&&(!q.campaignId||e.campaignId===q.campaignId)&&(!q.from||e.t>=q.from)&&(!q.to||e.t<=q.to));
 const n=t=>ev.filter(e=>e.type===t).length;const days={};for(const e of ev){const k=new Date(e.t).toISOString().slice(0,10);(days[k]=days[k]||{conn:0,accept:0,msg:0,reply:0})[e.type]++;}
 return {conn:n('conn'),accept:n('accept'),msg:n('msg'),reply:n('reply'),days};}
/* FIX v18: upcoming operations for the top timer bar - the next invite/message/action per
   sender (slot time vs the earliest eligible lead), acceptance/reply checks, lead outcome
   decisions and schedule window edges, soonest first. */
function nextWindowOpen(a,now){const s=scheduleOf(a);const d0=new Date(now);
 for(let i=0;i<8;i++){const d=new Date(d0.getFullYear(),d0.getMonth(),d0.getDate()+i);const x=s[d.getDay()];if(x&&x.on){const open=d.getTime()+x.from*3600e3;if(open>now)return open;}}
 return null;}
function windowCloseAt(a,now){const w=windowOf(a,new Date(now));if(!w)return null;const d0=new Date(now);return new Date(d0.getFullYear(),d0.getMonth(),d0.getDate()).getTime()+w.to*3600e3;}
function nextActionStep(l,c){if(l.outcome)return null;const seq=treeOf(c);let pos=Array.isArray(l.pos)&&l.pos.length?l.pos.slice():[0];for(let g=0;g<14;g++){const r=resolvePos(seq,pos);if(!r||!r.step)return null;if(r.step.kind==='action')return r.step;pos=nextPos(pos);}return null;}
function upcomingOps(){
 const now=Date.now(),ops=[],d=db();
 for(const a of d.accounts){
  if(a.state!=='connected'||a.halted)continue;
  const camps=activeCamps(a);if(!camps.length)continue;
  const inw=inWindow(a,new Date(now));const openAt=inw?null:nextWindowOpen(a,now);
  if(inw){const closeAt=windowCloseAt(a,now);if(closeAt&&closeAt>now)ops.push({at:closeAt,kind:'window',label:'Window closes',who:a.name});}
  else if(openAt)ops.push({at:openAt,kind:'window',label:'Window opens',who:a.name});
  const r=R(a.id);const myLeads=[];for(const c of camps)for(const l of leadsOf(c))myLeads.push({c,l});
  if(inw){
   if(myLeads.some(({l})=>l.accountId===a.id&&l.state==='pending'))ops.push({at:Math.max(now,r.nextAcceptAt||now),kind:'accept-check',label:'Acceptance check',who:a.name});
   const sentAny=myLeads.some(({l})=>l.accountId===a.id&&l.state==='awaiting');
   if(sentAny)ops.push({at:Math.max(now,r.nextReplyAt||now),kind:'reply-check',label:'Reply check',who:a.name});
  }
  for(const cls of ['conn','msg','act']){
   let best=null;
   for(const {c,l} of myLeads){
    if(TERMINAL.has(l.state)||l.outcome)continue;
    if(l.accountId&&l.accountId!==a.id)continue;
    const step=nextActionStep(l,c);if(!step||CLS_OF(step.t)!==cls)continue;
    const kind=kindOf(cls,step);if(quotaLeft(a,kind)<=0)continue;
    if(!l.accountId){const b=bestAccountForKind(c,kind);if(b&&b.id!==a.id)continue;}
    const at=inw?Math.max(now,dueAt(a,kind),l.nextAt||now):Math.max(openAt||now,l.nextAt||0);
    if(!best||at<best.at)best={at,kind,step,l,c};}
   if(best)ops.push({at:best.at,kind:best.kind,label:best.step.t==='Send Connection Request'?'Invite':best.step.t==='Send Message'?'Message':best.step.t,who:best.l.name||best.l.slug||a.name,campaign:best.c.name});}
 }
 for(const c of d.campaigns){if(c.status!=='running')continue;
  for(const l of leadsOf(c)){if(TERMINAL.has(l.state)||!l.outcome)continue;
   ops.push({at:Math.max(l.outcome.deadline,now),kind:'decision',label:(l.outcome.type==='connect'?'Acceptance decision':'Reply decision')+' \u00b7 '+(l.name||l.slug||''),who:(l.accountId&&(acc(l.accountId)||{}).name)||'',campaign:c.name});}}
 return {now,ops:ops.filter(o=>o.at&&o.at>=now-30000).sort((x,y)=>x.at-y.at).slice(0,60)}; /* v31: the bar groups by account, so it needs more than 12 */}
module.exports={THUMBS,pickWork,advance,start,stop,tick,view,connectStart,connectStatus,connectCode,connectCancel,finishAccount,reopenAccount,resumeAccount,deleteAccount,setLimits,collect,stopCollect,createList,listView,deleteList,saveCampaign,launchCampaign,setCampaignStatus,deleteCampaign,campaignView,campStats,queueReply,stats,rt,limitsOf,counters,connLeft,msgLeft,inWindow,contactedElsewhere,retryLeads,normSeq,allPathsEnded,treeOf,resolvePos,enterBranch,dueAt,upcomingOps};
