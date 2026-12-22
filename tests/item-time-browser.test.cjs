const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {test}=require('node:test');const {isolatedChrome,waitForDocument,pause}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');
const bridge=['src/shared/routes.js','src/assets/item-time-core.js','src/shared/inventory-dates-bridge.js'];
const scripts=['src/shared/i18n.js','src/shared/feature-preferences.js','src/settings/settings.js','src/assets/tools-ui.js','src/assets/item-time-info.js'];
const styles=['src/shared/theme.css','src/settings/settings.css','src/assets/item-time-info.css'];
async function launch(t,route){
  const server=http.createServer((request,response)=>{
    const url=new URL(request.url,'http://localhost'),file=url.pathname.slice(1);
    if([...bridge,...scripts,...styles].includes(file)){response.setHeader('Content-Type',file.endsWith('.css')?'text/css':'text/javascript');response.end(fs.readFileSync(path.join(workspace,file)));return;}
    response.setHeader('Content-Type','text/html;charset=utf-8');
    response.end(`<!doctype html><html lang=en><meta charset=utf-8>${styles.map(f=>'<link rel=stylesheet href="/'+f+'">').join('')}
      <style>body{margin:12px;background:#394b84;color:white;font:14px Arial}main{width:min(100%,850px);margin:auto;box-sizing:border-box}.assets-explorer-main-content{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.list-item{min-width:0;padding:8px;border:1px solid #8591ac;border-radius:8px}a{color:inherit}.item-card-name{overflow-wrap:anywhere}</style>
      <script>
        window.preferences=JSON.parse(localStorage.getItem('time-prefs')||'{}');const listeners=[];window.requests=[];window.nativeRequests=[];window.pendingNative=null;window.pendingSale=null;window.nativeStatus=200;
        window.rows={data:[{assetId:123,userAssetId:111,serialNumber:1,created:'2026-12-01T10:20:30Z'},{assetId:123,userAssetId:222,serialNumber:2,created:'2026-12-05T10:20:30Z'},{assetId:456,created:'invalid',updated:'2026-01-01T00:00:00Z'}]};
        const realFetch=window.fetch;
        window.fetch=function(input,options){if(String(input).startsWith('https://inventory.roblox.com/')){nativeRequests.push(String(input));const snapshot=rows,status=nativeStatus;const result=new Promise(resolve=>{const finish=()=>resolve(Response.json(snapshot,{status}));if(String(input).includes('hold=1'))pendingNative=finish;else finish()});window.originalNativePromise=result;return result;}return realFetch(input,options)};
        window.XMLHttpRequest=class extends EventTarget{open(method,url){this.url=url;this.responseType='';return 'native-open'}send(){nativeRequests.push(this.url);this.status=nativeStatus;this.response=rows;this.responseText=JSON.stringify(rows);queueMicrotask(()=>{this.dispatchEvent(new Event('load'));this.dispatchEvent(new Event('loadend'))});return 'native-send'}};
        window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(key){return {customBackground:preferences}},async set(value){preferences=value.customBackground;localStorage.setItem('time-prefs',JSON.stringify(preferences));listeners.forEach(fn=>fn({customBackground:{newValue:preferences}},'local'))}},onChanged:{addListener:fn=>listeners.push(fn)}},runtime:{lastError:null,getURL:file=>'/'+file,sendMessage(message,callback){requests.push(message);
          if(message.type!=='rc-item-time'){callback({});return;}const item=message.itemId;
          if(item===999){pendingSale=callback;return;}
          if(item===456){callback({deadline:null,serverTime:new Date().toISOString()});return;}
          if(item===777&&!message.refresh){callback({error:'Could not load the sale end time.'});return;}
          const server=Date.now()+600000;
          callback({deadline:message.refresh&&item===123?null:new Date(server+(item===123?2600:86465000)).toISOString(),serverTime:new Date(server).toISOString()});
        }}};
      </script>${bridge.map(f=>'<script src="/'+f+'"></script>').join('')}
      ${url.pathname.includes('/inventory')?'<script>window.earlyResponse=fetch("https://inventory.roblox.com/v2/users/7/inventory/8?limit=100").then(r=>r.json())</script>':''}
      <body><ul id=settings-popover-menu><li><a href=/my/account>Settings</a></li></ul><main id=content>
      ${url.pathname.includes('/inventory')?`<div id=inventory-container class=assets-explorer-main-content>
        <div class=list-item id=copy-one data-user-asset-id=111><div class=item-card-container><a class=item-card-link href=/catalog/123/Item><span class=item-card-name>Native Limited Item</span></a><div class=item-card-caption><span class=item-serial-number>#1</span></div></div></div>
        <div class=list-item id=copy-two><div class=item-card-container><a class=item-card-link href=/catalog/123/Item><span class=item-card-name>Native Limited Item</span></a><div class=item-card-caption><span class=item-serial-number>#2</span></div></div></div>
        <div class=list-item id=unknown><a class=item-card-link href=/catalog/456/Unknown>Missing acquisition date</a></div>
        <div class=list-item id=badge><a class=item-card-link href=/badges/123/Badge>Native Badge</a></div></div>`
      :'<div id=item-info-container-frontend data-target-id='+url.pathname.split('/')[2]+'><h1>Native item title</h1><section class=item-details-section><button id=native-buy onclick="nativeBuys++">Buy</button><p id=native-created>Created: 1990-01-01</p></section></div>'}
      </main><script>window.nativeBuys=0;</script>${scripts.map(f=>'<script src="/'+f+'"></script>').join('')}</body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'item-time');const url=`http://127.0.0.1:${server.address().port}${route}`;
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#content',url);return{browser,url};
}
test('Inventory acquisition dates reuse native reads, match copies and survive pagination, rerenders, translations and independent settings',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  const {browser}=await launch(t,'/users/7/inventory');
  await browser.waitFor("document.querySelectorAll('.rc-inventory-obtained-date').length===2");
  assert.equal(await browser.evaluate("document.querySelector('#copy-one time').dateTime"),'2026-12-01T10:20:30.000Z');
  assert.equal(await browser.evaluate("document.querySelector('#copy-two time').dateTime"),'2026-12-05T10:20:30.000Z');
  assert.equal(await browser.evaluate("!!document.querySelector('#unknown time,#badge time')"),false,'Never substitute update dates or unrelated badge data');
  assert.equal(await browser.evaluate('earlyResponse.then(value=>value.data[0].userAssetId)'),111,'Native responses retain their data');
  assert.equal(await browser.evaluate('nativeRequests.length'),1,'Initial native reads are reused without extra inventory requests');
  await browser.evaluate("(async()=>{window.rows={data:[{assetId:789,created:'2026-12-10T00:00:00Z'}]};window.returnedPromise=fetch('https://inventory.roblox.com/v2/users/7/inventory/8?cursor=next');window.samePromise=returnedPromise===originalNativePromise;await returnedPromise;document.querySelector('#inventory-container').insertAdjacentHTML('beforeend','<div class=list-item id=more><a class=item-card-link href=/catalog/789/More>More</a></div>')})()");
  await browser.waitFor("!!document.querySelector('#more time')");assert.equal(await browser.evaluate('samePromise'),true,'Fetch keeps the original Promise');
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-inventory-obtained-date').length"),3);
  await browser.evaluate("document.querySelector('#inventory-container').innerHTML=document.querySelector('#inventory-container').innerHTML;document.querySelector('#copy-two .item-serial-number').textContent='#9';document.querySelector('#copy-two a').href='/catalog/456/Other'");
  await browser.waitFor("!document.querySelector('#copy-two time')");
  for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko']){
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}')`);
    await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:false});
    assert.equal(await browser.evaluate("document.querySelector('#copy-one time').textContent.startsWith(RobloxCustomizerI18n.t('Obtained {time}',{time:''}).trim())"),true);
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  }
  await browser.evaluate('RobloxCustomizerSettings.open()');await browser.waitFor("!!document.querySelector('#rc-show-inventory-obtained-dates')");
  await browser.evaluate("document.querySelector('#rc-show-inventory-obtained-dates').click()");await browser.waitFor("!document.querySelector('.rc-inventory-obtained-date')&&preferences.showInventoryObtainedDates===false");
  assert.equal(await browser.evaluate("preferences.showSaleCountdown"),true,'Inventory switch does not turn off countdowns');
  await browser.evaluate("document.querySelector('#rc-show-inventory-obtained-dates').click()");await browser.waitFor("!!document.querySelector('#copy-one time')");
  assert.equal(await browser.evaluate('nativeRequests.length'),2,'Re-enabling reuses the cached native records');
  await browser.evaluate("document.querySelector('#rc-done').click()");await browser.waitFor("!document.querySelector('#rc-settings-overlay')");
  // XHR responses follow the same read-only path; a fresh category replaces old dates.
  assert.deepEqual(await browser.evaluate("(()=>{rows={data:[{assetId:123,userAssetId:111,created:'2026-12-20T00:00:00Z'}]};const x=new XMLHttpRequest();const a=x.open('GET','https://inventory.roblox.com/v2/users/7/inventory/8');x.responseType='json';return [a,x.send()]})()"),['native-open','native-send']);
  await browser.waitFor("document.querySelector('#copy-one time').dateTime==='2026-12-20T00:00:00.000Z'&&!document.querySelector('#more time')");
  await browser.evaluate("chrome.storage.local.set({customBackground:{...preferences,showInventoryObtainedDates:false}});rows={data:[{assetId:123,userAssetId:111,created:'2026-12-21T00:00:00Z'}]};fetch('https://inventory.roblox.com/v2/users/7/inventory/8')");
  await browser.waitFor("!document.querySelector('.rc-inventory-obtained-date')");
  await browser.evaluate("chrome.storage.local.set({customBackground:{...preferences,showInventoryObtainedDates:true}})");
  await browser.waitFor("document.querySelector('#copy-one time')?.dateTime==='2026-12-21T00:00:00.000Z'");
  // A delayed previous user's request cannot paint after navigation.
  await browser.evaluate("fetch('https://inventory.roblox.com/v2/users/7/inventory/8?hold=1');history.pushState({},'','/users/8/inventory');dispatchEvent(new PopStateEvent('popstate'));pendingNative()");
  await browser.waitFor("!document.querySelector('.rc-inventory-obtained-date')");
  assert.equal(await browser.evaluate("nativeStatus=403;fetch('https://inventory.roblox.com/v2/users/8/inventory/8').then(response=>response.status)"),403);
  assert.equal(await browser.evaluate("!!document.querySelector('.rc-inventory-obtained-date')"),false,'Denied native inventories do not acquire labels');
  await browser.evaluate("chrome.storage.local.set({customBackground:{...preferences,showInventoryObtainedDates:false}})");
  await browser.send('Page.navigate',{url:new URL('/users/7/inventory',await browser.evaluate('location.href')).href});await waitForDocument(browser,'#inventory-container');
  await browser.waitFor("RobloxCustomizerFeaturePreferences.enabled('showInventoryObtainedDates')===false");
  assert.equal(await browser.evaluate("!!document.querySelector('.rc-inventory-obtained-date')"),false,'Inventory switch remains off after a new page load');
  await browser.evaluate("chrome.storage.local.set({customBackground:{...preferences,showInventoryObtainedDates:true}})");
  await browser.waitFor("document.querySelectorAll('.rc-inventory-obtained-date').length===2");
  assert.ok(await browser.evaluate('nativeRequests.length<=2'),'Enabling an inventory loaded while off reads at most its last native page');
  assert.deepEqual(browser.errors,[]);
 });
