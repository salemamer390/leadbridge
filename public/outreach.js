(function(){
'use strict';
const $=(s,r)=>(r||document).querySelector(s),$$=(s,r)=>[...(r||document).querySelectorAll(s)];
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,body){const o=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Feed-Action':'1'},body:JSON.stringify(body)};const r=await fetch('/api/outreach'+path,o);const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Request failed');return j;}
function toast(m,ms){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),ms||3500);}
const COLS=['#7c5cd6','#0e9aa7','#d6845c','#3b82f6','#c0558a','#2e9e6b','#555'];
const col=n=>COLS[((n||'?').charCodeAt(0)+(n||'').length)%COLS.length];
const ini=n=>(n||'?').split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();
const splitH=h=>{h=String(h||'').trim();const m=h.match(/^(.*?)\s+(?:at|@|en|لدى|في)\s+(.+)$/i);return m?{t:m[1].trim(),c:m[2].trim()}:{t:h,c:''};};
const pimg=ph=>ph?`<img src="${esc(ph)}" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`:'';
const av=(n,sz,ph)=>`<span class="av2" style="background:${col(n)};width:${sz||26}px;height:${sz||26}px;position:relative;overflow:hidden">${esc(ini(n))}${pimg(ph)}</span>`;
const accPhoto=id=>(ST.accounts.find(a=>a.id===id)||{}).photo||'';
const dt=t=>t?new Date(t).toLocaleString('en-GB',{dateStyle:'short',timeStyle:'short'}):'';
let ST={accounts:[],lists:[],campaigns:[],tags:[]},route={page:'dashboard'},wiz=null;
const accName=id=>{const a=ST.accounts.find(a=>a.id===id);if(a)return a.name;const ar=(ST.accountsArchive||[]).find(x=>x.id===id);return ar?ar.name+' (deleted)':'(deleted)';};
// ---------- tooltips
const tip=$('#tip');
document.addEventListener('mouseover',e=>{const t=e.target.closest('[data-tip]');if(!t){tip.style.display='none';return;}tip.textContent=t.dataset.tip;tip.style.display='block';const r=t.getBoundingClientRect();tip.style.left=Math.min(innerWidth-270,Math.max(6,r.left+r.width/2-60))+'px';tip.style.top=(r.top>40?r.top-tip.offsetHeight-8:r.bottom+8)+'px';});
document.addEventListener('mouseout',e=>{if(!e.relatedTarget||!e.relatedTarget.closest||!e.relatedTarget.closest('[data-tip]'))tip.style.display='none';});
// ---------- overlay / drawer / modal
let busyUI=false;
function closeAll(){cnStop();$('#ov').classList.remove('show');$('#dr').classList.remove('show');$('#ov').innerHTML='';busyUI=false;}
function drawer(html){busyUI=true;$('#dr').innerHTML=html;$('#ov').innerHTML='';$('#ov').classList.add('show');$('#dr').classList.add('show');}
function modal(html,w){busyUI=true;$('#dr').classList.remove('show');$('#ov').innerHTML='<div class="mod" style="width:'+(w||420)+'px">'+html+'</div>';$('#ov').classList.add('show');}
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov')closeAll();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAll();});
// ---------- routing
function parse(){const h=location.hash.replace(/^#/,'')||'dashboard';const [p,id]=h.split('/');route={page:p,id};}
window.addEventListener('hashchange',()=>{parse();wiz=null;closeAll();render();});
function go(h){if(location.hash==='#'+h){parse();render();}else location.hash=h;}
async function refresh(){try{ST=await api('/state');}catch{}const b=$('#ubadge');if(ST.unread){b.textContent=ST.unread;b.classList.add('on');}else b.classList.remove('on');}
const pageActive=()=>route.page==='campaign'||route.page==='new-campaign'?'campaigns':route.page==='list'||route.page==='import'||route.page==='new-list'?'leads':route.page;
async function render(){
 await refresh();$$('.rl').forEach(a=>a.classList.toggle('act',a.dataset.go===pageActive()));
 const fn={dashboard:pDash,accounts:pAcc,leads:pLeads,list:pList,import:pImport,'new-list':pNewList,connections:pConn,campaigns:pCamps,campaign:pCamp,'new-campaign':pWiz,unibox:pUni}[route.page]||pDash;
 try{await fn();}catch(e){$('#root').innerHTML='<div class="pn" style="padding:30px">Error: '+esc(e.message)+'</div>';}}
const root=()=>$('#root');
const head=(t,extra)=>`<h1 class="pt">${t}${extra||''}<span class="shield"><i class="bi bi-shield"></i></span></h1>`;
const osel=(id,label,opts,style)=>`<div class="sel" style="height:37px;${style||''}"><span class="sl">${label}</span><i class="bi bi-chevron-down"></i><select class="ovsel" id="${id}">${opts}</select></div>`;
const opt=(v,l,cur)=>`<option value="${esc(v)}" ${String(cur)===String(v)?'selected':''}>${esc(l)}</option>`;
function smooth(pts){if(!pts.length)return '';let d='M'+pts[0][0]+' '+pts[0][1];for(let i=1;i<pts.length;i++){const [x0,y0]=pts[i-1],[x1,y1]=pts[i],mx=(x0+x1)/2;d+='C'+mx.toFixed(1)+' '+y0.toFixed(1)+' '+mx.toFixed(1)+' '+y1.toFixed(1)+' '+x1.toFixed(1)+' '+y1.toFixed(1);}return d;}
function chartSVG(s,keys,series){
 const mx=Math.max(1,...keys.flatMap(k=>series.map(sr=>(s.days[k]||{})[sr.key]||0)));const step=Math.max(1,Math.ceil(mx/4)),top=step*4;
 const X=i=>keys.length>1?52+i*(1128/(keys.length-1)):616,Y=v=>280-v/top*240;
 let g='<g font-size="10" fill="#444" font-family="Inter"><g stroke="#e3e6eb"><path d="M52 40H1190M52 100H1190M52 160H1190M52 220H1190M52 280H1190"></path></g>';
 for(let i=0;i<=4;i++){const v=top-i*step;g+=`<text x="${Math.max(20,48-String(v).length*5)}" y="${44+i*60}">${v}</text>`;}
 const lab=Math.min(6,keys.length);for(let j=0;j<lab;j++){const i=lab>1?Math.round(j*(keys.length-1)/(lab-1)):0;const d=new Date(keys[i]+'T12:00:00Z');g+=`<text x="${X(i)-14}" y="302">${String(d.getUTCDate()).padStart(2,'0')} ${d.toLocaleString('en-GB',{month:'short',timeZone:'UTC'})}</text>`;}
 g+='</g>';
 const first=series[0];const p0=keys.map((k,i)=>[X(i),Y((s.days[k]||{})[first.key]||0)]);
 g+=`<path d="${smooth(p0)}L${X(keys.length-1)} 280L52 280Z" fill="#c9d9f3" opacity=".7"></path>`;
 for(const sr of series)g+=`<path d="${smooth(keys.map((k,i)=>[X(i),Y((s.days[k]||{})[sr.key]||0)]))}" fill="none" stroke="${sr.color}" stroke-width="2.5"></path>`;
 return `<svg viewBox="0 0 1210 330" style="width:100%;margin-top:16px;height:300px;background:#fff;box-shadow:0 0 4px rgba(0,0,0,.08);border-radius:4px;padding-top:18px">${g}</svg>`;}
// ================= Dashboard
let dashQ={accountId:'',campaignId:'',days:30,tab:0};
async function pDash(){
 const from=dashQ.days?Date.now()-dashQ.days*864e5:0;
 const q=new URLSearchParams({accountId:dashQ.accountId,campaignId:dashQ.campaignId,from});const s=await api('/stats?'+q);
 const pct=(a,b)=>b?(a/b*100).toFixed(1)+'%':'0.0%';
 const keys=[];const n=Math.min(dashQ.days||30,60);for(let i=n-1;i>=0;i--)keys.push(new Date(Date.now()-i*864e5).toISOString().slice(0,10));
 const fmt=t=>new Date(t).toLocaleDateString('en-US');
 const rng=dashQ.days?fmt(Date.now()-dashQ.days*864e5)+' – '+fmt(Date.now()):'All time';
 const acc=ST.accounts.find(a=>a.id===dashQ.accountId),cmp=ST.campaigns.find(a=>a.id===dashQ.campaignId);
 root().innerHTML=head('Dashboard')+`<div class="pn" style="padding:20px 20px 30px;min-height:640px">
 <div class="d3"><div><div class="fl">Select senders:</div>${osel('dq-a',esc(acc?acc.name:'Select senders'),opt('','Select senders',dashQ.accountId)+ST.accounts.map(a=>opt(a.id,a.name,dashQ.accountId)).join(''))}</div><div><div class="fl">Select Campaign:</div>${osel('dq-c',esc(cmp?cmp.name:'Select target campaign'),opt('','Select target campaign',dashQ.campaignId)+ST.campaigns.map(a=>opt(a.id,a.name,dashQ.campaignId)).join(''))}</div><div><div class="fl">Enter a date range:</div><div class="sel" style="height:37px"><span class="sl">${rng}</span><i class="bi bi-calendar-event"></i><select class="ovsel" id="dq-d">${[[7,'Last 7 days'],[30,'Last 30 days'],[0,'All time']].map(([v,l])=>opt(v,l,dashQ.days)).join('')}</select></div></div></div>
 <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:13px;margin-top:14px">
 <div class="kp" data-tip="Connection requests actually sent"><b><i style="background:#4a7fd4"></i>Connections Sent</b><span class="n">${s.conn}</span></div>
 <div class="kp" data-tip="People who accepted, and the share of requests sent"><b><i style="background:#16b890"></i>Connections Accepted</b><span class="n">${s.accept}</span><em>${pct(s.accept,s.conn)}</em></div>
 <div class="kp" data-tip="Messages sent after acceptance and Unibox replies"><b><i style="background:#f5a03a"></i>Messages Sent</b><span class="n">${s.msg}</span></div>
 <div class="kp" data-tip="People who replied, and the share of messages sent"><b><i style="background:#9b59b6"></i>Message Replies</b><span class="n">${s.reply}</span><em>${pct(s.reply,s.msg)}</em></div>
 <div class="kp" data-tip="InMail is not available in this tool yet"><b><i style="background:#1fb0e0"></i>InMails Sent</b><span class="n">0</span></div>
 <div class="kp" data-tip="InMail is not available in this tool yet"><b><i style="background:#2b3544"></i>InMail Replies</b><span class="n">0</span><em>0.0%</em></div></div>
 ${chartSVG(s,keys,[{key:'conn',color:'#4a7fd4'},{key:'msg',color:'#f5a03a'},{key:'accept',color:'#16b890'},{key:'reply',color:'#9b59b6'}])}
 <div style="display:flex;margin-top:18px;font-size:11.5px;font-weight:600;text-align:center"><div id="dt0" style="width:50%;padding:0 0 14px;cursor:pointer;${dashQ.tab===0?'color:#0F223E;border-bottom:2px solid #0F223E':'color:#333'}">All-Time Stats: LinkedIn Sender</div><div id="dt1" style="width:50%;padding-bottom:14px;cursor:pointer;${dashQ.tab===1?'color:#0F223E;border-bottom:2px solid #0F223E':'color:#333'}">All-Time Stats: Campaigns</div></div>
 ${dashTable()}</div>`;
 $('#dq-a').onchange=e=>{dashQ.accountId=e.target.value;pDash();};$('#dq-c').onchange=e=>{dashQ.campaignId=e.target.value;pDash();};$('#dq-d').onchange=e=>{dashQ.days=Number(e.target.value);pDash();};
 $('#dt0').onclick=()=>{dashQ.tab=0;pDash();};$('#dt1').onclick=()=>{dashQ.tab=1;pDash();};}
function dashTable(){
 if(dashQ.tab===0){if(!ST.accounts.length)return '';return `<table class="at" style="width:100%"><thead><tr style="text-align:left"><th>LinkedIn Account</th><th>Connections Sent</th><th>Messages Sent</th></tr></thead><tbody>${ST.accounts.map(a=>`<tr><td><b>${esc(a.name)}</b></td><td>${a.sentTotal||0}</td><td>${a.msgTotal||0}</td></tr>`).join('')}</tbody></table>`;}
 if(!ST.campaigns.length)return '';return `<table class="at" style="width:100%"><thead><tr style="text-align:left"><th>Campaign</th><th>Connections Sent</th><th>Accepted</th><th>Replies</th></tr></thead><tbody>${ST.campaigns.map(c=>`<tr><td><b>${esc(c.name)}</b></td><td>${c.stats.sent}</td><td>${c.stats.accepted}</td><td>${c.stats.replied}</td></tr>`).join('')}</tbody></table>`;}
// ================= Accounts
const STATE={connected:['Connected','ok'],connecting:['Connecting','wait'],needs_check:['Needs check','bad']};
let aQ={text:'',st:'all'};
function dotsMenu(btn,items){const m=document.createElement('div');m.className='ddm';const r=btn.getBoundingClientRect();m.style.left=Math.max(6,r.right-190)+'px';m.style.top=(r.bottom+4)+'px';m.style.width='190px';items.forEach(([l,f,c])=>{const x=document.createElement('div');x.textContent=l;if(c)x.style.color=c;x.onclick=ev=>{ev.stopPropagation();m.remove();f();};m.append(x);});document.body.append(m);const rm=()=>{m.remove();document.removeEventListener('click',rm);};setTimeout(()=>document.addEventListener('click',rm),0);}
function pAcc(){
 const A=ST.accounts;const seats=Math.max(0,1-A.length);
 const F=A.filter(a=>(aQ.st==='all'||a.state===aQ.st)&&(!aQ.text||a.name.toLowerCase().includes(aQ.text.toLowerCase())));
 root().innerHTML=head('LinkedIn Accounts')+`<div class="ib"><i class="bi bi-info-circle"></i><span>The LinkedIn accounts are called <b>senders</b> when put in a campaign. Connect multiple LinkedIn sending accounts on one campaign to increase your daily sending volume.</span></div>
 <div class="pn" style="min-height:580px;padding:20px 0 0;position:relative"><div style="text-align:right;padding-right:27px;font-size:11px;font-weight:600;color:#2bb58f">${seats} seat${seats===1?'':'s'} available</div>
 ${A.length?`<div style="display:flex;align-items:center;padding:19px 24px 0 24px;justify-content:space-between"><div style="display:flex;gap:14px"><div class="sel" style="width:147px;height:37px;color:#999"><i class="bi bi-search me-2"></i><input class="bare" id="aq-t" placeholder="Search senders" value="${esc(aQ.text)}"></div><div class="sel" style="width:173px;height:37px"><span class="sl">${{all:'All',connected:'Connected',connecting:'Connecting',needs_check:'Needs check'}[aQ.st]}</span><i class="bi bi-chevron-down"></i><select class="ovsel" id="aq-s">${[['all','All'],['connected','Connected'],['connecting','Connecting'],['needs_check','Needs check']].map(([v,l])=>opt(v,l,aQ.st)).join('')}</select></div></div><span class="bb" id="a-new" style="height:38px;border-radius:5px"><i class="bi bi-linkedin"></i>Connect account</span></div>
 <table class="at" style="width:100%;margin-top:14px;border-top:1px solid #e6e9ee"><thead><tr style="text-align:left"><th style="padding-left:13px">LinkedIn Account</th><th>Status</th><th>Sending limits</th><th></th><th></th></tr></thead><tbody>${F.map(a=>{const L=a.limits;
 const stc=a.state==='connecting'?`<span style="color:#555;font-weight:600;font-size:11px"><i class="bi bi-arrow-left-right me-2"></i>Connecting <i class="bi bi-question-circle ms-1" style="color:#888"></i></span>`:a.halted||a.state==='needs_check'?`<span class="pill bad">Needs check</span><div class="er" style="margin-top:4px">${esc((a.halted||{}).reason||'')}</div>`:`<span class="cpl"><i class="bi bi-send me-1"></i>In ${a.campaigns} campaign${a.campaigns===1?'':'s'}</span>`;
 return `<tr${a.state==='connecting'?' style="background:#f6f7f9"':''}><td style="width:331px"><div style="display:flex;align-items:center">${av(a.name,24,a.photo)}<div style="line-height:1.25"><b style="font-weight:600;color:#222">${esc(a.name)}</b></div></div></td><td style="width:189px">${stc}</td>
 <td style="width:332px"><span class="lm"><i class="bi bi-link-45deg"></i> ${L.connPerDay}/day</span><span class="lm"><i class="bi bi-envelope"></i> ${L.msgPerDay}/day</span><span class="lm"><i class="bi bi-linkedin"></i> —</span></td>
 <td style="white-space:nowrap">${a.state==='connecting'?`<span class="bb btn-s" data-fin="${a.id}">Done, save account</span>`:`<span class="cfg" data-cfg="${a.id}"><i class="bi bi-gear"></i>Configure limits</span>`}</td><td style="text-align:right;width:40px"><i class="bi bi-three-dots-vertical" data-dots="${a.id}" style="cursor:pointer"></i></td></tr>`;}).join('')||'<tr><td colspan="5" style="text-align:center;padding:30px;color:#777">No senders match.</td></tr>'}</tbody></table>`:
 `<div style="text-align:right;padding:20px 24px 0 0"><span class="bb" id="a-new" style="height:38px;border-radius:5px"><i class="bi bi-linkedin"></i>Connect account</span></div>
 <div style="text-align:center;margin-top:68px"><div style="position:relative;width:132px;height:132px;margin:0 auto;border-radius:50%;background:#eef2fb"><div style="position:absolute;left:36px;top:20px;width:60px;height:60px;border-radius:50%;background:#fff"></div><div style="position:absolute;left:10px;top:86px;width:112px;height:30px;border-radius:50%;background:#fff"></div><div style="position:absolute;left:90px;top:88px;width:62px;height:62px;border-radius:50%;background:#0F223E;color:#fff;display:grid;place-items:center;font-size:26px"><i class="bi bi-link-45deg"></i></div></div>
 <div style="margin-top:56px;font-weight:700;font-size:14px;color:#222">You have no LinkedIn accounts yet.</div><div style="font-size:11px;font-weight:600;color:#555;margin-top:2px">Click on 'Connect account' to start.</div></div>`}</div>`;
 $('#a-new').onclick=()=>connectStart();
 const qt=$('#aq-t');if(qt){qt.oninput=e=>{aQ.text=e.target.value;const p=e.target.selectionStart;pAcc();const n=$('#aq-t');n.focus();n.selectionStart=n.selectionEnd=p;};$('#aq-s').onchange=e=>{aQ.st=e.target.value;pAcc();};}
 $$('[data-cfg]').forEach(b=>b.onclick=()=>cfgDrawer(b.dataset.cfg));
 $$('[data-fin]').forEach(b=>b.onclick=()=>finishAcc(b.dataset.fin));
 $$('[data-dots]').forEach(b=>b.onclick=e=>{e.stopPropagation();const a=ST.accounts.find(x=>x.id===b.dataset.dots);const it=[];
  if(a.state!=='connecting'||true)it.push(['Open window',async()=>{try{await api('/accounts/open',{id:a.id});toast('A Chrome window was opened for this account.');render();}catch(e){toast(e.message);}}]);
  if(a.halted)it.push(['Resume',async()=>{try{await api('/accounts/resume',{id:a.id});toast('Resumed.');render();}catch(e){toast(e.message,6000);}}]);
  if(a.state!=='connecting')it.push(['Configure limits',()=>cfgDrawer(a.id)]);
  if(a.state!=='connecting')it.push(['Setup schedule',()=>cfgDrawer(a.id,'sch')]);
  it.push(['Delete account',()=>delAcc(a),'#d03b34']);dotsMenu(b,it);});}
function delAcc(a){modal(`<div style="font-size:14px;font-weight:600;margin-bottom:10px">Delete ${esc(a.name)}?</div><div style="font-size:12px;line-height:1.7">This deletes the account and its own Chrome profile (sign-in and extensions). This cannot be undone.</div><div class="d-flex" style="gap:10px;margin-top:20px"><span class="bo" id="m-no" style="flex:1;justify-content:center">Cancel</span><span class="bb" id="m-yes" style="flex:1;justify-content:center;background:#d03b34">Delete permanently</span></div>`);$('#m-no').onclick=closeAll;$('#m-yes').onclick=async()=>{await api('/accounts/delete',{id:a.id});closeAll();render();};}
let cnPoll=null,cnId=null,cnUser='';
function cnStop(){if(cnPoll){clearInterval(cnPoll);cnPoll=null;}}
function connectStart(errMsg,user){
 cnStop();cnId=null;
 modal(`<div style="font-size:14px;font-weight:600;margin-bottom:14px">Connect LinkedIn account</div>
<div class="fl">LinkedIn username or email</div>
<input class="i" id="cn-u" autocomplete="off" spellcheck="false" value="${esc(user||'')}">
<div class="fl" style="margin-top:12px">Password</div>
<input class="i" id="cn-p" type="password" autocomplete="off">
<div class="er" id="cn-e">${esc(errMsg||'')}</div>
<div class="d-flex" style="gap:10px;margin-top:18px">
<span class="bo" id="cn-x" style="flex:1;justify-content:center">Cancel</span>
<span class="bb" id="cn-go" style="flex:2;justify-content:center">Continue</span>
</div>`,420);
 $('#cn-x').onclick=()=>{cnStop();closeAll();};
 $('#cn-u').onkeydown=e=>{if(e.key==='Enter')$('#cn-p').focus();};
 $('#cn-p').onkeydown=e=>{if(e.key==='Enter')$('#cn-go').click();};
 $('#cn-go').onclick=async()=>{
  const u=$('#cn-u').value.trim(),p=$('#cn-p').value;
  if(!u){$('#cn-e').textContent='Enter your LinkedIn username or email.';return;}
  if(!p){$('#cn-e').textContent='Enter your password.';return;}
  $('#cn-go').classList.add('dis');
  try{const a=await api('/accounts/connect',{username:u,password:p});$('#cn-p').value='';connectCode(a.id,u);}
  catch(e){$('#cn-p').value='';$('#cn-e').textContent=e.message;$('#cn-go').classList.remove('dis');}
 };
 setTimeout(()=>{const f=$('#cn-u');if(!f)return;(f.value?$('#cn-p'):f).focus();},60);
}
function connectCode(id,user){
 cnStop();cnId=id;cnUser=user||'';
 modal(`<div id="cv-t" style="font-size:14px;font-weight:600;margin-bottom:14px">Verification code</div>
<div id="cv-box">
<div class="fl">Enter the code</div>
<input class="i" id="cv-c" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" style="letter-spacing:2px">
</div>
<div class="er" id="cv-e"></div>
<div id="cv-ok" style="display:none;font-size:13px;font-weight:600;color:#1a7f37">Signed in</div>
<div id="cv-step" style="display:none;font-size:12.5px;font-weight:600;color:#444"></div>
<div class="d-flex" style="gap:10px;margin-top:18px">
<span class="bo" id="cv-x" style="flex:1;justify-content:center">Close</span>
<span class="bb" id="cv-go" style="flex:2;justify-content:center">Continue</span>
</div>`,420);
 const c=$('#cv-c');
 if(c)c.oninput=e=>{e.target.value=String(e.target.value).replace(/\s+/g,'').replace(/[^0-9]/g,'').slice(0,8);};
 $('#cv-x').onclick=()=>{cnStop();closeAll();render();};
 $('#cv-go').onclick=async()=>{
  const b=$('#cv-go');
  if(b.dataset.retry){b.dataset.retry='';b.textContent='Continue';const st=$('#cv-step');if(st)st.style.display='none';const tt=$('#cv-t');if(tt)tt.textContent='Verification code';const x=$('#cv-x');if(x)x.style.flex='1';cnStop();cnPoll=setInterval(cnCheck,1500);return;}
  const code=String(c?c.value:'').replace(/\s+/g,'');
  if(!/^\d{4,8}$/.test(code)){$('#cv-e').textContent='Enter the 4 to 8 digit code.';return;}
  b.classList.add('dis');
  try{const s=await api('/accounts/connect/code',{id:cnId,code});cnApply(s);}catch(e){$('#cv-e').textContent=e.message;b.classList.remove('dis');}
 };
 cnPoll=setInterval(cnCheck,1500);
 setTimeout(()=>{if($('#cv-c'))$('#cv-c').focus();},60);
}
async function cnCheck(){
 if(!cnId)return;
 try{const s=await api('/accounts/connect/status?id='+encodeURIComponent(cnId));cnApply(s);}catch(e){}
}
function cnApply(s){
 if(!s)return;
 if(s.state==='signedin'){
  cnStop();cnId=null;
  const box=$('#cv-box');if(box)box.style.display='none';
  const ok=$('#cv-ok');if(ok)ok.style.display='block';
  const go=$('#cv-go');if(go)go.style.display='none';
  const tt=$('#cv-t');if(tt)tt.textContent='Connect LinkedIn account';
  const x=$('#cv-x');if(x){x.textContent='Close';x.style.flex='2';}
  setTimeout(()=>{closeAll();render();},1200);
  return;
 }
 if(s.state==='code'){const box=$('#cv-box');if(box)box.style.display='block';return;}
 if(s.state==='challenge'){
  cnStop();
  const box=$('#cv-box');if(box)box.style.display='none';
  const tt=$('#cv-t');if(tt)tt.textContent='Connect LinkedIn account';
  const st=$('#cv-step');if(st){st.textContent='LinkedIn needs you to finish signing in yourself.';st.style.display='block';}
  const go=$('#cv-go');if(go){go.textContent='Check again';go.dataset.retry='1';go.classList.remove('dis');}
  return;
 }
 if(s.state==='error'||s.state==='closed'){
  cnStop();
  const msg=s.state==='error'?(s.message||'LinkedIn did not accept the sign-in.'):'Sign-in did not finish.';
  const id=cnId,user=cnUser;cnId=null;
  api('/accounts/connect/cancel',{id}).catch(()=>{}).then(()=>{connectStart(msg,user);});
 }
}
async function finishAcc(id,inModal){const b=$('#cm-ok');if(b)b.classList.add('dis');try{await api('/accounts/finish',{id});closeAll();toast('Account saved.');}catch(e){if(inModal){$('#cm-err').textContent=e.message;if(b)b.classList.remove('dis');return;}toast(e.message,7000);}render();}
function cfgDrawer(id,view){
 const a=ST.accounts.find(x=>x.id===id);if(!a)return;view=view||'lim';
 const ini=a.name.split(/\s+/).map(w=>w[0]||'').join('').slice(0,2).toUpperCase();
 const hd=`<span class="av2" style="background:#6b7280;width:42px;height:42px;font-size:13px;margin-right:10px;position:relative;overflow:hidden">${esc(ini)}${pimg(a.photo)}</span>${esc(a.name)}`;
 const others=ST.accounts.filter(x=>x.id!==id);
 const pick=`<div class="fl" style="margin-top:6px">Apply settings to other senders</div><div class="sel" id="ap-sel" style="width:267px;height:37px;cursor:pointer"><span id="ap-lbl">Select senders</span><i class="bi bi-chevron-down"></i></div><div id="ap-list" style="display:none;width:267px;border:1px solid #dfe3ea;border-radius:6px;margin-top:4px;padding:6px 10px;font-size:12px;background:#fff">${others.length?others.map(x=>`<label class="cb2"><input type="checkbox" class="ap" value="${x.id}">${esc(x.name)}</label>`).join(''):'<div style="color:#777;padding:4px 0">No other senders.</div>'}</div>`;
 const bindPick=()=>{$('#ap-sel').onclick=()=>{const l=$('#ap-list');l.style.display=l.style.display==='none'?'block':'none';};$$('.ap').forEach(c=>c.onchange=()=>{const n=$$('.ap:checked').length;$('#ap-lbl').textContent=n?n+' selected':'Select senders';});};
 if(view==='lim'){
  const L=a.limits;
  const sl=(k,label,val,real)=>`<div style="position:relative;height:75px" data-k="${k}"><div class="t" style="font-size:11.5px;font-weight:600">${label}</div><div class="sld" style="margin-top:20px;width:calc(100% - 96px)"><i style="width:${val/40*100}%"></i><u style="left:${val/40*100}%"></u></div><div class="nb" style="top:15px;width:78px;right:0"><input class="bare" type="number" min="0" max="40" value="${val}" style="width:100%;border:0;outline:0;font-size:12px;background:transparent"></div></div>`;
  drawer(`<div style="height:56px;padding:15px 20px 0 20px;display:flex;align-items:center;justify-content:space-between"><div style="display:flex;align-items:center;font-size:11.5px;font-weight:600">${hd}</div><span class="cfg" id="go-sch" style="width:162px;cursor:pointer">Go to sender schedule</span></div>
  <div style="padding:0 20px">${pick}
  <div style="margin-top:14px;border:2px solid #0F223E;border-radius:6px;background:#e9eef5;padding:20px;font-size:11.5px;color:#0F223E;line-height:1.6"><b>Note:</b> The numbers below may vary based on your account's health and activities on other campaigns. We do this to keep your accounts safe.</div>
  <div style="margin-top:12px">${sl('followPerDay','Max Follows/day',Math.min(40,L.followPerDay==null?40:L.followPerDay))}${sl('msgPerDay','Max Messages/day',Math.min(40,L.msgPerDay))}${sl('inmailPerDay','Max InMail Messages/day',Math.min(40,L.inmailPerDay==null?40:L.inmailPerDay))}${sl('connPerDay','Max Connection Requests/day',Math.min(40,L.connPerDay))}${sl('viewPerDay','Max Profile Views/day',Math.min(40,L.viewPerDay==null?40:L.viewPerDay))}${sl('likePerDay','Max Post Likes/day',Math.min(40,L.likePerDay==null?40:L.likePerDay))}</div>
  <div class="er" id="cf-err"></div><div style="text-align:right;margin:10px 0 24px"><span class="bb" id="cf-save" style="height:36px;width:107px;justify-content:center">Save</span></div></div>`);
  bindPick();$('#go-sch').onclick=()=>cfgDrawer(id,'sch');
  $$('#dr .sld').forEach(s=>{const f=s.querySelector('i'),k=s.querySelector('u'),inp=s.parentElement.querySelector('input');let dn=0;
   const set=v=>{v=Math.max(0,Math.min(40,Math.round(v)));const p=v/40*100;f.style.width=p+'%';k.style.left=p+'%';inp.value=v;};
   const mv=e=>{const r=s.getBoundingClientRect();set((e.clientX-r.left)/r.width*40);};
   s.addEventListener('pointerdown',e=>{dn=1;s.setPointerCapture(e.pointerId);mv(e);});s.addEventListener('pointermove',e=>{if(dn)mv(e);});s.addEventListener('pointerup',()=>dn=0);
   inp.oninput=()=>{const v=parseInt(inp.value);if(!isNaN(v)){const p=Math.max(0,Math.min(40,v))/40*100;f.style.width=p+'%';k.style.left=p+'%';}};});
  $('#cf-save').onclick=async()=>{const val=k=>Math.max(0,Math.min(40,+$(`[data-k="${k}"] input`).value||0));
   const body={id,connPerDay:val('connPerDay'),msgPerDay:val('msgPerDay'),weekly:L.weekly,gapMin:L.gapMin,followPerDay:val('followPerDay'),viewPerDay:val('viewPerDay'),likePerDay:val('likePerDay'),inmailPerDay:val('inmailPerDay'),schedule:a.schedule};
   try{await api('/accounts/limits',body);const t=$$('.ap:checked').map(x=>x.value);if(t.length)await api('/accounts/apply-limits',{...body,targets:t});closeAll();toast('Saved.');render();}catch(e){$('#cf-err').textContent=e.message;}};
  return;}
 // schedule view
 const S=JSON.parse(JSON.stringify(a.schedule));const days=[[1,'Monday'],[2,'Tuesday'],[3,'Wednesday'],[4,'Thursday'],[5,'Friday'],[6,'Saturday']];
 const tz=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g,' ');}catch(e){return 'Local time';}})();
 const pad=n=>String(n).padStart(2,'0');
 const row=([d,n])=>{const s=S[d];return `<div style="position:relative;height:87px;padding:0 0 0 7px" data-d="${d}"><div class="t" style="font-size:11.5px;font-weight:600">${n} Schedule</div><div style="position:absolute;left:0;top:28px"><input type="checkbox" class="sc-on" ${s.on?'checked':''}></div><div style="position:absolute;left:34px;top:34px;width:calc(100% - 162px);border-top:2px dotted #3b82d6"></div><div class="trk" style="position:absolute;left:34px;top:34px;width:calc(100% - 162px);height:0"><u class="k0" style="position:absolute;left:${s.from/24*100}%;top:-6px;width:12px;height:12px;border:2px solid #0F223E;border-radius:50%;background:#fff;margin-left:-6px;cursor:grab;touch-action:none"></u><u class="k1" style="position:absolute;left:${s.to/24*100}%;top:-6px;width:12px;height:12px;border:2px solid #0F223E;border-radius:50%;background:#fff;margin-left:-6px;cursor:grab;touch-action:none"></u></div><div style="position:absolute;left:23px;top:46px;width:calc(100% - 140px);font-size:10px;color:#666;display:flex;justify-content:space-between"><span>0 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>12 AM</span></div><div class="nb" style="width:113px;top:22px;justify-content:center"><span class="rg">${pad(s.from)}:00 - ${pad(s.to)}:00</span></div></div>`;};
 drawer(`<div style="height:52px;padding:0 20px 0 19px;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:600;border-bottom:1px solid #eee"><span style="margin-left:4px">Setup sender schedule</span><i class="bi bi-x-lg" id="dr-x" style="cursor:pointer"></i></div>
 <div style="padding:0 20px"><div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px"><div style="display:flex;align-items:center;font-size:11.5px;font-weight:600">${hd}</div><span class="cfg" id="go-lim" style="width:138px;cursor:pointer">Go to sender limits</span></div>
 ${pick}<div class="sel" style="width:267px;height:37px;margin-top:12px"><span>${esc(tz)}</span><i class="bi bi-chevron-down"></i></div>
 <div style="margin-top:14px">${days.map(row).join('')}</div><div class="er" id="cf-err"></div></div>`);
 bindPick();$('#dr-x').onclick=closeAll;$('#go-lim').onclick=()=>cfgDrawer(id,'lim');
 let tm=null;const save=()=>{clearTimeout(tm);tm=setTimeout(async()=>{const body={id,connPerDay:a.limits.connPerDay,msgPerDay:a.limits.msgPerDay,weekly:a.limits.weekly,gapMin:a.limits.gapMin,followPerDay:a.limits.followPerDay,viewPerDay:a.limits.viewPerDay,likePerDay:a.limits.likePerDay,inmailPerDay:a.limits.inmailPerDay,schedule:S};
  try{await api('/accounts/limits',body);a.schedule=JSON.parse(JSON.stringify(S));const t=$$('.ap:checked').map(x=>x.value);if(t.length)await api('/accounts/apply-limits',{...body,targets:t});}catch(e){$('#cf-err').textContent=e.message;}},500);};
 $$('#dr [data-d]').forEach(r=>{const d=r.dataset.d,s=S[d],tr=r.querySelector('.trk'),k=[r.querySelector('.k0'),r.querySelector('.k1')],rg=r.querySelector('.rg');
  const draw=()=>{k[0].style.left=s.from/24*100+'%';k[1].style.left=s.to/24*100+'%';rg.textContent=pad(s.from)+':00 - '+pad(s.to)+':00';};
  r.querySelector('.sc-on').onchange=e=>{s.on=e.target.checked;save();};
  k.forEach((kn,i)=>{let dn=0;kn.addEventListener('pointerdown',e=>{dn=1;kn.setPointerCapture(e.pointerId);});kn.addEventListener('pointermove',e=>{if(!dn)return;const b=tr.getBoundingClientRect();let h=Math.round((e.clientX-b.left)/b.width*24);h=Math.max(0,Math.min(24,h));if(i===0)s.from=Math.min(h,s.to-1);else s.to=Math.max(h,s.from+1);draw();});kn.addEventListener('pointerup',()=>{dn=0;save();});});});
}
// ================= Leads
let lQ={text:'',type:'all',used:'all'},lPage=0;
const inCamps=l=>ST.campaigns.filter(c=>c.listId===l.id&&c.status!=='cancelled').length;
const fdate=t=>t?new Date(t).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'medium'}):'';
function pLeads(){
 let L=ST.lists.filter(l=>(!lQ.text||l.name.toLowerCase().includes(lQ.text.toLowerCase()))&&(lQ.used==='all'||(lQ.used==='in'?inCamps(l)>0:inCamps(l)===0)));
 const pages=Math.max(1,Math.ceil(L.length/10));if(lPage>=pages)lPage=0;const rows=L.slice(lPage*10,lPage*10+10);
 root().innerHTML=head('Leads')+`<div class="pn" style="padding:13px 13px 0;min-height:620px"><div style="display:flex;gap:8px;align-items:center"><div class="fi" style="width:214px;margin:0;padding-left:14px"><i class="bi bi-search" style="color:#555"></i><input class="bare" id="ls-q" placeholder="Search lists" value="${esc(lQ.text)}"></div>
 <div class="fi" style="width:159px;margin:0;color:#444;position:relative"><i class="bi bi-file-earmark-text"></i><span>List type: ${lQ.type==='all'?'All':'LinkedIn Search Bar'}</span><i class="bi bi-chevron-down" style="margin-left:auto;color:#222"></i><select class="ovsel" id="ls-t">${opt('all','List type: All',lQ.type)}${opt('search','List type: LinkedIn Search Bar',lQ.type)}</select></div>
 <div class="fi" style="width:200px;margin:0;color:#333;font-weight:500;position:relative"><span>${{all:'Used in campaign',in:'In campaign',out:'Not in campaign'}[lQ.used]}</span><i class="bi bi-chevron-down" style="margin-left:auto;color:#222"></i><select class="ovsel" id="ls-u">${opt('all','Used in campaign',lQ.used)}${opt('in','In campaign',lQ.used)}${opt('out','Not in campaign',lQ.used)}</select></div>
 <span class="bb ms-auto" id="ls-add" style="width:123px;height:37px;justify-content:center"><i class="bi bi-plus-lg"></i> Add leads</span></div>
 <div style="margin:14px -13px 0"><div class="lt"><div style="width:507px;padding-left:1px">List Name</div><div style="width:340px">Status</div><div>Leads</div></div><div>${rows.map(l=>{const n=inCamps(l);return `<div class="lrow" data-l="${l.id}" style="cursor:pointer"><div style="width:507px;display:flex;align-items:center;gap:14px"><i class="bi bi-person" style="color:#777;font-size:15px"></i><div>${esc(l.name)}<small>${fdate(l.createdAt)}</small></div></div><div style="width:340px;white-space:nowrap"><span class="bgd ${n?'':'n'}">${n?'In '+n+' campaign'+(n===1?'':'s'):'Not in campaign'}</span> ${listPill(l,true)}</div><div style="width:200px;color:#444;font-size:11.5px"><i class="bi bi-person" style="margin-right:7px"></i>${l.count}</div><i class="bi bi-three-dots-vertical ms-auto" data-ld="${l.id}" style="font-size:14px;margin-right:10px"></i></div>`;}).join('')||'<div style="text-align:center;color:#777;padding:60px 0;border-top:1px solid #eef1f4">No lists yet. Press Add leads to import people from a LinkedIn search.</div>'}</div></div>
 <div class="d-flex align-items-center" style="height:46px;font-size:11.5px;color:#444;padding-left:1px"><span>Showing <b>${L.length?lPage*10+1:0}-${Math.min(L.length,lPage*10+10)}</b> of ${L.length}</span>${lPage>0?'<span class="ms-auto bo" id="ls-prev" style="height:30px;padding:0 14px;font-size:11px;margin-right:8px">Prev</span><span class="bo" id="ls-next" style="height:30px;padding:0 14px;font-size:11px">Next</span>':'<span class="ms-auto bo" id="ls-next" style="height:30px;padding:0 14px;font-size:11px">Next</span>'}</div></div>`;
 $('#ls-add').onclick=()=>go('import');
 $('#ls-q').oninput=e=>{lQ.text=e.target.value;lPage=0;const p=e.target.selectionStart;pLeads();const n=$('#ls-q');n.focus();n.selectionStart=n.selectionEnd=p;};
 $('#ls-t').onchange=e=>{lQ.type=e.target.value;lPage=0;pLeads();};$('#ls-u').onchange=e=>{lQ.used=e.target.value;lPage=0;pLeads();};
 const nx=$('#ls-next');nx.onclick=()=>{if(lPage<pages-1){lPage++;pLeads();}};const pv=$('#ls-prev');if(pv)pv.onclick=()=>{lPage--;pLeads();};
 $$('[data-l]').forEach(r=>r.onclick=e=>{if(e.target.closest('[data-ld]'))return;go('list/'+r.dataset.l);});
 $$('[data-ld]').forEach(b=>b.onclick=e=>{e.stopPropagation();const id=b.dataset.ld;dotsMenu(b,[['Open list',()=>go('list/'+id)],['Delete list',async()=>{if(!confirm('Delete this list?'))return;try{await api('/lists/delete',{id});render();}catch(e){toast(e.message,5000);}},'#d03b34']]);});}
