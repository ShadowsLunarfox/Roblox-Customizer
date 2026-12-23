const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {test}=require('node:test');const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');
const scripts=['src/shared/routes.js','src/shared/i18n.js','src/shared/feature-preferences.js','src/settings/settings.js','src/pages/games/game-collections-core.js','src/shared/private-link-launch.js','src/pages/games/game-collections.js'];
const styles=['src/shared/theme.css','src/settings/settings.css','src/pages/games/game-collections.css'];
test('Private links persist, import, undo and remain game-scoped; badge pages and friend comparisons show verified completion in seven languages',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  const server=http.createServer((request,response)=>{
    const address=new URL(request.url,'http://localhost'),name=address.pathname.slice(1);
    if([...scripts,...styles].includes(name)){response.setHeader('Content-Type',name.endsWith('.css')?'text/css':'text/javascript');response.end(fs.readFileSync(path.join(workspace,name)));return;}
    const mode=address.searchParams.get('badge-layout'),more='<button id="badge-see-more" onclick="nativeMore++">See More</button>';
    const badges=mode==='list'?'<section><h2>Badge</h2><ul class="badge-container"><li class="badge-row">Native badge card</li></ul>'+more+'</section>'
      :mode==='wrapped'?'<section><h2>徽章</h2><div class="native-badges-body"><div class="native-badge-wrapper"><div class="badge-row">Native badge card</div></div></div>'+more+'</section>'
      :mode==='late'?'<section id="late-badges"><h2>バッジ</h2>'+more+'</section>'
      :'<section id="game-badges-container"><div class="badge-row">Native badge card</div></section>';
    response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<!doctype html><html lang="en"><meta charset="utf-8">${styles.map(s=>'<link rel="stylesheet" href="/'+s+'">').join('')}<style>*{box-sizing:border-box}body{margin:0}main{width:calc(100% - 24px);max-width:1050px;margin:12px auto}input,textarea{width:100%}</style><body>
      <ul id="settings-popover-menu"><li><a href="/my/account">Settings</a></li></ul>
      <main id="game-detail-page" data-place-id="123"><section id="game-instances"><button id="native-join" onclick="nativeJoins++">Native Join</button></section><div id="badge-layout-shell">${badges}</div></main>
      <script>
        window.nativeJoins=0;window.nativeMore=0;window.requests=[];window.events=[];window.pendingPage=null;window.holdPage=true;window.viewer=5;
        window.privateLaunches=[];window.Roblox={GameLauncher:{joinPrivateGame(...args){privateLaunches.push(args);return Promise.resolve()}}};
        window.holdPrepare=false;window.pendingPrepare=null;
        window.saved=JSON.parse(localStorage.getItem('collections-fixture')||'{}');
        const changes=[];window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(key){return typeof key==='string'?{[key]:saved[key]}:saved},async set(patch){Object.assign(saved,patch);localStorage.setItem('collections-fixture',JSON.stringify(saved));changes.forEach(fn=>fn(Object.fromEntries(Object.entries(patch).map(([k,newValue])=>[k,{newValue}])),'local'))}},onChanged:{addListener:fn=>changes.push(fn)}},runtime:{lastError:null,getURL:file=>'/'+file,sendMessage(message,callback){requests.push(message);queueMicrotask(async()=>{try{
          const C=RobloxCustomizerGameCollections;let links=C.normalize(saved[C.KEY]).links;
          if(message.action==='prepare-private-join'){if(holdPrepare)pendingPrepare=callback;else callback({ok:true,placeId:message.placeId,linkCode:'98765432109876543210'});}
          else if(['links','save-link','remove-link','import-links'].includes(message.action)){
            if(message.action==='save-link')links=C.merge({links},[{...message.entry,id:crypto.randomUUID(),placeId:message.placeId}]).links;
            if(message.action==='remove-link')links=links.filter(l=>l.id!==message.id);
            if(message.action==='import-links'){if(message.data.format!==C.FORMAT||message.data.links.some(l=>l.placeId!==message.placeId))throw Error('Invalid private server collection.');links=C.merge({links},message.data.links).links;}
            if(message.action!=='links')await chrome.storage.local.set({[C.KEY]:{version:1,links}});
            callback({ok:true,links:links.filter(l=>l.placeId===message.placeId)});
          }else if(message.action==='badge-page'){
            if(!message.cursor)callback({ok:true,items:[{id:1,name:'Badge one',enabled:true,icon:'https://tr.rbxcdn.com/badge-one.png'},{id:2,name:'Badge two',enabled:true,icon:'https://tr.rbxcdn.com/broken.png'}],cursor:'page2'});
            else {const finish=()=>callback({ok:true,items:[{id:3,name:'Badge three',enabled:true},{id:4,name:'Badge four',enabled:false,icon:'https://rbxcdn.com.attacker.test/icon'}],cursor:''});if(holdPage)pendingPage=finish;else finish();}
          }else if(message.action==='badge-awards'){
            if(message.accountId&&message.accountId!==viewer){callback({ok:false,error:'Your Roblox account changed. Reload the editor.'});return;}
            const owned=message.userId?[2,3]:[1,3];callback({ok:true,accountId:viewer,userId:message.userId||viewer,checked:message.ids,awards:message.ids.filter(id=>owned.includes(id)).map(id=>({id,date:'2026-01-01T00:00:00Z'}))});
          }else if(message.action==='badge-user')callback(message.reference==='Missing'?{ok:false,error:'Roblox user not found. Use their username, not their display name.'}:{ok:true,user:{id:7,name:'Friend',displayName:'A <b>friend</b>'}});
          else callback({ok:false,error:'Unexpected request'});
        }catch(error){callback({ok:false,error:error.message});}})}}};
      </script>${scripts.map(s=>'<script src="/'+s+'"></script>').join('')}</body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'game-collections');const url=`http://127.0.0.1:${server.address().port}/games/123/Test`;
  browser.socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.method==='Fetch.requestPaused')void browser.send('Fetch.fulfillRequest',{requestId:message.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'image/svg+xml'},{name:'Cache-Control',value:'public,max-age=3600'}],body:Buffer.from(message.params.request.url.endsWith('/broken.png')?'invalid image':'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="22" fill="#ffd35c"/></svg>').toString('base64')});});
  await browser.send('Fetch.enable',{patterns:[{urlPattern:'https://tr.rbxcdn.com/*'}]});
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#rc-private-link-collection',url);
  await browser.waitFor("!document.querySelector('.rc-collection-form button').disabled");
  await browser.evaluate(`(()=>{const form=document.querySelector('.rc-collection-form');form.querySelector('input[type=text]').value='Friends <img src=x>';form.querySelector('input[type=url]').value='https://www.roblox.com/games/123?privateServerLinkCode=12345678901234567890123456789012';form.querySelector('textarea').value='Weekend';form.requestSubmit()})()`);
  try{await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===1&&!document.querySelector('.rc-collection-form button').disabled");}
  catch(error){throw Error(JSON.stringify({errors:browser.errors,state:await browser.evaluate("({saved,requests,html:document.querySelector('#rc-private-link-collection').innerHTML})")}),{cause:error});}
  assert.equal(await browser.evaluate("document.querySelector('.rc-collection-link > div > span').textContent"),'Friends <img src=x>');
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-collection-link img').length"),0);
  assert.equal(await browser.evaluate("document.querySelector('.rc-collection-link a')"),null,'Saved names do not navigate to another page');
  const tabsBefore=(await browser.send('Target.getTargets')).targetInfos.filter(target=>target.type==='page').length;
  await browser.click('.rc-private-link-join');
  assert.deepEqual(await browser.evaluate('privateLaunches'),[[123,null,'12345678901234567890123456789012']]);
  assert.equal((await browser.send('Target.getTargets')).targetInfos.filter(target=>target.type==='page').length,tabsBefore,'Joining does not create a browser tab');
  assert.equal(await browser.evaluate('location.href'),url,'The native launcher retains the current page');
  await browser.evaluate("document.querySelector('.rc-collection-link [data-remove-link]').click()");
  await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===0&&!document.querySelector('[data-undo-link]').hidden");
  await browser.evaluate("document.querySelector('[data-undo-link]').click()");await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===1");
  await browser.send('Page.reload');await waitForDocument(browser,'#rc-private-link-collection',url);await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===1");
  await browser.evaluate(`(()=>{holdPrepare=true;const data={format:'rolu-private-server-links',version:1,links:[{id:'imported',placeId:123,name:'Imported',note:'',url:'https://www.roblox.com/share?code=abcdef1234567890&type=Server'}]};const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(data)],'links.json',{type:'application/json'}));const input=document.querySelector('#rc-private-link-collection input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change'))})()`);
  await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===2");
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-private-link-join').length"),2,'Imported private links also receive Join buttons');
  const shareJoin='.rc-private-link-join[data-rc-private-link*="/share?"]';await browser.waitFor('!!pendingPrepare');
  assert.equal(await browser.evaluate(`document.querySelector('${shareJoin}').disabled`),true,'Share links wait for preparation before they can launch');
  await browser.evaluate("pendingPrepare({ok:false,error:'Could not prepare this private server. Try again.'});pendingPrepare=null");
  await browser.waitFor(`!document.querySelector('${shareJoin}').disabled&&document.querySelector('${shareJoin}').textContent==='Retry'`);
  await browser.click(shareJoin);await browser.waitFor('!!pendingPrepare');
  await browser.evaluate("pendingPrepare({ok:true,placeId:123,linkCode:'98765432109876543210'});pendingPrepare=null;holdPrepare=false");
  await browser.waitFor(`!document.querySelector('${shareJoin}').disabled&&document.querySelector('${shareJoin}').dataset.rcPrivateLinkCode==='98765432109876543210'`);
  await browser.click(shareJoin);
  assert.deepEqual(await browser.evaluate('privateLaunches'),[[123,null,'98765432109876543210']]);
  assert.equal(await browser.evaluate('location.href'),url,'Prepared share links launch without leaving the current game page');
  assert.equal((await browser.send('Target.getTargets')).targetInfos.filter(target=>target.type==='page').length,tabsBefore);
  assert.equal(await browser.evaluate("document.querySelector('#rc-badge-comparison-body').hidden&&document.querySelector('[data-badge-toggle]').getAttribute('aria-expanded')==='false'"),true,'The badge panel starts as a compact collapsed button');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-compare-form').checkVisibility()"),false,'Hidden controls do not take up space');
  await browser.click('[data-badge-toggle]');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-compare-form').checkVisibility()&&document.querySelector('[data-badge-toggle]').getAttribute('aria-expanded')==='true'"),true);
  assert.equal(await browser.evaluate("requests.some(r=>r.action==='badge-page')"),false,'Expanding alone does not start loading');
  await browser.evaluate("document.querySelector('[data-load-badges]').click()");await browser.waitFor('!!pendingPage');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-mine').textContent.includes('1 / 2')"),true);
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-scope').textContent"),'Loaded badges only. Load all pages for the full completion rate.');
  await browser.evaluate('holdPage=false;pendingPage();pendingPage=null');await browser.waitFor("!document.querySelector('[data-load-badges]').disabled");
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-mine').textContent"),'You: 2 / 4 badges (50%)');
  await browser.evaluate("document.querySelector('.rc-badge-comparison-row').scrollIntoView({block:'center'})");
  await browser.waitFor("!!document.querySelector('.rc-badge-icon-ready img')?.naturalWidth");
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-identity img').getBoundingClientRect().width"),48);
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-identity').textContent"),'Badge one','Decorative images do not replace badge names');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-identity img').loading"),'lazy');
  await browser.waitFor("document.querySelectorAll('.rc-badge-identity')[1].querySelector('img')===null");
  assert.equal(await browser.evaluate("document.querySelectorAll('.rc-badge-icon').length"),4,'Missing and failed icons retain their reserved space');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('.rc-badge-comparison-row img')].every(img=>img.src.startsWith('https://tr.rbxcdn.com/'))"),true,'Untrusted image URLs are ignored');
  await browser.evaluate("document.querySelector('.rc-badge-compare-form input').value='https://www.roblox.com/users/7/profile';document.querySelector('.rc-badge-compare-form').requestSubmit()");
  await browser.waitFor("!document.querySelector('.rc-badge-theirs').hidden&&!document.querySelector('[data-clear-comparison]').disabled");
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-theirs').textContent"),'A <b>friend</b> (@Friend): 2 / 4 badges (50%)');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-theirs b')"),null);
  await browser.evaluate("const filter=document.querySelector('[data-badge-filter]');filter.value='only-theirs';filter.dispatchEvent(new Event('change'))");
  assert.equal(await browser.evaluate("[...document.querySelectorAll('.rc-badge-comparison-row a')].map(a=>a.textContent).join(',')"),'Badge two');
  const beforeCollapse=await browser.evaluate('requests.length');
  await browser.evaluate("window.originalCompareInput=document.querySelector('.rc-badge-compare-form input')");
  await browser.click('[data-badge-toggle]');
  assert.equal(await browser.evaluate("document.querySelector('#rc-badge-comparison-body').hidden"),true);
  await browser.click('[data-badge-toggle]');
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-compare-form input')===originalCompareInput&&originalCompareInput.value==='https://www.roblox.com/users/7/profile'&&document.querySelector('[data-badge-filter]').value==='only-theirs'&&document.querySelector('.rc-badge-mine').textContent.includes('2 / 4')"),true,'Collapsing and reopening preserves the input, filter and loaded progress');
  assert.equal(await browser.evaluate('requests.length'),beforeCollapse,'Reopening reuses loaded badge data');
  for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko'])for(const width of [1280,390]){
    await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}')`);
    assert.equal(await browser.evaluate("document.documentElement.scrollWidth<=innerWidth"),true,`${locale}/${width}: no horizontal overflow`);
    assert.equal(await browser.evaluate("document.querySelector('#rc-badge-comparison h2').textContent===RobloxCustomizerI18n.t('Badge completion & comparison')"),true);
  }
  await browser.evaluate("document.querySelector('#native-join').click()");assert.equal(await browser.evaluate('nativeJoins'),1);
  assert.equal(await browser.evaluate("document.querySelector('.badge-row').textContent"),'Native badge card');
  await browser.evaluate("holdPage=true;document.querySelector('[data-load-badges]').click()");await browser.waitFor('!!pendingPage');
  await browser.evaluate("document.querySelector('[data-stop-badges]').click();pendingPage();pendingPage=null");
  await browser.waitFor("!document.querySelector('[data-load-badges]').disabled");
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-mine').textContent.includes('1 / 2')"),true,'Stopped late pages cannot replace the partial view');
  // Use the actual settings controls while a second badge page is pending.
  await browser.evaluate("document.querySelector('[data-load-badges]').click()");await browser.waitFor('!!pendingPage');
  await browser.evaluate('RobloxCustomizerSettings.open()');await browser.waitFor("!!document.querySelector('#rc-show-badge-comparison')");
  await browser.evaluate("document.querySelector('[data-rc-settings-category=features]').click();document.querySelector('#rc-show-badge-comparison').click()");
  await browser.waitFor("!document.querySelector('#rc-badge-comparison')&&saved.customBackground.showBadgeComparison===false");
  assert.equal(await browser.evaluate("!!document.querySelector('#rc-private-link-collection')"),true,'Badge switch leaves private links enabled');
  await browser.evaluate('pendingPage();pendingPage=null');
  assert.equal(await browser.evaluate("!!document.querySelector('#rc-badge-comparison')"),false,'A late badge response cannot remount the disabled panel');
  await browser.evaluate("document.querySelector('#rc-show-private-server-links').click();document.querySelector('#rc-show-avatar-sandbox').click()");
  await browser.waitFor("!document.querySelector('#rc-private-link-collection')&&saved.customBackground.showPrivateServerLinks===false&&saved.customBackground.showAvatarSandbox===false");
  assert.equal(await browser.evaluate("document.querySelector('.rc-settings-sandbox').hidden"),true,'Sandbox launcher is hidden when disabled');
  assert.equal(await browser.evaluate('saved.rcPrivateServerLinks.links.length'),2,'Disabling does not delete saved private links');
  await browser.send('Page.reload');await waitForDocument(browser,'#game-detail-page',url);
  await browser.waitFor("RobloxCustomizerFeaturePreferences.enabled('showBadgeComparison')===false");
  assert.equal(await browser.evaluate("!!document.querySelector('#rc-private-link-collection,#rc-badge-comparison')"),false,'Disabled features remain off on refresh');
  assert.equal(await browser.evaluate('requests.length'),0,'Disabled collections make no initial data requests');
  await browser.evaluate('RobloxCustomizerSettings.open()');await browser.waitFor("!!document.querySelector('#rc-show-badge-comparison')");
  assert.equal(await browser.evaluate("['rc-show-badge-comparison','rc-show-private-server-links','rc-show-avatar-sandbox'].every(id=>!document.getElementById(id).checked)"),true);
  await browser.evaluate("document.querySelector('#rc-show-private-server-links').click();document.querySelector('#rc-show-badge-comparison').click();document.querySelector('#rc-show-avatar-sandbox').click()");
  await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===2&&!!document.querySelector('#rc-badge-comparison')");
  for(const locale of ['en','zh-CN','zh-TW','id','ja','th','ko']){
    await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${locale}');document.querySelector('[data-rc-settings-category=features]').click()`);
    assert.equal(await browser.evaluate("document.querySelector('label[for=rc-show-badge-comparison]').textContent.trim()===RobloxCustomizerI18n.t('Enable badge completion & comparison')"),true,locale+': feature switches are translated');
  }
  await browser.evaluate("document.querySelector('#rc-done').click()");await browser.waitFor("!document.querySelector('#rc-settings-overlay')");
  await browser.evaluate("history.pushState({},'','/games/456/Test');document.querySelector('#game-detail-page').dataset.placeId='456';dispatchEvent(new PopStateEvent('popstate'))");
  await browser.waitFor("document.querySelectorAll('.rc-collection-link').length===0");
  await browser.click('[data-badge-toggle]');
  assert.equal(await browser.evaluate('saved.rcPrivateServerLinks.links.length'),2,'Navigating to another game keeps its saved links separate');
  await browser.evaluate("holdPage=false;document.querySelector('.rc-badge-compare-form input').value='Friend';document.querySelector('.rc-badge-compare-form').requestSubmit()");
  await browser.waitFor("!document.querySelector('[data-load-badges]').disabled&&document.querySelector('.rc-badge-mine').textContent.includes('2 / 4')");
  assert.equal(await browser.evaluate("document.querySelector('.rc-badge-theirs').textContent.includes('2 / 4')"),true,'Comparing first automatically loads the badge list');
  await browser.evaluate("viewer=6;document.querySelector('.rc-badge-compare-form').requestSubmit()");
  await browser.waitFor("document.querySelector('.rc-badge-comparison-status').textContent===RobloxCustomizerI18n.t('Your Roblox account changed. Reload the editor.')");
  assert.equal(await browser.evaluate("document.querySelector('#rc-badge-comparison progress').value"),0,'Account changes clear the old ownership results');
  for(const layout of ['list','wrapped','late']){
    const target=url+'?badge-layout='+layout;
    await browser.send('Page.navigate',{url:target});await waitForDocument(browser,'#badge-layout-shell',target);
    if(layout==='late')await browser.evaluate("const card=document.createElement('div');card.className='badge-row';card.textContent='Native badge card';document.querySelector('#late-badges').append(card)");
    await browser.waitFor("!!document.querySelector('#rc-badge-comparison')");
    await browser.click('[data-badge-toggle]');
    assert.equal(await browser.evaluate("(()=>{const panel=document.querySelector('#rc-badge-comparison'),row=document.querySelector('.badge-row');return !panel.closest('ul,ol,.badge-row')&&!!(panel.compareDocumentPosition(row)&Node.DOCUMENT_POSITION_FOLLOWING)})()"),true,`${layout}: the panel sits above native cards without needing a legacy container ID`);
    await browser.evaluate("document.querySelector('#badge-see-more').click()");assert.equal(await browser.evaluate('nativeMore'),1,'Native See More keeps its handler');
    await browser.evaluate("window.originalBadgePanel=document.querySelector('#rc-badge-comparison');originalBadgePanel.querySelector('.rc-badge-compare-form input').value='Preserved friend';document.querySelector('#badge-layout-shell').innerHTML='<section><h2>Badge</h2><ul class=\"badge-container\"><li class=\"badge-row\">Replacement badge</li></ul></section>'");
    await browser.waitFor("!!document.querySelector('#rc-badge-comparison')");
    assert.equal(await browser.evaluate("document.querySelector('#rc-badge-comparison')===originalBadgePanel&&originalBadgePanel.querySelector('.rc-badge-compare-form input').value==='Preserved friend'&&!originalBadgePanel.querySelector('#rc-badge-comparison-body').hidden"),true,'Native rerender remounts the same panel and retains entered values and expanded state');
    assert.equal(await browser.evaluate("document.querySelectorAll('#rc-badge-comparison').length"),1);
  }
  for(const failure of ['missing','throws','rejects']){
    await browser.send('Page.navigate',{url});await waitForDocument(browser,'#rc-private-link-collection',url);
    await browser.waitFor("document.querySelectorAll('.rc-private-link-join').length===2&&[...document.querySelectorAll('.rc-private-link-join')].every(button=>!button.disabled)");
    if(failure==='missing')await browser.evaluate('Roblox.GameLauncher.joinPrivateGame=undefined');
    if(failure==='throws')await browser.evaluate("Roblox.GameLauncher.joinPrivateGame=()=>{throw Error('Unavailable')}");
    if(failure==='rejects')await browser.evaluate("Roblox.GameLauncher.joinPrivateGame=()=>Promise.reject(Error('Unavailable'))");
    const before=(await browser.send('Target.getTargets')).targetInfos.filter(target=>target.type==='page').length;
    for(const selector of ['.rc-private-link-join[data-rc-private-link*="/share?"]','.rc-private-link-join[data-rc-private-link*="/games/123?"]']){
      await browser.click(selector);await browser.waitFor("document.querySelector('.rc-collection-link-status').textContent===RobloxCustomizerI18n.t('Could not launch Roblox. Refresh this page and try again.')");
      assert.equal(await browser.evaluate('location.href'),url,failure+': startup errors keep the original page');
      assert.equal((await browser.send('Target.getTargets')).targetInfos.filter(target=>target.type==='page').length,before,failure+': no new tabs');
    }
  }
  assert.deepEqual(browser.errors,[]);
 });