test('Sale countdowns use server time, tick locally, expire once and retain native buying controls',
 {skip:!process.env.CHROME_BIN,timeout:20000},async t=>{
  const {browser}=await launch(t,'/catalog/123/Timed');
  await browser.waitFor("!!document.querySelector('#rc-item-sale-timer:not([hidden])')");
  const first=await browser.evaluate("document.querySelector('.rc-sale-countdown').textContent");
  assert.match(first,/00:00:0[123]/,'Server clock offset is respected');
  assert.equal(await browser.evaluate("document.querySelector('#rc-item-sale-timer time').dateTime.includes('T')"),true);
  await browser.click('#native-buy');assert.equal(await browser.evaluate('nativeBuys'),1);
  await pause(1050);assert.notEqual(await browser.evaluate("document.querySelector('.rc-sale-countdown').textContent"),first);
  assert.equal(await browser.evaluate("requests.filter(r=>r.type==='rc-item-time').length"),1,'Each second does not trigger a network request');
  await browser.waitFor("document.querySelector('.rc-sale-countdown').textContent==='Limited-time sale ended'");
  await browser.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))");
  await pause(1700);assert.equal(await browser.evaluate("requests.filter(r=>r.type==='rc-item-time').length"),1,'Expiry lookup pauses in a background tab');
  await browser.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))");
  await browser.waitFor("document.querySelector('#rc-item-sale-timer').hidden");
  assert.equal(await browser.evaluate("requests.filter(r=>r.type==='rc-item-time').length"),2,'Expiry rechecks the deadline once');
  assert.equal(await browser.evaluate("document.querySelector('#native-created').textContent"),'Created: 1990-01-01');
  assert.deepEqual(browser.errors,[]);
 });