function listPill(l,quiet){if(l.job&&l.job.running)return `<span class="pill blue">Collecting… page ${l.job.page} (+${l.job.added})</span>`;if(l.status==='error')return '<span class="pill bad">Stopped</span>';if(quiet)return l.done?'':(l.status==='more'?'<span class="pill pur">Batch collected, more available</span>':'');if(l.done)return '<span class="pill ok">All collected</span>';if(l.status==='more')return '<span class="pill pur">Batch collected, more available</span>';return '<span class="pill mut">New</span>';}
// import methods page
const IMPORT_M=['LinkedIn Search Bar','Sales Navigator (Leads)','LinkedIn Recruiter','LinkedIn Event (Attendees)','LinkedIn Post (Reactors)','Import from CSV','LinkedIn search bar (Companies)','Sales Navigator (Accounts)'];
function pImport(){
 root().innerHTML=head('<i class="bi bi-chevron-left bk" id="im-b"></i>Leads')+window.LB_IMPORT_HTML;
 $('#im-b').onclick=()=>go('leads');let m=0;
 $$('.mi').forEach(x=>x.onclick=()=>{m=+x.dataset.m;$$('.mi').forEach(y=>y.classList.toggle('on',y===x));$('#ls-mt').textContent=m===5?'Import from CSV':'Import from '+IMPORT_M[m].replace(/^Import from /,'');});
 $('#ls-cont').onclick=()=>{if(m!==0)return toast('Only "LinkedIn Search Bar" is available in this tool for now.',4500);go('new-list');};}
