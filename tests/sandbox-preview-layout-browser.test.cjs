const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {test}=require('node:test');
const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');

test('Equipped items use a separate left sidebar without shrinking the model, with a compact-screen drawer',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  // Use the real app and wearable state changes; only GPU rendering is disabled.
  const server=http.createServer((request,response)=>{
    const pathname=new URL(request.url,'http://localhost').pathname.slice(1),file=path.resolve(workspace,pathname),relative=path.relative(workspace,file);
    if(pathname==='src/assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs'){
      response.setHeader('Content-Type','text/javascript');response.end('export const FLAGS={},RBXRenderer={fullSetup:async()=>false,scenes:[]};export class Authentication{};export class OutfitModel{};export class OutfitRenderer{}');return;
    }
    if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404);response.end();return;}
    response.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream');response.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'sandbox-preview-layout');
  await browser.send('Fetch.enable',{patterns:[{urlPattern:'https://*.rbxcdn.com/*'}]});
  browser.socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.method==='Fetch.requestPaused')void browser.send('Fetch.fulfillRequest',{requestId:message.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'image/gif'}],body:'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}).catch(()=>{});});
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.detailCalls=0;window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return{}},async set(){}},onChanged:{addListener(){}}},runtime:{lastError:null,sendMessage(message,callback){queueMicrotask(()=>{
      if(message.action==='search')callback({items:[],cursor:''});
      else if(message.action==='currency')callback({ok:false});
      else if(message.action==='resolve')callback({assets:Array.from({length:100},(_,i)=>({id:1000+i,name:'Long accessory name '+i+' for the equipped items list',assetType:{id:8}}))});
      else if(message.action==='details'){detailCalls++;callback({items:message.ids.map(id=>({id,name:'Accessory '+id,imageUrl:'https://t1.rbxcdn.com/fixture.gif',price:id<1002?175:id===1002?0:id===1003?null:10,priceKind:id===1002?'free':id===1003?'off-sale':'sale',purchase:id<1002?{id:900,itemType:'Bundle',name:'Body bundle'}:{id,itemType:'Asset'}}))});}
      else callback({error:'Unexpected request'});
    })}}};
  `});
  const url=`http://127.0.0.1:${server.address().port}/src/sandbox/sandbox.html?embedded=1`;
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#equipped .empty',url);
  const settle=()=>browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const stage=()=>browser.evaluate("document.querySelector('.stage').getBoundingClientRect().toJSON()");
  function unchanged(before,after,label){for(const key of ['top','left','width','height'])assert.ok(Math.abs(before[key]-after[key])<1,`${label}: model ${key} changed from ${before[key]} to ${after[key]}`);}
  for(const [width,height]of [[2190,1185],[1440,1100],[1000,700],[800,600],[390,900]])for(const locale of ['en','zh-CN','ja']){
    await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}');window.scrollTo(0,0);document.querySelector('.preview-controls').scrollTop=0`);await settle();
    const empty=await stage();assert.ok(empty.height>=140,`${width}/${height}: the model keeps a usable viewport`);
    if(width>=1200){
      const columns=await browser.evaluate("(()=>{const r=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();return{sidebar:r('#equipped-panel'),preview:r('.preview-panel'),catalog:r('.catalog-panel'),heading:r('.page-heading')}})()");
      assert.ok(columns.sidebar.right+14<=columns.preview.left&&columns.preview.right+14<=columns.catalog.left,'Equipped items, model and catalog occupy three separate columns');
      assert.ok(columns.sidebar.left<=40,'The equipped sidebar uses the previously empty left margin');
      assert.ok(Math.abs(columns.heading.left-columns.sidebar.left)<1,'The page heading aligns with the far-left equipped sidebar');
    }
    await browser.evaluate("document.querySelector('#item-kind').value='Bundle';document.querySelector('#item-reference').value='999';document.querySelector('#item-form').requestSubmit()");
    await browser.waitFor("document.querySelector('#equipped-count').textContent==='100'");await settle();
    await browser.waitFor("document.querySelector('#equipped-total-value').textContent==='R$ 1,135'");
    assert.equal(await browser.evaluate("document.querySelectorAll('.equipped-thumb img').length"),100,'Every worn item has a thumbnail');
    assert.equal(await browser.evaluate("document.querySelector('[data-equipped-id=\"1000\"] .item-buy').href"),'https://www.roblox.com/bundles/900');
    assert.equal(await browser.evaluate("document.querySelector('[data-equipped-id=\"1004\"] .item-buy').href"),'https://www.roblox.com/catalog/1004');
    assert.equal(await browser.evaluate("document.querySelector('[data-equipped-id=\"1004\"] .item-buy').target"),'_blank');
    assert.equal(await browser.evaluate("document.querySelector('#equipped-total-label').textContent===RobloxCustomizerI18n.t('Known-price subtotal')"),true,'Unavailable prices are excluded explicitly');
    unchanged(empty,await stage(),`${locale}/${width}: equipping 100 items`);
    await browser.evaluate("document.querySelector('.body-editor').open=true;document.querySelector('.presets').open=true");await settle();
    unchanged(empty,await stage(),`${locale}/${width}: expanding body and saved-outfit controls`);
    if(width<1200){await browser.evaluate("document.querySelector('#equipped-toggle').click()");await settle();unchanged(empty,await stage(),'Opening the equipped-items drawer');}
    const list=await browser.evaluate("(()=>{const node=document.querySelector('#equipped'),r=node.getBoundingClientRect(),p=document.querySelector('#equipped-panel').getBoundingClientRect();return{scrollable:node.scrollHeight>node.clientHeight,height:node.clientHeight,panelHeight:p.height,x:r.left+r.width/2,y:(Math.max(r.top,p.top)+Math.min(r.bottom,p.bottom))/2}})()");
    assert.equal(list.scrollable,true);assert.ok(list.height>100&&list.height<list.panelHeight,`${width}: the list fills its own bounded sidebar`);
    const beforeScroll=await stage(),pageScroll=await browser.evaluate('document.scrollingElement.scrollTop');
    await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:list.x,y:list.y,deltaX:0,deltaY:350});
    await browser.waitFor("document.querySelector('#equipped').scrollTop>0");
    unchanged(beforeScroll,await stage(),`${locale}/${width}: scrolling equipped items`);
    assert.equal(await browser.evaluate('document.scrollingElement.scrollTop'),pageScroll,'Item scrolling stays inside the list');
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth>innerWidth'),false,`${locale}/${width}: no horizontal overflow`);
    await browser.evaluate("document.querySelector('[data-equipped-id=\"1000\"] .equipped-actions button').click()");
    assert.equal(await browser.evaluate("document.querySelector('#equipped-total-value').textContent"),'R$ 1,135','Removing one bundle part keeps the bundle cost');
    await browser.evaluate("document.querySelector('[data-equipped-id=\"1001\"] .equipped-actions button').click()");
    assert.equal(await browser.evaluate("document.querySelector('#equipped-total-value').textContent"),'R$ 960','Removing the last bundle part removes its cost');
    if(width<1200){await browser.click('#equipped-close');assert.equal(await browser.evaluate("document.querySelector('#equipped-toggle').getAttribute('aria-expanded')"),'false');}
    await browser.evaluate("document.querySelector('#reset').click();document.querySelector('.body-editor').open=false;document.querySelector('.presets').open=false;window.scrollTo(0,0);document.querySelector('.preview-controls').scrollTop=0");
    await browser.waitFor("document.querySelector('#equipped-count').textContent==='0'");await settle();
    assert.equal(await browser.evaluate("document.querySelector('#equipped-total-value').textContent"),'R$ 0');
    unchanged(empty,await stage(),`${locale}/${width}: resetting the equipped list`);
  }
  assert.equal(await browser.evaluate('detailCalls'),1,'Cached quotes are reused across locale switches and equipping the same items');
  assert.deepEqual(browser.errors,[]);
 });
