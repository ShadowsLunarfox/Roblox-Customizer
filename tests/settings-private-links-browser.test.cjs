const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),vm=require('node:vm');
const {test}=require('node:test');
const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');
const C=require('../src/pages/games/game-collections-core.js');
const scripts=['src/shared/routes.js','src/shared/native-labels.js','src/shared/i18n.js','src/pages/games/game-collections-core.js','src/settings/private-server-links.js','src/settings/settings.js'];
const styles=['src/shared/theme.css','src/settings/settings.css'];
const entry=(id,placeId,name)=>({id,placeId,name,note:'Weekend',url:`https://www.roblox.com/games/${placeId}?privateServerLinkCode=examplecode${placeId}123456`});

test('Settings edit, search, copy, remove, undo, import and export the shared private-link collection',
 {skip:!process.env.CHROME_BIN,timeout:45000},async t=>{
  const saved={customBackground:{source:'none',uiLanguage:'en',showPrivateServerLinks:false},[C.KEY]:{version:1,links:[entry('first',123,'Friends'),entry('other',456,'Evening')]}};
  let queue=Promise.resolve();
  const worker=vm.createContext({URL,URLSearchParams,AbortSignal,Response,crypto,fetch:()=>assert.fail('The collection manager should not request Roblox data'),
    RobloxCustomizerGameNotesBackground:{withStorageLock(fn){const task=queue.then(fn);queue=task.catch(()=>{});return task;}},
    chrome:{runtime:{id:'extension',onMessage:{addListener(){}}},storage:{local:{async get(key){return {[key]:structuredClone(saved[key])};},async set(value){Object.assign(saved,structuredClone(value));}}}}});
  for(const file of ['src/shared/routes.js','src/pages/games/game-collections-core.js','src/background/game-collections-background.js'])vm.runInContext(fs.readFileSync(path.join(workspace,file),'utf8'),worker);
  const server=http.createServer(async(request,response)=>{
    const file=new URL(request.url,'http://localhost').pathname.slice(1);
    if(file==='message'){
      let body='';for await(const chunk of request)body+=chunk;
      const message=JSON.parse(body),before=JSON.stringify(saved[C.KEY]);let payload={};
      try{if(['rc-private-links-manager','rc-game-collections'].includes(message.type)){
        const source={id:'extension',frameId:0,url:message.type==='rc-game-collections'?`https://www.roblox.com/games/${message.placeId}`:'https://www.roblox.com/home'};
        const result=await worker.RobloxCustomizerGameCollectionsBackground.handle(message,source);payload=result?{ok:true,...result}:{ok:false,error:'This tool is unavailable.'};
      }}catch(error){payload={ok:false,error:error.message};}
      const changes=before!==JSON.stringify(saved[C.KEY])?{[C.KEY]:{newValue:structuredClone(saved[C.KEY])}}:{};
      response.setHeader('Content-Type','application/json');response.end(JSON.stringify({payload,changes}));return;
    }
    if([...scripts,...styles].includes(file)){response.setHeader('Content-Type',file.endsWith('.css')?'text/css':'text/javascript');response.end(fs.readFileSync(path.join(workspace,file)));return;}
    if(['icons/icon-48.png','icons/icon-128.png','src/settings/assets/qq-group-qr.jpg'].includes(file)){response.setHeader('Content-Type',file.endsWith('.png')?'image/png':'image/jpeg');response.end(fs.readFileSync(path.join(workspace,file)));return;}
    response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map(file=>`<link rel="stylesheet" href="/${file}">`).join('')}</head><body class="dark-theme"><ul id="settings-popover-menu"><li><a href="/my/account">Settings</a></li></ul><main id="content"></main><script>
      window.saved=${JSON.stringify(saved)};window.listeners=[];window.requests=[];window.copied=[];window.exported=[];
      window.applyChanges=changes=>{for(const [key,value]of Object.entries(changes))saved[key]=value.newValue;for(const fn of listeners)fn(changes,'local')};
      window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return saved},async set(patch){applyChanges(Object.fromEntries(Object.entries(patch).map(([key,newValue])=>[key,{newValue}]))) }},onChanged:{addListener:fn=>listeners.push(fn)}},runtime:{lastError:null,getURL:file=>'/'+file,sendMessage(message,callback){requests.push(message);fetch('/message',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(message)}).then(r=>r.json()).then(result=>{if(Object.keys(result.changes).length)applyChanges(result.changes);callback(result.payload)})}}};
      Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){copied.push(text)}}});
      const objectURL=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{exported.push(blob);return objectURL(blob)};
      document.addEventListener('click',event=>{if(event.target.closest('a[download]'))event.preventDefault()});
    </script>${scripts.map(file=>`<script src="/${file}"></script>`).join('')}</body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const dir=fs.mkdtempSync(path.join(workspace,'.tmp-private-links-'));t.after(()=>{assert.equal(path.dirname(dir),workspace);fs.rmSync(dir,{recursive:true,force:true});});
  const browser=await isolatedChrome(t,'settings-private-links');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1360,height:1000,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/home`});await waitForDocument(browser,'.rc-settings-menu-entry');
  await browser.click('.rc-settings-menu-entry');await browser.waitFor("document.querySelectorAll('.rc-private-settings-row').length===2");
  await browser.click('[data-rc-settings-category="private-servers"].rc-settings-nav-button');
  if(process.env.PRIVATE_LINKS_SCREENSHOT){const shot=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.PRIVATE_LINKS_SCREENSHOT,Buffer.from(shot.data,'base64'));}
  assert.equal(await browser.evaluate("document.querySelector('#rc-show-private-server-links').checked"),false,'Management stays available when the game-page feature is off');
  await browser.evaluate("document.querySelector('#rc-private-links-settings select').value='456';document.querySelector('#rc-private-links-settings select').dispatchEvent(new Event('change'))");
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-private-settings-row').length"),1);
  await browser.click('[data-edit-link]');
  await browser.evaluate("document.querySelector('.rc-private-settings-editor [name=name]').value='Edited';document.querySelector('.rc-private-settings-editor [name=note]').value='<img src=x onerror=alert(1)> private note'");
  await browser.click('.rc-settings-nav-button[data-rc-settings-category="support"]');
  await browser.click('.rc-settings-nav-button[data-rc-settings-category="private-servers"]');
  assert.equal(await browser.evaluate("document.querySelector('.rc-private-settings-editor [name=name]').value"),'Edited','Changing settings sections preserves an unfinished edit');
  await browser.click('.rc-private-settings-editor button[type=submit]');await browser.waitFor("document.querySelector('.rc-private-settings-info strong').textContent==='Edited'");
  assert.equal(saved[C.KEY].links.find(item=>item.id==='other').note,'<img src=x onerror=alert(1)> private note');
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-private-settings-info img').length"),0,'Notes are literal text');
  assert.equal(saved[C.KEY].links.find(item=>item.id==='first').name,'Friends');
  await browser.click('[data-copy-link]');assert.equal(await browser.evaluate('copied.at(-1)'),saved[C.KEY].links.find(item=>item.id==='other').url);
  await browser.click('#rc-private-links-settings > .rc-private-settings-actions button:first-child');
  const exported=await browser.evaluate('exported.at(-1).text().then(JSON.parse)');assert.equal(exported.format,C.FORMAT);assert.equal(exported.links.length,2,'Export includes all games even when the view is filtered');
  await browser.click('[data-remove-link]');await browser.waitFor("saved.rcPrivateServerLinks.links.length===1&&!document.querySelector('#rc-private-links-settings > .rc-private-settings-actions button:last-child').hidden&&!document.querySelector('#rc-private-links-settings > .rc-private-settings-actions button:last-child').disabled");
  await browser.click('#rc-private-links-settings > .rc-private-settings-actions button:last-child');await browser.waitFor("saved.rcPrivateServerLinks.links.length===2");
  const upload=async data=>{await browser.waitFor("!document.querySelector('#rc-private-links-settings input[type=file]').disabled");const file=path.join(dir,'collection.json');fs.writeFileSync(file,JSON.stringify(data));const doc=await browser.send('DOM.getDocument');const node=await browser.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#rc-private-links-settings input[type=file]'});await browser.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[file]});};
  await upload({format:C.FORMAT,version:1,links:[entry('import-1',123,'Imported update'),entry('import-2',789,'Imported new game')]});
  await browser.waitFor("saved.rcPrivateServerLinks.links.length===3");
  assert.equal(saved[C.KEY].links.find(item=>item.placeId===123).name,'Imported update');
  const before=JSON.stringify(saved[C.KEY]);await upload({format:C.FORMAT,version:1,links:[entry('good',123,'Must not replace'),{...entry('bad',555,'Invalid'),url:'https://example.test/'}]});
  await browser.waitFor("document.querySelector('#rc-private-links-settings [role=status]').textContent.includes('Roblox private server link')");assert.equal(JSON.stringify(saved[C.KEY]),before,'Invalid imports are atomic');
  await browser.evaluate("new Promise(resolve=>chrome.runtime.sendMessage({type:'rc-game-collections',placeId:999,action:'save-link',entry:{name:'Saved on game page',note:'Live update',url:'https://www.roblox.com/games/999?privateServerLinkCode=livegame123456789'}},resolve))");await browser.waitFor("document.querySelectorAll('.rc-private-settings-row').length===4");
  for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko']){
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage(${JSON.stringify(locale)})`);
    for(const width of [1360,390]){await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});await browser.click('[data-rc-settings-category="private-servers"].rc-settings-nav-button');
      const layout=await browser.evaluate("({overflow:[document.querySelector('#rc-private-links-settings'),document.querySelector('.rc-settings-content')].some(n=>n.scrollWidth>n.clientWidth+1),edit:document.querySelector('[data-edit-link]').textContent})");assert.equal(layout.overflow,false,locale+'/'+width+' fits');if(locale!=='en'&&locale!=='id')assert.notEqual(layout.edit,'Edit');}
  }
  await browser.evaluate("const input=document.querySelector('#rc-private-links-settings input[type=search]');input.value='no matching server';input.dispatchEvent(new Event('input'))");assert.equal(await browser.evaluate("document.querySelectorAll('.rc-private-settings-row').length"),0);
  await browser.click('#rc-close');await browser.waitFor("!document.querySelector('#rc-settings-overlay')");await browser.click('.rc-settings-menu-entry');await browser.waitFor("document.querySelectorAll('.rc-private-settings-row').length===4");assert.deepEqual(browser.errors,[]);
});