// new list form
let nlQ={name:'',acc:'',url:'',tab:0};
function pNewList(){
 const ok=ST.accounts.filter(a=>a.state==='connected'&&!a.halted);if(!nlQ.acc||!ok.some(a=>a.id===nlQ.acc))nlQ.acc=ok[0]?ok[0].id:'';
 const sa=ok.find(a=>a.id===nlQ.acc);
 root().innerHTML=head('<i class="bi bi-chevron-left bk" id="nl-b"></i>Leads')+`<div class="pn" style="min-height:640px;padding:0"><div style="display:flex;align-items:center;height:56px;padding:0 16px;border-bottom:1px solid #eef1f4;font-size:12.5px;font-weight:700"><span class="lii" style="width:26px;height:26px;font-size:24px;margin-right:10px"><i class="bi bi-linkedin"></i></span><span>Import from LinkedIn search bar</span></div>
 <div style="display:flex;gap:28px;padding:0 16px;height:52px;border-bottom:1px solid #eef1f4;font-size:10.5px;font-weight:600;color:#555;align-items:flex-end"><div class="ftab ${nlQ.tab===0?'on':''}" data-t="0" style="${nlQ.tab===0?'color:#0F223E;border-bottom:2px solid #0F223E;':''}height:40px;padding:12px 4px 0;cursor:pointer"><i class="bi bi-link-45deg" style="margin-right:7px"></i>Extract from URL</div><div class="ftab ${nlQ.tab===1?'on':''}" data-t="1" style="${nlQ.tab===1?'color:#0F223E;border-bottom:2px solid #0F223E;':''}height:40px;padding:12px 4px 0;cursor:pointer"><i class="bi bi-gear-wide" style="margin-right:7px"></i>Search by keyword</div></div>
 <div style="padding:19px 16px 0">${nlQ.tab===1?'<div class="note" style="margin-bottom:14px">Search by keyword is not available in this tool yet. Use Extract from URL.</div>':''}<div class="fi"><input class="bare" id="nl-n" placeholder="Enter your list name" value="${esc(nlQ.name)}" style="padding-left:21px"></div>
 <div class="fi" style="color:#555;font-weight:500;position:relative"><i class="bi bi-person-circle" style="font-size:13px;color:#333"></i><span>${sa?esc(sa.name):'No connected account'}</span><i class="bi bi-chevron-down" style="margin-left:auto;color:#222"></i><select class="ovsel" id="nl-a">${ok.map(a=>opt(a.id,a.name,nlQ.acc)).join('')||'<option value="">No connected account</option>'}</select></div>
 <div style="font-size:11.5px;font-weight:700;color:#222;margin:24px 0 14px">Search Query</div><div class="fi"><i class="bi bi-link-45deg" style="font-size:13px"></i><input class="bare" id="nl-u" dir="ltr" placeholder="Enter search URL" value="${esc(nlQ.url)}"></div>
 <div class="fi" style="color:#555;font-weight:500;position:relative"><i class="bi bi-building" style="font-size:12px"></i><span>Company list (optional)</span><i class="bi bi-chevron-down" style="margin-left:auto;color:#222"></i><select class="ovsel" id="nl-c"><option>Company list (optional)</option></select></div>
 <div class="er" id="nl-e"></div><div style="font-size:11px;color:#666;margin-top:6px;line-height:1.6">The tool opens the link and only reads the people on it. It does not search by itself. It collects only people who have a Connect button, 500 new per batch.</div>
 <div style="text-align:right;margin-top:20px"><span class="bg" id="nl-go" style="width:167px;height:37px;justify-content:space-between">Start importing <i class="bi bi-chevron-right" style="font-size:10px"></i></span></div></div></div>`;
 const sync=()=>{const g=$('#nl-go');const on=nlQ.tab===0&&nlQ.name.trim()&&nlQ.url.trim()&&nlQ.acc;g.style.opacity=on?1:.45;g.style.pointerEvents=on?'auto':'none';};sync();
 $('#nl-b').onclick=()=>go('import');
 $('#nl-n').oninput=e=>{nlQ.name=e.target.value;sync();};$('#nl-u').oninput=e=>{nlQ.url=e.target.value;sync();};$('#nl-a').onchange=e=>{nlQ.acc=e.target.value;pNewList();};
 $$('.ftab').forEach(x=>x.onclick=()=>{nlQ.tab=+x.dataset.t;pNewList();});
 $('#nl-go').onclick=async()=>{try{const l=await api('/lists/create',{name:nlQ.name,accountId:nlQ.acc,url:nlQ.url});await api('/lists/collect',{id:l.id});nlQ={name:'',acc:'',url:'',tab:0};go('list/'+l.id);}catch(e){$('#nl-e').textContent=e.message;}};}
