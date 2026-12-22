const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const testFont = require('./helpers/font.cjs');
const workspace = path.resolve(__dirname,'..');
const parentScripts = ['src/shared/routes.js','src/shared/startup.js','src/shared/fonts.js','src/sandbox/appearance-core.js','src/sandbox/sandbox-page.js'];
test('Embedded sandbox follows live site colors, wallpaper, effects and local font without replacing its independent scrolling layout',
  {skip:!process.env.CHROME_BIN || !testFont,timeout:40000},async t=>{
    let childOrigin;
    function asset(request,response) {
      const name = new URL(request.url,'http://localhost').pathname.slice(1), file = path.resolve(workspace,name), relative = path.relative(workspace,file);
      if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404);response.end();return;}
      response.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':/\.m?js$/.test(file)?'text/javascript':file.endsWith('.png')?'image/png':'application/octet-stream');response.end(fs.readFileSync(file));
    }
    const child=http.createServer((request,response)=>{
      if(new URL(request.url,'http://localhost').pathname==='/src/sandbox/sandbox.mjs'){
        response.setHeader('Content-Type','text/javascript');response.end(`const theme=document.querySelector('#theme');document.querySelector('.preview-actions').append(theme);theme.textContent='Customize appearance';theme.onclick=()=>RobloxCustomizerSandboxAppearance.openSettings();
        for(let i=0;i<40;i++){const card=document.createElement('article');card.className='item-card';card.innerHTML='<div class="item-art item-placeholder">◇</div><div class="item-description"><span class="item-title">Catalog item '+i+'</span><button>Try on</button></div>';document.querySelector('#catalog').append(card)}
        const dynamic=document.createElement('p');dynamic.id='dynamic-copy';dynamic.textContent='Dynamic font sample 012345';document.querySelector('.preview-controls').append(dynamic);`);return;
      }
      asset(request,response);
    });
    await new Promise(resolve=>child.listen(0,'127.0.0.1',resolve));childOrigin=`http://127.0.0.1:${child.address().port}`;
    const parent=http.createServer((request,response)=>{
      const url=new URL(request.url,'http://localhost');
      if(url.pathname==='/fixture.ttf'){response.setHeader('Content-Type','font/ttf');response.end(fs.readFileSync(testFont));return;}
      if(url.pathname.startsWith('/src/')){asset(request,response);return;}
      response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/src/shared/theme.css"><link rel="stylesheet" href="/src/shared/fonts.css"><link rel="stylesheet" href="/src/sandbox/sandbox-page.css"><style>html{color-scheme:dark}body{margin:0;background:linear-gradient(90deg,#9b6381 0 50%,#597c98 50% 100%);font:14px Arial}#header{height:48px}#content{margin:0 20px}</style>${parentScripts.map(file=>`<script defer src="/${file}"></script>`).join('')}</head><body class="dark-theme"><header id="header">Native Roblox header</header><main id="content">Native content</main></body></html>`);
    });
    await new Promise(resolve=>parent.listen(0,'127.0.0.1',resolve));
    for(const server of [parent,child])t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
    const browser=await isolatedChrome(t,'sandbox-appearance');
    const contexts=new Map();browser.socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.method==='Runtime.executionContextCreated'&&data.params.context.auxData?.isDefault)contexts.set(data.params.context.auxData.frameId,data.params.context.id);});
    await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
    await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.bridgeTrace=[];addEventListener('message',event=>bridgeTrace.push({origin:event.origin,action:event.data?.action,session:event.data?.session}));
      window.saved={customBackground:{source:'url',url:'https://example.invalid/wallpaper.png',uiLanguage:'en',glassBlur:21,glassOpacity:66,experimentalCustomColors:true,customTextColor:'#f6e6ff',customBackgroundColor:'#332e5e',customAccentColor:'#ef58d4'}};
      const changes=[];window.settingsOpens=0;window.fixtureLocale='en';
      window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return structuredClone(saved)},async set(value){Object.assign(saved,structuredClone(value));changes.forEach(fn=>fn(Object.fromEntries(Object.entries(value).map(([key,newValue])=>[key,{newValue}])),'local'))}},onChanged:{addListener:fn=>changes.push(fn)}},runtime:{getURL:file=>${JSON.stringify(childOrigin)}+'/'+file}};
      window.RobloxCustomizerI18n={t:value=>value,locale:()=>fixtureLocale,localize(){},onChange(){}};window.RobloxCustomizerSettings={open(){settingsOpens++}};
      document.addEventListener('DOMContentLoaded',()=>window.RobloxCustomizerStartup?.setPreferences(saved.customBackground));
      window.preferences=async patch=>{await chrome.storage.local.set({customBackground:{...saved.customBackground,...patch}});window.RobloxCustomizerStartup?.setPreferences(saved.customBackground);};
    `});
    await browser.send('Page.navigate',{url:`http://127.0.0.1:${parent.address().port}/avatar-sandbox`});await waitForDocument(browser,'#rc-sandbox-page iframe');
    let childContext;
    await browser.waitFor("!!document.querySelector('#rc-sandbox-page iframe').contentWindow");
    for(let i=0;i<50;i++){
      const current=await browser.send('Page.getFrameTree');const frame=current.frameTree.childFrames?.find(frame=>frame.frame.url.startsWith(childOrigin));
      if(frame&&contexts.has(frame.frame.id)){childContext=contexts.get(frame.frame.id);break;}
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    assert.ok(childContext,'The local sandbox uses its separate origin');
    const read=async expression=>{const value=await browser.send('Runtime.evaluate',{expression,contextId:childContext,returnByValue:true,awaitPromise:true});if(value.exceptionDetails)throw Error(value.exceptionDetails.text);return value.result.value;};
    const waitChild=async expression=>{for(let i=0;i<100;i++){if(await read(expression))return;await new Promise(resolve=>setTimeout(resolve,30));}assert.fail('Sandbox appearance did not settle: '+expression)};
    try{await waitChild("document.documentElement.hasAttribute('data-rc-custom-colors')&&getComputedStyle(document.body).color==='rgb(246, 230, 255)'&&getComputedStyle(document.querySelector('#search-form button')).backgroundColor==='rgb(239, 88, 212)'");}
    catch(error){throw Error(error.message+' '+JSON.stringify({parent:await browser.evaluate('({trace:bridgeTrace,snapshot:RobloxCustomizerSandboxAppearanceCore.snapshot()})'),child:await read('({trace:bridgeTrace,referrer:document.referrer,body:document.body.className,session:new URL(location.href).searchParams.get("session"),core:!!window.RobloxCustomizerSandboxAppearanceCore})')}));}
    assert.equal(await read("getComputedStyle(document.querySelector('#search-form button')).backgroundColor"),'rgb(239, 88, 212)','Search uses the plugin accent instead of a separate mint palette');
    assert.equal(await read("getComputedStyle(document.body).backgroundColor"),'rgba(0, 0, 0, 0)','The site wallpaper remains visible through the sandbox');
    assert.equal(await read("getComputedStyle(document.documentElement).backgroundColor"),'rgba(0, 0, 0, 0)');
    assert.ok((await read("getComputedStyle(document.querySelector('.preview-panel')).backgroundColor")).includes('0.33'),'Panels use the configured glass opacity');
    assert.ok((await read("getComputedStyle(document.querySelector('.preview-panel')).backdropFilter")).includes('21px'));
    // Transparent CSS alone is insufficient: Chromium paints an opaque canvas
    // when the iframe element and embedded root use different color schemes.
    // Sample the rendered pixels through empty gutters on both wallpaper colors.
    async function assertWallpaperVisible(label) {
      const sample=await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-sandbox-page iframe'),box=frame.getBoundingClientRect(),style=getComputedStyle(frame),color=style.backgroundColor.match(/[\\d.]+/g).map(Number),saturation=Number(style.backdropFilter.match(/saturate\\(([\\d.]+)\\)/)?.[1]??1);return{points:[{x:Math.floor(box.left+10),y:Math.floor(box.top+85)},{x:Math.floor(box.right-10),y:Math.floor(box.top+85)}],color,saturation}})()`);
      const {data}=await browser.send('Page.captureScreenshot',{format:'png'});
      const pixels=await browser.evaluate(`(async()=>{const image=new Image();image.src='data:image/png;base64,${data}';await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');context.drawImage(image,0,0);return ${JSON.stringify(sample.points)}.map(point=>[...context.getImageData(point.x,point.y,1,1).data].slice(0,3))})()`);
      const alpha=sample.color[3]??1;
      [[155,99,129],[89,124,152]].forEach((wallpaper,i)=>wallpaper.forEach((channel,c)=>{
        const luminance=wallpaper.reduce((sum,value,index)=>sum+value*[.213,.715,.072][index],0);
        const filtered=Math.max(0,Math.min(255,luminance+(channel-luminance)*sample.saturation));
        const expected=Math.round(sample.color[c]*alpha+filtered*(1-alpha));
        assert.ok(Math.abs(pixels[i][c]-expected)<=4,`${label}: wallpaper ${i} channel ${c} remains visible; got ${pixels[i]}, expected ${expected}`);
      }));
    }
    await assertWallpaperVisible('Native dark scheme');
    await browser.evaluate("document.documentElement.style.colorScheme='light'");
    await read("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    await assertWallpaperVisible('Native light scheme with custom dark colors');
    // Forged messages from the right parent but with the wrong session do not
    // get to change colors or open settings.
    await browser.evaluate("(()=>{const frame=document.querySelector('#rc-sandbox-page iframe'),appearance=RobloxCustomizerSandboxAppearanceCore.snapshot();appearance.variables['--rc-text']='#00ff00';frame.contentWindow.postMessage({type:'rc-sandbox-appearance',session:'wrong-session',action:'apply',appearance},new URL(frame.src).origin)})()");
    await read("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    assert.equal(await read("getComputedStyle(document.body).color"),'rgb(246, 230, 255)');
    await browser.evaluate("window.postMessage({type:'rc-sandbox-appearance',session:new URL(document.querySelector('#rc-sandbox-page iframe').src).searchParams.get('session'),action:'settings'},location.origin)");
    await read("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    assert.equal(await browser.evaluate('settingsOpens'),0,'Messages from the host page cannot impersonate the embedded extension frame');
    await browser.evaluate("preferences({disableBlur:true,disableTransparency:true})");
    await waitChild("document.documentElement.hasAttribute('data-rc-disable-blur')&&document.documentElement.hasAttribute('data-rc-disable-transparency')");
    assert.equal(await read("getComputedStyle(document.querySelector('.preview-panel')).backdropFilter"),'none');
    assert.equal(await read("getComputedStyle(document.querySelector('.preview-panel')).backgroundColor"),'rgb(51, 46, 94)');
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#rc-sandbox-page iframe')).backdropFilter"),'none');
    await browser.evaluate("preferences({disableBlur:false,disableTransparency:false,glassBlur:9,glassOpacity:40,customBackgroundColor:'#fff3e5',customTextColor:'#302238',customAccentColor:'#a82d6c'})");
    await waitChild("document.body.classList.contains('light-theme')&&getComputedStyle(document.querySelector('#search-form button')).backgroundColor==='rgb(168, 45, 108)'");
    assert.equal(await read("getComputedStyle(document.body).color"),'rgb(48, 34, 56)');
    assert.ok((await read("getComputedStyle(document.querySelector('.preview-panel')).backdropFilter")).includes('9px'));
    await assertWallpaperVisible('Custom light colors');
    // The font file lives on the Roblox origin. The bridge transfers only the
    // selected active font, then the iframe loads a real FontFace of its own.
    await browser.evaluate(`(async()=>{const data=await(await fetch('/fixture.ttf')).arrayBuffer();await new Promise((resolve,reject)=>{const request=indexedDB.open('roblox-customizer-media',1);request.onupgradeneeded=()=>request.result.createObjectStore('backgrounds');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction('backgrounds','readwrite');tx.objectStore('backgrounds').put(new File([data],'Fixture.ttf',{type:'font/ttf'}),'sandbox-font');tx.oncomplete=()=>{db.close();resolve()}}});await preferences({customFontEnabled:true,fontFileKey:'sandbox-font',fontFileName:'Fixture.ttf'});})()`);
    await browser.waitFor("document.documentElement.hasAttribute('data-rc-custom-font')&&!RobloxCustomizerFonts.state().loading");
    await waitChild("document.documentElement.hasAttribute('data-rc-custom-font')&&[...document.fonts].some(font=>font.family==='Roblox Customizer Local'&&font.status==='loaded')");
    for(const selector of ['h1','#keyword','#search-form button','.item-title','#dynamic-copy'])assert.ok((await read(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).fontFamily`)).includes('Roblox Customizer Local'),selector+' follows the custom font');
    await browser.evaluate("preferences({customFontEnabled:false,experimentalCustomColors:false});document.body.className='dark-theme'");
    await waitChild("!document.documentElement.hasAttribute('data-rc-custom-font')&&!document.documentElement.hasAttribute('data-rc-custom-colors')&&document.body.classList.contains('dark-theme')&&getComputedStyle(document.querySelector('#search-form button')).backgroundColor==='rgb(51, 95, 255)'");
    assert.equal(await read("getComputedStyle(document.querySelector('#search-form button')).backgroundColor"),'rgb(51, 95, 255)','Reset restores the same default accent as the plugin');
    assert.equal(await read("[...document.fonts].some(font=>font.family==='Roblox Customizer Local')"),false,'Turning off the custom font removes the iframe FontFace');
    await read("RobloxCustomizerSandboxAppearance.openSettings()");await browser.waitFor('settingsOpens===1');
    const before=await read("document.querySelector('.catalog-tools').getBoundingClientRect().top");
    await read("document.querySelector('.catalog-results').scrollTop=350");
    assert.equal(await read("document.querySelector('.catalog-tools').getBoundingClientRect().top"),before,'Appearance updates preserve the fixed search bar');
    if(process.env.RC_SANDBOX_APPEARANCE_SCREENSHOT){const shot=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.RC_SANDBOX_APPEARANCE_SCREENSHOT,Buffer.from(shot.data,'base64'));}
    assert.deepEqual(browser.errors,[]);
  });
