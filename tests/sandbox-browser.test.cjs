const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const workspace = path.resolve(__dirname,'..'), vendor = 'src/assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs';
// Retain the real OutfitRenderer, HumanoidDescription processing, attachments
// and WebGL rendering. Only network-loaded Roblox resources are procedural.
const rendererFixture = `
export * from '/real-renderer.mjs';import * as R from '/real-renderer.mjs';
const instance=type=>{const value=new R.Instance(type);if(!value.HasProperty('Name'))value.addProperty(new R.Property('Name',R.DataType.String),type);return value;};
const part=(name,size,position,parent)=>{const p=instance('Part');p.setProperty('Name',name);p.setProperty('size',new R.Vector3(...size));p.setProperty('CFrame',new R.CFrame(...position));p.addProperty(new R.Property('Color3uint8',R.DataType.Color3uint8),new R.Color3uint8(130,175,230));p.setParent(parent);return p;};
const attachment=(name,pos,parent)=>{const a=instance('Attachment');a.setProperty('Name',name);a.setProperty('CFrame',new R.CFrame(...pos));a.setParent(parent);return a;};
R.HumanoidDescriptionWrapper.prototype._loadDefaultAnimation=async()=>{};
const originalGetRBX=R.API.Asset.GetRBX.bind(R.API.Asset);
R.API.Asset.GetRBX=async url=>{
 const rbx=new R.RBX();rbx.treeGenerated=true;
 if(String(url).startsWith('roavatar://')){
   if(location.search.includes('packagedRig'))return originalGetRBX(url);
   const rig=instance('Model');rig.setParent(rbx.dataModel);const h=instance('Humanoid');h.addProperty(new R.Property('RigType',R.DataType.Enum),R.HumanoidRigType.R6);h.setParent(rig);
   const animator=instance('Animator');animator.addProperty(new R.Property('_HasLoadedAnimation',R.DataType.Bool),true);animator.setParent(h);
   part('Body',[2,2,1],[0,1.4,0],rig);const head=part('Head',[1,1,1],[0,3,0],rig);head.addProperty(new R.Property('Anchored',R.DataType.Bool),true);attachment('HatAttachment',[0,.5,0],head);
 }else{
   const id=Number(String(url).match(/(\\d+)$/)?.[1]);
   if([855760101,855780360].includes(id)){const type=id===855760101?'Shirt':'Pants',c=instance(type);c.addProperty(new R.Property(type+'Template',R.DataType.Content),'');c.setParent(rbx.dataModel);return rbx;}
   if(![10,20].includes(id))throw Error('Unexpected model '+url);
   const a=instance('Accessory');a.setParent(rbx.dataModel);const handle=part('Handle',[1.2,.5,1.2],[0,8,0],a);attachment('HatAttachment',[0,0,0],handle);
 }return rbx;
};
export class OutfitRenderer extends R.OutfitRenderer{
 constructor(auth,model){super(auth,model);window.fixtureModel=this;window.fixtureRenderer=R;const scene=R.RBXRenderer.firstScene;scene.camera.position.set(5,4,9);scene.controls.target.set(0,1.8,0);scene.controls.update();}
 centerCamera(){const scene=R.RBXRenderer.firstScene,offset=scene.camera.position.clone().sub(scene.controls.target);scene.controls.target.set(0,1.8,0);scene.camera.position.copy(scene.controls.target).add(offset);scene.controls.update();}
}
`;
const bridge = `
window.fixtureRequests=[];window.fixtureSearchDelay=0;window.fixtureSearchCursor='';window.fixtureStorageListeners=[];window.fixturePageSize=0;window.fixtureFailNext=false;
window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(keys){const data={robuxCurrency:{enabled:true,currency:'MYR'},...JSON.parse(localStorage.getItem('fixture')||'{}')};if(typeof keys==='string')return{[keys]:data[keys]};return data},async set(values){const previous=JSON.parse(localStorage.getItem('fixture')||'{}');localStorage.setItem('fixture',JSON.stringify({...previous,...values}));for(const listener of fixtureStorageListeners)listener(Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{oldValue:previous[key],newValue:value}])),'local')}},onChanged:{addListener(listener){fixtureStorageListeners.push(listener)}}},runtime:{lastError:null,sendMessage(message,callback){fixtureRequests.push(message);setTimeout(()=>{
  const asset=id=>({id,name:id===10?'Test hat':'Second hat',assetType:{id:8}});
  if(message.action==='search'){
    if(message.cursor&&fixtureFailNext){fixtureFailNext=false;callback({error:'Could not load sandbox items.'});return;}
    const pageItems=Array.from({length:fixturePageSize||30},(_,index)=>({id:(message.cursor?1000:100)+index,itemType:'Asset',name:'Page item '+index,creator:'Creator',price:50,priceKind:'sale'}));
    callback({items:fixturePageSize||message.cursor?pageItems:[{id:10,itemType:'Asset',name:message.keyword==='stale'?'Stale hat':'Test hat',creator:'Creator',source:'ugc',limited:true,limitedIcon:'unique',price:12345,priceKind:'resale'},{id:20,itemType:'Asset',name:'Second hat',creator:'Creator',limitedIcon:'limited',price:0,priceKind:'free'},{id:30,itemType:'Bundle',name:'Two hats',creator:'Creator',price:null,priceKind:'no-resellers'}],cursor:fixtureSearchCursor});
  }
  else if(message.action==='currency')callback({ok:true,date:'2026-12-22',rates:{USD:1,MYR:4.1,CNY:7},stale:false});
  else if(message.action==='resolve')callback({assets:message.itemType==='Bundle'?[asset(10),asset(20)]:[asset(message.id)]});
  else if(message.action==='details')callback({items:message.ids.map(id=>({id,name:id===10?'Test hat':'Second hat',price:id===10?100:200,priceKind:'sale',purchase:{id,itemType:'Asset'}}))});
  else if(message.action==='avatar')callback({avatar:{avatarModel:{playerAvatarType:'R6',assets:[asset(20)],bodyColor3s:{headColor3:'AABBCC'}}}});
  else if(message.action==='fetch'&&location.search.includes('packagedRig'))fetch('/test-resource?url='+encodeURIComponent(message.url)).then(response=>response.json()).then(callback);
  else callback({error:'Unexpected request '+message.action});
},message.action==='search'?fixtureSearchDelay:0)}}};
`;

