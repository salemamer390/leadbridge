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
  '<td>'+(c.phone?'<div class="who">'+esc(c.phone)+'</div><div class="sub">'+esc(c.user)+'</div>':'<div class="sub">'+esc(c.user)+'</div>')+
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
function render(){
 var clients=state.clients||[];
 var pending=clients.filter(function(c){return c.pending;}).length;
 whoami.textContent=state.admin?state.admin.user:'';
 outBtn.hidden=false;pwBtn.hidden=false;
 main.innerHTML='';
 var signin=location.origin+'/login';
 var table=clients.length
  ? '<table class="tbl"><thead><tr><th>Client</th><th>Contact / login</th><th>Accounts</th><th>Status</th><th>Last sign-in</th><th class="r">Actions</th></tr></thead><tbody>'+clients.map(rowHtml).join('')+'</tbody></table>'
  : '<div class="empty">No clients yet. Add the first one.</div>';
 main.appendChild(el(
  '<div>'+
   '<div class="head"><h1>Clients <span style="color:#8a93a0;font-weight:500;font-size:13px">('+clients.length+')</span>'+
    (pending?'<span class="pill pend" style="margin-left:10px;vertical-align:3px">'+pending+' waiting to be activated</span>':'')+'</h1>'+
    '<button class="btn sm" id="addBtn"><i class="bi bi-plus-lg"></i> Add client</button></div>'+
   '<p class="hint">People can create their own account at <b>'+esc(signin)+'</b>; a new sign-up stays switched off until you activate it. Switching a client off stops their app and any campaign it is running. <b>Accounts</b> is the most LinkedIn accounts a client may add; accounts they already have keep working.</p>'+
   '<div class="panel">'+table+'</div>'+
   '<p class="hint" style="margin-top:14px;font-size:11px">LeadBridge '+esc(state.version||'')+'</p>'+
  '</div>'));
 main.querySelector('#addBtn').addEventListener('click',openAdd);
 if(!poll)poll=setInterval(refresh,5000);
}

function refresh(){
 if(!state)return;
 if(document.querySelector('dialog[open]'))return;
 api('/api/admin/state').then(function(s){
  function sig(list){return JSON.stringify((list||[]).map(function(c){return [c.id,c.enabled,c.pending,c.running,c.failures,c.lastLoginAt,c.name,c.user,c.folder,c.phone,c.email,c.hasPassword,c.accountLimit,c.accountsUsed];}));}
  var before=sig(state.clients),after=sig(s.clients);
  state=s;
  if(before!==after)render();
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
