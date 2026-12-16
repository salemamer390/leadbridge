const log=require('./outreach-log'); // PATCH: Halt / send results now go to data/outreach-debug.log
// LinkedIn page actions for the outreach tool. DOM selectors are NOT verified against the live site; they are written
// against visible text/ARIA and need a first small real run to confirm.
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FAST=()=>process.env.OUTREACH_TEST_FAST==='1';
const rnd=(a,b)=>a+Math.random()*(b-a);
const pause=(a,b)=>sleep(FAST()?rnd(60,160):rnd(a,b));
const BASE=()=>process.env.OUTREACH_LI_BASE||'https://www.linkedin.com';
const HALT_URL=/\/(checkpoint|authwall|uas\/login|login|signup|challenge)(\/|\?|$)/i;
const HALT_TEXT=[[/weekly (invitation|connection|invite)s? limit|reached the weekly|limit for (sending )?(invitations|connection)|وصلت.*الحد الأسبوعي/i,'The account reached the weekly invitation limit'],[/unusual activity|suspicious activity|temporarily (restricted|limited)|we(?:'|’)ve restricted|restricted your account|account (has been )?limited|account (has been )?(restricted|suspended)|نشاط غير معتاد/i,'LinkedIn showed an unusual-activity or restriction notice'],[/not a robot|security verification|verify your identity|let'?s do a quick security check|captcha/i,'Security verification requested (captcha/checkpoint)'],[/you(?:'|’)ve reached the (daily|invitation) limit|can(?:'|’)t send more invitations/i,'The account reached the invitation limit']];
/* v31: person-specific invitation refusal. LinkedIn sometimes refuses to send the invitation
   to THIS person only (they recently withdrew your invitation, a cooldown applies, or the
   member restricts invitations). This is deliberately distinct from HALT_TEXT above, which is
   an account-level limit: a refusal skips only this invitation step for this one lead - the
   account and the campaign keep running. Broad English + Arabic wording on purpose. */
const REFUSE_TEXT=[
 [/\byou (?:can['’]t|cannot) invite\b/i,'LinkedIn: you cannot invite this person'],
 [/\bunable to send (?:your |the |this )?invitation\b/i,'LinkedIn: unable to send the invitation'],
 [/\b(?:this |the |your )?invitation (?:couldn['’]t|could not|can['’]t|cannot) be sent\b/i,'LinkedIn: the invitation could not be sent'],
 [/\bthis (?:person|member) (?:can['’]t|cannot) receive\b/i,'LinkedIn: this person cannot receive invitations'],
 [/\brecently (?:withdrew|withdrawn)\b/i,'LinkedIn: they recently withdrew your invitation'],
 [/\bbefore you can invite\b|\bwait\b.{0,25}\bbefore (?:re)?invit/i,'LinkedIn: a cooldown applies before inviting this person again'],
 [/\binvitations? (?:can['’]t|cannot) be sent to\b/i,'LinkedIn: invitations cannot be sent to this person'],
 [/لا يمكنك دعوة|تعذر إرسال الدعوة|لا يمكن إرسال الدعوة/,'LinkedIn: the invitation was refused (Arabic wording)']];
function refusalIn(t){const s=String(t||'').replace(/\s+/g,' ');for(const[re,why]of REFUSE_TEXT){if(re.test(s))return why;}return '';}
class Halt extends Error{constructor(reason){super(reason);this.halt=true;this.reason=reason;}}
// Real LinkedIn renders the message overlay inside the shadow root of #interop-outlet, which body.innerText does not include: read shadow roots too.
async function bodyText(page){try{return await page.evaluate(()=>{const t=(document.body&&document.body.innerText||'').slice(0,6000);const sh=[];const walk=r=>r.querySelectorAll('*').forEach(e=>{if(e.shadowRoot){const w=document.createTreeWalker(e.shadowRoot,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){const pn=n.parentNode&&n.parentNode.nodeName;if(pn==='STYLE'||pn==='SCRIPT')continue;sh.push(n.textContent);}walk(e.shadowRoot);}});walk(document);return t+'\n'+sh.join('\n').replace(/\s+/g,' ').slice(0,6000);});}catch{return'';}}
async function guard(page){
 const u=page.url();if(HALT_URL.test(new URL(u,'http://x').pathname)){const why=/login|authwall|signup/i.test(u)?'The account was signed out':'Verification page (checkpoint)';log.error('LINKEDIN HALT url',u,'reason=',why);throw new Halt(why);}
 const t=await bodyText(page);for(const [re,why] of HALT_TEXT)if(re.test(t)){log.error('LINKEDIN HALT text',u,'reason=',why,'pageText=',t.slice(0,500));throw new Halt(why);}return t;}
async function go(page,url){await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await pause(1200,2800);await guard(page);}
const slugOf=u=>{const m=String(u||'').match(/\/in\/([^/?#]+)/);return m?decodeURIComponent(m[1]).toLowerCase():null;};
const canonProfile=u=>{const s=slugOf(u);return s?BASE()+'/in/'+encodeURIComponent(s)+'/':null;};
// ---- login check / own name
async function loginState(page){await go(page,BASE()+'/feed/').catch(e=>{if(!e.halt)throw e;throw e;});return true;}
async function ownName(page){try{await page.goto(BASE()+'/in/me/',{waitUntil:'domcontentloaded',timeout:60000});await sleep(FAST()?100:1500);await guard(page);
 const n=await page.evaluate(()=>{const h=document.querySelector('main h1,h1');let t=h?h.innerText.trim():'';if(!t){t=(document.title||'').replace(/^\(\d+\)\s*/,'').split('|')[0].trim();if(/^linkedin$/i.test(t))t='';}if(!t){const im=document.querySelector('img.global-nav__me-photo');t=im?(im.alt||'').trim():'';}return t;});return n||null;}catch(e){if(e.halt)throw e;return null;}}
// Profile photo URL of the signed-in account; call right after ownName (same page).
async function ownPhoto(page){try{return await page.evaluate(()=>{const ok=u=>/^https?:/.test(u||'')&&!/ghost/i.test(u);const c=[...document.querySelectorAll('main img[src*="profile-displayphoto"],img.pv-top-card-profile-picture__image--show,img.profile-photo-edit__preview,img.global-nav__me-photo')];const im=c.find(i=>ok(i.currentSrc||i.src));return im?(im.currentSrc||im.src):'';});}catch(e){return '';}}
// ---- collection
// Result cards on the real search page are div[role=listitem]; Connect is an <a aria-label="Invite NAME to connect">, not a <button>.
function readCardsInPage(){
 const out=[],seen=new Set();const root=document.querySelector('main')||document.body;
 const cards=[...root.querySelectorAll('[role=listitem],li,[data-chameleon-result-urn],.entity-result')].filter(c=>c.querySelector('a[href*="/in/"]'));
 for(const card of cards){
  if(cards.some(o=>o!==card&&card.contains(o)))continue;
  const a=card.querySelector('a[href*="/in/"]');const m=a.href.match(/\/in\/([^/?#]+)/);if(!m)continue;
  const slug=decodeURIComponent(m[1]).toLowerCase();if(seen.has(slug))continue;seen.add(slug);
  const btns=[...card.querySelectorAll('button,a[role=button],a[aria-label],[role=button]')].map(b=>{const al=(b.getAttribute('aria-label')||'').trim(),t=(b.innerText||'').trim();
   if(/^invite .* to connect$/i.test(al))return 'Connect';if(/^(pending|withdraw)/i.test(al)||/^pending$/i.test(t))return 'Pending';return t||al;}).filter(Boolean);
  const lines=(card.innerText||'').split('\n').map(x=>x.trim()).filter(Boolean);
  let name=([...card.querySelectorAll('a[href*="/in/"]')].map(x=>(x.innerText||'').split('\n').map(y=>y.trim()).filter(Boolean)[0]).find(Boolean))||lines[0]||'';
  const rest=lines.filter(l=>l!==name&&!/^(•|\d(st|nd|rd)\+?|connect|follow|message|pending|1st|2nd|3rd\+?)$/i.test(l)&&!/^•/.test(l)&&!/^View .*profile/i.test(l)&&!/mutual connection/i.test(l)&&!/^(Skills|Summary|Current):/i.test(l));
  out.push({slug,name:name.replace(/\s*•.*$/,'').replace(/View .*profile.*/i,'').replace(/\s+is open to work.*$/i,'').trim(),headline:rest[0]||'',location:rest[1]||'',photo:(()=>{const im=[...card.querySelectorAll('img')].map(i=>i.currentSrc||i.src||'').find(u=>/^https?:/.test(u)&&!/ghost|static\.licdn\.com\/aero|company-logo/i.test(u)&&/profile|media\.licdn|licdn\.com\/dms/i.test(u));return im||'';})(),buttons:btns});}
 return out;}
async function readCards(page){return page.evaluate(readCardsInPage);}
const isConnect=c=>c.buttons.some(b=>/^connect$/i.test(b)||/^\+?\s*connect$/i.test(b)||/^اتصال$|^تواصل$/.test(b));
async function nextPage(page,url,n){
 const btn=page.locator('button[aria-label="Next"],button:has-text("Next"),a[aria-label="Next"]').first();
 try{if(await btn.count()&&await btn.isEnabled({timeout:1500})){await Promise.all([btn.click({timeout:5000}),sleep(FAST()?150:2500)]);await pause(1200,2500);await guard(page);return true;}}catch(e){if(e.halt)throw e;}
 return false;}
// returns {cards,skipped,hasNext,page}
async function collectPage(page,state){
 const cards=await readCards(page);const keep=[],skips=[];
 for(const c of cards){if(isConnect(c))keep.push(c);else skips.push(c.slug);}
 return {keep,skips,skipped:skips.length,total:cards.length};}
// ---- profile actions
async function profileInfo(page,slug){return page.evaluate((slug)=>{
 const main=document.querySelector('main')||document.body;
 const h0=main.querySelector('h1');let top=null;if(h0){let e=h0.parentElement;while(e&&e!==main){const bs=[...e.querySelectorAll('button,a')];if(bs.some(b=>/^\+?\s*(connect|message|more|follow|pending)$/i.test((b.innerText||'').trim())||/to connect|more actions|^more$/i.test(b.getAttribute('aria-label')||''))){top=e;break;}e=e.parentElement;}}if(!top)top=main.querySelector('section')||null; // FIX v5: the top card is the ancestor of the profile name (h1) that holds the action buttons - not the first section in main, which in the current LinkedIn layout is a different card
 const btns=[...main.querySelectorAll('button,a[role=button],a')].filter(b=>b.offsetParent!==null).map(b=>({t:(b.innerText||'').trim(),a:(b.getAttribute('aria-label')||'').trim(),h:b.getAttribute('href')||'',top:top?top.contains(b):false}));
 const has=re=>btns.some(b=>re.test(b.t)||re.test(b.a));
 const h=main.querySelector('h1');
 const slugL=(slug||'').toLowerCase();
 // The top card's own Connect. An anchor must point at this profile; a button has no href, so it must live in the top card. "More profiles for you" lists other people's Connect buttons.
 const connect=btns.some(b=>/invite .* to connect/i.test(b.a)&&(b.h?(!slugL||b.h.toLowerCase().includes('/in/'+slugL)):b.top))||btns.some(b=>/^\s*Connect\s*$/i.test(b.t)&&b.top); // FIX v5: the blue Connect button in the top card counts even if its aria-label does not say 'invite ... to connect'
 // FIX v2: creator / high-follower profiles show Follow in the top card and put Connect in a
 // grey box below it ('Connect if you know each other'). That button has no invite aria-label,
 // so the old code saw connect=false and gave up. Detect it here so connect=true for those profiles.
 let greyConnect=false;try{const cands=[...main.querySelectorAll('*')].filter(e=>/Connect if you know each other/i.test(e.textContent||'')&&(e.textContent||'').length<300);const label=cands.sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length)[0]; /* FIX v5: pick the smallest matching element - <main> itself also contains the text and would win a find() on a short page */if(label){const box=label.closest('div,section');greyConnect=!!(box&&[...box.querySelectorAll('button')].some(b=>/^\s*Connect\s*$/i.test(b.innerText||'')));}}catch(e){greyConnect=false;}
 /* FIX v12: Pending may be a text element, not a button (creator profiles). Check element by
    element inside this profile's own top card / grey box - concatenated innerText has no word
    boundaries between inline elements, so a text search over it misses "Pending". */
 let pendEl=false;try{const scopes=[];if(top)scopes.push(top);const cands2=[...main.querySelectorAll('*')].filter(e=>/Connect if you know each other/i.test(e.textContent||'')&&(e.textContent||'').length<300);const lab2=cands2.sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length)[0];if(lab2){const bx=lab2.closest('div,section');if(bx)scopes.push(bx);}
  pendEl=scopes.some(sc=>[...sc.querySelectorAll('span,div,button,a,li')].some(e=>{const t=(e.innerText||'').trim();return (t.length<40&&(/^\s*pending\s*$/i.test(t)||/^\s*invitation sent/i.test(t)))||/pending/i.test(e.getAttribute('aria-label')||'');}));}catch(e){pendEl=false;}
 const topHas=re=>btns.some(b=>b.top&&(re.test(b.t)||re.test(b.a))); /* FIX v13: pending/message/more/follow count only inside this profile's top card - a sidebar card's Pending or Message must never be read as this profile's */return {name:h?h.innerText.trim():'',connect:connect||greyConnect,greyConnect,pending:topHas(/^pending$|withdraw|pending/i)||pendEl,message:topHas(/^message$/i),more:topHas(/^more$|more actions/i),follow:topHas(/follow/i) /* FIX v5: the button text is '+ Follow', not 'Follow' */,following:btns.some(b=>b.top&&(/^\s*Following\s*$/i.test(b.t)||/following/i.test(b.a))),topBtns:btns.filter(b=>b.top).map(b=>b.t||b.a).slice(0,12),btnCount:btns.length,degree:((main.innerText||'').slice(0,1500).match(/\u00b7\s*(1st|2nd|3rd)/)||[])[1]||''};},slug||'');} // FIX v5: topBtns shows what the top card actually contains when a send fails
// Photo URL of the profile currently open (top card); used to backfill lead photos.
/* 1.0.22: top card detection no longer depends on an h1. It finds THIS profile's own Connect control first (aria-label or href naming this person / this slug), refuses controls that belong to somebody else, and only then derives the top card from it. Returns {ok,how,hasConnect} (never throws). */
async function markTopCard(page,slug){try{return await page.evaluate((slug)=>{
 document.querySelectorAll('[data-lb-top],[data-lb-conn]').forEach(e=>{e.removeAttribute('data-lb-top');e.removeAttribute('data-lb-conn');});
 const root=document.querySelector('main')||document.body;
 const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
 const txt=e=>(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
 const lab=e=>(e.getAttribute('aria-label')||'').trim();
 const bad=e=>!!e.closest('aside,nav,header,footer,[role=dialog],[role=menu],[class*="msg-overlay"],[class*="browsemap"]');
 const isCon=e=>/^connect$/i.test(txt(e))||/\bto connect\b/i.test(lab(e))||/^connect$/i.test(lab(e));
 const isAct=e=>/^(message|more|follow|pending)$/i.test(txt(e))||/^(more\b|message\b|follow\b|pending\b)/i.test(lab(e)); // 1.0.24: the More button is icon-only on the real page, its name is the aria-label "More"
 const SEL='a,button,[role=button]';
 const all=[...root.querySelectorAll(SEL)].filter(e=>vis(e)&&!bad(e));
 const title=(document.title||'').replace(/^\(\d+\)\s*/,'').split('|')[0].trim();
 const h1=root.querySelector('h1');const h1t=h1?txt(h1):'';
 /* 1.0.23: real tab titles carry the headline ("Name - Headline - Company | LinkedIn") and the h1 can carry badge/degree text ("Name · 2nd"), so a whole-string name never matched the Connect label. Use the clean name only, and also the words of the profile slug. */
 const cleanName=x=>String(x||'').split(/\n/)[0].split(/\s[·•|]\s|\s[-–—]\s/)[0].replace(/\s*[·•]\s*(1st|2nd|3rd\+?)\b.*$/i,'').replace(/\s+/g,' ').trim();
 const names=[...new Set([h1t,title].filter(Boolean).flatMap(x=>[x,cleanName(x)]).map(x=>x.toLowerCase()).filter(x=>x.length>=3))];
 const slugToks=decodeURIComponent(slug||'').toLowerCase().split('-').filter(t=>/^[a-z]{2,}$/.test(t));
 let nameEl=(h1&&!bad(h1)&&vis(h1))?h1:null;
 const ownTxt=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').replace(/\s+/g,' ').trim().toLowerCase();
 if(!nameEl)nameEl=[...root.querySelectorAll('h1,h2,h3,[role=heading],p,span,div')].find(e=>!bad(e)&&vis(e)&&(names.includes(ownTxt(e))||(e.children.length===0&&names.includes(txt(e).toLowerCase()))))||null; // 1.0.24: no h1 on the real page, the name is an h2 with a badge icon beside the text
 const slugL=decodeURIComponent(slug||'').toLowerCase();
 const personAria=c=>/\bto connect\b/i.test(lab(c)); // "Invite <Someone> to connect": names a person
 const nameIn=(n,a)=>{const esc=n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp('(^|[^\\p{L}\\p{N}])'+esc+'([^\\p{L}\\p{N}]|$)','u').test(a);}; // whole-name match: "Sara Ali" must not match "Sara Alice"
 const wordIn=(t,a)=>new RegExp('(^|[^a-z])'+t+'([^a-z]|$)').test(a);
 const own=c=>{const h=(c.getAttribute('href')||'').toLowerCase(),a=lab(c).toLowerCase();return !!((slugL&&h.includes(slugL))||names.some(n=>n&&nameIn(n,a))||(slugToks.length>=2&&personAria(c)&&slugToks.every(t=>wordIn(t,a))));};
 const connects=all.filter(isCon);
 const floating=e=>{for(let x=e;x&&x!==document.body;x=x.parentElement){const ps=getComputedStyle(x).position;if(ps==='fixed'||ps==='sticky')return true;}return false;};
 let owns=connects.filter(own).filter(c=>!floating(c)); // 1.0.24: the same Connect link also exists in a sticky header and a hidden copy - never the floating one
 if(owns.length>1&&nameEl){const nr=nameEl.getBoundingClientRect();const below=owns.filter(c=>c.getBoundingClientRect().top>=nr.top-20);owns=(below.length?below:owns).sort((a,b)=>Math.abs(a.getBoundingClientRect().top-nr.bottom)-Math.abs(b.getBoundingClientRect().top-nr.bottom));}
 let pick=owns[0]||null,how=pick?'own':'';
 if(!pick&&nameEl){const nr=nameEl.getBoundingClientRect();const cands=connects.filter(c=>{if(personAria(c))return false;const r=c.getBoundingClientRect();return r.top>=nr.top-40&&r.top<=nr.bottom+400&&Math.abs(r.left-nr.left)<220;});if(cands.length===1){pick=cands[0];how='geometry';}}
 window.__lbNames=names;window.__lbToks=slugToks;window.__lbSlug=slugL;
 let top=null;const base=pick||nameEl;
 if(!base)return {ok:false,why:'no own Connect and no name element',connects:connects.length};
 let e=base.parentElement;
 while(e&&e!==root&&e!==document.body){if([...e.querySelectorAll(SEL)].some(x=>x!==pick&&isAct(x)&&!bad(x))){top=e;break;}e=e.parentElement;}
 if(top){const others=[...top.querySelectorAll(SEL)].filter(x=>x!==pick&&isCon(x)&&!own(x)&&vis(x));if(others.length)top=null;}
 if(!top&&!pick){const acts=[...root.querySelectorAll(SEL)].filter(x=>isAct(x)&&!bad(x)&&vis(x)&&!x.closest('aside,header,nav'));for(const a of acts){let q=a.parentElement;while(q&&q!==root&&q!==document.body){const n=acts.filter(x=>q.contains(x)).length;if(n>=2){const cs=[...q.querySelectorAll(SEL)].filter(x=>isCon(x)&&vis(x));if(!cs.length){top=q;}break;}q=q.parentElement;}if(top)break;} /* 1.0.24: no Connect of its own (Follow/Message/More only): the actions row is the card; a "Connect if you know each other" banner or sidebar Connect is never inside it */}
 if(!top&&pick)top=pick.parentElement;
 if(!top)return {ok:false,why:'no top card container',connects:connects.length};
 top.setAttribute('data-lb-top','1');if(pick)pick.setAttribute('data-lb-conn','1');
 return {ok:true,how:how||'name-card',hasConnect:!!pick};
 },slug||'');}catch(e){return {ok:false,why:'error '+String(e.message||'').slice(0,80)};}}
/* 1.0.24: Connect inside the profile's More menu. Finds the Connect item that appeared right under the More button we just opened (class names are obfuscated, so it goes by position and text, never by class) and tags it. Another person's Connect elsewhere on the page is too far from the button to qualify. */
async function markMenuConnect(page){try{return await page.evaluate(()=>{
 document.querySelectorAll('[data-lb-conn]').forEach(e=>e.removeAttribute('data-lb-conn'));
 const more=document.querySelector('[data-lb-more="1"]');if(!more)return false;const mr=more.getBoundingClientRect();
 const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
 const txt=e=>(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
 const names=window.__lbNames||[],toks=window.__lbToks||[],slugL=window.__lbSlug||'';
 const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const nameIn=(n,a)=>new RegExp('(^|[^\\p{L}\\p{N}])'+esc(n)+'([^\\p{L}\\p{N}]|$)','u').test(a);
 const menus=[...document.querySelectorAll('[role=menu]')].filter(m=>vis(m)&&!m.closest('aside'));
 const scopeEls=menus.length?menus:null;
 const pool=scopeEls?scopeEls.flatMap(m=>[...m.querySelectorAll('a,button,[role=button],[role=menuitem],li,div,span,p')]):[...document.querySelectorAll('a,button,[role=button],[role=menuitem],li,div,span')];
 const leafs=pool.filter(e=>vis(e)&&!e.closest('aside')&&txt(e).toLowerCase()==='connect'&&![...e.children].some(c=>txt(c).toLowerCase()==='connect'));
 const items=leafs.map(e=>e.closest('a,button,[role=button],[role=menuitem],li')||e).filter((e,i,a)=>a.indexOf(e)===i);
 /* A real role=menu is the opened dropdown: use it wherever it sits (it can open above or below More, outside the card). Without one, fall back to position near More. The banner/sidebar Connects are never inside the menu. */
 const near=scopeEls?items:items.filter(e=>{const r=e.getBoundingClientRect();return r.left>=mr.left-350&&r.right<=mr.right+350&&r.top>=mr.top-450&&r.top<=mr.bottom+450;});
 const okNear=near.filter(e=>{const a=(e.getAttribute('aria-label')||'').toLowerCase(),h=(e.getAttribute('href')||'').toLowerCase();if(h.includes('custom-invite')){const m=h.match(/vanityname=([^&]+)/);return !!(m&&slugL&&decodeURIComponent(m[1]).toLowerCase()===slugL);}if(!/to connect/.test(a))return true;return (slugL&&h.includes(slugL))||names.some(n=>nameIn(n,a))||(toks.length>=2&&toks.every(t=>new RegExp('(^|[^a-z])'+t+'([^a-z]|$)').test(a)));});
 if(okNear.length!==1)return false;okNear[0].setAttribute('data-lb-conn','1');return true;});}catch(e){return false;}}
/* One-line record of what the page showed when Connect could not be found (to read in data/outreach-debug.log). */
async function connectDiag(page,slug){try{return await page.evaluate((slug)=>{
 const txt=e=>(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim().slice(0,40);
 const root=document.querySelector('main')||document.body;
 const items=[...root.querySelectorAll('a,button,[role=button]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}).filter(e=>/connect|message|more|follow|pending|invite/i.test((e.innerText||'')+(e.getAttribute('aria-label')||''))).slice(0,25).map(e=>{const r=e.getBoundingClientRect();return [e.tagName.toLowerCase(),txt(e),(e.getAttribute('aria-label')||'').slice(0,60),(e.getAttribute('href')||'').slice(0,60),Math.round(r.left)+','+Math.round(r.top),e.closest('aside')?'aside':e.closest('nav,header')?'nav':''];});
 const h=root.querySelector('h1');
 let menu=null;const mb=document.querySelector('[data-lb-more="1"]');
 if(mb){const mr=mb.getBoundingClientRect();menu=[...document.querySelectorAll('body *')].filter(e=>{if(e.closest('aside')||e===mb||mb.contains(e))return false;const r=e.getBoundingClientRect();if(r.width<=0||r.height<=0||r.left<mr.left-350||r.right>mr.right+350||r.top<mr.bottom-30||r.top>mr.bottom+450)return false;const t=(e.innerText||'').trim();return t&&t.length<=40&&![...e.children].some(c=>(c.innerText||'').trim()===t);}).slice(0,15).map(e=>[e.tagName.toLowerCase(),txt(e),(e.getAttribute('aria-label')||'').slice(0,60),e.getAttribute('role')||'']);}
 return JSON.stringify({slug,title:(document.title||'').slice(0,60),hasMain:!!document.querySelector('main'),h1:h?txt(h):null,items,menu});},slug||'');}catch(e){return 'diag failed '+String(e.message||'').slice(0,80);}}
async function profilePhoto(page){try{return await page.evaluate(()=>{const ok=u=>/^https?:/.test(u||'')&&!/ghost/i.test(u);const c=[...document.querySelectorAll('main img[src*="profile-displayphoto"],main img.pv-top-card-profile-picture__image--show')];const im=c.find(i=>ok(i.currentSrc||i.src));return im?(im.currentSrc||im.src):'';});}catch(e){return '';}}
async function clickByText(page,re,scope){const loc=(scope||page).locator('button,[role=button],[role=menuitem],div[role=button],a[role=button]').filter({hasText:re}).first();if(!await loc.count())return false;try{await loc.click({timeout:5000});return true;}catch(e){log.warn('CLICK timeout/inert - button found but could not be clicked, will try the next way instead',String(e.message||'').split('\n')[0]);return false;}} // FIX v2: was a throw -> uncertain -> failStreak -> HALT after 3 leads
// ConnectResult: 'sent' | 'pending' | 'connected' | 'no-connect' | 'email-required' ; throws Halt on limits
// note (optional): personalized invitation note; sent via the dialog's "Add a note" path when
// LinkedIn offers it, otherwise the invite goes out without a note (logged), never blocked.
async function sendConnect(page,profileUrl,note){
 await go(page,profileUrl);const slugV=(profileUrl.match(/\/in\/([^/?#]+)/)||[])[1]||'';let info=await profileInfo(page,slugV);
 if(!info.btnCount){await sleep(2000);info=await profileInfo(page,slugV);}
 if(!info.btnCount){log.warn('SEND-CONNECT profile page did not load any buttons, cannot decide - treating as unverified, never as sent',profileUrl);return 'unverified';}
 log('SEND-CONNECT profile loaded, checking the Connect button outside first',profileUrl,'info=',{connect:info.connect,greyConnect:info.greyConnect,more:info.more,message:info.message,pending:info.pending,degree:info.degree,topBtns:info.topBtns});
 if(info.pending)return 'pending'; /* FIX v8: already invited - skip, no send */
 if(info.degree==='1st'&&!info.connect)return 'connected'; /* FIX v8: already connected - skip */
 if(info.message&&!info.connect&&!info.more)return 'connected';
 let clicked=false,how='',menuOpened=false;
 const tryClick=async(label,loc)=>{try{if(await loc.count()){await loc.click({timeout:5000});clicked=true;how=label;log('SEND-CONNECT clicked via',label,profileUrl);return true;}}catch(e){log.warn('SEND-CONNECT click failed via',label,String(e.message||'').split('\n')[0]);}return false;};
 const slugM=slugV;
 const mk=await markTopCard(page,slugV);const topOk=!!(mk&&mk.ok);const TOP='[data-lb-top="1"]';
 log('SEND-CONNECT top card marked=',topOk,'how=',mk&&mk.how,'ownConnect=',!!(mk&&mk.hasConnect),profileUrl);
 if(!topOk){log.warn('SEND-CONNECT could not find the profile top card - no Connect will be clicked (never guess on a profile page) why=',mk&&mk.why,profileUrl);log.warn('SEND-CONNECT-DIAG '+await connectDiag(page,slugV));return (info.greyConnect||info.connect)?'unverified':'no-connect';}
 if(mk.hasConnect)await tryClick('marked-connect',page.locator('[data-lb-conn="1"]').first());
 /* step 1: the Connect button outside first, in every place it can live inside the top card. */
 const direct=page.locator(TOP+' a[href*="/in/'+slugM+'"][aria-label*="to connect" i]:visible').first();
 await tryClick('direct-anchor',direct);
 if(!clicked)await tryClick('top-card-button',page.locator(TOP).locator('button[aria-label*="to connect" i]:visible, a[aria-label*="to connect" i]:visible').first());
 if(!clicked)await tryClick('top-card-connect-button',page.locator(TOP).locator('button, a').filter({hasText:/^\s*Connect\s*$/}).first());
 /* FIX v9 step 2: only if there is no Connect button outside, open the More menu. */
 if(!clicked&&info.more){
  /* 1.0.17: the PROFILE top card's own More menu - the top nav also has a "More", never click that one. */
  let moreBtn=page.locator(TOP).locator('button[aria-label="More" i]:visible,button[aria-label*="more actions" i]:visible').first(); /* 1.0.24: icon-only More, named only by its aria-label */
  if(!await moreBtn.count())moreBtn=page.locator(TOP).locator('button[aria-label*="more actions" i]:visible,button:visible,[role=button]:visible').filter({hasText:/^\s*More\s*$|more actions/i}).first();
  if(!await moreBtn.count())moreBtn=page.locator(TOP).locator('button').filter({hasText:/^\s*More\s*$/}).first(); /* 1.0.19: top card only - a More in the sidebar belongs to somebody else */
  if(await moreBtn.count()){
   try{await moreBtn.evaluate(el=>{document.querySelectorAll('[data-lb-more]').forEach(x=>x.removeAttribute('data-lb-more'));el.setAttribute('data-lb-more','1');});await moreBtn.click({timeout:5000});menuOpened=true;await pause(500,1100);log('SEND-CONNECT no Connect button outside, opened the More menu, looking for Connect inside it',profileUrl);
    const mcOk=await markMenuConnect(page);if(mcOk)await tryClick('more-menu-position',page.locator('[data-lb-conn="1"]').first());
    const item=page.locator('[role=menuitem]:visible').filter({hasText:/^\s*Connect\s*$/}).first();
    if(clicked){}else if(await item.count())await tryClick('more-menu',item);
    else{const item2=page.locator('[role=menu] button,[role=menu] li,[role=menu] [role=button],li[role=button],.artdeco-dropdown__content [role=button]:visible,.artdeco-dropdown__content li:visible').filter({hasText:/^\s*Connect\s*$/}).first();if(await item2.count())await tryClick('more-menu-2',item2);else{let menuText='';try{menuText=await page.evaluate(()=>{const m=document.querySelector('[role=menu],.artdeco-dropdown__content');return m?m.innerText.slice(0,300):'no menu element found';});}catch(e){menuText='could not read the menu';}log.warn('SEND-CONNECT More menu opened but no Connect item in it - menu contains:',menuText,profileUrl);}}
    if(!clicked)await page.keyboard.press('Escape').catch(()=>{}); /* 1.0.17: leave the page tidy - close any menu the attempt opened */
   }catch(e){log.warn('SEND-CONNECT More menu click failed',String(e.message||'').split('\n')[0]);}
  }else log.warn('SEND-CONNECT no More button in the profile top card',profileUrl);
 }
 const greyExists=!!info.greyConnect;
 if(!clicked){
  log.warn('SEND-CONNECT-DIAG no verified Connect click',profileUrl,'info=',{connect:info.connect,greyConnect:info.greyConnect,more:info.more,message:info.message,pending:info.pending,degree:info.degree,topBtns:info.topBtns});log.warn('SEND-CONNECT-DIAG '+await connectDiag(page,slugV));
  if(topOk&&menuOpened)return 'no-connect'; /* verified card, More menu opened, no Connect for this person in it: not offered */
  if(greyExists||info.connect)return 'unverified'; /* a Connect exists but no verified path to it yet */
  return 'no-connect';}
 await guard(page);
 /* FIX v11: on real LinkedIn the invite dialog can take a few seconds to render and its
    container is .artdeco-modal (not always [role=dialog]). Poll for it instead of one check,
    and click its buttons by text with a DOM-click fallback. If a button still cannot be
    found, the log now lists the buttons the dialog actually contains. */
 const dlgSel='.artdeco-modal,[role=dialog]';
 let dlg=null;
 for(let i=0;i<16&&!dlg;i++){
  const rf0=refusalIn(await bodyText(page)); /* v31: the refusal can appear instead of the invite window */
  if(rf0){log.warn('SEND-CONNECT LinkedIn refused the invitation to this person:',rf0,profileUrl);await page.keyboard.press('Escape').catch(()=>{});return 'refused';}
  const cand=page.locator(dlgSel).filter({hasText:/add a note|send without a note|send invitation/i}).first();
  if(await cand.count())dlg=cand;
  else if(await page.locator('button:has-text("Send without a note")').count())dlg=page.locator('body');
  else await sleep(FAST()?250:500);}
 log('SEND-CONNECT after clicking Connect: invite dialog found=',!!dlg,'note=',note?('yes ('+note.length+' chars)'):'none',profileUrl);
 const modalButtons=async()=>{try{return await page.evaluate(()=>{const s=document.querySelector('.artdeco-modal')||document.querySelector('[role=dialog]')||document.body;return [...s.querySelectorAll('button,[role=button]')].map(x=>((x.innerText||'').trim()||x.getAttribute('aria-label')||'').slice(0,40)).filter(Boolean).slice(0,12);});}catch(e){return[];}};
 const clickModalBtn=async(re,label)=>{
  const b=dlg.locator('button,[role=button]').filter({hasText:re}).first();
  if(await b.count()){try{await b.click({timeout:6000});log('SEND-CONNECT clicked',label,profileUrl);return true;}catch(e){log.warn('SEND-CONNECT click failed for',label,String(e.message||'').split('\n')[0]);}}
  const done=await page.evaluate(src=>{const rx=new RegExp(src,'i');const s=document.querySelector('.artdeco-modal')||document.querySelector('[role=dialog]')||document.body;const el=[...s.querySelectorAll('button,[role=button]')].find(x=>rx.test(((x.innerText||'')+' '+(x.getAttribute('aria-label')||'')).trim()));if(el){el.click();return true;}return false;},re.source).catch(()=>false);
  if(done){log('SEND-CONNECT clicked',label,'(DOM click)',profileUrl);return true;}
  return false;};
 const dlgStillOpen=async()=>await page.locator(dlgSel).filter({hasText:/add a note|send without a note/i}).count()>0;
 if(dlg){
  // LinkedIn sometimes demands the person's email address before sending (anti-spam). Per the
  // user's rule the lead is then failed permanently: close the dialog, never type an email.
  const emailReq=await dlg.locator('input[type="email"],input[name*="email" i],input[placeholder*="email" i]').count()>0||/enter (their|the|an?) ?e-?mail|e-?mail address (is )?required|to send (this|the) invitation,? (please )?enter/i.test(await dlg.innerText().catch(()=>'')); 
  if(emailReq){log.warn('SEND-CONNECT LinkedIn asked for the email address to send the invitation - closing the dialog, the lead will be failed permanently',profileUrl);await page.keyboard.press('Escape').catch(()=>{});await pause(300,700);return 'email-required';}
  let noteSent=false;
  if(note){ // v10: personalized note via "Add a note"
   if(await clickModalBtn(/add a note/i,'Add a note')){
    try{const ta=page.locator('.artdeco-modal textarea:visible,[role=dialog] textarea:visible').first();await ta.waitFor({timeout:6000});await ta.click();await page.keyboard.type(note,{delay:FAST()?2:rnd(18,55)});await pause(400,900);
     if(await clickModalBtn(/^\s*send\s*$/i,'Send (with personalized note)')){noteSent=true;await pause(1200,2200);await guard(page);}
     else log.warn('NOTE Send button not found after typing the note - falling back to Send without a note',profileUrl,'modal buttons=',await modalButtons());
    }catch(e){if(e.halt)throw e;log.warn('NOTE could not send the personalized note - falling back to Send without a note',profileUrl,String(e.message||'').split('\n')[0]);}
   }else log.warn('NOTE the invite dialog has no "Add a note" button (this account may be out of personalized invites) - sending without a note',profileUrl,'modal buttons=',await modalButtons());
  }
  if(!noteSent){
   let sent=await clickModalBtn(/send without a note/i,'Send without a note')||await clickModalBtn(/^\s*send\s*$/i,'Send');
   if(sent){await pause(1200,2200);await guard(page);
    if(await dlgStillOpen()){log.warn('SEND-CONNECT dialog still open after the Send click - clicking Send once more',profileUrl);sent=await clickModalBtn(/send without a note/i,'Send without a note (retry)')||await clickModalBtn(/^\s*send\s*$/i,'Send (retry)');await pause(1200,2200);await guard(page);}}
   if(!sent){log.error('SEND-CONNECT the invite dialog is open but its Send button could not be clicked',profileUrl,'modal buttons=',await modalButtons());throw Error('The invitation window appeared but its Send button could not be clicked');}
  }
 }
 else log.warn('SEND-CONNECT no invite dialog appeared after clicking Connect - the click may not have opened the invite window, verification will decide',profileUrl);
 {const rf1=refusalIn(await bodyText(page)); /* v31: a refusal often shows AFTER clicking Send (e.g. the recent-withdraw cooldown) */
  if(rf1){log.warn('SEND-CONNECT LinkedIn refused the invitation to this person:',rf1,profileUrl);await page.keyboard.press('Escape').catch(()=>{});return 'refused';}}
 /* FIX v8 verification: only a profile that shows Pending counts as sent. A page that
    still shows Connect, or has not loaded, is unverified - never sent. */
 for(let i=0;i<8;i++){info=await profileInfo(page,slugV);if(info.btnCount&&info.pending){log('SEND-CONNECT sent (profile now shows Pending)',profileUrl);return 'sent';}await sleep(FAST()?400:800);}
 try{await go(page,profileUrl);info=await profileInfo(page,slugV);if(info.btnCount&&info.pending){log('SEND-CONNECT sent (confirmed after reloading the profile page)',profileUrl);return 'sent';}log.warn('SEND-CONNECT after reload the profile still does not show Pending - the invite was NOT sent',profileUrl,'info=',{connect:info.connect,pending:info.pending,topBtns:info.topBtns});}catch(e){log.warn('SEND-CONNECT reload check failed',String(e.message||'').split('\n')[0]);}
 log.warn('SEND-CONNECT unverified - could not confirm the invitation was sent',profileUrl);return 'unverified';}
/* v31: withdraw a pending invitation to this person (the Withdraw Invitation step).
   'already-accepted' = they accepted in the meantime (nothing to do), 'not-pending' = there is
   no pending invitation (nothing to withdraw), 'withdrawn' = done, 'unverified' = could not
   confirm. Never touches any other person's controls: the Pending button is clicked inside the
   verified top card of this profile only. */
async function withdrawInvite(page,profileUrl){
 await go(page,profileUrl);const slugV=slugOf(profileUrl)||'';let info=await profileInfo(page,slugV);
 if(!info.btnCount){await sleep(2000);info=await profileInfo(page,slugV);}
 if(!info.btnCount){log.warn('WITHDRAW profile page did not load - cannot confirm anything',profileUrl);return 'unverified';}
 if(info.degree==='1st'||(info.message&&!info.connect&&!info.more&&!info.pending)){log('WITHDRAW skipped - the invitation was already accepted',profileUrl);return 'already-accepted';}
 if(!info.pending){log('WITHDRAW nothing to withdraw - no pending invitation to this person',profileUrl);return 'not-pending';}
 const mk=await markTopCard(page,slugV);const topOk=!!(mk&&mk.ok);
 if(!topOk){log.warn('WITHDRAW could not find the profile top card - nothing clicked (never guess on a profile page)',profileUrl);return 'unverified';}
 const clicked=await topCardClick(page,'^\s*Pending\s*$|withdraw invitation');
 if(!clicked){log.warn('WITHDRAW the Pending button could not be clicked',profileUrl);return 'unverified';}
 await pause(800,1600);await guard(page);
 let ok=false;
 const dlg=page.locator('.artdeco-modal,[role=dialog]').filter({hasText:/withdraw/i}).first();
 if(await dlg.count()){const b=dlg.locator('button,[role=button]').filter({hasText:/^\s*Withdraw\s*$/i}).first();
  if(await b.count()){try{await b.click({timeout:6000});ok=true;log('WITHDRAW clicked Withdraw in the confirmation dialog',profileUrl);}catch(e){log.warn('WITHDRAW Withdraw click failed',String(e.message||'').split('\n')[0]);}}}
 if(!ok)ok=await page.evaluate(()=>{const s=document.querySelector('.artdeco-modal')||document.querySelector('[role=dialog]')||document.body;const el=[...s.querySelectorAll('button,[role=button]')].find(x=>/^\s*withdraw\s*$/i.test((x.innerText||'').trim()));if(el){el.click();return true;}return false;}).catch(()=>false);
 if(!ok){log.warn('WITHDRAW the confirmation dialog has no Withdraw button - invitation left pending',profileUrl);await page.keyboard.press('Escape').catch(()=>{});return 'unverified';}
 await pause(1200,2200);await guard(page);
 for(let i=0;i<6;i++){info=await profileInfo(page,slugV);if(info.btnCount&&!info.pending){log('WITHDRAW withdrawn (profile no longer shows Pending)',profileUrl);return 'withdrawn';}await sleep(FAST()?300:700);}
 try{await go(page,profileUrl);info=await profileInfo(page,slugV);if(info.btnCount&&!info.pending){log('WITHDRAW withdrawn (confirmed after reloading the profile page)',profileUrl);return 'withdrawn';}}catch(e){}
 log.warn('WITHDRAW unverified - clicked Withdraw but the profile still shows Pending',profileUrl);return 'unverified';}
// Real compose has two buttons whose text contains 'send': the Send button and 'Open send options'. Take the Send button itself (exact text), not a substring match.
const sendBtn=page=>{const b=page.locator('button.msg-form__send-button');return page.locator('button.msg-form__send-button,button[type=submit]').filter({hasText:/^\s*Send\s*$/}).last();};
const splitHead=h=>{h=String(h||'').trim();const m=h.match(/^(.*?)\s+(?:at|@|en|لدى|في)\s+(.+)$/i);return m?{position:m[1].trim(),company:m[2].trim()}:{position:h,company:''};};
function msgVars(lead,acct){const nm=String(lead.name||'').trim().split(/\s+/).filter(Boolean);const an=String((acct&&acct.name)||'').trim();const ap=(!an||an==='LinkedIn account')?[]:an.split(/\s+/);const hd=splitHead(lead.headline);
 return {FIRST_NAME:lead.first||nm[0]||'',LAST_NAME:nm.length>1?nm.slice(1).join(' '):'',POSITION:hd.position,COMPANY:hd.company,LOCATION:lead.location||'',INDUSTRY:'',ACCOUNT_NAME:ap[0]||'',ACCOUNT_LAST_NAME:ap.length>1?ap.slice(1).join(' '):''};}
// Returns the filled text and the list of variables that were empty for this lead.
function fillVars(t,lead,acct){const v=msgVars(lead,acct),empty=[];const text=String(t||'').replace(/\{(الاسم|NAME|FIRST_NAME|LAST_NAME|POSITION|COMPANY|LOCATION|INDUSTRY|ACCOUNT_NAME|ACCOUNT_LAST_NAME)\}/gi,(m,k)=>{k=k.toUpperCase();if(k==='NAME'||k==='الاسم')k='FIRST_NAME';const val=v[k]||'';if(!val&&k!=='INDUSTRY'&&!empty.includes(k))empty.push(k);return val; /* FIX v3: INDUSTRY is never known, so it must not block the whole message */ });return {text,empty};}
const fill=(t,lead,acct)=>fillVars(t,lead,acct).text;
// MsgResult: 'sent' | 'no-message-button' | 'unverified'
// Message bubbles currently shown in the messaging overlay/thread (document + shadow roots).
async function overlayBubbles(page){return page.evaluate(()=>{const out=[];const grab=root=>{root.querySelectorAll('.msg-s-event-listitem,.msg-s-message-list__event').forEach(e=>{const t=(e.innerText||'').replace(/\s+/g,' ').trim();if(t)out.push(t);});};grab(document);const walk=r=>r.querySelectorAll('*').forEach(e=>{if(e.shadowRoot){grab(e.shadowRoot);walk(e.shadowRoot);}});walk(document);return out;}).catch(()=>[]);}
async function closeOverlay(page){await page.keyboard.press('Escape').catch(()=>{});const cb=page.locator('button[aria-label*="Close" i]:visible').first();if(await cb.count())await cb.click({timeout:3000}).catch(()=>{});}
/* FIX v13: before re-sending a message whose first attempt was unverified, look in the thread
   history - if the message is already there, it WAS sent and must not go out twice. */
async function checkSentMessage(page,profileUrl,text){
 await go(page,profileUrl);const info=await profileInfo(page);if(!info.message)return false;
 const clicked=await topCardClick(page,'^\\s*Message\\s*$');if(!clicked)return false;
 await pause(1000,2000);await guard(page);
 const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
 const bubbles=await overlayBubbles(page);const nt=norm(text);
 const found=bubbles.some(b=>{const nb=norm(b);return nb===nt||(nt.length>=4&&nb.includes(nt));});
 await closeOverlay(page);
 log('MSG-RECHECK thread history checked before any resend',profileUrl,'found=',found);
 return found;}
async function sendMessageTo(page,profileUrl,text){
 await go(page,profileUrl);const info=await profileInfo(page);if(!info.message)return 'no-message-button';
 // Message in the top card: exact text "Message", first in DOM order (the sidebar lists other people as "Message NAME" with an aria-label)
 /* FIX v13: click Message inside the top card only - sidebar cards have their own Message buttons. */
 const msgClicked=await topCardClick(page,'^\\s*Message\\s*$');if(!msgClicked)return 'no-message-button';await pause(1000,2200);await guard(page);
 const box=page.locator('div.msg-form__contenteditable[contenteditable=true],[role=textbox][contenteditable=true],div[contenteditable=true][aria-label*="message" i]').first();
 // v10: a Message button on a non-connected, non-open profile opens an InMail/credit prompt
 // instead of a compose box. That is "no message button" for our purposes (the engine then
 // enters the No Reply Yet branch), not a click failure.
 let boxReady=false;for(let i=0;i<10&&!boxReady;i++){boxReady=await box.count()>0;if(!boxReady){const t=await bodyText(page);if(/inmail|credits? (left|remaining)|upgrade to premium/i.test(t)){log.warn('SEND-MESSAGE the message window asked for InMail (not connected, not an open profile)',profileUrl);await page.keyboard.press('Escape').catch(()=>{});const cb=page.locator('button[aria-label*="Close" i]:visible').first();if(await cb.count())await cb.click({timeout:3000}).catch(()=>{});return 'no-message-button';}await sleep(FAST()?200:600);}}
 await box.waitFor({timeout:12000});await box.click();await page.keyboard.type(text,{delay:FAST()?2:rnd(18,55)});await pause(500,1200);
 const send=sendBtn(page);await send.click({timeout:8000});await pause(1200,2400);await guard(page);
 /* FIX v13: confirm from the thread's message bubbles, not the whole page text (typed-but-
    unsent text in the compose box used to count as proof). If the overlay closed after
    sending, reopen the thread and look for the message in its history. */
 const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
 const inThread=bs=>bs.some(b=>{const nb=norm(b),nt=norm(text);return nb===nt||(nt.length>=4&&nb.includes(nt));});
 for(let i=0;i<5;i++){if(inThread(await overlayBubbles(page))){log('SEND-MESSAGE sent (message visible in the thread)',profileUrl);return 'sent';}await sleep(FAST()?150:700);}
 const reopened=await topCardClick(page,'^\\s*Message\\s*$');
 if(reopened){await pause(1000,2000);await guard(page);const found=inThread(await overlayBubbles(page));await closeOverlay(page);if(found){log('SEND-MESSAGE sent (confirmed in thread history after reopening)',profileUrl);return 'sent';}}
 log.warn('SEND-MESSAGE unverified - could not confirm the message was sent',profileUrl);return 'unverified';}
// ---- v10 profile actions: view / follow / like + conditional evaluations
async function viewProfile(page,profileUrl){
 await go(page,profileUrl);const info=await profileInfo(page);
 if(!info.btnCount){log.warn('VIEW profile page did not load any buttons',profileUrl);throw Error('Profile page did not load');}
 await page.mouse.wheel(0,900).catch(()=>{});await pause(1200,2400);await page.mouse.wheel(0,-900).catch(()=>{});
 log('VIEW profile opened',profileUrl,'name=',info.name);return true;}
// Click inside the profile top card (the h1-anchored card), never the sidebar's other-people buttons.
async function topCardClick(page,reSrc){
 /* FIX v17: mark the element and click it with a trusted Playwright click first - some
    LinkedIn controls (dropdown toggles) ignore synthetic DOM clicks. DOM click is the
    fallback. Visibility comes from getClientRects (fixed elements have no offsetParent). */
 const marked=await page.evaluate((src)=>{
  const main=document.querySelector('main')||document.body;
  let top=document.querySelector('[data-lb-top="1"]'); /* FIX v19: prefer the verified card */
  const h0=top?null:main.querySelector('h1');
  if(h0){let e=h0.parentElement;while(e&&e!==main){const bs=[...e.querySelectorAll('button,a')];if(bs.some(b=>/connect|message|more|follow/i.test((b.innerText||'').trim())||/to connect|more actions/i.test(b.getAttribute('aria-label')||''))){top=e;break;}e=e.parentElement;}}
  if(!top)top=main.querySelector('section');if(!top)return false;
  const re=new RegExp(src,'i');const btns=[...top.querySelectorAll('button,a,[role=button]')].filter(b=>b.offsetParent!==null||b.getClientRects().length>0);
  const b=btns.find(x=>re.test((x.innerText||'').trim())||re.test(x.getAttribute('aria-label')||''));
  if(!b)return false;b.scrollIntoView({block:'center'});b.setAttribute('data-lb-tc','1');return true;},reSrc).catch(()=>false);
 if(!marked)return false;
 try{await page.locator('[data-lb-tc="1"]').first().click({timeout:4000});return true;}catch(e){}
 return page.evaluate(()=>{const b=document.querySelector('[data-lb-tc="1"]');if(!b)return false;b.click();return true;}).catch(()=>false);}
// FollowResult: 'followed' | 'already' | 'no-follow'
async function followProfile(page,profileUrl){
 await go(page,profileUrl);let info=await profileInfo(page);
 if(!info.btnCount)throw Error('Profile page did not load');
 if(info.following){log('FOLLOW already following',profileUrl);return 'already';}
 let clicked=await topCardClick(page,'^\\s*\\+?\\s*Follow\\s*$');
 if(clicked)log('FOLLOW clicked Follow in the top card',profileUrl);
 if(!clicked&&info.more){ // some profiles keep Follow inside the More menu
  const moreClicked=await topCardClick(page,'^\\s*More\\s*$|more actions'); /* FIX v13: top card only */
  if(moreClicked){try{await pause(500,1100);
   const item=page.locator('[role=menuitem]:visible,[role=menu] [role=button]:visible,.artdeco-dropdown__content [role=button]:visible,.artdeco-dropdown__content li:visible').filter({hasText:/^\s*Follow\s*$/}).first();
   if(await item.count()){await item.click({timeout:5000});clicked=true;log('FOLLOW clicked Follow in the More menu',profileUrl);}
   else await page.keyboard.press('Escape').catch(()=>{});
  }catch(e){log.warn('FOLLOW More menu click failed',String(e.message||'').split('\n')[0]);}}}
 if(!clicked){log.warn('FOLLOW no Follow button found',profileUrl,'topBtns=',info.topBtns);return 'no-follow';}
 await pause(900,1800);await guard(page);
 for(let i=0;i<5;i++){info=await profileInfo(page);if(info.following){log('FOLLOW followed (profile now shows Following)',profileUrl);return 'followed';}await sleep(FAST()?300:700);}
 log.warn('FOLLOW clicked but the profile does not show Following yet - counting it as followed (a repeat would be harmless)',profileUrl);return 'followed';}
// LikeResult: 'liked' | 'already' | 'no-posts'
/* FIX v13: click Like at most ONCE per execution and only on this person's own latest post.
   The old verify probe clicked again when the page had not updated yet (Like toggles, so the
   second click un-liked), and the post scope could be a suggested post instead of the
   person's own. Verification is now a read-only probe; if it cannot confirm, the result is
   'unverified' and nothing is clicked again - a later retry re-checks the state first. */
async function likeLatestPost(page,profileUrl){
 await go(page,profileUrl);const info=await profileInfo(page);
 if(!info.btnCount)throw Error('Profile page did not load');
 const slug=slugOf(profileUrl);
 const probe=()=>page.evaluate((slug)=>{
  const main=document.querySelector('main')||document.body;
  const posts=[...main.querySelectorAll('article,.feed-shared-update-v2,.occludable-update,[data-urn*="activity"]')];
  const own=posts.find(p=>!!p.querySelector('a[href*="/in/'+slug+'"]'));
  if(!own)return 'none';
  const btns=[...own.querySelectorAll('button,[role=button]')].filter(b=>b.offsetParent!==null);
  const like=btns.find(b=>/^(like|react like)$/i.test((b.getAttribute('aria-label')||'').trim())||/^\s*Like\s*$/i.test((b.innerText||'').trim())||/unlike/i.test(b.getAttribute('aria-label')||''));
  if(!like)return 'none';
  if(like.getAttribute('aria-pressed')==='true'||/unlike/i.test(like.getAttribute('aria-label')||''))return 'already';
  return 'likeable';},slug).catch(()=>'none');
 const clickOnce=()=>page.evaluate((slug)=>{
  const main=document.querySelector('main')||document.body;
  const posts=[...main.querySelectorAll('article,.feed-shared-update-v2,.occludable-update,[data-urn*="activity"]')];
  const own=posts.find(p=>!!p.querySelector('a[href*="/in/'+slug+'"]'));
  if(!own)return false;
  const btns=[...own.querySelectorAll('button,[role=button]')].filter(b=>b.offsetParent!==null);
  const like=btns.find(b=>/^(like|react like)$/i.test((b.getAttribute('aria-label')||'').trim())||/^\s*Like\s*$/i.test((b.innerText||'').trim()));
  if(!like)return false;
  if(like.getAttribute('aria-pressed')==='true'||/unlike/i.test(like.getAttribute('aria-label')||''))return false;
  like.scrollIntoView({block:'center'});like.click();return true;},slug).catch(()=>false);
 let st=await probe();
 if(st==='none'){await page.mouse.wheel(0,1600).catch(()=>{});await pause(900,1800);st=await probe();}
 if(st==='none'){log.warn('LIKE no post by this person with a Like button found on the profile',profileUrl);return 'no-posts';}
 if(st==='already'){log('LIKE the latest post is already liked',profileUrl);return 'already';}
 const clicked=await clickOnce();
 if(!clicked){log.warn('LIKE the Like button vanished before it could be clicked',profileUrl);return 'no-posts';}
 const verifyUntil=Date.now()+(FAST()?2500:6000); /* FIX v14: poll by wall-clock deadline - a slow page update must not read as unconfirmed */
 while(Date.now()<verifyUntil){await sleep(FAST()?150:600);await guard(page);st=await probe();if(st==='already'){log('LIKE latest post liked',profileUrl);return 'liked';}}
 log.warn('LIKE clicked once but the post does not show as liked yet - NOT clicking again (Like toggles)',profileUrl);return 'unverified';}
// Conditional evaluations. Return {yes, loaded}; loaded=false means the page did not load and
// the engine should retry instead of guessing a branch.
async function isConnected(page,profileUrl){
 await go(page,profileUrl);const info=await profileInfo(page);
 if(!info.btnCount)return {yes:false,loaded:false};
 const yes=info.degree==='1st'||(info.message&&!info.connect&&!info.more&&!info.pending);
 log('IF-CONNECTION evaluated',profileUrl,'connected=',yes,'degree=',info.degree);return {yes,loaded:true};}
async function isOpenProfile(page,profileUrl){
 await go(page,profileUrl);const info=await profileInfo(page);
 if(!info.btnCount)return {yes:false,loaded:false};
 if(info.degree==='1st'){log('IF-OPEN-PROFILE already a connection, messageable',profileUrl);return {yes:true,loaded:true};}
 if(!info.message){log('IF-OPEN-PROFILE no Message button - not an open profile',profileUrl);return {yes:false,loaded:true};}
 // Open the message window without sending: a compose box means open profile; an InMail/credit prompt means not.
 const clicked=await topCardClick(page,'^\\s*Message\\s*$');if(!clicked){log.warn('IF-OPEN-PROFILE Message button could not be clicked',profileUrl);return {yes:false,loaded:false};} /* FIX v13: top card only */
 await pause(1000,2200);await guard(page);
 const box=await page.locator('div.msg-form__contenteditable[contenteditable=true],[role=textbox][contenteditable=true]').count()>0;
 const t=await bodyText(page);const inmail=/inmail|credits? (left|remaining)|send (an )?inmail|premium/i.test(t)&&!box;
 await page.keyboard.press('Escape').catch(()=>{});
 const closeBtn=page.locator('button[aria-label*="Close" i]:visible').first();if(await closeBtn.count())await closeBtn.click({timeout:3000}).catch(()=>{});
 if(box){log('IF-OPEN-PROFILE compose window opened - open profile',profileUrl);return {yes:true,loaded:true};}
 log('IF-OPEN-PROFILE message window asked for InMail - not an open profile',profileUrl,'inmailPrompt=',inmail);return {yes:false,loaded:true};}
// ---- acceptance: connections page, most recent first, stop at last-seen slug
async function readConnections(page,lastSeen,maxScroll=8){
 await go(page,BASE()+'/mynetwork/invite-connect/connections/');
 let found=[],stop=false;const seenSet=new Set(); // FIX v2: accumulate, do NOT reset found on every scroll
 for(let i=0;i<=maxScroll&&!stop;i++){
  const cur=await page.evaluate(()=>[...new Set([...document.querySelectorAll('main a[href*="/in/"]')].map(a=>a.href))]);
  for(const u of cur){const s=slugOf(u);if(!s)continue;if(s===lastSeen){stop=true;break;}if(!seenSet.has(s)){seenSet.add(s);found.push(s);}}
  if(stop)break;await page.mouse.wheel(0,2400).catch(()=>{});await pause(800,1600);await guard(page);}
 log('READ-CONNECTIONS found=',found.length,'reachedLastSeen=',stop,'lastSeen=',lastSeen);return {slugs:[...new Set(found)],reachedLastSeen:stop};}
// ---- replies: unread conversations in messaging
async function readUnread(page,keep){
 await go(page,BASE()+'/messaging/');await pause(800,1500);
 const items=await page.evaluate(()=>{const r=[];document.querySelectorAll('li.msg-conversation-listitem,[data-conversation-id]').forEach((li,i)=>{const unread=!!li.querySelector('.notification-badge--show,.msg-conversation-card__unread-count,[class*=unread]')||li.getAttribute('data-unread')==='1';if(!unread)return;const lines=(li.innerText||'').split('\n').map(x=>x.trim()).filter(Boolean);r.push({i,name:((li.querySelector('[aria-label^="Select conversation with"]')||{getAttribute(){return ''}}).getAttribute('aria-label')||'').replace(/^Select conversation with /,'').trim()||lines.find(l=>!/^status is/i.test(l))||'',preview:lines.filter(l=>!/^status is/i.test(l)&&!/^\d+$/.test(l)&&!/new notification/i.test(l)).slice(1).join(' ').slice(0,300),href:(li.querySelector('a[href*="/messaging/thread/"]')||{}).href||''});});return r;});
 // Open only conversations whose name matches a campaign lead of this account; everything else stays untouched and unread.
 const keepSet=keep?new Set([...keep].map(n=>String(n).trim().toLowerCase())):null;
 const list=(keepSet?items.filter(it=>keepSet.has((it.name||'').trim().toLowerCase())):items).slice(0,15);
 const out=[];let opened=false;
 try{
 for(const it of list){
  try{const loc=it.href?null:page.locator('li.msg-conversation-listitem,[data-conversation-id]').nth(it.i);
   // Bounded on purpose: a conversation that never loads must not stop the rest of the check (or the account).
   if(it.href)await page.goto(it.href,{waitUntil:'domcontentloaded',timeout:FAST()?8000:60000});else await loc.click({timeout:5000});
   opened=true;await pause(900,1800);await guard(page);
   const msgs=await page.evaluate(()=>{
    // Real LinkedIn: each message is .msg-s-event-listitem; theirs carry --other, but a message ending a day group may lack it, so the sender is read from "View X's profile" (inherited by following messages) and compared with the thread's counterpart.
    let els=[...document.querySelectorAll('.msg-s-event-listitem')];if(!els.length)els=[...document.querySelectorAll('[data-event-urn],.msg-s-message-list__event')];
    const title=((document.querySelector('.msg-entity-lockup__entity-title')||{}).innerText||'').split('\n')[0].trim().toLowerCase(),first=title.split(/\s+/)[0]||'';let cur='';
    return els.map(e=>{const m=(e.innerText||'').match(/View (.+?)[\u2019']s profile/);if(m)cur=m[1].trim().toLowerCase();
     const body=e.querySelector('.msg-s-event-listitem__body');const text=((body||e).innerText||'').trim().slice(0,1500);
     let mine;if(/msg-s-event-listitem--other/.test(e.className))mine=false;else if(cur&&first)mine=cur.split(/\s+/)[0]!==first;else mine=!!e.closest('[class*=--self],[data-from=me]')||e.getAttribute('data-from')==='me';
     return {mine,text};}).filter(m=>m.text);});
   const profile=await page.evaluate(()=>{const a=document.querySelector('.msg-thread a[href*="/in/"],.msg-entity-lockup a[href*="/in/"],.msg-title-bar a[href*="/in/"]');return a?a.href:'';}).catch(()=>'');
   out.push({name:it.name,url:page.url(),preview:it.preview,msgs,profile});}catch(e){if(e.halt)throw e;}}
 }finally{
 // Never leave the tab sitting on someone's open conversation: back to the list when anything was opened, even when the check aborts (error or halt).
 /* 1.0.30: no extra reload of /messaging/ here - every next action navigates anyway */ void opened;}
 return out;}
async function sendReply(page,threadUrl,text){
 await go(page,threadUrl);const box=page.locator('div.msg-form__contenteditable[contenteditable=true],[role=textbox][contenteditable=true],div[contenteditable=true][aria-label*="message" i]').first();
 await box.waitFor({timeout:12000});await box.click();await page.keyboard.type(text,{delay:FAST()?2:rnd(18,55)});await pause(500,1100);
 await sendBtn(page).click({timeout:8000});await pause(1000,2200);await guard(page);
 for(let i=0;i<6;i++){if((await bodyText(page)).includes(text.slice(0,25)))return 'sent';await sleep(FAST()?150:700);}return 'unverified';}

// ---- sign-in: the app types the LinkedIn username and password into the sign-in form (1.0.41, hardened in 1.0.42)
// The password only ever lives in the arguments of signIn() for as long as the two typing calls run;
// it is never logged, never stored on the account and never put into an error.
// 1.0.42: LinkedIn puts a hidden autofill copy of each field (0 x 0, same autocomplete attribute) in front of the real
// one, gives every field a generated id (there is no #username / #password and no <form>), and serves the page in the
// visitor's language with two different sets of social sign-in buttons. So every field is found by its stable
// attributes and then filtered to the element that is actually visible, and the submit control is taken from the
// page's own order after the field. Nothing here depends on the language, the layout, the surrounding buttons or on
// which element came first in the DOM.
const SIGNIN_PAGE=/^\/(uas\/)?login|^\/checkpoint|^\/authwall|^\/uas\/login-submit/i;
const SIGNIN_ERR=/(wrong|incorrect|invalid|not the right|doesn(?:'|’)t match|couldn(?:'|’)t find|unrecognized)[^.]{0,70}(password|email|account)|enter a valid email|كلمة المرور|كلمة السر|البريد الإلكتروني/i;
const CHALLENGE_RE=/unusual activity|suspicious activity|quick security check|not a robot|security verification|verify your identity|captcha|we(?:'|’)ve restricted|account (?:has been )?(?:restricted|limited|suspended)|تحقق أمني|نشاط غير معتاد/i;
const CODE_RE=/(?:we(?:'|’)ve|we have|i) (?:just )?sent (?:a|an|the|you)? ?(?:code|pin|link|verification code)|enter the (?:code|pin|verification code)|verification code|6-digit|six-digit|one-time code|check your (?:email|phone)|رمز التحقق|أدخل الرمز/i;
// Every technical failure shows this one plain sentence in the dialog; the full detail goes to the debug log only.
const CONNECT_FAIL="LinkedIn's page did not load as expected. Try again.";
const USER_FIELD=['input#username','input[autocomplete*="username" i]','input[name="session_key"]','input[name="username"]','input[type="email"]','input[aria-label*="email" i]','input[aria-label*="phone" i]','input[type="text"]','input:not([type])'];
const PASS_FIELD=['input#password','input[autocomplete="current-password" i]','input[name="session_password"]','input[type="password"]'];
const CODE_FIELD=['input#input__email_verification_pin','input[name="pin"]','input[autocomplete="one-time-code"]','input[inputmode="numeric"]','input[name*="pin" i]','input[id*="pin" i]','input[type="tel"]','input[aria-label*="code" i]'];
// Submit words in the languages this page is served in; used only as a fallback behind the page-order pick below.
const SUBMIT_TEXT=/^\s*(sign\s*in|log\s*in|submit|verify|continue|next|confirm|check|تسجيل الدخول|دخول|تحقق|تأكيد|متابعة|إرسال|ارسال)\s*$/i;
const SUBMIT_ATTR='data-lb-submit';
const oneLine=t=>String(t||'').replace(/\s+/g,' ').trim();
function connectFail(step,e,secret){
 let detail='';
 try{detail=String((e&&(e.stack||e.message))||e||'');}catch(_){detail='';}
 if(secret)detail=detail.split(String(secret)).join('[redacted]');
 log.error('CONNECT technical failure at '+step+':',detail.slice(0,4000));
 const err=Error(CONNECT_FAIL);err.plain=true;return err;
}
// How visible one candidate really is:
//  'no'     - it has no box, or it or an ancestor is hidden, or a zero-size ancestor clips it away (the hidden
//             autofill copy of a field is exactly this: the input exists in the DOM but nothing of it is on screen),
//  'weak'   - it has a box but the point in its middle is covered by something else,
//  'strict' - it has a box and a click at its middle would land on it: what a person would type into.
async function visCheck(loc){
 let box;try{box=await loc.boundingBox();}catch(e){return 'no';}
 if(!box||box.width<2||box.height<2)return 'no';
 try{
  const ok=await loc.evaluate(e=>{
   const cs=getComputedStyle(e);if(cs.visibility==='hidden'||cs.display==='none'||cs.opacity==='0')return false;
   for(let n=e.parentElement;n&&n!==document.documentElement;n=n.parentElement){
    const s=getComputedStyle(n);if(s.display==='none'||s.visibility==='hidden')return false;
    const r=n.getBoundingClientRect();
    if((r.width<2||r.height<2)&&(s.overflow==='hidden'||s.overflow==='clip'))return false;
   }
   return true;
  });
  if(!ok)return 'no';
 }catch(e){return 'no';}
 try{
  const vp=await loc.evaluate(()=>({w:window.innerWidth,h:window.innerHeight}));
  const cx=box.x+box.width/2, cy=box.y+box.height/2;
  if(cx<0||cy<0||cx>vp.w||cy>vp.h){
   await loc.scrollIntoViewIfNeeded().catch(()=>{});
   box=await loc.boundingBox();if(!box)return 'weak';
  }
  const hit=await loc.evaluate((e,p)=>{const t=document.elementFromPoint(p.x,p.y);return !!t&&(t===e||e.contains(t)||t.contains(e));},{x:box.x+box.width/2,y:box.y+box.height/2});
  return hit?'strict':'weak';
 }catch(e){return 'weak';}
}
// The first element of these selectors that is actually on screen, polled until the timeout; null when there is
// none. A 'weak' candidate is only used when nothing better appears before the timeout.
async function waitVisible(page,sels,timeoutMs){
 const end=Date.now()+Math.max(0,timeoutMs|0);
 let weak=null;
 for(;;){
  for(const sel of sels){
   let loc;try{loc=page.locator(sel);}catch(e){continue;}
   let n=0;try{n=await loc.count();}catch(e){n=0;}
   for(let i=0;i<n;i++){
    const el=loc.nth(i);
    const v=await visCheck(el);
    if(v==='strict')return el;
    if(v==='weak'&&!weak)weak=el;
   }
  }
  if(Date.now()>=end){if(weak)log.warn('CONNECT field found but its middle point is covered; using it anyway');return weak;}
  await sleep(250);
 }
}
// The visible control that submits this step: first the visible button that follows the field in the page's own
// order (language and layout independent), else a visible button or submit input whose label is a submit word.
async function submitControl(page,anchorSels,timeoutMs){
 try{
  const marked=await page.evaluate(({sels,attr})=>{
   const vis=e=>{const r=e.getBoundingClientRect();if(!(r.width>1&&r.height>1))return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&s.opacity!=='0';};
   document.querySelectorAll('['+attr+']').forEach(e=>e.removeAttribute(attr));
   const anchor=[...document.querySelectorAll(sels.join(','))].find(vis);
   if(!anchor)return false;
   const wrap=anchor.parentElement&&anchor.parentElement.parentElement;
   const btns=[...document.querySelectorAll('button,[role="button"],input[type="submit"]')].filter(b=>vis(b)&&!(wrap&&wrap.contains(b)));
   for(const b of btns){if(anchor.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING){b.setAttribute(attr,'1');return true;}}
   return false;
  },{sels:anchorSels,attr:SUBMIT_ATTR});
  if(marked){const byOrder=page.locator('['+SUBMIT_ATTR+'="1"]').first();if(await visCheck(byOrder)!=='no')return byOrder;}
 }catch(e){log.warn('CONNECT could not read the submit control from the page order',String(e.message||'').split('\n')[0]);}
 const end=Date.now()+Math.max(0,timeoutMs|0);
 for(;;){
  const all=page.locator('button,[role="button"],input[type="submit"]');
  let n=0;try{n=await all.count();}catch(e){n=0;}
  for(let i=0;i<n;i++){
   const el=all.nth(i);
   let label='';try{label=oneLine(await el.evaluate(e=>e.innerText||e.value||''));}catch(e){continue;}
   if(!SUBMIT_TEXT.test(label))continue;
   if(await visCheck(el)!=='no')return el;
  }
  if(Date.now()>=end)return null;
  await sleep(250);
 }
}
async function typeInto(loc,text,delay){
 if(typeof loc.pressSequentially==='function')return loc.pressSequentially(text,{delay});
 return loc.type(text,{delay});
}
// What the sign-in page is showing right now: signedin | code | challenge | error | pending.
async function signInState(page){
 let path='';try{path=new URL(page.url()).pathname;}catch(_){}
 const nav=await page.evaluate(()=>!!document.querySelector('#global-nav,header.global-nav,nav.global-nav,img.global-nav__me-photo')).catch(()=>false);
 if(nav||/^\/(feed|mynetwork|in|jobs|messaging|notifications|search)/i.test(path))return {state:'signedin'};
 const t=await bodyText(page);
 // Only an input a person can see counts as the code box: the hidden autofill copies must never make the dialog
 // jump to the code screen.
 const hasCode=await page.evaluate(()=>{const vis=e=>{const r=e.getBoundingClientRect();if(!(r.width>1&&r.height>1))return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none';};return [...document.querySelectorAll('input')].some(i=>vis(i)&&/pin|code|otp|verification/i.test([i.name,i.id,i.getAttribute('aria-label'),i.placeholder,i.autocomplete,i.getAttribute('inputmode')].join(' ')));}).catch(()=>false);
 if(hasCode||CODE_RE.test(t))return {state:'code'};
 if(CHALLENGE_RE.test(t)||/^\/checkpoint\/challenge/i.test(path))return {state:'challenge'};
 const err=await page.evaluate(()=>{const vis=e=>{const r=e.getBoundingClientRect();if(!(r.width>1&&r.height>1))return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none';};for(const q of ['#error-for-password','#error-for-username','.form__label--error','.artdeco-inline-feedback--error','[role="alert"]']){for(const e of document.querySelectorAll(q)){const x=e&&(e.innerText||e.textContent);if(x&&x.trim()&&vis(e))return x.trim();}}return '';}).catch(()=>'');
 if(err&&(SIGNIN_ERR.test(err)||SIGNIN_PAGE.test(path)))return {state:'error',message:oneLine(err).slice(0,200)};
 return {state:'pending'};
}
// Open LinkedIn's sign-in page and type the details into it, the way a person would.
async function signIn(page,username,password){
 try{await page.goto(BASE()+'/login',{waitUntil:'domcontentloaded',timeout:60000});}
 catch(e){throw connectFail('open the sign-in page',e,password);}
 await pause(900,1800);
 const u=await waitVisible(page,USER_FIELD,12000).catch(e=>{throw connectFail('find the username field',e,password);});
 if(!u)throw connectFail('find the username field (no visible username input on the page)',null,password);
 try{
  await u.scrollIntoViewIfNeeded().catch(()=>{});
  await u.click({timeout:8000});await u.fill('');
  await typeInto(u,username,FAST()?5:55);
  let typed='';try{typed=await u.inputValue();}catch(_){typed='';}
  if(!typed)await u.fill(username).catch(()=>{});
 }catch(e){throw connectFail('type the username',e,password);}
 const p=await waitVisible(page,PASS_FIELD,8000).catch(e=>{throw connectFail('find the password field',e,password);});
 if(!p)throw connectFail('find the password field (no visible password input on the page)',null,password);
 try{
  await p.scrollIntoViewIfNeeded().catch(()=>{});
  await p.click({timeout:8000});await p.fill('');
  await typeInto(p,password,FAST()?5:55);
 }catch(e){throw connectFail('type the password',e,password);}
 try{
  const btn=await submitControl(page,PASS_FIELD,6000);
  if(btn)await btn.click({timeout:15000});else await page.keyboard.press('Enter');
 }catch(e){throw connectFail('press the sign-in button',e,password);}
 await pause(1500,3000);
}
// Type the code LinkedIn asked for into the code box and submit it.
async function submitCode(page,code){
 try{
  const single=await waitVisible(page,CODE_FIELD,12000);
  if(single){
   await single.scrollIntoViewIfNeeded().catch(()=>{});
   await single.click({timeout:8000});await single.fill('');
   await typeInto(single,code,FAST()?5:110);
  }else{
   const boxes=page.locator('input[maxlength="1"]');
   let n=0;try{n=await boxes.count();}catch(e){n=0;}
   let firstBox=null;
   for(let i=0;i<n;i++){const el=boxes.nth(i);if(await visCheck(el)!=='no'){firstBox=el;break;}}
   if(!firstBox)throw connectFail('find the code box (no visible code input on the page)',null,null);
   await firstBox.click({timeout:8000});
   await page.keyboard.type(code,{delay:FAST()?5:110});
  }
  await pause(400,900);
  const b=await submitControl(page,CODE_FIELD,6000);
  if(b){try{await b.click({timeout:8000});}catch(e){log.warn('CODE submit button could not be clicked',String(e.message||'').split('\n')[0]);await page.keyboard.press('Enter').catch(()=>{});}}
  else await page.keyboard.press('Enter').catch(()=>{});
  await pause(800,1600);
 }catch(e){
  if(e&&e.plain)throw e;
  throw connectFail('type the code',e,null);
 }
}

module.exports={Halt,guard,go,loginState,signIn,signInState,submitCode,ownName,readCards,isConnect,collectPage,nextPage,sendConnect,markTopCard,withdrawInvite,refusalIn,sendMessageTo,checkSentMessage,profileInfo,readConnections,readUnread,sendReply,fill,fillVars,ownPhoto,profilePhoto,slugOf,canonProfile,BASE,rnd,sleep,pause,HALT_TEXT,viewProfile,followProfile,likeLatestPost,isConnected,isOpenProfile};
