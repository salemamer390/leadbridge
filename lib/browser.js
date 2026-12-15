// Limited navigator.webdriver handling. Not a full stealth package or detection guarantee.
// Uses Playwright document-init APIs; no saved profile/session/device values are rewritten.
const playwright=require('playwright');
const FLAG='--disable-blink-features=AutomationControlled';
function documentInit(){
  // Do not replace navigator or change a native false/undefined value.
  if(navigator.webdriver===true){
    const prototype=Object.getPrototypeOf(navigator),descriptor=Object.getOwnPropertyDescriptor(prototype,'webdriver');
    if(descriptor?.configurable)delete prototype.webdriver;
  }
}
function launchOptions(options={}){
 const args=[...(options.args||[])],index=args.findIndex(a=>a.startsWith('--disable-blink-features='));
 if(index<0)args.push(FLAG);else if(!args[index].split('=')[1].split(',').includes('AutomationControlled'))args[index]+=',AutomationControlled';
 return {...options,args};
}
function cdpArgs(args){
 const next=[...args],first=next[0];
 if(first&&typeof first==='object'&&!Array.isArray(first)&&('endpointURL' in first||'wsEndpoint' in first))next[0]={noDefaults:true,...first};
 else next[1]={noDefaults:true,...(next[1]&&typeof next[1]==='object'?next[1]:{})};
 return next;
}
function create(base){
 const contexts=new WeakSet(),browsers=new WeakSet();
 function bindContext(context){
  if(contexts.has(context))return context;contexts.add(context);
  const original=context.newPage;
  context.newPage=async function(...args){
   const page=await original.apply(this,args);
   // Install before returning the page to the caller, so its first site navigation is covered.
   // Existing open pages and popups created independently are deliberately not modified.
   try{await page.addInitScript(documentInit);}catch(error){await page.close().catch(()=>{});throw Error('Limited webdriver document hook failed: '+error.message);}
   return page;
  };
  return context;
 }
 function bindBrowser(browser){
  if(browsers.has(browser))return browser;browsers.add(browser);
  for(const context of browser.contexts())bindContext(context);
  const original=browser.newContext;
  browser.newContext=async function(...args){return bindContext(await original.apply(this,args));};
  return browser;
 }
 return new Proxy(base,{get(target,key){
  if(key==='launch')return async options=>bindBrowser(await target.launch(launchOptions(options)));
  if(key==='launchPersistentContext')return async(dir,options)=>bindContext(await target.launchPersistentContext(dir,launchOptions(options)));
  if(key==='connect')return async(...args)=>bindBrowser(await target.connect(...args));
  if(key==='connectOverCDP')return async(...args)=>bindBrowser(await target.connectOverCDP(...cdpArgs(args)));
  const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
 }});
}
module.exports={...playwright,chromium:create(playwright.chromium),create,launchOptions,cdpArgs,documentInit};