test('Sandbox tries on real 3D accessories, restores drafts and presets, and keeps localized layouts usable',
  {skip:!process.env.CHROME_BIN,timeout:60000},async t=>{
    const server=http.createServer(async(request,response)=>{
      const address=new URL(request.url,'http://localhost'),pathname=address.pathname.slice(1);
      if(pathname==='test-resource'){
        try{const url=new URL(address.searchParams.get('url'));assert.ok(url.protocol==='https:'&&(url.hostname==='assetdelivery.roblox.com'||url.hostname.endsWith('.rbxcdn.com')||url.hostname==='contentdelivery.roblox.com'));const upstream=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});const bytes=Buffer.from(await upstream.arrayBuffer());response.setHeader('Content-Type','application/json');response.end(JSON.stringify({status:upstream.status,mime:upstream.headers.get('content-type'),base64:bytes.toString('base64')}));}
        catch(error){response.end(JSON.stringify({error:error.message}));}return;
      }
      if(pathname==='real-renderer.mjs'){response.setHeader('Content-Type','text/javascript');response.end(fs.readFileSync(path.join(workspace,vendor)));return;}
      if(pathname===vendor){response.setHeader('Content-Type','text/javascript');response.end(rendererFixture);return;}
      const file=path.resolve(workspace,pathname),relative=path.relative(workspace,file);
      if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404);response.end();return;}
      response.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream');response.end(fs.readFileSync(file));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
    const browser=await isolatedChrome(t,'avatar-sandbox');
    await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:bridge});
    await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
    const url=`http://127.0.0.1:${server.address().port}/src/sandbox/sandbox.html`;
    await browser.send('Page.navigate',{url});try{await waitForDocument(browser,'#viewport canvas',url);}catch(error){throw Error(error.message+' '+JSON.stringify({errors:browser.errors,state:await browser.evaluate("({url:location.href,core:!!globalThis.RobloxCustomizerSandboxCore,scenes:!!globalThis.RobloxCustomizerPreviewScene,currency:!!globalThis.RobloxCustomizerCurrencyCore,status:document.querySelector('#render-status')?.textContent})")}));}
    await browser.waitFor("!!window.fixtureModel?.currentRig&&!fixtureModel.currentlyUpdating&&document.querySelectorAll('.item-card').length===3");
    const initialAssets=await browser.evaluate('fixtureModel.outfit.assets.map(item=>item.id)');
    for(const scene of ['studio','park','sunset','night','transparent','theme']){
      await browser.evaluate(`document.querySelector('#preview-scene').value='${scene}';document.querySelector('#preview-scene').dispatchEvent(new Event('change'))`);
      assert.equal(await browser.evaluate("document.querySelector('.stage').getAttribute('data-rc-preview-scene')"),scene==='theme'?null:scene);
      assert.deepEqual(await browser.evaluate('fixtureModel.outfit.assets.map(item=>item.id)'),initialAssets,'Changing scenery preserves the avatar');
      if(!['theme','transparent'].includes(scene))assert.equal(await browser.evaluate(`(async()=>{const image=new Image();image.src=getComputedStyle(document.querySelector('.stage')).backgroundImage.slice(5,-2);await image.decode();return image.naturalWidth>0})()`),true,'The selected packaged scenery image actually loads');
    }
    await browser.evaluate("document.querySelector('#preview-scene').value='park';document.querySelector('#preview-scene').dispatchEvent(new Event('change'))");
    await browser.waitFor("JSON.parse(localStorage.getItem('fixture')).rcAvatarPreviewScene==='park'");
    const currencyText=()=>browser.evaluate("document.querySelector('[data-key=\"Asset:10\"] .item-equivalent').textContent");
    assert.match(await currencyText(),/590\.09 MYR/,'The card uses the existing MYR reference price');
    assert.match(await browser.evaluate("document.querySelector('[data-key=\"Asset:10\"] .item-price').textContent"),/12,345/);
    assert.equal(await browser.evaluate("document.querySelector('[data-key=\"Asset:20\"] .item-price').textContent"),'R$ 0 · Free');
    assert.equal(await browser.evaluate("document.querySelector('[data-key=\"Bundle:30\"] .item-price').textContent"),'No resellers');
    const nativeLabels=await browser.evaluate("[...document.querySelectorAll('.item-limited-icon')].map(node=>({className:node.className,image:getComputedStyle(node).backgroundImage,position:getComputedStyle(node).backgroundPosition}))");
    assert.equal(nativeLabels.length,2);assert.ok(nativeLabels.every(icon=>icon.image.includes('images/roblox-item-labels.svg')),JSON.stringify({labels:nativeLabels,sheets:await browser.evaluate("[...document.styleSheets].map(sheet=>({url:sheet.href,rules:sheet.cssRules.length}))"),errors:browser.errors}));assert.equal(nativeLabels[0].position,'0px -126px');assert.equal(nativeLabels[1].position,'0px -54px');
    const iconPixels=await browser.evaluate(`(async()=>{const image=new Image();image.src='images/roblox-item-labels.svg';await image.decode();const canvas=document.createElement('canvas');canvas.width=123;canvas.height=450;const context=canvas.getContext('2d');context.drawImage(image,0,0);return[...context.getImageData(3,130,1,1).data]})()`);
    assert.deepEqual(iconPixels,[2,183,87,255],'The packaged original label sprite decodes with its native green pixels');
    assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('.item-buy')].map(node=>({url:node.href,target:node.target,rel:node.rel,text:node.textContent}))"),[10,20,30].map((id,i)=>({url:`https://www.roblox.com/${i===2?'bundles':'catalog'}/${id}`,target:'_blank',rel:'noopener noreferrer',text:'Buy'})),'Every card has its own native Roblox purchase link');
    await browser.evaluate("chrome.storage.local.set({robuxCurrency:{enabled:true,currency:'CNY'}})");await browser.waitFor("document.querySelector('.item-equivalent').textContent.includes('CNY')");
    assert.match(await currencyText(),/862\.42 CNY/,'Exchange-based currencies use the shared USD basis and rate snapshot');
    await browser.evaluate("chrome.storage.local.set({robuxCurrency:{enabled:false,currency:'CNY'}})");assert.equal(await browser.evaluate("[...document.querySelectorAll('.item-equivalent')].every(node=>node.hidden)"),true,'Currency display follows the extension toggle');
    await browser.evaluate("chrome.storage.local.set({robuxCurrency:{enabled:true,currency:'MYR'}})");await browser.waitFor("document.querySelector('.item-equivalent').textContent.includes('MYR')");
    const searchDone=()=>browser.waitFor("document.querySelector('#catalog').getAttribute('aria-busy')==='false'");
    const latestSearch=()=>browser.evaluate("fixtureRequests.filter(request=>request.action==='search').at(-1)");
    const openFilters=async()=>{if(await browser.evaluate("document.querySelector('#catalog-filters').hidden"))await browser.click('#more-filters');};
    for(const id of ['filter-popular','filter-limited','filter-ugc','filter-free']){await browser.click('#'+id);await searchDone();}
    let query=await latestSearch();assert.equal(query.sort,2);assert.equal(query.period,3);assert.equal(query.limited,true);assert.equal(query.source,'ugc');assert.equal(query.maxPrice,0);assert.equal(query.onSale,true);
    await browser.click('#more-filters');assert.equal(await browser.evaluate("document.querySelector('#more-filters').getAttribute('aria-expanded')"),'true');
    await browser.evaluate("document.querySelector('#category').value='3';document.querySelector('#category').dispatchEvent(new Event('change'))");await searchDone();
    assert.equal((await latestSearch()).subcategory,0,'Changing the main category clears incompatible subcategories');
    await openFilters();
    await browser.evaluate(`(()=>{const values={'subcategory':'61','item-source':'roblox','sort':'1','sort-period':'1','min-price':'100','max-price':'500'};for(const[id,value]of Object.entries(values))document.getElementById(id).value=value;document.querySelector('#search-form').requestSubmit()})()`);await searchDone();
    query=await latestSearch();for(const[key,value]of Object.entries({category:3,subcategory:61,source:'roblox',sort:1,period:1,minPrice:100,maxPrice:500,limited:true,cursor:''}))assert.equal(query[key],value);
    assert.equal(await browser.evaluate("document.querySelector('#filter-ugc').getAttribute('aria-pressed')"),'false');
    await browser.evaluate("fixturePageSize=30;fixtureSearchCursor='page-two';document.querySelector('#search-form').requestSubmit()");await searchDone();
    assert.equal(await browser.evaluate("document.querySelector('#load-more')===null"),true,'Normal pagination has no load-more button');
    const searchCount=()=>browser.evaluate("fixtureRequests.filter(request=>request.action==='search').length");
    const beforeScroll=await searchCount();
    await browser.evaluate("fixtureSearchDelay=80;fixtureFailNext=true;document.querySelector('#keyword').value='unsubmitted text';const list=document.querySelector('.catalog-results');list.scrollTop=list.scrollHeight;for(let i=0;i<5;i++)list.dispatchEvent(new Event('scroll'))");
    await browser.waitFor("!document.querySelector('#catalog-retry').hidden&&document.querySelector('#catalog').getAttribute('aria-busy')==='false'");
    assert.equal(await searchCount(),beforeScroll+1,'Repeated bottom-scroll events make one request');assert.equal(await browser.evaluate("document.querySelectorAll('#catalog .item-card').length"),30,'A failed page keeps the loaded items');
    await browser.evaluate("for(let i=0;i<4;i++)document.querySelector('.catalog-results').dispatchEvent(new Event('scroll'));new Promise(resolve=>setTimeout(resolve,120))");assert.equal(await searchCount(),beforeScroll+1,'A failed page does not enter an automatic retry loop');
    await browser.click('#catalog-retry');await searchDone();
    query=await latestSearch();assert.equal(query.keyword,'');assert.equal(query.cursor,'page-two');assert.equal(query.subcategory,61,'Pagination retains the full submitted filter snapshot');
    assert.equal(await browser.evaluate("document.querySelectorAll('#catalog .item-card').length"),60,'Retry appends the next page');
    assert.equal(await browser.evaluate("document.querySelector('#catalog-retry').hidden"),true);
    const atEnd=await searchCount();await browser.evaluate("const list=document.querySelector('.catalog-results');list.scrollTop=list.scrollHeight;list.dispatchEvent(new Event('scroll'));new Promise(resolve=>setTimeout(resolve,120))");assert.equal(await searchCount(),atEnd,'A repeated cursor stops pagination');
    await browser.evaluate("fixtureSearchDelay=0;fixtureSearchCursor='late-page';document.querySelector('#search-form').requestSubmit()");await searchDone();
    await browser.evaluate("fixtureSearchDelay=120;const list=document.querySelector('.catalog-results');list.scrollTop=list.scrollHeight;list.dispatchEvent(new Event('scroll'))");await browser.waitFor("fixtureRequests.filter(request=>request.action==='search').at(-1).cursor==='late-page'");
    await browser.evaluate("fixturePageSize=0;fixtureSearchDelay=0;fixtureSearchCursor='';document.querySelector('#keyword').value='new query';document.querySelector('#search-form').requestSubmit()");await searchDone();
    await browser.evaluate('new Promise(resolve=>setTimeout(resolve,160))');assert.equal(await browser.evaluate("document.querySelectorAll('#catalog .item-card').length"),3,'An old next-page response cannot append to a new search');
    await browser.evaluate("fixturePageSize=0;fixtureSearchDelay=0;fixtureSearchCursor='';");
    await browser.evaluate("document.querySelector('#subcategory').value='62';document.querySelector('#subcategory').dispatchEvent(new Event('change'))");await searchDone();assert.equal((await latestSearch()).cursor,'','New filters reset pagination');
    const count=await browser.evaluate('fixtureRequests.length');
    await browser.evaluate("document.querySelector('#min-price').value='600';document.querySelector('#search-form').requestSubmit()");
    assert.equal(await browser.evaluate('fixtureRequests.length'),count,'An inverted price range sends no request');assert.match(await browser.evaluate("document.querySelector('#catalog-status').textContent"),/Minimum price/);
    await browser.evaluate("fixtureSearchCursor='';fixtureSearchDelay=120;document.querySelector('#min-price').value='100';document.querySelector('#keyword').value='stale';document.querySelector('#search-form').requestSubmit();fixtureSearchDelay=0;document.querySelector('#keyword').value='fresh';document.querySelector('#search-form').requestSubmit()");await searchDone();
    await browser.evaluate('new Promise(resolve=>setTimeout(resolve,160))');assert.equal(await browser.evaluate("document.querySelector('.item-title').textContent"),'Test hat','An older search cannot replace fresh results');
    await openFilters();await browser.click('#reset-filters');await searchDone();query=await latestSearch();assert.equal(query.keyword,'fresh','Reset keeps the search term');for(const[key,value]of Object.entries({category:11,subcategory:0,source:'all',sort:0,limited:false,onSale:false,minPrice:null,maxPrice:null,cursor:''}))assert.equal(query[key],value);
    await browser.click('#more-filters');
    await browser.click('#more-filters');await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    assert.equal(await browser.evaluate("document.querySelector('#catalog-filters').hidden&&document.activeElement.id==='more-filters'"),true,'Escape closes filters and restores keyboard focus');
    const assets=()=>browser.evaluate('fixtureModel.outfit.assets.map(item=>item.id)');
    const accessories=()=>browser.evaluate("fixtureModel.currentRig.GetChildren().filter(item=>item.className==='Accessory').length");
    assert.deepEqual(await assets(),[]);assert.equal(await accessories(),0);
    await browser.click('[data-try-on="Asset:10"]');
    await browser.waitFor("fixtureModel.outfit.assets.length===1&&!fixtureModel.currentlyUpdating");
    assert.equal(await accessories(),1,'Trying on inserts an actual accessory into the rendered rig');
    const hatHeight=`(()=>{for(const [part,desc]of fixtureRenderer.RBXRenderer.firstScene.renderDescs){if(part.parent?.className!=='Accessory')continue;const mesh=desc.results?.[0];if(!mesh)continue;mesh.geometry.computeBoundingBox();mesh.updateWorldMatrix(true,false);return mesh.geometry.boundingBox.getCenter(mesh.position.clone()).applyMatrix4(mesh.matrixWorld).y;}return 99;})()`;
    await browser.waitFor(`(${hatHeight})<5`);
    assert.ok(await browser.evaluate(`(${hatHeight})>3`),'The static preview assembles the hat at its head attachment instead of leaving it at the asset origin');
    await browser.click('#undo');await browser.waitFor('fixtureModel.outfit.assets.length===0&&!fixtureModel.currentlyUpdating');assert.equal(await accessories(),0);
    await browser.click('#redo');await browser.waitFor('fixtureModel.outfit.assets.length===1&&!fixtureModel.currentlyUpdating');
    await browser.click('[data-try-on="Bundle:30"]');await browser.waitFor('fixtureModel.outfit.assets.length===2&&!fixtureModel.currentlyUpdating');assert.equal(await accessories(),2);
    await browser.click('#saved-heading');
    await browser.evaluate("document.querySelector('#outfit-name').value='<img src=x onerror=alert(1)> My outfit'");await browser.click('#save-outfit');
    await browser.waitFor("JSON.parse(localStorage.getItem('fixture')).rcAvatarSandboxPresets?.length===1");
    assert.equal(await browser.evaluate("document.querySelector('#presets img')===null"),true,'Outfit names are rendered as text');
    await browser.click('#reset');await browser.waitFor('fixtureModel.outfit.assets.length===0&&!fixtureModel.currentlyUpdating');
    await browser.click('.preset-row button');await browser.waitFor('fixtureModel.outfit.assets.length===2&&!fixtureModel.currentlyUpdating');
    await browser.click('#saved-heading');
    await browser.click('#rig-r6');await browser.waitFor("fixtureModel.outfit.playerAvatarType==='R6'&&!fixtureModel.currentlyUpdating");
    await browser.waitFor("JSON.parse(localStorage.getItem('fixture')).rcAvatarSandboxDraft?.avatar.playerAvatarType==='R6'");
    await browser.send('Page.navigate',{url});await waitForDocument(browser,'#viewport canvas',url);await browser.waitFor('fixtureModel?.outfit.assets.length===2&&!fixtureModel.currentlyUpdating');
    assert.equal(await browser.evaluate("document.querySelector('#preview-scene').value==='park'&&document.querySelector('.stage').getAttribute('data-rc-preview-scene')==='park'"),true,'Reload restores the saved scenery');
    await browser.evaluate("document.querySelector('#preview-scene').value='theme';document.querySelector('#preview-scene').dispatchEvent(new Event('change'))");
    assert.equal(await accessories(),2,'Reload restores saved draft into actual 3D objects');
    await browser.click('#import-avatar');await browser.waitFor('fixtureModel.outfit.assets.length===1&&!fixtureModel.currentlyUpdating');assert.deepEqual(await assets(),[20]);
    // The fixture centerCamera preserves the camera offset just like the real
    // renderer. Reset must restore orbit, distance and focus, then redraw.
    const cameraPose=()=>browser.evaluate("(()=>{const s=fixtureRenderer.RBXRenderer.firstScene;return{position:s.camera.position.toArray(),target:s.controls.target.toArray(),rotation:s.camera.quaternion.toArray(),zoom:s.camera.zoom}})()");
    await browser.click('#camera');const home=await cameraPose(),wornBefore=await assets();
    const cameraPoint=await browser.evaluate("(()=>{const r=document.querySelector('#viewport').getBoundingClientRect();return{x:r.left+30,y:r.top+30}})()");
    await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...cameraPoint});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,x:cameraPoint.x+80,y:cameraPoint.y+30});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:cameraPoint.x+80,y:cameraPoint.y+30});
    assert.notDeepEqual((await cameraPose()).rotation,home.rotation,'Orbiting changes the view before reset');
    const orbitDistance=await browser.evaluate('fixtureRenderer.RBXRenderer.firstScene.camera.position.distanceTo(fixtureRenderer.RBXRenderer.firstScene.controls.target)');
    await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:-150,...cameraPoint});
    await browser.waitFor(`Math.abs(fixtureRenderer.RBXRenderer.firstScene.camera.position.distanceTo(fixtureRenderer.RBXRenderer.firstScene.controls.target)-${orbitDistance})>.1`);
    await browser.evaluate("(()=>{const s=fixtureRenderer.RBXRenderer.firstScene;s.controls.pan(80,35);s.controls.update();window.cameraDraws=0;const render=fixtureRenderer.RBXRenderer.renderer.render.bind(fixtureRenderer.RBXRenderer.renderer);fixtureRenderer.RBXRenderer.renderer.render=(...args)=>{cameraDraws++;return render(...args)}})()");
    assert.notDeepEqual((await cameraPose()).target,home.target,'Panning changes the focus before reset');
    await browser.click('#camera');await browser.waitFor('cameraDraws>0');
    await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const resetView=await cameraPose();for(const key of ['position','target','rotation'])assert.ok(resetView[key].every((value,i)=>Math.abs(value-home[key][i])<1e-6),`Sandbox reset restores ${key}`);assert.equal(resetView.zoom,home.zoom);assert.deepEqual(await assets(),wornBefore,'Resetting the camera preserves the outfit');
    // Match the embedded page, with enough results to exercise real wheel
    // scrolling rather than only checking overflow declarations.
    await browser.evaluate(`(()=>{document.body.classList.add('embedded');document.querySelector('.page-heading').append(document.querySelector('#theme'));const catalog=document.querySelector('#catalog'),sample=catalog.firstElementChild;for(let i=0;i<60;i++){const card=sample.cloneNode(true);card.dataset.scrollFixture='';catalog.append(card);}})()`);
    for(const [width,height]of [[1440,1000],[1000,700],[800,600]]){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await browser.evaluate("document.querySelector('.catalog-results').scrollTop=0;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
      const before=await browser.evaluate(`(()=>{const bounds=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();return{stage:bounds('.stage'),preview:bounds('.preview-panel'),search:bounds('.catalog-tools'),results:bounds('.catalog-results'),bodyScroll:document.scrollingElement.scrollTop,contentScroll:document.querySelector('.catalog-results').scrollHeight>document.querySelector('.catalog-results').clientHeight}})()`);
      assert.equal(before.contentScroll,true,`${width}/${height}: catalog has its own scrolling content`);
      assert.ok(before.results.height>100&&before.stage.height>=140,`${width}/${height}: results and model retain usable viewports`);
      await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:before.results.left+before.results.width/2,y:before.results.top+Math.min(80,before.results.height/2),deltaX:0,deltaY:420});
      await browser.waitFor("document.querySelector('.catalog-results').scrollTop>0");
      const after=await browser.evaluate(`(()=>{const bounds=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();return{stage:bounds('.stage'),preview:bounds('.preview-panel'),search:bounds('.catalog-tools'),bodyScroll:document.scrollingElement.scrollTop}})()`);
      for(const part of ['stage','preview','search'])for(const key of ['left','top','width','height'])assert.ok(Math.abs(before[part][key]-after[part][key])<1,`${width}/${height}: scrolling items leaves ${part} ${key} fixed`);
      assert.equal(after.bodyScroll,before.bodyScroll,`${width}/${height}: item scrolling does not scroll the page`);
      await browser.evaluate("document.querySelector('.catalog-results').scrollTop=1e9");
      await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:before.results.left+before.results.width/2,y:before.results.top+Math.min(80,before.results.height/2),deltaX:0,deltaY:420});
      assert.equal(await browser.evaluate('document.scrollingElement.scrollTop'),before.bodyScroll,'The end of the results does not chain scrolling to the page');
      await browser.click('#more-filters');
      const expanded=await browser.evaluate(`(()=>{const panel=document.querySelector('#catalog-filters'),box=panel.getBoundingClientRect(),results=document.querySelector('.catalog-results').getBoundingClientRect();panel.scrollTop=panel.scrollHeight;const reset=document.querySelector('#reset-filters').getBoundingClientRect();return{bottom:box.bottom,right:box.right,resultsHeight:results.height,reachable:reset.top>=box.top&&reset.bottom<=box.bottom}})()`);
      assert.ok(expanded.bottom<=height&&expanded.right<=width,`${width}/${height}: expanded filters fit inside the screen`);assert.equal(expanded.reachable,true,'All filters remain reachable on a short screen');assert.equal(expanded.resultsHeight,before.results.height,'Opening filters retains the catalog viewport size');
      await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    }
    await browser.evaluate("document.querySelectorAll('[data-scroll-fixture]').forEach(node=>node.remove());document.querySelector('#search-form').requestSubmit()");
    await browser.waitFor("document.querySelector('.catalog-results').scrollTop===0&&document.querySelector('#catalog').getAttribute('aria-busy')==='false'");
    for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko'])for(const width of [1440,800,390]){
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:false});
      await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}');new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
      const state=await browser.evaluate(`(()=>{const bounds=node=>node.getBoundingClientRect().toJSON();return{overflow:document.documentElement.scrollWidth>innerWidth,panel:bounds(document.querySelector('.preview-panel')),stage:bounds(document.querySelector('.stage')),catalog:bounds(document.querySelector('.catalog-panel')),cards:[...document.querySelectorAll('.item-card')].map(bounds),label:document.querySelector('h1').textContent}})()`);
      assert.equal(state.overflow,false,`${locale}/${width}: page has no horizontal overflow`);assert.ok(state.stage.width>250&&state.stage.height>=300,`${locale}/${width}: model remains usable`);
      if(width>700)assert.ok(state.catalog.left>=state.panel.right+14,`${locale}/${width}: preview and catalog retain a gap`);
      else assert.ok(state.catalog.top>=state.panel.bottom,`${locale}/${width}: narrow view stacks the panels`);
      for(let i=1;i<state.cards.length;i++)if(Math.abs(state.cards[i].top-state.cards[i-1].top)<1)assert.ok(state.cards[i].left-state.cards[i-1].right>=11,`${locale}/${width}: item cards have gaps`);
      if(locale!=='en')assert.notEqual(state.label,'Avatar sandbox');
      await browser.click('#more-filters');
      const filters=await browser.evaluate(`(()=>{const panel=document.querySelector('#catalog-filters').getBoundingClientRect(),nodes=[...document.querySelectorAll('#catalog-filters input,#catalog-filters select')];return{overflow:document.documentElement.scrollWidth>innerWidth,inside:nodes.every(node=>{const r=node.getBoundingClientRect();return r.left>=panel.left&&r.right<=panel.right}),label:document.querySelector('#more-filters').textContent}})()`);
      assert.equal(filters.overflow,false,`${locale}/${width}: expanded filters have no page overflow`);assert.equal(filters.inside,true,`${locale}/${width}: filter inputs fit their columns`);if(locale!=='en')assert.notEqual(filters.label,'More filters');
      await browser.click('#more-filters');
    }
    await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
    await browser.evaluate("RobloxCustomizerI18n.setLanguage('zh-CN')");
    if(process.env.RC_SANDBOX_SCREENSHOT){const{data}=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.RC_SANDBOX_SCREENSHOT,Buffer.from(data,'base64'));}
    if(process.env.RC_SANDBOX_FILTERS_SCREENSHOT){await openFilters();const{data}=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.RC_SANDBOX_FILTERS_SCREENSHOT,Buffer.from(data,'base64'));await browser.click('#more-filters');}
    assert.ok((await browser.evaluate('fixtureRequests')).every(message=>['search','resolve','avatar','fetch','currency','details'].includes(message.action)),'Sandbox interactions do not equip, purchase or save to a Roblox account');
    if(process.env.RC_SANDBOX_LIVE_ASSETS){await browser.evaluate("localStorage.removeItem('fixture')");
    await browser.send('Page.navigate',{url:url+'?packagedRig=1'});await waitForDocument(browser,'#viewport canvas');
    try { await browser.waitFor("fixtureModel?.currentRig&&!fixtureModel.currentlyUpdating"); }
    catch(error){throw Error(error.message+' '+JSON.stringify(await browser.evaluate("({requests:fixtureRequests,errors:window.fixtureErrors,status:document.querySelector('#render-status').textContent,rig:!!fixtureModel?.currentRig,updating:fixtureModel?.currentlyUpdating})")));}
    try{await browser.waitFor("[...fixtureRenderer.RBXRenderer.firstScene.renderDescs.values()].filter(desc=>desc.results?.length).length>=6");}
    catch(error){throw Error(error.message+' '+JSON.stringify(await browser.evaluate("({requests:fixtureRequests,status:document.querySelector('#render-status').textContent,descs:[...fixtureRenderer.RBXRenderer.firstScene.renderDescs].map(([part,desc])=>({name:part.Name,results:desc.results?.length,failed:desc.failed}))})")));}
    assert.ok(await browser.evaluate("fixtureModel.currentRig.GetDescendants().filter(part=>part.IsA('BasePart')).length>=6"),'The packaged R15 rig loads with the real RBXM parser and meshes');
    await browser.click('#rig-r6');await browser.waitFor("fixtureModel.currentRigType==='R6'&&!fixtureModel.currentlyUpdating");
    const r6Ready=await browser.evaluate("new Promise(resolve=>{let tries=0;const check=()=>{const ready=[...fixtureRenderer.RBXRenderer.firstScene.renderDescs.values()].filter(desc=>desc.results?.length).length>=6;if(ready||++tries>=60)resolve(ready);else setTimeout(check,200)};check()})");
    assert.equal(r6Ready,true,'The packaged R6 rig finishes compiling its body meshes '+JSON.stringify(await browser.evaluate("({requests:fixtureRequests.filter(item=>item.action==='fetch').map(item=>item.url),status:document.querySelector('#render-status').textContent,descs:[...fixtureRenderer.RBXRenderer.firstScene.renderDescs].map(([part,desc])=>({name:part.Prop('Name'),results:desc.results?.length,failed:desc.failed}))})")));
    if(process.env.RC_SANDBOX_SCREENSHOT){const{data}=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.RC_SANDBOX_SCREENSHOT,Buffer.from(data,'base64'));}}
    assert.deepEqual(browser.errors,[]);
  });