let listPage=0;
async function pList(){
 const l=await api('/lists/'+route.id);const run=l.job&&l.job.running;const per=50,pages=Math.max(1,Math.ceil(l.leads.length/per));if(listPage>=pages)listPage=pages-1;
 const rows=l.leads.filter(x=>!lsQ||(x.name+' '+x.headline).toLowerCase().includes(lsQ.toLowerCase()));const shown=rows.slice(listPage*per,listPage*per+per);
 root().innerHTML=head(`<i class="bi bi-chevron-left bk" id="l-back"></i><span>${esc(l.name)}</span><i class="bi bi-pencil-square ms-3" style="font-size:12px;color:#444"></i>`)+`<div class="pn" style="padding:24px 0 0;min-height:640px;overflow:hidden"><div style="display:flex;border-top:1px solid #f0f2f4;border-bottom:1px solid #eef1f4;min-height:139px"><div style="flex:1;padding:27px 16px 0;position:relative"><div style="display:flex;justify-content:space-between"><div style="font-size:13px;font-weight:700;width:215px;line-height:1.9"><span class="lii" style="width:20px;height:20px;font-size:18px"><i class="bi bi-linkedin"></i></span> Import from LinkedIn Search Bar</div>${run?'<span class="bo" id="l-win" style="height:37px;padding:0 12px;margin-right:10px;font-size:11px"><i class="bi bi-window"></i> Show Chrome window</span><span class="bb" id="l-stop" style="width:149px;height:37px;justify-content:center;margin-right:30px;font-weight:500;font-size:11px">Stop importing <i class="bi bi-x"></i></span>':(l.done?'':'<span class="bb" id="l-more" style="width:149px;height:37px;justify-content:center;margin-right:30px;font-weight:500;font-size:11px">Import more <i class="bi bi-plus-lg"></i></span>')}</div>
 ${run?`<div class="pb" style="margin:14px 36px 0 0"><i></i></div><div style="font-size:11px;color:#555;margin-top:8px">Collecting page ${l.job.page}. Current batch: ${l.job.added} of 500 · duplicates ${l.job.dups}</div>`:`<div style="font-size:11.5px;color:#555;margin-top:16px;line-height:1.7"><b>${l.count}</b> leads · skipped <b>${l.skipped}</b> cards without a Connect button${l.lastBatch?` · last batch: +${l.lastBatch.added} new, ${l.lastBatch.dups} duplicates, ${l.lastBatch.skipped} without Connect`:''}${l.done?'<br><b style="color:#1d8a58">No more users / All collected</b>':''}</div>`}
 ${l.error?`<div class="er">${esc(l.error)}</div>`:''}</div>
 <div style="width:424px;border-left:1px solid #eef1f4;padding:27px 22px"><div style="font-size:13px;font-weight:700;margin-bottom:14px">Details</div><div style="display:flex;gap:56px;font-size:11px;font-weight:600;color:#555"><div>Accounts:<div style="margin-top:7px"><span class="chp">${esc(accName(l.accountId))}</span></div></div><div>Search url:<div style="margin-top:7px"><a class="chp" href="${esc(l.url||'#')}" target="_blank" rel="noopener" style="text-decoration:none"><i class="bi bi-link-45deg"></i> Go to link</a></div></div></div></div></div>
 ${l.leads.length?`<div class="d-flex align-items-center" style="gap:8px;padding:12px 13px"><div class="fi" style="width:214px;margin:0;padding-left:14px;height:35px"><i class="bi bi-search" style="color:#555"></i><input class="bare" id="lq-t" placeholder="Search leads" value="${esc(lsQ)}"></div><span class="bo" id="l-csv" style="height:35px;font-weight:400;font-size:10.5px;width:135px;justify-content:center"><i class="bi bi-download"></i> Export to CSV</span><span class="bo" data-vis="1" style="height:35px;font-weight:400;font-size:10.5px;width:136px;justify-content:center"><i class="bi bi-send"></i> Export to CRM</span><span class="bo" data-vis="1" style="height:35px;font-weight:400;font-size:10.5px;width:121px;justify-content:center"><i class="bi bi-upload"></i> Import CSV</span><span class="bo ms-auto" data-vis="1" style="height:35px;font-weight:400;font-size:10.5px;width:133px;justify-content:center;margin-right:5px"><i class="bi bi-gear"></i> Edit Columns</span></div>
 <div class="tbw"><div class="lh"><div style="width:381px;padding-left:13px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>Full Name <i class="bi bi-info-circle" style="margin-left:6px;color:#777"></i></div><div style="width:141px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>Headline <i class="bi bi-info-circle" style="margin-left:5px;color:#777"></i></div><div style="width:149px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>Job Title <i class="bi bi-info-circle" style="margin-left:5px;color:#777"></i></div><div style="width:143px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>Company <i class="bi bi-info-circle" style="margin-left:5px;color:#777"></i></div><div style="width:146px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>Location <i class="bi bi-info-circle" style="margin-left:5px;color:#777"></i></div><div style="width:160px">Email Address</div><div style="width:160px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>LinkedIn URL</div><div style="width:80px"><i class="bi bi-linkedin" style="color:#0a66c2;margin-right:7px"></i>About</div></div>
 ${shown.map(x=>{const hd=splitH(x.headline);return `<div class="lr2"><div style="width:381px;padding-left:13px;display:flex;align-items:center;gap:10px"><span style="width:22px;height:22px;border-radius:50%;background:${col(x.name)}33;color:#555;font-size:9px;display:grid;place-items:center;position:relative;overflow:hidden;flex-shrink:0">${esc(ini(x.name)[0]||'')}${pimg(x.photo)}</span>${esc(x.name)}</div><div style="width:141px" title="${esc(x.headline)}">${esc(x.headline)||'/'}</div><div style="width:149px" title="${esc(hd.t)}">${esc(hd.t)||'/'}</div><div style="width:143px" title="${esc(hd.c)}">${esc(hd.c)||'/'}</div><div style="width:146px">${esc(x.location)||'/'}</div><div style="width:160px"><span class="fe" data-vis="1"><i class="bi bi-envelope"></i> Find email</span></div><div style="width:160px"><a href="${esc(x.url)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">${esc(x.url).slice(0,22)}… <i class="bi bi-box-arrow-up-right" style="font-size:9px"></i></a></div><div style="width:80px">/</div></div>`;}).join('')}</div>
 <div class="d-flex align-items-center" style="padding:12px 16px;font-size:11.5px;gap:12px"><span>Showing <b>${rows.length?listPage*per+1:0}-${Math.min(rows.length,listPage*per+per)}</b> of ${rows.length}</span><span class="bo btn-s ms-auto ${listPage>0?'':'dis'}" id="l-prev">Prev</span><span class="bo btn-s ${listPage<pages-1?'':'dis'}" id="l-next">Next</span></div>`
 :`<div style="text-align:center;margin-top:50px"><div style="width:160px;height:110px;margin:0 auto 14px;position:relative">${[[18,0],[50,36],[8,72]].map(([x,y])=>`<div style="position:absolute;left:${x}px;top:${y}px;width:100px;height:36px;border-radius:5px;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.12)"><i style="position:absolute;left:8px;top:11px;width:13px;height:13px;border-radius:50%;background:#0F223E"></i><i style="position:absolute;left:30px;top:10px;width:54px;height:4px;background:#8fb8ee"></i><i style="position:absolute;left:30px;top:20px;width:38px;height:4px;background:#d7e4f7"></i></div>`).join('')}</div><div style="font-weight:700;font-size:12px;margin-top:22px">No Leads found</div><div style="font-size:10px;color:#555;margin-top:6px">Once we fetch them, they'll show up here.</div></div>`}</div>`;
 $('#l-back').onclick=()=>go('leads');
 const pv=$('#l-prev'),nx=$('#l-next');if(pv){pv.onclick=()=>{if(listPage>0){listPage--;pList();}};nx.onclick=()=>{if(listPage<pages-1){listPage++;pList();}};}
 const m=$('#l-more');if(m)m.onclick=async()=>{try{await api('/lists/collect',{id:l.id});pList();}catch(e){toast(e.message,6000);}};
 const wn=$('#l-win');if(wn)wn.onclick=async()=>{try{await api('/accounts/open',{id:l.accountId});toast('The Chrome window was brought to the front.');}catch(e){toast(e.message);}};
 const s=$('#l-stop');if(s)s.onclick=async()=>{await api('/lists/stop',{id:l.id});toast('It will stop after the current page.');};
 const q=$('#lq-t');if(q)q.oninput=e=>{lsQ=e.target.value;listPage=0;const p=e.target.selectionStart;pList().then(()=>{const n=$('#lq-t');n.focus();n.selectionStart=n.selectionEnd=p;});};
 const c=$('#l-csv');if(c)c.onclick=()=>{const esc2=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';const csv=['Full Name,Headline,Location,LinkedIn URL'].concat(l.leads.map(x=>[x.name,x.headline,x.location,x.url].map(esc2).join(','))).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=(l.name||'list')+'.csv';a.click();};
 $$('[data-vis]').forEach(b=>b.onclick=()=>toast('This control is not available in this tool yet.',3000));}
let lsQ='';
// ================= Connections
async function pConn(){
 const c=(await api('/connections')).connections;
 root().innerHTML=head('Connections')+`<div class="pn" style="min-height:400px;padding:0">${c.length?`<div class="scroll-x"><table class="at" style="width:100%"><thead><tr style="text-align:left"><th style="padding-left:13px">Name</th><th>Headline</th><th>Account</th><th>Campaign</th><th>Accepted</th></tr></thead><tbody>${c.map(x=>`<tr><td style="padding-left:13px"><div style="display:flex;align-items:center;gap:9px">${av(x.name,24,x.photo)}<div><b>${esc(x.name)}</b>${x.location?`<div style="font-size:10.5px;color:#777">${esc(x.location)}</div>`:''}</div></div></td><td>${esc(x.headline)}</td><td>${esc(x.account)}</td><td>${esc(x.campaign)}</td><td>${dt(x.acceptedAt)}</td></tr>`).join('')}</tbody></table></div>`:''}</div>`;}
// ================= Campaigns
let cQ={status:'all',text:'',acc:''},cPage=0;
function sendersAv(ids){return (ids||[]).map(id=>`<span class="av" style="background:${col(accName(id))};position:relative;overflow:hidden">${esc(ini(accName(id)))}${pimg(accPhoto(id))}</span>`).join('');}
function perf(c){const s=c.stats;return `<span class="bd" data-tip="Connection acceptance rate: accepted ÷ invitations sent (${s.accepted} of ${s.sent})"><i class="bi bi-person"></i>${s.acceptPct} %</span><span class="bd" data-tip="Non-acceptance (rejection) rate: timed out without acceptance ÷ invitations sent (${s.notAccepted} of ${s.sent})"><i class="bi bi-envelope"></i>${s.nonAcceptPct} %</span><span class="bd" data-tip="InMail message rate: not available in this tool yet"><i class="bi bi-chat"></i>0 %</span>`;}
function prog(c){const s=c.stats;return `<span class="bd" data-tip="Still waiting: the campaign has not started with them yet"><i class="bi bi-hourglass-split"></i>${s.waiting}</span><span class="bd p" data-tip="Entered the sequence (at any stage)"><i class="bi bi-shuffle"></i>${s.entered}</span><span class="bd g" data-tip="Sequence finished (completed, replied or wait time ran out)"><i class="bi bi-check2"></i>${s.finished}</span>${s.failed?`<span class="bd r" data-tip="Failed or error: click to see the reason" data-fail="${c.id}"><i class="bi bi-dash-circle"></i>${s.failed}</span>`:''}<i class="bi bi-arrow-repeat ref" data-ref="1" style="cursor:pointer"></i>`;}
const CST={running:['Ongoing','blue'],paused:['Paused','wait'],draft:['Draft','wait'],cancelled:['Cancelled','bad'],done:['Done','ok']};
function statusCell(c){if(c.status==='draft')return '<span style="color:#f0a020;font-weight:600;font-size:12px"><i class="bi bi-three-dots" style="border:1.5px solid #f0a020;border-radius:50%;padding:0 2px;margin-right:6px;font-size:10px"></i>Draft</span>';
 if(c.status==='running'||c.status==='paused')return `<i class="bi ${c.status==='running'?'bi-play-circle':'bi-pause-circle'} pi" style="${c.status==='paused'?'color:#999':''}"></i><span class="tg ${c.status==='running'?'on':''}" data-tgl="${c.id}" style="cursor:pointer"></span>`;
 return `<span class="pill ${CST[c.status][1]}">${CST[c.status][0]}</span>`;}
function pCamps(){
 let L=ST.campaigns.filter(c=>(cQ.status==='all'||c.status===cQ.status)&&(!cQ.acc||c.accountIds.includes(cQ.acc))&&(!cQ.text||(c.name+' '+(c.listName||'')).toLowerCase().includes(cQ.text.toLowerCase())));
 const pages=Math.max(1,Math.ceil(L.length/10));if(cPage>=pages)cPage=0;const rows=L.slice(cPage*10,cPage*10+10);
 const sa=ST.accounts.find(a=>a.id===cQ.acc);
 root().innerHTML=head('Campaigns')+`<div class="pn" style="padding:14px 13px 0"><div class="d-flex" style="gap:14px;margin-bottom:6px">
 ${osel('cf-s',{all:'All',running:'Ongoing',paused:'Paused',draft:'Draft',done:'Done',cancelled:'Cancelled'}[cQ.status],[['all','All'],['running','Ongoing'],['paused','Paused'],['draft','Draft'],['done','Done'],['cancelled','Cancelled']].map(([v,l])=>opt(v,l,cQ.status)).join(''),'width:120px')}
 <div class="sel ph" style="width:240px;padding-left:36px"><i class="bi bi-search" style="position:absolute;left:12px;color:#555"></i><input class="bare" id="cf-t" placeholder="Search by title or description" value="${esc(cQ.text)}"></div>
 ${osel('cf-a',esc(sa?sa.name:'Select senders'),opt('','Select senders',cQ.acc)+ST.accounts.map(a=>opt(a.id,a.name,cQ.acc)).join(''),'width:266px;font-weight:500')}
 <button class="bb ms-auto" id="newC" style="width:173px;justify-content:center"><i class="bi bi-plus-lg"></i> Start new campaign</button></div>
 <table class="ct"><thead><tr><th style="width:130px">Status</th><th style="width:300px">Name</th><th style="width:278px">Performance</th><th style="width:340px">Progress</th><th>Senders</th><th style="width:60px"></th></tr></thead><tbody>${rows.map(c=>`<tr class="r" data-c="${c.id}"><td style="padding-left:11px">${statusCell(c)}</td><td><div class="nm">${esc(c.name)}</div><div class="dt">${new Date(c.createdAt).toLocaleString('en-US',{dateStyle:'short',timeStyle:'short'})}</div></td><td>${perf(c)}</td><td>${prog(c)}</td><td>${sendersAv(c.accountIds)}</td><td style="text-align:center"><i class="bi bi-three-dots-vertical" data-m="${c.id}" style="cursor:pointer"></i></td></tr>`).join('')||'<tr><td colspan="6" style="text-align:center;padding:40px;color:#777">No campaigns.</td></tr>'}</tbody></table>
 <div class="d-flex align-items-center" style="height:46px;font-size:11.5px;color:#444;padding-left:1px"><span>Showing <b>${L.length?cPage*10+1:0}-${Math.min(L.length,cPage*10+10)}</b> of ${L.length}</span>${cPage>0?'<span class="bo ms-auto" id="c-prev" style="height:30px;padding:0 14px;font-size:11px;margin-right:8px">Prev</span><span class="bo" id="c-next" style="height:30px;padding:0 14px;font-size:11px">Next</span>':'<span class="bo ms-auto" id="c-next" style="height:30px;padding:0 14px;font-size:11px">Next</span>'}</div></div>`;
 $('#cf-s').onchange=e=>{cQ.status=e.target.value;cPage=0;pCamps();};$('#cf-a').onchange=e=>{cQ.acc=e.target.value;cPage=0;pCamps();};
 $('#cf-t').oninput=e=>{cQ.text=e.target.value;cPage=0;const p=e.target.selectionStart;pCamps();const n=$('#cf-t');n.focus();n.selectionStart=n.selectionEnd=p;};
 $('#c-next').onclick=()=>{if(cPage<pages-1){cPage++;pCamps();}};const cp=$('#c-prev');if(cp)cp.onclick=()=>{cPage--;pCamps();};
 $('#newC').onclick=()=>{modal(`<div style="font-size:14px;font-weight:500;margin-bottom:14px">Create new campaign</div><div class="fl">New Campaign Name *</div><input class="i" id="nc-n"><div class="d-flex" style="margin-top:18px"><span class="bg" id="nc-go" style="width:100%;justify-content:center">Create</span></div>`,375);const go_=async()=>{const n=$('#nc-n').value.trim();if(!n)return;const c=await api('/campaigns/save',{name:n});closeAll();wiz=null;go('new-campaign/'+c.id);};$('#nc-go').onclick=go_;$('#nc-n').onkeydown=e=>{if(e.key==='Enter')go_();};setTimeout(()=>$('#nc-n').focus(),50);};
 $$('[data-fail]').forEach(b=>b.onclick=e=>{e.stopPropagation();go('campaign/'+b.dataset.fail+'/failed');});
 $$('[data-ref]').forEach(b=>b.onclick=e=>{e.stopPropagation();render();});
 $$('[data-tgl]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const c=ST.campaigns.find(x=>x.id===b.dataset.tgl);try{await api('/campaigns/status',{id:c.id,action:c.status==='running'?'pause':'resume'});render();}catch(er){toast(er.message);}});
 $$('[data-c]').forEach(r=>r.onclick=e=>{if(e.target.closest('[data-m]'))return;const c=ST.campaigns.find(x=>x.id===r.dataset.c);go(c.status==='draft'?'new-campaign/'+c.id:'campaign/'+c.id);});
 $$('[data-m]').forEach(b=>b.onclick=e=>{e.stopPropagation();const id=b.dataset.m,c=ST.campaigns.find(x=>x.id===id);dotsMenu(b,[['View campaign',()=>go(c.status==='draft'?'new-campaign/'+id:'campaign/'+id)],['Delete',async()=>{if(confirm('Delete the campaign and its history?')){await api('/campaigns/delete',{id});render();}},'#d03b34']]);});}
const LST={new:['Waiting','mut'],connecting:['Sending','blue'],pending:['Invitation pending','wait'],accepted:['Accepted · in sequence','pur'],active:['In sequence','pur'],awaiting:['Awaiting reply','wait'],finished:['Finished','ok'],notaccepted:['Not accepted','mut'],replied:['Replied','ok'],failed:['Failed','bad'],uncertain:['Uncertain','bad'],excluded:['Excluded','mut']};
async function pCamp(){
 const id=route.id,sub=location.hash.split('/')[2]||'';const c=await api('/campaigns/'+id);const s=c.stats;const filt=sub==='failed';
 const L=c.leads.filter(l=>!filt||['failed','uncertain'].includes(l.state));
 root().innerHTML=head(`<i class="bi bi-chevron-left bk" id="v-back"></i>View Campaign`)+`<div class="d-flex align-items-center" style="height:44px;margin-top:-4px;padding-left:4px"><span class="tg ${c.status==='running'?'on':''}" style="margin:0 12px 0 0;width:32px;height:20px"></span><b style="font-size:14px">${esc(c.name)}</b><i class="bi bi-pencil ms-2" style="font-size:12px"></i><button class="bb ms-auto" id="v-edit" style="height:37px;width:142px;justify-content:center"><i class="bi bi-pencil-square"></i> Edit Campaign</button></div><div class="pn two" style="margin-top:8px;min-height:520px"><div class="stp" style="justify-content:space-between"><div class="s cur"><span class="c">1</span>Campaign performance</div><div class="s"><span class="c"><i class="bi bi-check"></i></span>Sequence performance</div><div class="s"><span class="c"><i class="bi bi-check"></i></span>Sender performance</div><div class="s"><span class="c"><i class="bi bi-check"></i></span>Leads Analytics</div></div><div class="d-flex"><div style="width:269px;padding:30px 16px 16px;border-right:1px solid #eaedf2;font-size:12px;line-height:2.2"><b style="font-size:13px">Campaign progress</b><div class="d-flex align-items-center" style="gap:10px;margin:4px 0 6px"><div style="height:3px;background:#e3e7ee;flex:1"><div style="height:3px;background:#0F223E;width:${s.total?Math.round((s.sent||0)/s.total*100):0}%"></div></div><span style="font-size:11px">${s.total?Math.round((s.sent||0)/s.total*100):0} %</span></div>
 ${[['Status:',`<span class="pill ${(CST[c.status]||[0,'mut'])[1]}">${(CST[c.status]||['?'])[0]}</span>`],['Started on:',c.startedAt?dt(c.startedAt):'—'],['Total leads:',s.total],['Excluded leads:',s.excluded],['In the sequence:',s.entered],['Waiting:',s.waiting],['Failed:',s.failed],['Finished:',s.finished],['Accepted:',s.accepted+' ('+s.acceptPct+'%)'],['Not accepted:',s.notAccepted+' ('+s.nonAcceptPct+'%)'],['Replies:',s.replied],['Messages sent:',s.msgs]].map(r=>`<div class="d-flex"><span style="color:#555">${r[0]}</span><span class="ms-auto">${r[1]}</span></div>`).join('')}
 <div style="border-top:1px solid #eaedf2;margin:14px -16px 10px"></div><b>Lead list</b><div style="color:#666;margin-bottom:8px">${esc(c.listName)}</div><b>Campaign senders</b><div>${c.accountIds.map(a=>`<div>${av(accName(a),20,accPhoto(a))}${esc(accName(a))}</div>`).join('')}</div>
 
 ${c.emptyMessages?'<div class="warn" style="margin:12px 0 0;line-height:1.6">A message step is empty. Nothing will be sent until you write it.</div>':''}</div>
 <div style="flex:1;min-width:0"><div class="d-flex" style="gap:13px;padding:30px 16px 10px;align-items:center;flex-wrap:wrap"><b style="font-size:13px">Campaign dashboard</b><span class="ms-auto"></span>${['running','paused'].includes(c.status)?'<span class="bo" id="v-cancel" style="width:104px;justify-content:center"><i class="bi bi-x-lg"></i> Cancel</span>':''}${c.status==='running'?'<span class="bo" id="v-pause" style="width:96px;justify-content:center"><i class="bi bi-pause"></i> Pause</span>':''}${c.status==='paused'?'<span class="bb" id="v-resume" style="width:96px;justify-content:center"><i class="bi bi-play"></i> Resume</span>':''}<span class="bb" id="v-wf" style="width:155px;justify-content:center"><i class="bi bi-arrow-right"></i> View workflow</span></div><div class="d-flex" style="padding:0 14px 6px"><b style="font-size:13px">Leads</b>${filt?'<span class="pill bad">Failed only</span><span class="bo btn-s" id="v-all">Show all</span>':''}<span class="bo btn-s" id="v-retry" style="margin-left:8px">Retry failed & uncertain</span></div>
 <div class="scroll-x"><table class="tbl"><thead><tr><th>Name</th><th>Status</th><th>Sender</th><th>Reason</th></tr></thead><tbody>${L.slice(0,300).map(l=>{const [lab,cls]=LST[l.state]||[l.state,'mut'];return `<tr><td><div style="display:flex;align-items:center;gap:9px">${av(l.name,24,l.photo)}<div><a href="${esc(l.url||'#')}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none"><b>${esc(l.name)}</b></a><div style="font-size:10.5px;color:#777">${esc(l.headline)}${l.location?' · '+esc(l.location):''}</div></div></div></td><td><span class="pill ${cls}" data-wfgo="${esc(l.slug)}" title="See this lead in the workflow" style="cursor:pointer">${lab}</span>${l.trace&&l.trace.length?`<i class="bi bi-exclamation-triangle-fill" data-trace="${esc(l.slug)}" title="${l.trace.length} note${l.trace.length>1?'s':''} - click to view" style="color:#e8a020;font-size:12px;margin-left:5px;cursor:pointer;vertical-align:-1px"></i>`:''}</td><td>${l.accountId?esc(accName(l.accountId)):'—'}</td><td style="font-size:11.5px;color:${['failed','uncertain'].includes(l.state)?'#d03b34':'#555'}">${esc(l.reason)}</td></tr>`;}).join('')||'<tr><td colspan="4" style="text-align:center;padding:30px;color:#777">None.</td></tr>'}</tbody></table></div>${L.length>300?`<div style="padding:10px 14px;font-size:11px;color:#777">Showing the first 300 of ${L.length}.</div>`:''}</div></div></div>`;
 $('#v-back').onclick=()=>go('campaigns');$('#v-edit').onclick=()=>{wiz=null;go('new-campaign/'+id);};
 const act=a=>async()=>{try{await api('/campaigns/status',{id,action:a});pCamp();}catch(e){toast(e.message);}};
 for(const [i,a] of [['v-pause','pause'],['v-resume','resume'],['v-cancel','cancel']]){const b=$('#'+i);if(b)b.onclick=i==='v-cancel'?()=>{if(confirm('Cancel the campaign permanently?'))act(a)();}:act(a);}
 const va=$('#v-all');if(va)va.onclick=()=>{history.replaceState(null,'','#campaign/'+id);pCamp();};
 const vr=$('#v-retry');if(vr)vr.onclick=async()=>{if(!confirm('Reset failed and uncertain leads back to Waiting so they are tried again? Leads that are really pending or connected on LinkedIn will be skipped live.'))return;await api('/campaigns/retry',{id});pCamp();};
 $('#v-wf').onclick=()=>wfModal(c,null);
 $$('[data-wfgo]').forEach(x=>x.onclick=()=>wfModal(c,x.dataset.wfgo));
 $$('[data-trace]').forEach(x=>x.onclick=()=>{const l=L.find(y=>y.slug===x.dataset.trace);if(l)traceModal(l);});}
/* v31: workflow modal - the same tree in a wider frame with pan (hand cursor) and zoom, and
   every lead standing where they are: action node, End marker of their branch, or Campaign
   Start. Failed/uncertain leads get a red ring and a ! badge. Clicking a lead's status badge
   on the dashboard opens this modal scrolled to that lead alone. */
function traceModal(l){
 modal(`<div style="font-size:14px;font-weight:600;margin-bottom:12px">Notes \u2014 ${esc(l.name||l.slug)}</div>
 <div style="font-size:12px;line-height:1.6;max-height:60vh;overflow-y:auto">${(l.trace||[]).map(t=>`<div style="border-bottom:1px solid #f0f2f6;padding:8px 0"><div style="color:#999;font-size:10.5px;margin-bottom:2px">${dt(t.at)}</div>${esc(t.note)}</div>`).join('')||'<div style="color:#777">No notes.</div>'}</div>`,480);}
function attachAv(el,leads,failed){
 el.style.position='relative';
 const st=document.createElement('span');st.className='wfav';
 leads.slice(0,3).forEach((l,i)=>{const w=document.createElement('span');w.innerHTML=av(l.name||l.slug,24,l.photo);const a=w.firstChild;
  a.style.border='2px solid '+(failed?'#d33333':'#fff');a.style.boxShadow='0 1px 3px rgba(0,0,0,.35)';a.style.marginLeft=i?'-8px':'0';st.appendChild(a);});
 if(leads.length>3){const m=document.createElement('span');m.className='wfav-m';m.textContent='+'+(leads.length-3);st.appendChild(m);}
 if(failed){const b=document.createElement('span');b.className='wfav-b';b.textContent='!';st.appendChild(b);}
 const card=document.createElement('div');card.className='wfcard';
 card.innerHTML='<div class="wfcard-t">On this step \u00b7 '+leads.length+' lead'+(leads.length>1?'s':'')+'</div>'+leads.slice(0,8).map(l=>'<div class="wfcard-r">'+av(l.name||l.slug,18,l.photo)+'<span>'+esc(l.name||l.slug)+'</span>'+((l.state==='failed'||l.state==='uncertain')?'<i class="bi bi-exclamation-triangle-fill" style="color:#d33333;font-size:10px;margin-left:auto"></i>':'')+'</div>').join('')+(leads.length>8?'<div class="wfcard-r" style="color:#888">and '+(leads.length-8)+' more\u2026</div>':'');
 st.appendChild(card);
 st.onmouseenter=()=>card.classList.add('on');
 st.onmouseleave=()=>card.classList.remove('on');
 el.appendChild(st);}
function wfModal(c,focus){
 modal(`<div style="font-size:14px;font-weight:600;margin-bottom:10px">Workflow</div>
 <div style="display:flex;align-items:center;gap:8px;margin:2px 0 10px;flex:0 0 auto">
  <div class="wfb" id="mz-m">&minus;</div><div class="wfv" id="mz-v">100%</div><div class="wfb" id="mz-p">+</div>
  <span style="font-size:11px;color:#8a93a3;margin-left:10px">Drag with the mouse to move around</span></div>
 <div id="mpz"><div id="mpzi"></div></div>`,760);
 const mod=$('#ov .mod');mod.style.cssText+=';height:86vh;display:flex;flex-direction:column;overflow:hidden';
 const mp=$('#mpz'),mpi=$('#mpzi');
 mpi.innerHTML=flowHTML(c,true);
 const inner=mpi.querySelector('.flow2');
 inner.style.width='1400px';inner.style.paddingTop='24px';
 const H=inner.scrollHeight+30;let z=1;const label=$('#mz-v');
 const apply=()=>{inner.style.transformOrigin='0 0';inner.style.transform='scale('+z+')';mpi.style.width=(1400*z)+'px';mpi.style.height=(H*z)+'px';label.textContent=Math.round(z*100)+'%';};
 const center=()=>{mp.scrollLeft=(mp.scrollWidth-mp.clientWidth)/2;mp.scrollTop=0;};
 apply();
 $('#mz-m').onclick=()=>{z=Math.max(.4,Math.round((z-.2)*10)/10);apply();center();};
 $('#mz-p').onclick=()=>{z=Math.min(1.4,Math.round((z+.2)*10)/10);apply();center();};
 label.onclick=()=>{z=1;apply();center();};
 center();
 let dn=false,sx=0,sy=0,sl=0,st0=0;
 mp.addEventListener('mousedown',e=>{if(e.target.closest('.wfav'))return;dn=true;sx=e.clientX;sy=e.clientY;sl=mp.scrollLeft;st0=mp.scrollTop;mp.classList.add('grab');e.preventDefault();});
 window.addEventListener('mousemove',e=>{if(!dn)return;mp.scrollLeft=sl-(e.clientX-sx);mp.scrollTop=st0-(e.clientY-sy);});
 window.addEventListener('mouseup',()=>{dn=false;mp.classList.remove('grab');});
 const groups={};
 for(const l of (c.leads||[])){const w=l.wf||{root:1};const k=w.nid?'n:'+w.nid:w.end?'e:'+w.end:'r';(groups[k]=groups[k]||[]).push(l);}
 let focusEl=null,focusLead=null;
 for(const k in groups){const g=groups[k];const w=g[0].wf||{};
  let el=null;
  if(w.nid)el=mpi.querySelector('[data-nid="'+w.nid+'"]');
  if(!el&&w.end)el=mpi.querySelector('[data-wfend="'+CSS.escape(w.end)+'"]');
  if(!el)el=mpi.querySelector('[data-wfroot]'); /* a lead is never hidden: anything unresolvable stands on Start */
  if(!el)continue;
  if(focus){const l=g.find(x=>x.slug===focus);if(!l)continue;focusLead=l;attachAv(el,[l],l.state==='failed'||l.state==='uncertain');focusEl=el;}
  else attachAv(el,g,g.some(x=>x.state==='failed'||x.state==='uncertain'));}
 if(focus&&focusEl){
  focusEl.style.outline='2px solid '+((focusLead.state==='failed'||focusLead.state==='uncertain')?'#d33333':'#0F223E');focusEl.style.borderRadius='8px';
  const nr=focusEl.getBoundingClientRect(),mr=mp.getBoundingClientRect();
  mp.scrollLeft+=(nr.left+nr.width/2)-(mr.left+mr.width/2);mp.scrollTop+=(nr.top+nr.height/2)-(mr.top+mr.height/2);}}
// ---- flow builder (vertical)
const SEQ_MENU=[['Send Connection Request','bi-person'],['If Connection','bi-person'],['If Open Profile','bi-envelope'],['Send Message','bi-envelope'],['InMail','bi-linkedin'],['View Profile','bi-eye'],['Follow','bi-plus-circle'],['Like Post','bi-hand-thumbs-up'],['Withdraw Invitation','bi-person-dash']];
let _nid=0;const _newNid=()=>'n'+(++_nid).toString(36)+Date.now().toString(36).slice(-4);
const _BD={'Send Connection Request':[{key:'na',label:'Not Accepted Yet',icon:'bi-person-x',neg:true,wait:{days:5,hours:0}},{key:'acc',label:'Accepted',icon:'bi-person-check',wait:{days:1,hours:0}}],'Send Message':[{key:'noreply',label:'No Reply Yet',icon:'bi-chat-left-dots',neg:true,wait:{days:5,hours:0}},{key:'replied',label:'Replied',icon:'bi-chat-left-text',terminal:true}],'If Connection':[{key:'notconn',label:'Not a connection',icon:'bi-person-x',neg:true},{key:'conn',label:'Is a connection',icon:'bi-person-check'}],'If Open Profile':[{key:'notopen',label:'Not open',icon:'bi-envelope',neg:true},{key:'open',label:'Open profile',icon:'bi-envelope-open'}]};
const VARMAP={'First name':'FIRST_NAME','Last name':'LAST_NAME','Position':'POSITION','Company':'COMPANY','Location':'LOCATION','Industry':'INDUSTRY','Account name':'ACCOUNT_NAME','Account last name':'ACCOUNT_LAST_NAME'};
function mkNode(t){const n={kind:'action',nid:_newNid(),t};if(t==='Send Message'){n.text='';n.fallback='';n.variations=[];}if(t==='Send Connection Request'){n.note='';n.noteFallback='';n.noteVariations=[];} /* v31: empty boxes - no prefilled sample texts (the templates still carry their own texts) */const bd=_BD[t];if(bd)n.branches=bd.map(b=>({key:b.key,label:b.label,icon:b.icon,neg:!!b.neg,terminal:!!b.terminal,wait:b.wait?{days:b.wait.days,hours:b.wait.hours}:null,steps:[],ended:!!b.terminal}));return n;}
const _W=(d,h)=>({kind:'wait',days:d||0,hours:h||0});
const _M=(text,fb)=>{const n=mkNode('Send Message');n.text=text||'';if(fb!==undefined)n.fallback=fb;n.branches.find(b=>b.key==='noreply').ended=true;return n;};
const _C=note=>{const n=mkNode('Send Connection Request');if(note!==undefined)n.note=note;return n;};
const _BR=(n,k,steps,wait)=>{const b=n.branches.find(x=>x.key===k);b.steps=steps||[];if(wait)b.wait=wait;b.ended=true;return n;};
const _T=steps=>({steps,ended:true});
function seqComplete(c){const seq=c&&c.seq;if(!seq||!seq.steps||!seq.steps.some(s=>s.kind==='action'))return false;const pc=(steps,ended)=>{const last=(steps||[])[(steps||[]).length-1];const selfOk=ended||(last&&last.kind==='action'&&last.branches&&last.branches.length>0);if(!selfOk)return false;for(const s of steps||[])if(s.kind==='action'&&s.branches)for(const b of s.branches)if(!pc(b.steps,b.ended))return false;return true;};return pc(seq.steps,seq.ended);}
const SEQ_TPL=[
["Warm-up Campaign","Use this template to warm up your account. The target audience is your first-degree connections and the steps keep activity light.",_T([_BR(_BR(mkNode('If Connection'),'conn',[_M('Hi {FIRST_NAME}, hope you are doing well. I share short tips for {POSITION} professionals every week - happy to send you the latest one if useful.'),_W(3),_M('Hi {FIRST_NAME}, just checking in. Would a short intro call next week work for you?')]),'notconn',[mkNode('View Profile'),_W(1),_BR(_BR(_C('Hi {FIRST_NAME}, happy to connect! I share practical tips for people in your field.'),'acc',[_M('Hi {FIRST_NAME}, thanks for connecting! I work with {INDUSTRY} companies and share short, practical ideas. Happy to send you a few if useful.')]),'na',[mkNode('Follow')])])])],
["Followers of your company","Use this template to reach out to followers of your company page and start a conversation with each of them.",_T([_BR(_BR(_C('Hi {FIRST_NAME}, thanks for following our page! Happy to connect.'),'acc',[_M('Hi {FIRST_NAME}, thanks for following us and for connecting. We help {INDUSTRY} companies with practical, measurable results. What are you working on at {COMPANY} these days?'),_W(3),_M('Hi {FIRST_NAME}, I put together a short overview of how teams like yours use our approach. Want me to send it over?')]),'na',[mkNode('Follow')])])],
["Your post engagers","Use this template to reach out to engage with people who reacted to or commented on your recent posts.",_T([mkNode('Like Post'),_W(0,3),_BR(_BR(_C('Hi {FIRST_NAME}, thanks for engaging with my post! Happy to connect.'),'acc',[_M('Hi {FIRST_NAME}, thanks for engaging with my recent post. I am curious: what part resonated most with you?'),_W(2),_M('Hi {FIRST_NAME}, following up on my post - I am putting together a short follow-up with the details people asked about. Want me to send it?')],{days:0,hours:3}),'na',[mkNode('Like Post')])])],
["Competitor Followers","Use this template to reach out to engage with people who follow your competitors on LinkedIn.",_T([mkNode('View Profile'),_W(1),_BR(_BR(_C('Hi {FIRST_NAME}, I work with {INDUSTRY} companies and share practical ideas in this space. Happy to connect!'),'acc',[_M('Hi {FIRST_NAME}, quick question: what is the biggest challenge your team at {COMPANY} faces right now?'),_W(4),_M('Hi {FIRST_NAME}, many teams tell us the same challenge comes up again and again. We built a simple way to handle it - want a 2-minute overview?')]),'na',[mkNode('Follow')])])],
["Active on LinkedIn","Use this template to reach out to people who are active on LinkedIn and posted or commented recently.",_T([mkNode('Like Post'),_W(1),_BR(_BR(_C('Hi {FIRST_NAME}, I enjoyed your recent post. Happy to connect!'),'acc',[_M('Hi {FIRST_NAME}, your recent post made a great point. I work with {INDUSTRY} companies on exactly this topic - happy to exchange ideas.'),_W(3),_M('Hi {FIRST_NAME}, I wrote a short piece expanding on the point from your post. Want me to send it over?')]),'na',[mkNode('Like Post')])])],
["Mutual Group","Use this template to reach out to people who are members of the same LinkedIn groups as you.",_T([_BR(_BR(_C('Hi {FIRST_NAME}, we are in the same LinkedIn group - happy to connect with fellow members!'),'acc',[_M('Hi {FIRST_NAME}, great to connect with a fellow group member. What topics are you most interested in these days?'),_W(3),_M('Hi {FIRST_NAME}, I shared a short resource in our group that members found useful. Want me to send you the direct link?')]),'na',[])])],
["Post Engagers","Use this template to reach out to engage with people who engaged with a specific post on LinkedIn.",_T([_BR(_BR(_C('Hi {FIRST_NAME}, thanks for engaging with the post! Happy to connect.'),'acc',[_M('Hi {FIRST_NAME}, thanks for engaging with the post. What did you think of the main point?'),_W(2),_M('Hi {FIRST_NAME}, I put together a short resource expanding on that post. Want me to send it?')],{days:0,hours:3}),'na',[mkNode('Follow')])])],
["Enterprise Prospects","Use this template to automate your outreach on target accounts and decision makers in large companies.",_T([mkNode('View Profile'),_W(1),_BR(_BR(_C('Hi {FIRST_NAME}, I work with enterprise teams on measurable results. Happy to connect.'),'acc',[_M('Hi {FIRST_NAME}, teams at companies like {COMPANY} usually struggle with the same bottleneck. We help remove it without adding headcount. Worth a short look?'),_W(5),_M('Hi {FIRST_NAME}, floating this back up. Happy to share a one-page summary of how similar enterprise teams approached it.'),_W(7),_M('Hi {FIRST_NAME}, last note from me. If this is not a priority right now, no problem at all - happy to reconnect when the timing is better.')],{days:2,hours:0}),'na',[mkNode('View Profile')])])]
];
function flowHTML(c,ro,w){
 const seq=(c&&c.seq)||{steps:[],ended:false};
 const wtxt=s=>{const d=+s.days||0,h=+s.hours||0;if(!h)return d+(d===1?' Day':' Days');if(!d)return h+(h===1?' Hour':' Hours');return d+'d '+h+'h';};
 const chip=(ref,txt)=>`<div class="nd" ${ro?'':`data-ch="${ref}"`} style="width:${Math.max(78,txt.length*7+52)}px;height:34px;${ro?'':'cursor:pointer'}"><i class="bi bi-clock" style="font-size:12px"></i>${txt}</div>`;
 const IC={'Send Connection Request':'bi-person-plus','If Connection':'bi-person-check','If Open Profile':'bi-envelope','Send Message':'bi-envelope',InMail:'bi-linkedin','View Profile':'bi-eye',Follow:'bi-plus-circle','Like Post':'bi-hand-thumbs-up','Withdraw Invitation':'bi-person-dash'};
 const gw=t=>t==='Send Connection Request'?196:t.length>14?170:140;
 const vl='<div class="vl"></div>',lab=(ic,t)=>`<div class="nt2"><i class="bi ${ic}" style="color:#666"></i>${t}</div>`;
 const endB=pk=>`<div class="ab" data-wfend="${pk}" style="position:static;width:60px;height:24px;color:#0F223E;cursor:default"><i class="bi bi-check-circle"></i>End</div>`;
 const endBtn='<div class="ab end" style="position:static;width:76px;height:34px"><i class="bi bi-check-circle"></i>End</div>';
 const tail=(pk,ended)=>ended?endB(pk):ro?endBtn:`<div class="d-flex" style="gap:7px"><div class="ab add" data-addb="${pk}" style="position:static;width:110px;height:34px"><i class="bi bi-plus-lg"></i>Add action</div><div class="ab end" data-endb="${pk}" style="position:static;width:76px;height:34px"><i class="bi bi-check-circle"></i>End</div></div>`;
 const nodeHTML=(s,pk,i)=>{const empty=s.t==='Send Message'&&![s.text,...(s.variations||[]),s.fallback].some(x=>String(x||'').trim());
  return `<div class="nd" data-nid="${s.nid||''}" ${ro?'':`data-nd="${pk}:${i}"`} style="width:${gw(s.t)}px;height:38px;${ro?'':'cursor:pointer'}${empty?';border-color:#f0b040;background:#fff9ec':''}"><i class="bi ${IC[s.t]||'bi-circle'}" style="font-size:13px"></i>${s.t}${ro?'':`<i class="bi bi-x" data-nx="${pk}:${i}" style="font-size:14px;margin-left:4px"></i>`}</div>`;};
 const bcol=(b,pk)=>{
  if(b.terminal)return lab(b.icon,b.label)+vl+endB(pk);
  const wchip=b.wait?chip('b:'+pk,wtxt(b.wait)):'';
  return b.neg?(wchip?wchip+vl:'')+lab(b.icon,b.label)+vl+pathHTML(b.steps,pk,b.ended)
              :lab(b.icon,b.label)+vl+(wchip?wchip+vl:'')+pathHTML(b.steps,pk,b.ended);};
 const pathHTML=(steps,pk,ended)=>{
  let h='';
  (steps||[]).forEach((s,i)=>{
   if(s.kind==='wait'){h+=chip('w:'+pk+':'+i,wtxt(s))+vl;return;}
   h+=nodeHTML(s,pk,i)+vl;
   if(s.branches)h+=`<div class="cols2">${s.branches.map(b=>`<div class="col2">${bcol(b,pk+':'+i+':'+b.key)}</div>`).join('')}</div>`;});
  const last=(steps||[])[(steps||[]).length-1];
  if(!last||!last.branches)h+=tail(pk,ended);
  return h;};
 return `<div class="flow2"><div class="nt2" data-wfroot="1" style="font-size:13px;position:relative"><i class="bi bi-send" style="color:#666"></i>Campaign Start</div>${vl}${pathHTML(seq.steps,'R',seq.ended)}</div>`;}
function seqBody(c,w){
 const on=w.seqOn;
 const zb=(x,wd,inner,extra)=>`<div class="zb" style="left:${x}px;width:${wd}px;${extra||''}">${inner}</div>`;
 return `<div class="cv" id="cv" style="height:${on?Math.max(640,640):640}px">
 ${zb(45,38,'&minus;','font-size:16px;cursor:pointer" id="sz-m')}${zb(90,46,(Math.round((w.zoom||1)*100))+'%','color:#aaa;font-size:11px;border-radius:8px;cursor:pointer" id="sz-v')}${zb(150,38,'+','font-size:16px;cursor:pointer" id="sz-p')}
 <div id="tbr" style="position:absolute;right:32px;top:29px;display:flex;gap:8px;z-index:3"><div class="zb" id="sq-trash" style="position:relative;top:0;left:0;width:52px;cursor:pointer;${on?'':'opacity:.45'}"><i class="bi bi-trash3"></i></div><div class="zb" id="sq-wand" style="position:relative;top:0;left:0;width:52px;cursor:pointer"><i class="bi bi-magic"></i></div><div class="zb" id="cont" style="position:relative;top:0;left:0;width:112px;font-size:12px;font-weight:500;gap:8px;grid-auto-flow:column;${on&&seqComplete(c)?'background:#0F223E;color:#fff;border:0;cursor:pointer':'background:#eceff3;color:#555;border:1px solid #e3e6ec'}">Continue <i class="bi bi-arrow-right"></i></div></div>
 <div id="fls" style="position:absolute;inset:0;overflow:auto;z-index:1"><div id="fl" style="transform:scale(${w.zoom||1});transform-origin:50% 0;min-height:600px;padding:75px 0 200px">${on?flowHTML(c,false,w):`<div style="display:flex;flex-direction:column;align-items:center"><div class="nt2" style="font-size:13px"><i class="bi bi-send" style="color:#666"></i>Campaign Start</div><div style="display:flex;align-items:center;gap:12px;margin-top:20px"><div class="sqe" id="sq-add" style="position:static;width:110px;font-size:12px;background:#0F223E;color:#fff"><i class="bi bi-plus-lg"></i>Add action</div><span style="font-size:11px;color:#555">or</span><div class="sqe nrm" id="sq-imp" style="position:static;width:185px;color:#333;font-size:12px"><i class="bi bi-magic"></i>Import from templates</div></div></div>`}</div></div>
 <div class="sqo" id="sqo"><div class="tb on" id="sq-t0" style="left:31px">ABMFY templates</div><div class="tb" id="sq-t1" style="left:178px">Import from campaign</div><div class="bt" id="sq-cancel" style="left:1017px;width:65px">Cancel</div><div class="bt" id="cfm" style="left:1090px;width:71px">Confirm</div><div class="sb"><i class="bi bi-search"></i><span class="si" id="sq-q" contenteditable="plaintext-only" spellcheck="false" data-ph="Search templates"></span></div><div class="tw" id="sq-tw"></div><div class="pv" id="sq-pv"><div class="zz" id="pv-z" style="left:25px;width:100px;display:none;grid-auto-flow:column;gap:0;border:0;background:transparent"><span class="zz" style="position:relative;top:0;left:0;width:34px;height:34px" id="pz-m">&minus;</span><span class="zz" style="position:relative;top:0;left:7px;width:42px;height:34px;color:#888;font-size:11px;border-radius:7px" id="pz-v">70%</span><span class="zz" style="position:relative;top:0;left:15px;width:34px;height:34px" id="pz-p">+</span></div><div id="pv-fl" style="position:absolute;left:0;top:0;transform-origin:50% 0;width:100%"></div></div><div class="pg" id="sq-pg" style="display:none"><span>Items per page: &nbsp;10</span><span id="pg-c"></span><span style="display:flex;gap:22px"><i class="bi bi-chevron-left dis" id="pg-p"></i><i class="bi bi-chevron-right" id="pg-n"></i></span></div></div>
 <div class="menu" id="am" style="width:200px;z-index:6">${SEQ_MENU.map(x=>`<div data-am="${x[0]}"><i class="bi ${x[1]}" style="color:#777;font-size:12px;width:16px"></i>${x[0]}</div>`).join('')}</div></div>`;}
function seqBind(w,c,redraw,rebuildPage){
 const getPath=pk=>{const sg=String(pk).split(':');let steps=c.seq.steps,parent=c.seq;
  for(let i=1;i<sg.length;i+=2){const node=steps[+sg[i]];if(!node||!node.branches)return null;const b=node.branches.find(x=>x.key===sg[i+1]);if(!b)return null;parent=b;steps=b.steps;}
  return {steps,parent};};
 const getNode=np=>{const i=np.lastIndexOf(':');const P=getPath(np.slice(0,i));if(!P)return null;const idx=+np.slice(i+1);return {P,idx,node:P.steps[idx]};};
 const openNodeDrawer=np=>{const g=getNode(np);if(!g||!g.node)return;const del=()=>{g.P.steps.splice(g.idx);if(!c.seq.steps.length)w.seqOn=false;redraw();};
  if(g.node.t==='Send Message')msgDrawer(g.node,redraw,del);
  else if(g.node.t==='Send Connection Request')connDrawer(g.node,redraw,del);};
 const am=$('#am');let curPk=null;
 /* v31: Send Message is hidden inside the Not Accepted Yet / Not a connection / Not open
     branches (no way to message someone who never accepted); Withdraw Invitation is offered
     only inside Not Accepted Yet. Branch keys sit at positions 2,4,6... of the path. */
 const branchKeysOf=pk=>{const sg=String(pk).split(':');const ks=[];for(let i=2;i<sg.length;i+=2)ks.push(sg[i]);return ks;};
 const menuHidden=(t,pk)=>{const ks=branchKeysOf(pk);
  if(t==='Send Message')return ks.some(k=>k==='na'||k==='notconn'||k==='notopen');
  if(t==='Withdraw Invitation')return !ks.includes('na');
  return false;};
 const openMenu=(el,pk)=>{curPk=pk;$$('#am [data-am]').forEach(d=>d.style.display=menuHidden(d.dataset.am,pk)?'none':'');const r=el.getBoundingClientRect(),cr=$('#cv').getBoundingClientRect();am.style.display='block';const mh=am.offsetHeight||260;let top=r.top-cr.top-2;if(top+mh>cr.height-8)top=r.top-cr.top-mh-6;am.style.left=Math.min(r.right-cr.left+10,cr.width-210)+'px';am.style.top=Math.max(5,top)+'px';};
 const amClick=e=>{const d=e.target.closest('[data-am]');if(!d)return;e.stopPropagation();const t=d.dataset.am;am.style.display='none';
  if(!w.seqOn){c.seq={steps:[mkNode(t)],ended:false};w.seqOn=true;redraw();openNodeDrawer('R:0');return;}
  const P=getPath(curPk);if(!P)return;
  const add=[];
  /* FIX v14/v15 (one delay chip rule): no auto wait step at the start of a branch - the branch
     wait chip already covers the delay before its first action, and two delay chips in a row
     never make sense. Mid-path, a wait before a message is still inserted as before. */
  const inBranch=!!(P.parent&&P.parent.key);
  if(t==='Send Message'&&!(inBranch&&P.steps.length===0)){const last=P.steps[P.steps.length-1];if(!last||last.kind!=='wait')add.push({kind:'wait',days:P.steps.length?5:1,hours:0});}
  add.push(mkNode(t));
  if(P.steps.length+add.length>12){toast('The sequence is limited to 12 steps.');return;}
  P.steps.push(...add);redraw();openNodeDrawer(curPk+':'+(P.steps.length-1));};
 am.onclick=amClick;
 $('#cv').addEventListener('click',e=>{if(!e.target.closest('[data-addb],#sq-add'))am.style.display='none';});
 const sa=$('#sq-add');if(sa)sa.onclick=e=>{e.stopPropagation();openMenu(sa,'R');};
 const si=$('#sq-imp');if(si)si.onclick=()=>openT(0);
 $('#sq-wand').onclick=()=>openT(0);
 $('#sq-trash').onclick=()=>{if(!w.seqOn)return;if(!confirm('Clear the whole sequence?'))return;c.seq={steps:[],ended:false};w.seqOn=false;redraw();};
 const co=$('#cont');co.onclick=()=>{if(!w.seqOn)return;if(!seqComplete(c)){toast('Every branch must end with End before you can continue. Add End to the open branches.',5000);return;}$('#w-nx').click();};
 const zoom=v=>{w.zoom=Math.max(.4,Math.min(1.2,Math.round(v*10)/10));$('#fl').style.transform='scale('+w.zoom+')';$('#sz-v').textContent=Math.round(w.zoom*100)+'%';};
 $('#sz-m').onclick=()=>zoom((w.zoom||1)-.1);$('#sz-p').onclick=()=>zoom((w.zoom||1)+.1);$('#sz-v').onclick=()=>zoom(1);
 // tree interactions
 const fl=$('#fl');
 fl.addEventListener('click',e=>{
  if(!w.seqOn)return;
  const nx=e.target.closest('[data-nx]');if(nx){e.stopPropagation();const g=getNode(nx.dataset.nx);if(g){g.P.steps.splice(g.idx);if(!c.seq.steps.length)w.seqOn=false;redraw();}return;}
  const nd=e.target.closest('[data-nd]');if(nd){openNodeDrawer(nd.dataset.nd);return;}
  const ch=e.target.closest('[data-ch]');if(ch){delayPop(ch);return;}
  const ad=e.target.closest('[data-addb]');if(ad){e.stopPropagation();openMenu(ad,ad.dataset.addb);return;}
  const en=e.target.closest('[data-endb]');if(en){const P=getPath(en.dataset.endb);if(P)P.parent.ended=true;redraw();return;}});
 function delayPop(el){
  const ref=el.dataset.ch;let cur,isNa=false,isAcc=false;
  if(ref[0]==='b'){const P=getPath(ref.slice(2));const b=P&&P.parent;const wt=(b&&b.wait)||{days:5,hours:0};isNa=ref.endsWith(':na');isAcc=ref.endsWith(':acc'); /* v31: the 3-hour floor applies ONLY to the wait after an invitation is accepted */cur=(+wt.days||0)>0&&!(+wt.hours)?{n:+wt.days,u:'Days'}:{n:(+wt.days||0)*24+(+wt.hours||0),u:'Hours'};}
  else{const i=ref.lastIndexOf(':');const P=getPath(ref.slice(2,i));const s=P&&P.steps[+ref.slice(i+1)];cur=s?((+s.days||0)>0&&!(+s.hours)?{n:+s.days,u:'Days'}:{n:(+s.days||0)*24+(+s.hours||0),u:'Hours'}):{n:5,u:'Days'};}
  document.getElementById('dly')?.remove();
  const r=el.getBoundingClientRect();const o=document.createElement('div');o.id='dly';o.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.38);z-index:2000';
  o.innerHTML=`<div style="position:absolute;left:${Math.max(10,Math.min(innerWidth-240,r.left-216))}px;top:${Math.max(10,r.top-74)}px;width:224px;background:#fff;border-radius:12px;padding:19px 18px 18px;box-shadow:0 8px 30px rgba(0,0,0,.25)"><div style="font-size:10.5px;font-weight:500;color:#333;margin-bottom:14px">Delay before the next action</div><div style="display:flex;gap:8px"><input id="dn" type="number" min="1" value="${cur.n}" style="width:80px;height:32px;border:1px solid #0F223E;border-radius:5px;padding:0 8px;font-size:12px"><div id="du" style="flex:1;height:32px;border:1px solid #dfe3ea;border-radius:5px;display:flex;align-items:center;justify-content:space-between;padding:0 8px;font-size:11.5px;cursor:pointer;position:relative"><span>${cur.u}</span><i class="bi bi-chevron-down" style="font-size:10px"></i><div id="dum" style="display:none;position:absolute;left:0;right:0;top:34px;background:#fff;border-radius:5px;box-shadow:0 4px 14px rgba(0,0,0,.18);z-index:3"><div style="padding:8px 10px">Days</div><div style="padding:8px 10px">Hours</div></div></div></div><div id="de" style="display:none;color:#e03131;font-size:10px;margin-top:6px">Delay can't be less than 3 hours</div><div class="bb" id="ds" style="width:100%;justify-content:center;height:36px;margin-top:14px">Save</div></div>`;
  document.body.append(o);let u=cur.u;const inp=o.querySelector('#dn'),ds=o.querySelector('#ds'),de=o.querySelector('#de');
  const chk=()=>{const n=+inp.value,hrs=u==='Days'?n*24:n,bad=!(n>0)||(isAcc&&hrs<3); /* v31: every other delay accepts any value above zero */de.style.display=bad?'block':'none';inp.style.borderColor=bad?'#e03131':'#0F223E';ds.style.opacity=bad?.45:1;ds.style.pointerEvents=bad?'none':'auto';return !bad;};
  inp.oninput=chk;inp.focus();chk();
  o.querySelector('#du').onclick=e=>{e.stopPropagation();const m=o.querySelector('#dum');m.style.display=m.style.display==='block'?'none':'block';};
  o.querySelectorAll('#dum>div').forEach(d=>d.onclick=e=>{e.stopPropagation();u=d.textContent;o.querySelector('#du span').textContent=u;o.querySelector('#dum').style.display='none';chk();});
  ds.onclick=()=>{if(!chk())return;const n=Math.round(+inp.value),hrs=u==='Days'?n*24:n;
   if(ref[0]==='b'){const P=getPath(ref.slice(2));if(P){if(isNa){const dd=Math.max(1,Math.min(60,Math.ceil(hrs/24)));if(u==='Hours'&&hrs%24)toast('Not-accepted wait is counted in whole days. Saved as '+dd+(dd===1?' day.':' days.'));P.parent.wait={days:dd,hours:0};}else{const days=Math.min(60,Math.floor(hrs/24));P.parent.wait={days,hours:days>=60?0:hrs%24};}}}
   else{const i=ref.lastIndexOf(':');const P=getPath(ref.slice(2,i));if(P){const days=Math.min(60,Math.floor(hrs/24));P.steps[+ref.slice(i+1)]={kind:'wait',days,hours:days>=60?0:hrs%24};}}
   o.remove();redraw();};
  o.onclick=e=>{if(e.target===o)o.remove();};}
 function connDrawer(node,save,del){
  const M=[node.note||'',...(node.noteVariations||[])];let cur=0;
  drawer(`<div class="d-flex align-items-center" style="height:56px"><span style="font-size:14px">Connection request</span><i class="bi bi-x-lg ms-auto" id="cd-x" style="cursor:pointer;font-size:16px"></i></div>
  <div style="border:2px solid #4a90e8;border-radius:5px;padding:14px 16px;font-size:10.5px;font-weight:700;color:#1a6fd6;line-height:1.6;margin-bottom:28px;background:#f6f8fb">LinkedIn's recent updates limit some non-premium accounts to sending only 5-10 personalized invites each month.<br>If any of your sending accounts can't send a personalized note, the connection invite will be sent without a note.</div>
  <div class="d-flex align-items-center" style="gap:10px;font-size:10.5px;font-weight:600;color:#aaa;margin-bottom:6px"><span class="tg" style="margin:0" data-v="ChatGPT personalized message"></span><i class="bi bi-envelope-paper"></i> ChatGPT Personalized AI Message</div>
  <div class="d-flex" style="margin-bottom:0;justify-content:flex-end"><span class="bo" id="cd-var" style="font-weight:400;color:#555;font-size:11.5px;height:38px"><i class="bi bi-plus"></i> Add Message Variation</span></div>
  <div class="d-flex" style="gap:12px"><textarea class="ta" rows="8" style="width:290px;height:165px" id="cd-t" dir="auto" placeholder="Write the invitation note (optional)">${esc(M[0])}</textarea><div id="cd-tabs"></div></div>
  <div style="margin-top:14px">${Object.keys(VARMAP).map(x=>`<span class="chip" data-var="${VARMAP[x]}" style="cursor:pointer">${x}</span>`).join('')}</div>
  <div style="font-size:14px;font-weight:500;margin:24px 0 8px">Fallback Message <i class="bi bi-info-circle" style="font-size:11px;color:#999"></i></div>
  <textarea class="ta" rows="7" id="cd-fb" dir="auto" style="height:192px;border-width:1px;border-color:#ccc">${esc(node.noteFallback||'')}</textarea>
  <div class="d-flex" style="margin-top:20px"><span class="bb" id="cd-del" style="background:#f06464;width:97px;justify-content:center">Delete</span><span class="bb ms-auto" id="cd-save" style="width:81px;justify-content:center">Save</span></div>`);
  const t=$('#cd-t');const tabs=[];
  const ts=(x,on)=>{x.style.color=on?'#0F223E':'#555';x.style.borderBottom=on?'2px solid #0F223E':'0';};
  const mkTab=k=>{const x=document.createElement('div');x.className='mt';x.textContent='Message '+String.fromCharCode(65+k);x.style.cssText='color:#555;font-size:11.5px;font-weight:600;width:103px;text-align:center;height:24px;margin-top:'+(k?'8px':'14px')+';cursor:pointer';x.onclick=()=>show(k);$('#cd-tabs').append(x);tabs.push(x);return x;};
  const show=k=>{M[cur]=t.value;cur=k;t.value=M[k];tabs.forEach((x,n)=>ts(x,n===k));};
  M.forEach((_,k)=>mkTab(k));ts(tabs[0],true);
  t.oninput=()=>{M[cur]=t.value;};
  $('#cd-var').onclick=()=>{if(tabs.length>=4)return;M[cur]=t.value;M.push('');mkTab(tabs.length);show(tabs.length-1);};
  let lastF=t;t.onfocus=()=>lastF=t;$('#cd-fb').onfocus=()=>lastF=$('#cd-fb');$$('#dr .chip').forEach(x=>x.onmousedown=e=>e.preventDefault());
  $$('#dr .chip').forEach(x=>x.onclick=()=>{const f=lastF,v='{'+x.dataset.var+'}',p=f.selectionStart??f.value.length;f.value=f.value.slice(0,p)+v+f.value.slice(f.selectionEnd??p);f.focus();f.selectionStart=f.selectionEnd=p+v.length;if(f===t)M[cur]=t.value;});
  $$('#dr .tg').forEach(x=>x.onclick=()=>x.classList.toggle('on'));
  $('#cd-x').onclick=closeAll;$('#cd-del').onclick=()=>{closeAll();del();};
  $('#cd-save').onclick=()=>{M[cur]=t.value;node.note=M[0];node.noteVariations=M.slice(1);node.noteFallback=$('#cd-fb').value;closeAll();save();};}
 // templates overlay
 let tab=0,sel=-1,pg=0,q2='',camps=[];
 let pvz=.7;
 async function openT(t){tab=t;sel=-1;pg=0;q2='';$('#sq-q').textContent='';$('#sqo').classList.add('on');if(!camps.length)camps=ST.campaigns||[];draw();}
 async function draw(){
  const tw=$('#sq-tw');$('#sq-pg').style.display=tab?'flex':'none';$('#pv-z').style.display=tab?'grid':'none';
  $('#sq-t0').classList.toggle('on',!tab);$('#sq-t1').classList.toggle('on',!!tab);
  if(!tab){const L=SEQ_TPL.map((r,i)=>[r,i]).filter(x=>x[0][0].toLowerCase().includes(q2));tw.style.height='268px';
   tw.innerHTML='<div style="min-width:1100px"><div class="th2"><div style="width:135px;text-align:right"><span style="display:inline-block;width:80px;text-align:center">Template</span></div></div>'+L.map(x=>`<div class="tr ${x[1]===sel?'on2':''}" data-i="${x[1]}" style="height:29.3px"><div style="width:160px;padding-left:9px;font-weight:600;font-size:10.5px">${esc(x[0][0])}</div><div style="font-size:10.5px;color:#444">${esc(x[0][1])}</div></div>`).join('')+'</div>';}
  else{const A=camps.map((r,i)=>[r,i]).filter(x=>x[0].name.toLowerCase().includes(q2)),pgn=Math.max(1,Math.ceil(A.length/10));if(pg>=pgn)pg=pgn-1;const V=A.slice(pg*10,pg*10+10);tw.style.height='';tw.style.maxHeight='364px';
   tw.innerHTML='<div class="th2" style="height:29px"><div style="width:263px;text-align:center">Campaign</div><div style="flex:1;text-align:center">Status</div></div>'+V.map(x=>`<div class="tr ${x[1]===sel?'on2':''}" data-i="${x[1]}" style="height:47.5px;white-space:normal"><div style="width:263px;padding-left:9px"><div style="font-weight:700;font-size:10.5px">${esc(x[0].name)}</div><div style="font-size:9px;color:#777;margin-top:3px">${esc(dt(x[0].createdAt))}</div></div><div style="flex:1;font-size:10.5px;color:#444">${esc((CST[x[0].status]||[x[0].status])[0])}</div></div>`).join('');
   $('#pg-c').textContent=A.length?(pg*10+1)+' \u2013 '+Math.min(A.length,pg*10+10)+' of '+A.length:'0 of 0';$('#pg-p').classList.toggle('dis',pg===0);$('#pg-n').classList.toggle('dis',pg>=pgn-1);}
  tw.scrollLeft=0;$$('#sq-tw .tr').forEach(r=>r.onclick=()=>{sel=+r.dataset.i;draw();});
  $('#cfm').classList.toggle('ok',sel>=0);
  const f=$('#pv-fl');
  if(sel>=0){let src=null;if(tab){try{const full=await api('/campaigns/'+camps[sel].id);src={seq:full.seq};}catch{src=null;}}else src={seq:SEQ_TPL[sel][2]};
   if(src&&src.seq){f.style.display='block';f.innerHTML=flowHTML(src,true);const z=tab?pvz:.7;f.style.transform='scale('+z+')';f.style.top='8px';$('#pz-v').textContent=Math.round(z*100)+'%';f._src=src;}else{f.style.display='none';f._src=null;}}
  else{f.style.display='none';f._src=null;}}
 $('#sq-t0').onclick=()=>{tab=0;sel=-1;q2='';$('#sq-q').textContent='';draw();};
 $('#sq-t1').onclick=()=>{tab=1;sel=-1;pg=0;q2='';$('#sq-q').textContent='';draw();};
 $('#sq-q').addEventListener('input',()=>{q2=$('#sq-q').textContent.trim().toLowerCase();pg=0;draw();});
 $('#sq-cancel').onclick=()=>$('#sqo').classList.remove('on');
 $('#pg-p').onclick=()=>{if(pg>0){pg--;draw();}};$('#pg-n').onclick=()=>{if(!$('#pg-n').classList.contains('dis')){pg++;draw();}};
 $('#pz-m').onclick=()=>{pvz=Math.max(.4,pvz-.1);draw();};$('#pz-p').onclick=()=>{pvz=Math.min(1.2,pvz+.1);draw();};$('#pz-v').onclick=()=>{pvz=.7;draw();};
 $('#cfm').onclick=()=>{if(sel<0)return;const src=$('#pv-fl')._src;if(!src||!src.seq)return;
  c.seq=JSON.parse(JSON.stringify(src.seq));w.seqOn=true;$('#sqo').classList.remove('on');redraw();};
}
function msgDrawer(node,save,del){
 /* v31: when a message (or any variation) uses a variable, the fallback is mandatory - it is
    what a lead with a missing value receives, so saving without it is refused. */
 const VARRX=/\{(?:\u0627\u0644\u0627\u0633\u0645|NAME|FIRST_NAME|LAST_NAME|POSITION|COMPANY|LOCATION|INDUSTRY|ACCOUNT_NAME|ACCOUNT_LAST_NAME)\}/i;
 const M=[node.text||'',...(node.variations||[])];let cur=0;
 drawer(`<div class="d-flex align-items-center" style="height:56px"><span style="font-size:14px">Message/s</span><i class="bi bi-x-lg ms-auto" id="md-x" style="cursor:pointer;font-size:16px"></i></div>
 <div class="d-flex align-items-center" style="gap:10px;font-size:10.5px;font-weight:600;color:#aaa;margin-bottom:6px"><span class="tg" style="margin:0" data-v="ChatGPT personalized message"></span><i class="bi bi-envelope-paper"></i> ChatGPT Personalized AI Message</div>
 <div class="d-flex" style="margin-bottom:18px;margin-top:34px;justify-content:flex-end"><span class="bo" id="md-var" style="font-weight:400;color:#555;font-size:11.5px;height:38px"><i class="bi bi-plus"></i> Add Message Variation</span></div>
 <div class="d-flex" style="gap:12px"><textarea class="ta" rows="8" style="width:290px;height:165px" id="md-t" dir="auto" placeholder="Write the message text">${esc(M[0])}</textarea><div id="md-tabs"></div></div>
 <div style="margin-top:14px">${Object.keys(VARMAP).map(x=>`<span class="chip" data-var="${VARMAP[x]}" style="cursor:pointer">${x}</span>`).join('')}</div>
 <div style="font-size:14px;font-weight:500;margin:24px 0 8px">Fallback Message <i class="bi bi-info-circle" style="font-size:11px;color:#999"></i></div>
 <textarea class="ta" rows="7" id="md-fb" dir="auto" style="height:192px;border-width:1px;border-color:#ccc" placeholder="Sent instead when a variable is empty for a lead">${esc(node.fallback||'')}</textarea>
 <div id="md-warn" style="display:none;color:#d03b34;font-size:11px;margin-top:10px;line-height:1.5">This message uses variables. Write a fallback message first - it is what a lead receives when a variable is empty for them.</div>
 <div class="d-flex" style="margin-top:20px"><span class="bb" id="md-del" style="background:#f06464;width:97px;justify-content:center">Delete</span><span class="bb ms-auto" id="md-save" style="width:81px;justify-content:center">Save</span></div>`);
 const t=$('#md-t');const tabs=[];
 const ts=(x,on)=>{x.style.color=on?'#0F223E':'#555';x.style.borderBottom=on?'2px solid #0F223E':'0';};
 const mkTab=k=>{const x=document.createElement('div');x.className='mt';x.textContent='Message '+String.fromCharCode(65+k);x.style.cssText='color:#555;font-size:11.5px;font-weight:600;width:103px;text-align:center;height:24px;margin-top:'+(k?'8px':'14px')+';cursor:pointer';x.onclick=()=>show(k);$('#md-tabs').append(x);tabs.push(x);return x;};
 const show=k=>{M[cur]=t.value;cur=k;t.value=M[k];tabs.forEach((x,n)=>ts(x,n===k));};
 M.forEach((_,k)=>mkTab(k));ts(tabs[0],true);
 t.oninput=()=>{M[cur]=t.value;};
 $('#md-var').onclick=()=>{if(tabs.length>=4)return;M[cur]=t.value;M.push('');mkTab(tabs.length);show(tabs.length-1);};
 $$('#dr .tg').forEach(x=>x.onclick=()=>x.classList.toggle('on'));
 let lastF=t;t.onfocus=()=>lastF=t;$('#md-fb').onfocus=()=>lastF=$('#md-fb');$$('#dr .chip').forEach(x=>x.onmousedown=e=>e.preventDefault());
 $$('#dr .chip').forEach(x=>x.onclick=()=>{const f=lastF,v='{'+x.dataset.var+'}',p=f.selectionStart??f.value.length;f.value=f.value.slice(0,p)+v+f.value.slice(f.selectionEnd??p);f.focus();f.selectionStart=f.selectionEnd=p+v.length;if(f===t)M[cur]=t.value;});
 $('#md-x').onclick=closeAll;$('#md-del').onclick=()=>{closeAll();del();};
 $('#md-save').onclick=()=>{M[cur]=t.value;const fb=$('#md-fb').value;
 if(M.some(x=>VARRX.test(x))&&!fb.trim()){$('#md-warn').style.display='block';return;}
 node.text=M[0];node.variations=M.slice(1);node.fallback=fb;closeAll();save();};}
async function pWiz(){
 if(!wiz||wiz.id!==route.id){const c=await api('/campaigns/'+route.id);wiz={id:route.id,step:c.status==='draft'?0:2,c,seqOn:!!(c.seq&&c.seq.steps&&c.seq.steps.length),editing:c.status!=='draft',zoom:1};}
 const w=wiz,c=w.c;const STEPS=['List of leads','LinkedIn senders','Sequence','Review & Launch'];
 const body=()=>{
  if(w.step===0){const dis=w.editing?'disabled':'';return `<div style="padding:20px 20px 0"><div class="d-flex" style="gap:51px"><div style="flex:1"><div class="fl">Campaign name</div><input class="i" id="w-name" value="${esc(c.name)}" style="height:34px"><div class="fl" style="margin-top:21px">Select the list of leads you want to reach out to</div><select class="i" id="w-list" style="height:36px" ${dis}><option value="">Select a list</option>${ST.lists.map(l=>`<option value="${l.id}" ${c.listId===l.id?'selected':''}>${esc(l.name)} (${l.count})</option>`).join('')}</select>
  <div class="bo" id="w-empty" style="width:100%;justify-content:center;margin-top:16px;color:#666;font-weight:400;cursor:pointer"><i class="bi bi-clipboard"></i> Create empty list</div></div>
  <div style="flex:1"><div class="fl">Select exclude list</div><select class="i" id="w-exl" style="height:36px" ${dis}><option value="">Select exclude list</option>${ST.lists.map(l=>`<option value="${l.id}" ${c.excludeListId===l.id?'selected':''}>${esc(l.name)}</option>`).join('')}</select>
  <div class="fl" style="margin-top:20px;margin-bottom:10px">Exclude options</div>
  <label class="cb2"><input type="checkbox" id="w-e1" ${c.exclude.otherCampaigns?'checked':''} ${dis}>Exclude leads contacted from other campaigns <i class="bi bi-info-circle" style="font-size:11px;color:#777" title="Every option is on by default. Turning one off allows that overlap."></i></label>
  <label class="cb2"><input type="checkbox" id="w-e2" ${c.exclude.otherSenders?'checked':''} ${dis}>Exclude leads messaged by other senders <i class="bi bi-info-circle" style="font-size:11px;color:#777"></i></label>
  <label class="cb2"><input type="checkbox" id="w-e3" ${c.exclude.sameAccount?'checked':''} ${dis}>Exclude leads contacted by same sender from other campaigns <i class="bi bi-info-circle" style="font-size:11px;color:#777"></i></label></div></div>${w.editing?'<div class="warn" style="margin-top:16px">The list and exclusions are locked after launch. You can still edit the sequence (texts, waits and branches).</div>':''}<div style="height:21px"></div></div>`;}
  if(w.step===1){const ok=ST.accounts;return `<div style="padding:20px"><div style="font-size:12px;margin-bottom:10px">Each lead is assigned to one account only, at send time (the account with the most quota left), and stays with it for the whole campaign. Each account follows its own limits.</div>${ok.length>3?'<div class="warn">You have more than 3 accounts: running them together slows your computer.</div>':''}<div class="scroll-x"><table class="tbl"><thead><tr style="background:#e5ecf6"><th></th><th>Name</th><th>LinkedIn Subscription</th><th>Activity</th><th>Configure</th></tr></thead><tbody>${ok.map(a=>`<tr><td><input type="checkbox" class="w-acc" value="${a.id}" ${c.accountIds.includes(a.id)?'checked':''} ${!w.editing&&a.state==='connected'&&!a.halted?'':'disabled'}></td><td>${av(a.name,26,a.photo)}<b>${esc(a.name)}</b></td><td>Basic</td><td><span class="pill ${STATE[a.state][1]}">${STATE[a.state][0]}</span> <span style="color:#666;font-size:11.5px">${a.limits.connPerDay} connections/day, ${a.limits.msgPerDay} messages/day</span></td><td><span class="bo btn-s" style="cursor:pointer"><i class="bi bi-gear"></i> Configure</span></td></tr>`).join('')||'<tr><td colspan="5" style="padding:30px;text-align:center;color:#777">Connect an account from the Accounts page first.</td></tr>'}</tbody></table></div></div>`;}
  if(w.step===2)return seqBody(c,w);
  const list=ST.lists.find(l=>l.id===c.listId);if(w.editing)return `<div style="text-align:center;padding:50px 20px 30px"><div style="font-size:26px;font-weight:700;margin-bottom:30px">Save your changes</div><div style="font-size:12.5px;font-weight:600;line-height:40px">The updated sequence of <span class="sp">${esc(c.name)}</span> applies to leads that have not reached the edited steps yet.<br>Leads already past a step keep what they already received.</div></div><div class="er" id="w-err" style="text-align:center"></div>`;
  return `<div style="text-align:center;padding:50px 20px 30px"><div style="font-size:26px;font-weight:700;margin-bottom:30px">Hooray! \u{1F389}</div><div style="font-size:12.5px;font-weight:600;line-height:40px">You are about to launch the <span class="sp">${esc(c.name)}</span> campaign using ${c.accountIds.map(a=>`<span class="sp">${esc(accName(a))}</span>`).join(' &amp; ')||'—'} for your<br><span class="sp">${esc(list?list.name:'—')}</span> list (${list?list.count:0} leads)!</div></div><div class="er" id="w-err" style="text-align:center"></div>`;};
 root().innerHTML=head(`<i class="bi bi-chevron-left bk" id="w-back"></i>Create Campaign`)+`<div class="pn"><div class="stp">${STEPS.map((s,k)=>`<div class="s ${k===w.step?'cur':k>w.step?'td':''}" data-st="${k}" style="${k<w.step?'cursor:pointer':''}"><span class="c">${k<w.step?'<i class="bi bi-check"></i>':k+1}</span>${s}</div>${k<3?'<span class="l"></span>':''}`).join('')}</div><div id="w-body">${body()}</div>
 <div class="d-flex" style="padding:16px 20px;gap:10px;border-top:1px solid #eef1f5;${w.step===2?'display:none!important':''}">${w.step>0?'<span class="bo" id="w-bk" style="width:92px;justify-content:center;font-weight:400"><i class="bi bi-arrow-left"></i> Back</span>':''}<span class="bb ms-auto" id="w-nx" style="${w.step===2?'display:none;':''}justify-content:center;min-width:${w.step===3?158:112}px">${w.step===3?(w.editing?'Save changes':'Launch Campaign'):'Continue'} <i class="bi bi-arrow-right"></i></span></div></div>`;
 const persist=async()=>{const r=await api('/campaigns/save',{id:c.id,name:c.name,listId:c.listId,accountIds:c.accountIds,exclude:c.exclude,excludeListId:c.excludeListId||null,seq:c.seq});Object.assign(c,{name:r.name,listId:r.listId,accountIds:r.accountIds,exclude:r.exclude,excludeListId:r.excludeListId,naEnded:r.naEnded,waitDays:r.waitDays,afterAccept:r.afterAccept,naItems:r.naItems||[],seq:r.seq});};
 const collect=()=>{if(w.step===0){c.name=$('#w-name').value.trim()||c.name;if(!w.editing){c.listId=$('#w-list').value;c.excludeListId=$('#w-exl').value||null;c.exclude={otherCampaigns:$('#w-e1').checked,otherSenders:$('#w-e2').checked,sameAccount:$('#w-e3').checked};}}else if(w.step===1&&!w.editing)c.accountIds=$$('.w-acc:checked').map(x=>x.value);};
 const wc=$('#w-cont');if(wc)wc.onclick=()=>$('#w-nx').click();$$('#w-body [data-vis]').forEach(x=>x.onclick=()=>toast('Zoom and templates are not available yet (visual only).'));
 const we=$('#w-empty');if(we)we.onclick=()=>toast('Creating an empty list is not available yet.');
 $('#w-back').onclick=async()=>{collect();await persist().catch(()=>{});wiz=null;go('campaigns');};
 const bk=$('#w-bk');if(bk)bk.onclick=()=>{collect();w.step--;pWiz();};
 $('#w-nx').onclick=async()=>{collect();
  if(w.step===0&&!c.listId)return toast('Choose a leads list.');if(w.step===1&&!c.accountIds.length)return toast('Choose at least one sender account.');
  if(w.step===2&&!seqComplete(c))return toast('Every branch must end with End before you can continue. Add End to the open branches.',5000);
  try{await persist();if(w.step===3){if(w.editing){wiz=null;toast('Campaign updated.');go('campaign/'+c.id);return;}await api('/campaigns/launch',{id:c.id});wiz=null;toast('Campaign started.');go('campaign/'+c.id);return;}w.step++;pWiz();}catch(e){const er=$('#w-err');if(er)er.textContent=e.message;else toast(e.message,6000);}};
 if(w.step===2){const redraw=()=>{$('#w-body').innerHTML=seqBody(c,w);seqBind(w,c,redraw);};seqBind(w,c,redraw);}
 $$('.stp .s[data-st]').forEach(x=>x.onclick=()=>{const k=+x.dataset.st;if(k<w.step||w.editing){collect();w.step=k;pWiz();}});}
// ================= Unibox
let uQ={tab:'all',acc:'',text:'',cur:null,open:false,sel:new Set(),tag:''};
const favs=()=>{try{return new Set(JSON.parse(localStorage.getItem('lbFavs')||'[]'));}catch{return new Set();}};
const saveFavs=s=>localStorage.setItem('lbFavs',JSON.stringify([...s]));
const ago=t=>{if(!t)return '';const m=Math.max(0,Math.round((Date.now()-t)/6e4));return m<60?m+'m':m<1440?Math.round(m/60)+'h':Math.round(m/1440)+'d';};
async function pUni(){
 const q=new URLSearchParams({unread:uQ.tab==='unread'?'1':'',accountId:uQ.acc});let T=(await api('/threads?'+q)).threads;const F=favs();
 if(uQ.tab==='fav')T=T.filter(t=>F.has(t.id));
 if(uQ.tag)T=T.filter(t=>t.tags.includes(uQ.tag));
 if(uQ.text)T=T.filter(t=>t.name.toLowerCase().includes(uQ.text.toLowerCase()));
 const sa=ST.accounts.find(a=>a.id===uQ.acc);const mobile=innerWidth<=700;const nsel=T.filter(t=>uQ.sel.has(t.id)).length;
 root().innerHTML=head('Unibox')+`<div class="pn d-flex" style="height:660px;overflow:hidden"><div style="width:334px;border-right:1px solid #eef1f5;flex-shrink:0;position:relative;${mobile&&uQ.open?'display:none':''}">
 <div class="tabs"><a data-ut="all" class="${uQ.tab==='all'?'on':''}">All Messages</a><a data-ut="unread" class="${uQ.tab==='unread'?'on':''}">Unread${ST.unread?` <span style="background:#0F223E;color:#fff;border-radius:10px;padding:1px 7px;font-size:10px;margin-left:6px">${ST.unread}</span>`:''}</a><a data-ut="fav" class="${uQ.tab==='fav'?'on':''}">Favorites</a></div>
 <div style="padding:0 13px"><div class="sel" style="height:36px;font-size:12px;font-weight:500;padding-left:34px"><i class="bi bi-linkedin" style="position:absolute;left:12px;color:#666"></i><span class="sl" style="white-space:nowrap;overflow:hidden">${esc(sa?sa.name:ST.accounts.map(a=>a.name).join(', ')||'All senders')}</span><i class="bi bi-chevron-down" style="position:absolute;right:12px;font-size:11px"></i><select class="ovsel" id="u-a">${opt('','All senders',uQ.acc)}${ST.accounts.map(a=>opt(a.id,a.name,uQ.acc)).join('')}</select></div>
 <div class="d-flex" style="gap:8px;margin-top:11px"><div class="sel ph" style="flex:1;padding-left:34px;background:#f5f7fa"><i class="bi bi-search" style="position:absolute;left:12px"></i><input class="bare" id="u-t" placeholder="Search leads" value="${esc(uQ.text)}"></div><div class="sq" id="fb" style="width:52px;cursor:pointer;color:${uQ.tag?'#0F223E':'#333'}"><i class="bi bi-funnel"></i></div></div>
 <div class="d-flex align-items-center" style="gap:0;margin-top:14px;font-size:11.5px"><span class="cbx ${nsel&&nsel===T.length?'ck':''}" style="margin:0 7px 0 0;cursor:pointer" id="sa"></span><span style="white-space:nowrap">Select all</span><span class="sq ${nsel?'':'dis'}" id="ua-tag" style="width:52px;margin-left:12px;cursor:pointer"><i class="bi bi-tag"></i></span><span class="sq dis" data-vis="1" style="width:52px;margin-left:7px;cursor:pointer"><i class="bi bi-arrow-90deg-right"></i></span><span class="sq dis" data-vis="1" style="width:52px;margin-left:7px;cursor:pointer"><i class="bi bi-send"></i></span><span class="sq dis" data-vis="1" style="width:52px;margin-left:7px;cursor:pointer"><i class="bi bi-clipboard"></i></span></div></div>
 <div id="th" style="margin-top:6px;height:480px;overflow:auto">${T.map(t=>`<div class="th ${t.unread?'un':''} ${uQ.cur===t.id?'sl':''}" data-t="${t.id}"><span class="cbx ${uQ.sel.has(t.id)?'ck':''}" data-cb="${t.id}" style="cursor:pointer"></span><span class="avl" style="background:${col(t.name)};margin-top:2px;position:relative;overflow:hidden">${esc(ini(t.name))}${pimg(t.photo)}</span><div style="min-width:0"><div class="n">${esc(t.name)}${t.tags.map(id=>{const g=ST.tags.find(x=>x.id===id);return g?`<span style="display:inline-block;margin-left:8px;padding:1px 7px;border-radius:4px;font-size:10px;font-weight:500;vertical-align:1px;background:${g.color}22;color:${g.color}">${esc(g.name)}</span>`:'';}).join('')}${F.has(t.id)?' <i class="bi bi-star-fill" style="color:#f0a020;font-size:10px"></i>':''}</div><div class="p" dir="auto">${t.lastFrom==='me'?'You: ':''}${esc(t.last)}</div><div class="f">From: ${esc(t.accountName)}${t.campaignName?' · '+esc(t.campaignName):''}</div></div><span class="tm">${ago(t.lastAt)}</span><span class="dots" data-dt="${t.id}">•••</span></div>`).join('')||'<div style="padding:30px;text-align:center;color:#777;font-size:12px">No conversations yet. Replies are read every 4 to 7 minutes.</div>'}</div></div>
 <div style="flex:1;position:relative;min-width:0;${mobile&&!uQ.open?'display:none':''}" id="uc"><div style="position:absolute;left:0;right:0;top:215px;text-align:center"><div style="width:150px;height:92px;margin:0 auto 14px;position:relative"><div style="position:absolute;left:0;top:0;width:90px;height:30px;border-radius:5px;background:#e6ecf4"></div><div style="position:absolute;left:30px;top:30px;width:90px;height:30px;border-radius:5px;background:#cfe0f7"></div><div style="position:absolute;left:12px;top:60px;width:90px;height:30px;border-radius:5px;background:#e6ecf4"></div></div><div style="font-weight:600;font-size:13px">Start chatting</div><div style="font-size:11.5px;color:#555;margin-top:6px">Click on a conversation to start</div></div></div></div>`;
 $$('[data-ut]').forEach(b=>b.onclick=()=>{uQ.tab=b.dataset.ut;pUni();});$('#u-a').onchange=e=>{uQ.acc=e.target.value;pUni();};
 $('#u-t').oninput=e=>{uQ.text=e.target.value;const p=e.target.selectionStart;pUni().then(()=>{const n=$('#u-t');n.focus();n.selectionStart=n.selectionEnd=p;});};
 $('#fb').onclick=e=>{e.stopPropagation();dotsMenu($('#fb'),[['All tags',()=>{uQ.tag='';pUni();}],...ST.tags.map(g=>[g.name,()=>{uQ.tag=g.id;pUni();},g.color])]);};
 $('#sa').onclick=()=>{if(nsel===T.length)uQ.sel.clear();else T.forEach(t=>uQ.sel.add(t.id));pUni();};
 $('#ua-tag').onclick=e=>{e.stopPropagation();if(!nsel)return;dotsMenu($('#ua-tag'),ST.tags.map(g=>['Tag: '+g.name,async()=>{for(const t of T.filter(t=>uQ.sel.has(t.id)))await api('/threads/tag',{id:t.id,tag:g.id,on:true});uQ.sel.clear();await refresh();pUni();},g.color]).concat(ST.tags.length?[]:[['No tags yet. Open a conversation to create one.',()=>{}]]));};
 $$('[data-vis]').forEach(b=>b.onclick=()=>toast('This control is not available in this tool yet.',3000));
 $$('[data-cb]').forEach(b=>b.onclick=e=>{e.stopPropagation();const id=b.dataset.cb;uQ.sel.has(id)?uQ.sel.delete(id):uQ.sel.add(id);pUni();});
 $$('[data-dt]').forEach(b=>b.onclick=e=>{e.stopPropagation();const id=b.dataset.dt;const f=favs();dotsMenu(b,[[f.has(id)?'Remove from favorites':'Add to favorites',()=>{f.has(id)?f.delete(id):f.add(id);saveFavs(f);pUni();}]]);});
 $$('[data-t]').forEach(r=>r.onclick=()=>{uQ.cur=r.dataset.t;uQ.open=true;pUni();});
 if(uQ.cur)await chatView();}
async function chatView(){
 let t;try{t=await api('/threads/'+uQ.cur);}catch{uQ.cur=null;return;}
 if(t.unread)api('/threads/read',{id:t.id}).catch(()=>{});
 const tg=ST.tags;
 $('#uc').innerHTML=`<div class="chat"><div class="d-flex align-items-center" style="height:60px;padding:0 15px;border-bottom:1px solid #eef1f5;gap:12px"><i class="bi bi-chevron-left" id="u-bk" style="cursor:pointer;${innerWidth>700?'display:none':''}"></i><span class="avl" style="background:${col(t.name)};position:relative;overflow:hidden">${esc(ini(t.name))}${pimg(t.photo)}</span><div><div style="font-weight:600;font-size:12.5px">${esc(t.name)}</div><div style="font-size:10.5px;color:#888">Talking from <b style="color:#666">${esc(t.accountName)}</b></div></div>
 <span class="sq ms-auto" id="u-tag" style="cursor:pointer" data-tip="Tags"><i class="bi bi-tag"></i></span></div>
 <div class="msgs" id="u-m">${t.messages.map(m=>`<div class="msg ${m.from}" dir="auto">${esc(m.text)}<small>${dt(m.ts)}${m.status==='sending'?' · Sending…':m.status==='failed'?' · Failed: '+esc(m.error||''):m.status==='uncertain'?' · Uncertain':''}</small></div>`).join('')}</div>
 <div style="padding:12px 15px;border-top:1px solid #eef1f5"><div style="font-size:11px;color:#555;margin-bottom:6px">Sent from: <b>${esc(t.accountName)}</b> only ${t.canSend?`· ${t.left} messages left today`:''}</div>${t.canSend?'':`<div class="er" style="margin:0 0 6px">${esc(t.whyNot)}: the inbox is disabled.</div>`}
 <div class="d-flex" style="gap:8px"><textarea class="i" id="u-box" rows="2" dir="auto" placeholder="Send a message..." ${t.canSend?'':'disabled'}></textarea><span class="bb ${t.canSend?'':'dis'}" id="u-send"><i class="bi bi-send"></i></span></div></div></div>`;
 const m=$('#u-m');m.scrollTop=m.scrollHeight;
 $('#u-bk').onclick=()=>{uQ.open=false;pUni();};
 const send=async()=>{const v=$('#u-box').value.trim();if(!v)return;try{await api('/threads/send',{id:t.id,text:v});$('#u-box').value='';chatView();}catch(e){toast(e.message,5000);}};
 $('#u-send').onclick=send;$('#u-box').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send();}};
 $('#u-tag').onclick=e=>{e.stopPropagation();const mm=document.createElement('div');mm.className='ddm';const r=e.currentTarget.getBoundingClientRect();mm.style.left=Math.max(6,r.right-220)+'px';mm.style.top=(r.bottom+4)+'px';mm.style.width='220px';
  mm.innerHTML='<div data-new="1" style="font-weight:600;color:#0F223E">+ Create tag</div>'+tg.map(g=>`<div data-g="${g.id}"><input type="checkbox" ${t.tags.includes(g.id)?'checked':''} style="pointer-events:none"> <span style="color:${g.color};font-weight:600">${esc(g.name)}</span> <i class="bi bi-trash3" data-gd="${g.id}" style="float:right;color:#999"></i></div>`).join('');document.body.append(mm);
  mm.onclick=async ev=>{ev.stopPropagation();const d=ev.target.closest('[data-gd]');if(d){await api('/tags/delete',{id:d.dataset.gd});mm.remove();await refresh();chatView();return;}const n=ev.target.closest('[data-new]');if(n){mm.remove();tagModal(t.id);return;}const g=ev.target.closest('[data-g]');if(g){const on=!t.tags.includes(g.dataset.g);await api('/threads/tag',{id:t.id,tag:g.dataset.g,on});mm.remove();chatView();}};
  const rm=()=>{mm.remove();document.removeEventListener('click',rm);};setTimeout(()=>document.addEventListener('click',rm),0);};}
