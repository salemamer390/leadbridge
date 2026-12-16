// LeadBridge admin panel. Its own page, separate from the client app.
(function(){
'use strict';
var main=document.getElementById('main');
var whoami=document.getElementById('whoami');
var outBtn=document.getElementById('outBtn');
var pwBtn=document.getElementById('pwBtn');
var state=null,poll=null;

function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function el(html){var d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function api(path,body){
 var o=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-LB-Action':'1'},body:JSON.stringify(body)};
 return fetch(path,o).then(function(r){
  return r.json().catch(function(){return {};}).then(function(j){
   if(!r.ok){var e=new Error(j.error||('Request failed ('+r.status+')'));e.status=r.status;e.body=j;throw e;}
   return j;
  });
 });
}
function fmt(ts){
 if(!ts)return '—';
 var d=new Date(ts);
 return d.toLocaleDateString(undefined,{day:'2-digit',month:'short',year:'numeric'})+' '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
}
function showErr(node,msg){if(!node)return;if(msg){node.textContent=msg;node.classList.add('on');}else{node.textContent='';node.classList.remove('on');}}
function clearSessionUi(){whoami.textContent='';outBtn.hidden=true;pwBtn.hidden=true;}
function stopPoll(){if(poll){clearInterval(poll);poll=null;}}

// ---------- first run: create the administrator
function setupForm(){
 clearSessionUi();stopPoll();
 main.innerHTML='';
 main.appendChild(el(
  '<div class="wrap" style="min-height:auto;padding:40px 0">'+
   '<div class="card">'+
    '<div class="brand"><img class="wm" src="/img/leadbridge-wordmark.png" alt="LeadBridge"><div class="bs">Admin</div></div>'+
    '<h2>Create the administrator</h2>'+
    '<p class="sub">This account opens the admin panel. It is not a client account and it does not run LinkedIn work.</p>'+
    '<form id="sf" novalidate>'+
     '<div class="field"><label for="su">Username</label><input id="su" autocapitalize="none" spellcheck="false" autocomplete="username"></div>'+
     '<div class="field"><label for="sp">Password</label><input id="sp" type="password" autocomplete="new-password"></div>'+
     '<div class="field"><label for="sp2">Confirm password</label><input id="sp2" type="password" autocomplete="new-password"></div>'+
     '<div class="err" id="se"></div>'+
     '<button class="btn" type="submit" id="sg">Create administrator</button>'+
    '</form>'+
   '</div>'+
  '</div>'));
 var f=main.querySelector('#sf'),u=main.querySelector('#su'),p=main.querySelector('#sp'),p2=main.querySelector('#sp2'),e=main.querySelector('#se'),g=main.querySelector('#sg');
 u.focus();
 f.addEventListener('submit',function(ev){
  ev.preventDefault();showErr(e,'');
  if(!u.value.trim())return showErr(e,'Enter a username.');
  if(String(p.value).length<8)return showErr(e,'The password must be at least 8 characters.');
  if(p.value!==p2.value)return showErr(e,'The two passwords do not match.');
  g.disabled=true;g.textContent='Creating…';
  api('/api/setup',{user:u.value.trim(),password:p.value}).then(function(){load();}).catch(function(err){
   g.disabled=false;g.textContent='Create administrator';showErr(e,err.message);
  });
 });
}

// ---------- administrator sign-in
function signInForm(){
 clearSessionUi();stopPoll();
 main.innerHTML='';
 main.appendChild(el(
  '<div class="wrap" style="min-height:auto;padding:40px 0">'+
   '<div class="card">'+
    '<div class="brand"><img class="wm" src="/img/leadbridge-wordmark.png" alt="LeadBridge"><div class="bs">Admin</div></div>'+
    '<h2>Administrator sign-in</h2>'+
    '<p class="sub">Only the administrator can open this page.</p>'+
    '<form id="lf" novalidate>'+
     '<div class="field"><label for="lu">Username</label><input id="lu" autocapitalize="none" spellcheck="false" autocomplete="username"></div>'+
     '<div class="field"><label for="lp">Password</label><input id="lp" type="password" autocomplete="current-password"></div>'+
     '<div class="err" id="le"></div>'+
     '<button class="btn" type="submit" id="lg">Sign in</button>'+
    '</form>'+
   '</div>'+
  '</div>'));
 var f=main.querySelector('#lf'),u=main.querySelector('#lu'),p=main.querySelector('#lp'),e=main.querySelector('#le'),g=main.querySelector('#lg');
 u.focus();
 f.addEventListener('submit',function(ev){
  ev.preventDefault();showErr(e,'');
  if(!u.value.trim()||!p.value)return showErr(e,'Enter your username and password.');
  g.disabled=true;g.textContent='Signing in…';
  api('/api/admin/login',{user:u.value.trim(),password:p.value}).then(function(j){
   if(j.role!=='admin')throw new Error('Wrong username or password.');
   load();
  }).catch(function(err){
   g.disabled=false;g.textContent='Sign in';showErr(e,err.message);p.value='';p.focus();
  });
 });
}

// ---------- panel
function statusPill(c){
 if(c.pending)return '<span class="pill pend"><span class="dot"></span>Waiting for you</span>';
 if(!c.enabled)return '<span class="pill off"><span class="dot"></span>App stopped</span>';
 if(c.running)return '<span class="pill on"><span class="dot"></span>App running</span>';
 if(c.failures)return '<span class="pill warn"><span class="dot"></span>Not starting</span>';
 return '<span class="pill"><span class="dot"></span>App stopped</span>';
}
function usedText(c){
 var used=Number(c.accountsUsed||0),lim=Number(c.accountLimit);
 var over=used>lim;
 return '<div class="sub'+(over?' over':'')+'" id="used-'+esc(c.id)+'">'+used+' used'+(over?' - over the limit':'')+'</div>';
}
function rowHtml(c){
 return '<tr data-id="'+esc(c.id)+'">'+
  '<td><div class="nm" title="Data folder: data\\clients\\'+esc(c.folder||'')+'">'+esc(c.name)+'</div><div class="sub">Created '+fmt(c.createdAt)+'</div>'+
   (c.folder&&c.folder!==c.name?'<div class="sub">folder: '+esc(c.folder)+'</div>':'')+'</td>'+
  '<td><div class="who">'+esc(c.email||c.user)+'</div>'+
   (c.phone?'<div class="sub">'+esc(c.phone)+'</div>':'')+
   (c.hasPassword?'':' <span class="pill warn">no password</span>')+'</td>'+
  '<td><div class="lim"><span class="lbl">max</span><input class="num" type="number" min="0" max="100" step="1" value="'+esc(c.accountLimit)+'" data-lim="'+esc(c.id)+'" title="LinkedIn accounts this client may add"></div>'+usedText(c)+'</td>'+
  '<td><label class="sw"><input type="checkbox" data-id="'+esc(c.id)+'"'+(c.enabled?' checked':'')+'><span class="tr"></span><span class="lbl">'+(c.enabled?'On':'Off')+'</span></label>'+
   (c.pending?'<div class="sub" style="margin-top:5px">New sign-up</div>':'')+
   '<div class="sub" style="margin-top:6px" id="st-'+esc(c.id)+'">'+statusPill(c)+'</div></td>'+
  '<td>'+fmt(c.lastLoginAt)+'</td>'+
  '<td class="r"><div class="acts">'+
   (c.pending?'<button class="btn-o go" data-act="activate" data-id="'+esc(c.id)+'">Activate</button>':'')+
   '<button class="btn-o" data-act="edit" data-id="'+esc(c.id)+'">Edit</button>'+
   '<button class="btn-o" data-act="restart" data-id="'+esc(c.id)+'"'+(c.enabled?'':' disabled style="opacity:.5;cursor:default"')+'>Restart</button>'+
   '<button class="btn-o danger" data-act="del" data-id="'+esc(c.id)+'">Delete</button>'+
  '</div></td>'+
 '</tr>';
}
// ---------- public link (tunnel)
var tokDraft='',domDraft=null,tunBusy=false;
function tunLabel(k){return k==='ngrok'?'ngrok':'Cloudflare';}
function tunnelHtml(){
 var t=state.tunnel||{},cfg=t.config||{};
 var prov=t.provider==='ngrok'?'ngrok':'cloudflare';
 var url=t.url||'',err=t.error||'',running=!!t.running;
 var bins=t.binaries||{};
 var runProv=t.runningProvider||'';
 var auto=cfg.autoStart!==false;
 var pill=running?'<span class="pill on"><span class="dot"></span>Tunnel running'+(runProv&&runProv!==prov?' ('+(runProv==='ngrok'?'ngrok':'Cloudflare')+')':'')+'</span>':(err?'<span class="pill warn"><span class="dot"></span>Not running</span>':'<span class="pill"><span class="dot"></span>Off</span>');
 var tab=function(k,label){return '<button type="button" class="ptab'+(prov===k?' on':'')+'" data-prov="'+k+'">'+label+'</button>';};
 var provNote=prov==='cloudflare'
  ? 'No account, no card, nothing to fill in. Cloudflare hands out a temporary address that anyone with the link can open.'
  : 'Uses your own ngrok account. Paste the authtoken from your ngrok dashboard. It is kept on this computer only, in the data folder, never in the app files you share.';
 var body='';
 if(prov==='cloudflare'){
  body='<div class="prow"><span class="plbl">cloudflared</span>'+(bins.cloudflare?'<span class="pill on"><span class="dot"></span>Ready</span>':'<span class="pill">Downloaded on the first start</span>')+'</div>';
 }else{
  body='<div class="fld"><label for="ngTok">ngrok authtoken '+(cfg.ngrokTokenSet?'<span class="pill on" style="vertical-align:1px">saved</span>':'')+'</label>'+
   '<input id="ngTok" type="password" autocomplete="off" spellcheck="false" placeholder="'+(cfg.ngrokTokenSet?'saved - paste a new one to replace it':'paste your authtoken')+'"></div>'+
   '<div class="fld"><label for="ngDom">Fixed dev domain</label><input id="ngDom" type="text" autocapitalize="none" spellcheck="false" placeholder="xxxx.ngrok-free.app" value="'+esc(domDraft!==null?domDraft:(cfg.ngrokDomain||''))+'"></div>'+
   '<div class="prow"><button type="button" class="btn-o" id="tunSave">Save ngrok settings</button><span class="plbl">ngrok</span>'+(bins.ngrok?'<span class="pill on"><span class="dot"></span>Ready</span>':'<span class="pill">Downloaded on the first start</span>')+'</div>';
 }
 var btns=running
  ? '<button type="button" class="btn-o danger" id="tunStop">Stop public link</button>'
  : '<button type="button" class="btn-o go" id="tunStart">Start public link</button>';
 return '<div class="panel pub">'+
  '<div class="pubh"><h2>Public link</h2>'+pill+'</div>'+
  '<p class="hint">Lets people outside this computer open the LeadBridge sign-in page over the internet. The local app keeps working either way: if the tunnel cannot start, this page says why and nothing else changes.</p>'+
  '<div class="prow" style="margin-bottom:8px"><label class="sw"><input type="checkbox" id="tunAuto"'+(auto?' checked':'')+'><span class="tr"></span><span class="lbl">'+(auto?'On':'Off')+'</span></label>'+
   '<span class="plbl">Start the public link when LeadBridge starts</span></div>'+
  '<p class="hint" style="margin-bottom:14px">'+(auto
   ?'The tunnel comes up with the app, with the provider chosen below, so the address works after a restart without pressing Start. If it cannot start, LeadBridge says why here and the local app keeps working.'
   :'The tunnel does not start with the app. Press Start public link below when you want it.')+'</p>'+
  '<div class="ptabs">'+tab('cloudflare','Cloudflare (no account)')+tab('ngrok','ngrok (your token)')+'</div>'+
  '<p class="hint" style="margin-bottom:12px">'+provNote+'</p>'+
  body+
  '<div class="prow" style="margin-top:12px">'+btns+'</div>'+
  (url?'<div class="urlrow"><div class="url" id="pubUrl">'+esc(url)+'</div><button type="button" class="btn-o" id="tunCopy">Copy</button></div>':'')+
  (running&&runProv&&runProv!==prov?'<div class="pnote amber">The running tunnel is '+(runProv==='ngrok'?'ngrok':'Cloudflare')+'. Stop it before starting '+tunLabel(prov)+'.</div>':'')+
  (running?'<div class="pnote">Anyone with this address reaches the sign-in page. The administrator panel sits on the same address at <b>/admin</b> and still asks for the administrator password.</div>':'')+
  '<div class="pnote amber">'+(prov==='cloudflare'
    ?'This address is temporary: it changes every time the tunnel restarts, so send the new one to the client after a restart.'
    :'This address stays the same as long as the fixed dev domain above is the one on your ngrok account.')+'</div>'+
  '<div class="later"><label for="pubHost">Permanent hostname (for later)</label>'+
   '<input id="pubHost" type="text" value="'+esc(cfg.hostname||'')+'" placeholder="app.yourdomain.com" disabled>'+
   '<div class="sub" style="margin-top:5px">Not used yet. For a domain of your own once there is a Cloudflare account to attach it to.</div></div>'+
  '<div class="err'+(err?' on':'')+'" id="tunErr" style="margin:12px 0 0">'+esc(err)+'</div>'+
 '</div>';
}
function showTunErr(msg){var n=document.getElementById('tunErr');if(!n)return;n.textContent=msg||'';if(msg)n.classList.add('on');else n.classList.remove('on');}
function copyText(u,btn){
 if(!u)return;
 var done=function(){var t=btn.textContent;btn.textContent='Copied';setTimeout(function(){btn.textContent=t;},1500);};
 var fb=function(){var ta=document.createElement('textarea');ta.value=u;ta.style.position='fixed';ta.style.top='-100px';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');done();}catch(e){}document.body.removeChild(ta);};
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(u).then(done,fb);else fb();
}
function bindTunnel(){
 var t=state.tunnel||{};
 var prov=t.provider==='ngrok'?'ngrok':'cloudflare';
 var tabs=document.querySelectorAll('.pub .ptab');
 for(var i=0;i<tabs.length;i++)tabs[i].addEventListener('click',function(){
  var k=this.getAttribute('data-prov');
  api('/api/admin/tunnel/config',{provider:k}).then(function(r){state.tunnel=r.tunnel;render();}).catch(function(){state.tunnel.provider=k;render();});
 });
 var tok=document.getElementById('ngTok');
 if(tok)tok.addEventListener('input',function(){tokDraft=tok.value;});
 var autoSw=document.getElementById('tunAuto');
 if(autoSw)autoSw.addEventListener('change',function(){
  var on=autoSw.checked;
  autoSw.disabled=true;
  api('/api/admin/tunnel/config',{autoStart:on}).then(function(r){state.tunnel=r.tunnel;render();})
   .catch(function(e){autoSw.disabled=false;autoSw.checked=!on;showTunErr(e.message);});
 });
 var dom=document.getElementById('ngDom');
 if(dom)dom.addEventListener('input',function(){domDraft=dom.value;});
 var save=document.getElementById('tunSave');
 if(save)save.addEventListener('click',function(){
  var body={provider:prov};
  if(tok&&tok.value.trim())body.ngrokToken=tok.value.trim();
  if(dom)body.ngrokDomain=dom.value.trim();
  save.disabled=true;save.textContent='Saving…';
  api('/api/admin/tunnel/config',body).then(function(r){tokDraft='';domDraft=null;state.tunnel=r.tunnel;render();})
   .catch(function(e){save.disabled=false;save.textContent='Save ngrok settings';showTunErr(e.message);});
 });
 var start=document.getElementById('tunStart');
 if(start)start.addEventListener('click',function(){
  start.disabled=true;start.textContent='Starting…';showTunErr('');
  tunBusy=true;
  api('/api/admin/tunnel/start',{provider:prov}).then(function(r){tunBusy=false;state.tunnel=r.tunnel;render();})
   .catch(function(e){tunBusy=false;if(e.body&&e.body.tunnel)state.tunnel=e.body.tunnel;render();showTunErr(e.message);});
 });
 var stop=document.getElementById('tunStop');
 if(stop)stop.addEventListener('click',function(){
  stop.disabled=true;stop.textContent='Stopping…';
  api('/api/admin/tunnel/stop',{}).then(function(r){state.tunnel=r.tunnel;render();})
   .catch(function(e){stop.disabled=false;stop.textContent='Stop public link';showTunErr(e.message);});
 });
 var cp=document.getElementById('tunCopy');
 if(cp)cp.addEventListener('click',function(){copyText(t.url||'',cp);});
}

function render(){
 var clients=state.clients||[];
 var pending=clients.filter(function(c){return c.pending;}).length;
 whoami.textContent=state.admin?state.admin.user:'';
 outBtn.hidden=false;pwBtn.hidden=false;
 main.innerHTML='';
 var signin=location.origin+'/login';
 var table=clients.length
  ? '<table class="tbl"><thead><tr><th>Client</th><th>Contact</th><th>Accounts</th><th>Status</th><th>Last sign-in</th><th class="r">Actions</th></tr></thead><tbody>'+clients.map(rowHtml).join('')+'</tbody></table>'
  : '<div class="empty">No clients yet. Add the first one.</div>';
 main.appendChild(el(
  '<div>'+
   '<div class="head"><h1>Clients <span style="color:#8a93a0;font-weight:500;font-size:13px">('+clients.length+')</span>'+
    (pending?'<span class="pill pend" style="margin-left:10px;vertical-align:3px">'+pending+' waiting to be activated</span>':'')+'</h1>'+
    '<button class="btn sm" id="addBtn"><i class="bi bi-plus-lg"></i> Add client</button></div>'+
   '<p class="hint">People can create their own account at <b>'+esc(signin)+'</b>; a new sign-up stays switched off until you activate it. Switching a client off stops their app and any campaign it is running. <b>Accounts</b> is the most LinkedIn accounts a client may add; accounts they already have keep working.</p>'+
   '<div class="panel">'+table+'</div>'+
   tunnelHtml()+
   '<p class="hint" style="margin-top:14px;font-size:11px">LeadBridge '+esc(state.version||'')+'</p>'+
  '</div>'));
 main.querySelector('#addBtn').addEventListener('click',openAdd);
 bindTunnel();
 if(!poll)poll=setInterval(refresh,5000);
}

function refresh(){
 if(!state)return;
 if(document.querySelector('dialog[open]'))return;
 api('/api/admin/state').then(function(s){
  function sig(list){return JSON.stringify((list||[]).map(function(c){return [c.id,c.enabled,c.pending,c.running,c.failures,c.lastLoginAt,c.name,c.user,c.folder,c.phone,c.email,c.hasPassword,c.accountLimit,c.accountsUsed];}));}
  function tsig(x){var t=(x&&x.tunnel)||{},c=t.config||{},b=t.binaries||{};return JSON.stringify([t.provider,t.runningProvider,t.running,t.url,t.error,c.ngrokTokenSet,c.ngrokDomain,c.autoStart,!!b.cloudflare,!!b.ngrok]);}
  var before=sig(state.clients),after=sig(s.clients),tb=tsig(state),ta=tsig(s);
  state=s;
  if(before!==after||(tb!==ta&&!tunBusy))render();
 }).catch(function(e){
  if(e.status===401){stopPoll();load();}
 });
}

function load(){
 api('/api/admin/state').then(function(s){state=s;render();}).catch(function(e){
  stopPoll();
  if(e.status===401){
   var ex=e.body&&e.body.adminExists;
   if(ex===false)setupForm();else signInForm();
   return;
  }
  main.innerHTML='';
  main.appendChild(el('<div class="panel"><div class="empty">'+esc(e.message)+'</div></div>'));
 });
}

// ---------- actions
function clientById(id){return (state.clients||[]).find(function(c){return c.id===id;});}

main.addEventListener('change',function(ev){
 var inp=ev.target;
 if(inp&&inp.dataset&&inp.dataset.lim){
  var cl=clientById(inp.dataset.lim);
  if(!cl)return;
  var v=String(inp.value).trim();
  var n=Number(v);
  if(v===''||!Number.isInteger(n)||n<0||n>100){
   inp.value=cl.accountLimit;
   window.alert('Enter a whole number from 0 to 100.');
   return;
  }
  if(n===Number(cl.accountLimit))return;
  inp.disabled=true;
  api('/api/admin/clients/limit',{id:cl.id,accountLimit:n}).then(function(j){
   var i=(state.clients||[]).findIndex(function(x){return x.id===cl.id;});
   if(i>=0)state.clients[i]=j.client;
   render();
  }).catch(function(e){
   inp.disabled=false;inp.value=cl.accountLimit;
   window.alert(e.message);
  });
  return;
 }
 if(!inp||inp.type!=='checkbox'||!inp.dataset.id)return;
 var c=clientById(inp.dataset.id);
 if(!c)return;
 var on=inp.checked;
 if(!on&&!window.confirm('Switch '+c.name+' off?\n\nTheir app stops now, including any campaign it is running, and they cannot sign in until you switch it back on.')){
  inp.checked=true;return;
 }
 inp.disabled=true;
 var lbl=inp.parentElement.querySelector('.lbl');
 if(lbl)lbl.textContent=on?'Starting…':'Stopping…';
 api('/api/admin/clients/toggle',{id:c.id,enabled:on}).then(function(j){
  var i=(state.clients||[]).findIndex(function(x){return x.id===c.id;});
  if(i>=0)state.clients[i]=j.client;
  render();
 }).catch(function(e){
  inp.disabled=false;inp.checked=!on;
  if(lbl)lbl.textContent=!on?'On':'Off';
  window.alert(e.message);
 });
});

main.addEventListener('click',function(ev){
 var b=ev.target.closest('button[data-act]');
 if(!b)return;
 var c=clientById(b.dataset.id);
 if(!c)return;
 if(b.dataset.act==='edit')openEdit(c);
 if(b.dataset.act==='activate'){
  b.disabled=true;b.textContent='Activating…';
  api('/api/admin/clients/activate',{id:c.id}).then(function(j){
   var i=(state.clients||[]).findIndex(function(x){return x.id===c.id;});
   if(i>=0)state.clients[i]=j.client;
   render();
  }).catch(function(e){b.disabled=false;b.textContent='Activate';window.alert(e.message);});
 }
 if(b.dataset.act==='del')openDel(c);
 if(b.dataset.act==='restart'){
  b.disabled=true;b.textContent='Restarting…';
  api('/api/admin/clients/restart',{id:c.id}).then(function(j){
   var i=(state.clients||[]).findIndex(function(x){return x.id===c.id;});
   if(i>=0)state.clients[i]=j.client;
   render();
  }).catch(function(e){b.disabled=false;b.textContent='Restart';window.alert(e.message);});
 }
});

// ---------- add client
var dlgAdd=document.getElementById('dlgAdd');
function openAdd(){
 ['addName','addUser','addPass','addPass2'].forEach(function(id){document.getElementById(id).value='';});
 document.getElementById('addLimit').value='1';
 showErr(document.getElementById('addErr'),'');
 document.getElementById('addName').focus();
 dlgAdd.showModal();
}
document.getElementById('addCancel').addEventListener('click',function(){dlgAdd.close();});
document.getElementById('addGo').addEventListener('click',function(){
 var name=document.getElementById('addName').value.trim();
 var user=document.getElementById('addUser').value.trim();
 var p=document.getElementById('addPass').value,p2=document.getElementById('addPass2').value;
 var limRaw=String(document.getElementById('addLimit').value).trim();
 var lim=Number(limRaw);
 var e=document.getElementById('addErr'),g=document.getElementById('addGo');
 showErr(e,'');
 if(!name)return showErr(e,'Enter the client name.');
 if(!user)return showErr(e,'Enter a username.');
 if(String(p).length<8)return showErr(e,'The password must be at least 8 characters.');
 if(p!==p2)return showErr(e,'The two passwords do not match.');
 if(limRaw===''||!Number.isInteger(lim)||lim<0||lim>100)return showErr(e,'The LinkedIn account limit must be a whole number from 0 to 100.');
 g.disabled=true;g.textContent='Creating…';
 api('/api/admin/clients/create',{name:name,user:user,password:p,accountLimit:lim}).then(function(){
  dlgAdd.close();g.disabled=false;g.textContent='Create client';load();
 }).catch(function(err){g.disabled=false;g.textContent='Create client';showErr(e,err.message);});
});

// ---------- edit client
var dlgEdit=document.getElementById('dlgEdit'),editing=null;
function openEdit(c){
 editing=c;
 document.getElementById('editWho').textContent=c.user+(c.hasPassword?'':' - this client has no password yet');
 document.getElementById('editName').value=c.name;
 document.getElementById('editPass').value='';
 document.getElementById('editPass2').value='';
 showErr(document.getElementById('editErr'),'');
 dlgEdit.showModal();
}
document.getElementById('editCancel').addEventListener('click',function(){dlgEdit.close();});
document.getElementById('editGo').addEventListener('click',function(){
 if(!editing)return;
 var name=document.getElementById('editName').value.trim();
 var p=document.getElementById('editPass').value,p2=document.getElementById('editPass2').value;
 var e=document.getElementById('editErr'),g=document.getElementById('editGo');
 showErr(e,'');
 if(!name)return showErr(e,'Enter the client name.');
 if(p||p2){
  if(String(p).length<8)return showErr(e,'The new password must be at least 8 characters.');
  if(p!==p2)return showErr(e,'The two passwords do not match.');
 }
 g.disabled=true;g.textContent='Saving…';
 var body={id:editing.id,name:name};
 if(p)body.password=p;
 api('/api/admin/clients/update',body).then(function(){
  dlgEdit.close();g.disabled=false;g.textContent='Save';load();
 }).catch(function(err){g.disabled=false;g.textContent='Save';showErr(e,err.message);});
});

// ---------- delete client
var dlgDel=document.getElementById('dlgDel'),deleting=null;
function openDel(c){
 deleting=c;
 document.getElementById('delWho').textContent='Delete '+c.name+' ('+c.user+')?';
 dlgDel.showModal();
}
document.getElementById('delCancel').addEventListener('click',function(){dlgDel.close();});
document.getElementById('delGo').addEventListener('click',function(){
 if(!deleting)return;
 var g=document.getElementById('delGo');
 g.disabled=true;g.textContent='Deleting…';
 api('/api/admin/clients/delete',{id:deleting.id}).then(function(){
  dlgDel.close();g.disabled=false;g.textContent='Delete client';load();
 }).catch(function(err){g.disabled=false;g.textContent='Delete client';window.alert(err.message);});
});

// ---------- administrator password
var dlgPw=document.getElementById('dlgPw');
pwBtn.addEventListener('click',function(){
 ['pwCur','pwNew','pwNew2'].forEach(function(id){document.getElementById(id).value='';});
 showErr(document.getElementById('pwErr'),'');
 document.getElementById('pwCur').focus();
 dlgPw.showModal();
});
document.getElementById('pwCancel').addEventListener('click',function(){dlgPw.close();});
document.getElementById('pwGo').addEventListener('click',function(){
 var cur=document.getElementById('pwCur').value,n1=document.getElementById('pwNew').value,n2=document.getElementById('pwNew2').value;
 var e=document.getElementById('pwErr'),g=document.getElementById('pwGo');
 showErr(e,'');
 if(!cur)return showErr(e,'Enter your current password.');
 if(String(n1).length<8)return showErr(e,'The new password must be at least 8 characters.');
 if(n1!==n2)return showErr(e,'The two passwords do not match.');
 g.disabled=true;g.textContent='Saving…';
 api('/api/admin/password',{current:cur,password:n1}).then(function(){
  dlgPw.close();g.disabled=false;g.textContent='Save';
 }).catch(function(err){g.disabled=false;g.textContent='Save';showErr(e,err.message);});
});

outBtn.addEventListener('click',function(){
 api('/api/logout',{}).then(function(){location.replace('/login');}).catch(function(){location.replace('/login');});
});

load();
})();
