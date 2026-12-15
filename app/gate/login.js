// LeadBridge sign-in page: sign in, or create an account that the administrator activates.
(function(){
'use strict';
var body=document.getElementById('body');
var params=new URLSearchParams(location.search);
var offFlag=params.get('off')==='1';
var tab='signin';

function el(html){var d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function api(path,body){
 var o=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-LB-Action':'1'},body:JSON.stringify(body)};
 return fetch(path,o).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok)throw new Error(j.error||('Request failed ('+r.status+')'));return j;});});
}
function showErr(node,msg){if(!node)return;if(msg){node.textContent=msg;node.classList.add('on');}else{node.textContent='';node.classList.remove('on');}}

function tabs(){
 return '<div class="tabs">'+
  '<button class="tab'+(tab==='signin'?' on':'')+'" data-tab="signin">Sign in</button>'+
  '<button class="tab'+(tab==='signup'?' on':'')+'" data-tab="signup">Create account</button>'+
  '</div>';
}
function mount(inner,after){
 body.innerHTML='';
 body.appendChild(el('<div>'+tabs()+inner+'</div>'));
 var t=body.querySelectorAll('.tab');
 for(var i=0;i<t.length;i++)t[i].addEventListener('click',function(ev){
  tab=ev.currentTarget.getAttribute('data-tab');
  draw();
 });
 if(after)after(body);
}

// ---------- sign in
function paneSignIn(){
 return '<h2>Sign in</h2>'+
  '<p class="sub">Use the account your administrator gave you.</p>'+
  (offFlag?'<div class="err on">Your account was switched off. Contact the administrator.</div>':'')+
  '<form id="f" autocomplete="on" novalidate>'+
   '<div class="field"><label for="u">Username or email</label><input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>'+
   '<div class="field"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>'+
   '<div class="err" id="e"></div>'+
   '<button class="btn" id="go" type="submit">Sign in</button>'+
  '</form>';
}
function bindSignIn(root){
 var f=root.querySelector('#f'),u=root.querySelector('#u'),p=root.querySelector('#p'),e=root.querySelector('#e'),go=root.querySelector('#go');
 u.focus();
 f.addEventListener('submit',function(ev){
  ev.preventDefault();
  showErr(e,'');
  if(!u.value.trim()||!p.value){showErr(e,'Enter your username and password.');return;}
  go.disabled=true;go.textContent='Signing in…';
  api('/api/login',{user:u.value.trim(),password:p.value}).then(function(j){
   location.replace(j.redirect||'/');
  }).catch(function(err){
   go.disabled=false;go.textContent='Sign in';
   showErr(e,err.message);
   p.value='';p.focus();
  });
 });
}

// ---------- create account
function paneSignUp(){
 return '<h2>Create account</h2>'+
  '<p class="sub">Leave your details and the administrator will activate your account.</p>'+
  '<form id="sf" novalidate>'+
   '<div class="field"><label for="sn">Your name</label><input id="sn" autocomplete="name" maxlength="60" placeholder="First and last name"></div>'+
   '<div class="field"><label for="sp">Contact number</label><input id="sp" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="+20 10 0000 0000"><div class="hint">The administrator uses this to reach you.</div></div>'+
   '<div class="field"><label for="se">Email</label><input id="se" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="120" placeholder="you@example.com"><div class="hint">You sign in with this email.</div></div>'+
   '<div class="field"><label for="spw">Password</label><input id="spw" type="password" autocomplete="new-password"><div class="hint">At least 8 characters.</div></div>'+
   '<div class="field"><label for="spw2">Confirm password</label><input id="spw2" type="password" autocomplete="new-password"></div>'+
   '<div class="err" id="se2"></div>'+
   '<button class="btn" id="sg" type="submit">Create account</button>'+
  '</form>';
}
function bindSignUp(root){
 var f=root.querySelector('#sf'),n=root.querySelector('#sn'),ph=root.querySelector('#sp'),em=root.querySelector('#se'),
     p=root.querySelector('#spw'),p2=root.querySelector('#spw2'),e=root.querySelector('#se2'),g=root.querySelector('#sg');
 n.focus();
 f.addEventListener('submit',function(ev){
  ev.preventDefault();
  showErr(e,'');
  if(n.value.trim().length<2){showErr(e,'Enter your name.');return;}
  if(!ph.value.trim()){showErr(e,'Enter your contact number.');return;}
  if(!em.value.trim()){showErr(e,'Enter your email address.');return;}
  if(String(p.value).length<8){showErr(e,'The password must be at least 8 characters.');return;}
  if(p.value!==p2.value){showErr(e,'The two passwords do not match.');return;}
  g.disabled=true;g.textContent='Creating…';
  api('/api/signup',{name:n.value.trim(),phone:ph.value.trim(),email:em.value.trim(),password:p.value,password2:p2.value})
   .then(function(j){ tab='signin'; done(j); })
   .catch(function(err){
    g.disabled=false;g.textContent='Create account';
    showErr(e,err.message);
   });
 });
}

function done(j){
 body.innerHTML='';
 body.appendChild(el(
  '<div>'+
   '<h2>Account created</h2>'+
   '<p class="sub">Your account is waiting for the administrator to activate it. Once it is activated you can sign in with your email.</p>'+
   '<div class="me"><b>'+esc(j.name||'')+'</b><span>'+esc(j.user||'')+'</span></div>'+
   '<button class="btn" id="back">Back to sign in</button>'+
  '</div>'));
 body.querySelector('#back').addEventListener('click',function(){tab='signin';draw();});
}

// ---------- other states
function signedIn(me){
 body.innerHTML='';
 body.appendChild(el(
  '<div>'+
   '<h2>Already signed in</h2>'+
   '<p class="sub">This browser is signed in to a LeadBridge workspace.</p>'+
   '<div class="me"><b>'+esc(me.name||me.user)+'</b><span>'+esc(me.user)+'</span></div>'+
   '<div class="row">'+
    '<button class="btn" id="open">Open LeadBridge</button>'+
    '<button class="btn-o" id="out">Sign out</button>'+
   '</div>'+
  '</div>'));
 body.querySelector('#open').addEventListener('click',function(){location.replace('/outreach.html');});
 body.querySelector('#out').addEventListener('click',function(){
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

function draw(){
 if(tab==='signup')mount(paneSignUp(),bindSignUp);
 else mount(paneSignIn(),bindSignIn);
}

api('/api/session').then(function(s){
 if(s.role==='client')return signedIn(s);
 if(!s.adminExists)return noAdmin();
 if(params.get('signup')==='1')tab='signup';
 draw();
}).catch(function(err){
 body.innerHTML='';
 body.appendChild(el('<div><h2>Cannot reach LeadBridge</h2><p class="sub">'+esc(err.message)+'</p></div>'));
});
})();
