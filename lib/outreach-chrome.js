// Real Chrome per account: plain process + remote debugging port, attached over CDP. No extension-disabling flags.
const {spawn}=require('child_process'),fs=require('fs'),path=require('path'),net=require('net'),http=require('http'),paths=require('./paths');
const {chromium}=require('./browser');
const log=require('./outreach-log'); // PATCH: Chrome launch failures now go to data/outreach-debug.log
const procs=new Map(); // accountId -> {child,port}
function chromePath(){const c=[process.env.CHROME_PATH,'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',(process.env.LOCALAPPDATA||'')+'\\Google\\Chrome\\Application\\chrome.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'].filter(Boolean);for(const p of c)if(fs.existsSync(p))return p;throw Error('Google Chrome was not found on this computer.');}
function userProfile(acc){return acc.profilePath||null;}
function profileLocked(dir){for(const n of ['SingletonLock','SingletonSocket','SingletonCookie','lockfile']){try{fs.lstatSync(path.join(dir,n));return true;}catch{}}return false;}
function profileDir(id){const d=path.join(paths.DATA,'outreach-profiles',id);fs.mkdirSync(d,{recursive:true});return d;}
function freePort(){return new Promise((res,rej)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>res(p));});s.on('error',rej);});}
function version(port){return new Promise(res=>{const r=http.get({host:'127.0.0.1',port,path:'/json/version',timeout:1500},m=>{let b='';m.on('data',c=>b+=c);m.on('end',()=>{try{res(JSON.parse(b));}catch{res(null);}});});r.on('error',()=>res(null));r.on('timeout',()=>{r.destroy();res(null);});});}
const extra=()=>(process.env.OUTREACH_CHROME_ARGS||'').split(';;').filter(Boolean);
const SIZES={small:{width:1280,height:800},large:{width:1200,height:820}};
async function launch(acc,{url,mode}={}){
 const live=procs.get(acc.id);if(live&&await version(live.port))return live.port;
 if(acc.port&&await version(acc.port)){procs.set(acc.id,{child:null,port:acc.port});return acc.port;}
 if(acc.external&&acc.userPort){log.error('CHROME launch failed - no Chrome listening',acc.name,'port=',acc.port,'profile=',acc.profilePath);throw Error('No Chrome is listening on remote debugging port '+acc.port+'. Start that Chrome with --remote-debugging-port='+acc.port+', or clear the port and close it so the tool can open the profile itself.');}
 if(acc.external&&profileLocked(acc.profilePath)){log.error('CHROME launch failed - profile folder is already open in another Chrome (locked, no remote debugging port)',acc.name,'profile=',acc.profilePath);throw Error('That Chrome profile folder is already open in a running Chrome that has no remote debugging port the tool can use. Close that Chrome and try again, or enter its remote debugging port.');}
 log('CHROME launch',acc.name,'external=',!!acc.external,'profile=',userProfile(acc)||profileDir(acc.id),'mode=',mode);
 // 1.0.17: a Chrome we just closed can still be shutting down - wait briefly for its profile lock to clear so the reopen does not race it.
 const dir=userProfile(acc)||profileDir(acc.id);
 for(let i=0;i<24&&profileLocked(dir);i++)await new Promise(r=>setTimeout(r,500));
 // 1.0.17: stale lock (killed Chrome, pid reused) - for tool-managed profiles only, and only when no Chrome of ours answers, clear it.
 if(!userProfile(acc)&&profileLocked(dir)&&!(await version(acc.port||0))){for(const n of ['SingletonLock','SingletonSocket','SingletonCookie','lockfile']){try{fs.unlinkSync(path.join(dir,n));}catch{}}}
 const port=await freePort(),sz=SIZES[mode||'small'];
 const pos=mode==='large'?'80,50':'-32000,-32000';
 const args=['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--user-data-dir='+(userProfile(acc)||profileDir(acc.id)),'--no-first-run','--no-default-browser-check','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-features=CalculateNativeWinOcclusion','--window-size='+sz.width+','+sz.height,'--window-position='+pos,...extra(),url||'about:blank'];
 const child=spawn(chromePath(),args,{detached:false,stdio:'ignore'});child.on('error',()=>{});child.on('exit',()=>{const p=procs.get(acc.id);if(p&&p.child===child)procs.delete(acc.id);});
 procs.set(acc.id,{child,port});acc.port=port;
 for(let i=0;i<60;i++){if(await version(port)){log('CHROME launched OK',acc.name,'port=',port);return port;}await new Promise(r=>setTimeout(r,500));}
 try{child.kill();}catch{}
 log.error('CHROME launch failed - Chrome did not open its control port in 30s',acc.name,'port=',port);throw Error('Chrome did not open its control port (account '+acc.id+', profile '+dir+').');}
async function attach(port){const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);const context=browser.contexts()[0]||await browser.newContext();return {browser,context};}
async function pageOf(context){const pages=context.pages().filter(p=>!p.isClosed()&&!/^chrome-extension:|^chrome:\/\/(?!newtab)/.test(p.url()));return pages[0]||await context.newPage();}
// Window placement. small = off-screen first, fallback tiny bottom-left window. large = visible.
async function place(page,mode,opt){
 const cdp=await page.context().newCDPSession(page);
 try{const {windowId,bounds}=await cdp.send('Browser.getWindowForTarget');
  if(mode==='large'){if(opt&&opt.raise)await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'minimized'}}).catch(()=>{});
   await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});await cdp.send('Browser.setWindowBounds',{windowId,bounds:{left:80,top:50,...SIZES.large}});return {mode:'large'};}
  await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}}).catch(()=>{});
  await cdp.send('Browser.setWindowBounds',{windowId,bounds:{left:-32000,top:-32000,...SIZES.small}}).catch(()=>{});
  const b=(await cdp.send('Browser.getWindowBounds',{windowId})).bounds;
  if(b.left<=-10000)return {mode:'offscreen',bounds:b};
  const scr=await page.evaluate(()=>({w:screen.availWidth,h:screen.availHeight,l:screen.availLeft||0,t:screen.availTop||0})).catch(()=>({w:1280,h:720,l:0,t:0}));
  await cdp.send('Browser.setWindowBounds',{windowId,bounds:{left:scr.l,top:Math.max(0,scr.t+scr.h-SIZES.small.height),...SIZES.small}});
  return {mode:'corner',bounds:(await cdp.send('Browser.getWindowBounds',{windowId})).bounds};
 }finally{await cdp.detach().catch(()=>{});}}
async function close(acc){const p=procs.get(acc.id);procs.delete(acc.id);if(acc.external&&!(p&&p.child))return; // never close a Chrome the tool did not start
 const port=p?.port||acc.port;if(!port)return;
 try{const {browser}=await attach(port);const cdp=await browser.newBrowserCDPSession();await cdp.send('Browser.close').catch(()=>{});}catch{}
 if(p?.child){const c=p.child;await new Promise(r=>{const t=setTimeout(()=>{try{c.kill();}catch{}r();},5000);c.once('exit',()=>{clearTimeout(t);r();});});}
 acc.port=null;}
function killAll(){for(const [,p] of procs){try{p.child&&p.child.kill();}catch{}}procs.clear();}
process.on('exit',killAll);
module.exports={launch,attach,pageOf,place,close,killAll,version,procs,profileDir};