function tagModal(tid){modal(`<div style="font-size:13px;font-weight:600;margin-bottom:14px">Create a new Tag</div><div class="fl">Your tag name:</div><input class="i" id="tg-n"><div class="fl" style="margin-top:12px">Color:</div><div class="d-flex" style="gap:8px">${['#0F223E','#2aa57a','#c0399c','#f0a020','#d33333'].map((c,i)=>`<label><input type="radio" name="tgc" value="${c}" ${i?'':'checked'}> <span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${c};vertical-align:middle"></span></label>`).join('')}</div><div class="d-flex" style="gap:10px;margin-top:18px"><span class="bo" id="tg-x" style="flex:1;justify-content:center">Discard</span><span class="bg" id="tg-ok" style="flex:1;justify-content:center">Create Tag</span></div>`,401);
 $('#tg-x').onclick=closeAll;$('#tg-ok').onclick=async()=>{try{const g=await api('/tags/save',{name:$('#tg-n').value,color:$('input[name=tgc]:checked').value});await api('/threads/tag',{id:tid,tag:g.id,on:true});closeAll();await refresh();chatView();}catch(e){toast(e.message);}};}
// ---------- live refresh (skipped while typing, in a drawer/modal, or in the wizard)
setInterval(async()=>{if(document.hidden||busyUI||route.page==='new-campaign')return;if(/INPUT|TEXTAREA|SELECT/.test((document.activeElement||{}).tagName||''))return;await render();},5000);
document.addEventListener('click',e=>{const mn=document.getElementById('fa-menu');if(mn&&!e.target.closest('#fa-add'))mn.style.display='none';const t=e.target.closest('.rl[data-go]');if(t)go(t.dataset.go);});
/* v18: top timer bar - upcoming operations with live countdowns */
const OP_ICON={conn:'bi-person-plus',msg:'bi-envelope',view:'bi-eye',follow:'bi-plus-circle',like:'bi-hand-thumbs-up','accept-check':'bi-person-check','reply-check':'bi-chat-left-text',decision:'bi-hourglass-split',window:'bi-clock'};
function fmtRemain(ms){if(ms<=0)return 'now';const s=Math.ceil(ms/1000);if(s<3600)return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');if(s<86400)return Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m';return Math.floor(s/86400)+'d '+Math.floor(s%86400/3600)+'h';}
let opData=null;
function opTick(){if(!opData)return;const now=Date.now();$$('#opbar [data-op-at]').forEach(el=>{const at=+el.dataset.opAt;el.textContent=fmtRemain(at-now);const chip=el.closest('.opc');if(chip)chip.classList.toggle('soon',at-now<60000);});}
/* v31: one row per account, compact icon+countdown chips (hover shows what, which campaign
   and the exact time), '+N more' per row, and the bar scrolls vertically past 5 rows. */
async function opLoad(){try{opData=await api('/upcoming');const box=$('#opb-rows');if(!box)return;
 const ops=opData.ops||[];
 const tip=o=>{const t=new Date(o.at);return esc(o.label)+(o.campaign?' \u00b7 '+esc(o.campaign):'')+' \u00b7 '+t.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});};
 const chipH=o=>`<span class="opc" title="${tip(o)}"><i class="bi ${OP_ICON[o.kind]||'bi-clock'}"></i><b data-op-at="${o.at}">${fmtRemain(o.at-Date.now())}</b></span>`;
 let html;
 if(!ops.length)html='<div class="oprow"><span class="opc dim">No upcoming operations</span></div>';
 else{const byWho=new Map();
  for(const o of ops){const w=o.who||'(any sender)';if(!byWho.has(w))byWho.set(w,[]);byWho.get(w).push(o);}
  html=[...byWho].map(([w,list])=>{const shown=list.slice(0,6),rest=list.length-6;
   return `<div class="oprow"><span class="opwho" title="${esc(w)}">${esc(w)}</span>${shown.map(chipH).join('')}${rest>0?`<span class="opc dim" title="${esc(list.slice(6).map(o=>o.label+(o.campaign?' \u00b7 '+o.campaign:'')).join('\n'))}">+${rest} more</span>`:''}</div>`;}).join('');}
 box.innerHTML=html;
 const bar=$('#opbar');if(bar)document.documentElement.style.setProperty('--opb-h',bar.offsetHeight+'px');
 opTick();}catch(e){}}
opLoad();setInterval(opLoad,10000);setInterval(opTick,1000);
parse();render();
})();

