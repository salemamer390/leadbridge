// LeadBridge sign-in page.
(function(){
'use strict';
var body=document.getElementById('body');
var params=new URLSearchParams(location.search);
var offFlag=params.get('off')==='1';

function el(html){var d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

function api(path,body){
 var o=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-LB-Action':'1'},body:JSON.stringify(body)};
 return fetch(path,o).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok)throw new Error(j.error||('Request failed ('+r.status+')'));return j;});});
}

function signInForm(){
 var wrap=el(
  '<div>'+
   '<h2>Sign in</h2>'+
   '<p class="sub">Use the account your administrator gave you.</p>'+
   (offFlag?'<div class="err on">Your account was switched off. Contact the administrator.</div>':'')+
   '<form id="f" autocomplete="on" novalidate>'+
    '<div class="field"><label for="u">Username</label><input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>'+
    '<div class="field"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>'+
    '<div class="err" id="e"></div>'+
    '<button class="btn" id="go" type="submit">Sign in</button>'+
   '</form>'+
  '</div>');
 body.innerHTML='';
 body.appendChild(wrap);
 var f=wrap.querySelector('#f'),u=wrap.querySelector('#u'),p=wrap.querySelector('#p'),e=wrap.querySelector('#e'),go=wrap.querySelector('#go');
 u.focus();
 f.addEventListener('submit',function(ev){
  ev.preventDefault();
  e.classList.remove('on');
  if(!u.value.trim()||!p.value){e.textContent='Enter your username and password.';e.classList.add('on');return;}
  go.disabled=true;go.textContent='Signing in…';
  api('/api/login',{user:u.value.trim(),password:p.value}).then(function(j){
   location.replace(j.redirect||'/');
  }).catch(function(err){
   go.disabled=false;go.textContent='Sign in';
   e.textContent=err.message;e.classList.add('on');
   p.value='';p.focus();
  });
 });
}

function signedIn(me){
 var wrap=el(
  '<div>'+
   '<h2>Already signed in</h2>'+
   '<p class="sub">This browser is signed in to a LeadBridge workspace.</p>'+
   '<div class="me"><b>'+esc(me.name||me.user)+'</b><span>'+esc(me.user)+'</span></div>'+
   '<div class="row">'+
    '<button class="btn" id="open">Open LeadBridge</button>'+
    '<button class="btn-o" id="out">Sign out</button>'+
   '</div>'+
  '</div>');
 body.innerHTML='';
 body.appendChild(wrap);
 wrap.querySelector('#open').addEventListener('click',function(){location.replace('/outreach.html');});
 wrap.querySelector('#out').addEventListener('click',function(){
  api('/api/logout',{}).then(function(){location.replace('/login');}).catch(function(){location.replace('/login');});
 });
}

function noAdmin(){
 body.innerHTML='';
 body.appendChild(el(
  '<div>'+
   '<h2>Not set up yet</h2>'+
   '<p class="sub">There is no workspace on this computer yet. Ask your administrator to create your account.</p>'+
  '</div>'));
}

api('/api/session').then(function(s){
 if(s.role==='client')return signedIn(s);
 if(!s.adminExists)return noAdmin();
 signInForm();
}).catch(function(err){
 body.innerHTML='';
 body.appendChild(el('<div><h2>Cannot reach LeadBridge</h2><p class="sub">'+esc(err.message)+'</p></div>'));
});
})();