test('Countdown settings persist, ignore late results, support bundles, recover errors and fit seven languages',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  const {browser}=await launch(t,'/catalog/999/Late');await browser.waitFor('!!pendingSale');
  await browser.evaluate('RobloxCustomizerSettings.open()');await browser.waitFor("!!document.querySelector('#rc-show-sale-countdown')");
  await browser.evaluate("document.querySelector('#rc-show-sale-countdown').click()");await browser.waitFor("preferences.showSaleCountdown===false&&!document.querySelector('#rc-item-sale-timer')");
  await browser.evaluate("pendingSale({deadline:new Date(Date.now()+100000).toISOString(),serverTime:new Date().toISOString()})");
  assert.equal(await browser.evaluate("!!document.querySelector('#rc-item-sale-timer')"),false);
  await browser.send('Page.reload');await waitForDocument(browser,'#content');
  assert.equal(await browser.evaluate("requests.some(r=>r.type==='rc-item-time')"),false,'Disabled countdowns do not fetch on refresh');
  await browser.evaluate("history.pushState({},'','/bundles/777/Timed');document.querySelector('#item-info-container-frontend').dataset.targetId='777';dispatchEvent(new PopStateEvent('popstate'));RobloxCustomizerSettings.open()");
  await browser.waitFor("!!document.querySelector('#rc-show-sale-countdown')");
  assert.equal(await browser.evaluate("document.querySelector('#rc-show-sale-countdown').checked"),false);
  await browser.evaluate("document.querySelector('#rc-show-sale-countdown').click();document.querySelector('#rc-done').click()");
  await browser.waitFor("!!document.querySelector('#rc-item-sale-timer button:not([hidden])')");
  assert.equal(await browser.evaluate("requests.at(-1).itemType"),'Bundle');
  await browser.click('#rc-item-sale-timer button');await browser.waitFor("!document.querySelector('#rc-item-sale-timer').hidden&&document.querySelector('#rc-item-sale-timer button').hidden");
  for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko'])for(const width of [1280,390,320]){
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}')`);await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth'),true,locale+'/'+width);
    assert.equal(await browser.evaluate("document.querySelector('.rc-sale-countdown').textContent.includes('00:01:')"),true,'Days are preserved in the countdown');
    assert.equal(await browser.evaluate("document.querySelectorAll('#rc-item-sale-timer').length"),1);
  }
  await browser.evaluate("history.pushState({},'','/catalog/456/Untimed');document.querySelector('#item-info-container-frontend').dataset.targetId='456';dispatchEvent(new PopStateEvent('popstate'))");
  await browser.waitFor("requests.some(r=>r.itemId===456)&&document.querySelector('#rc-item-sale-timer')?.hidden");
  assert.deepEqual(browser.errors,[]);
 });
