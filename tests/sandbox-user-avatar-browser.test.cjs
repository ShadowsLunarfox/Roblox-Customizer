const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {test}=require('node:test');
const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');

test('User outfits load by username or profile, update prices, undo safely and ignore obsolete requests',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  const server=http.createServer((request,response)=>{
    const url=new URL(request.url,'http://localhost'),pathname=url.pathname.slice(1),file=path.resolve(workspace,pathname),relative=path.relative(workspace,file);
    if(pathname==='src/assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs'&&!url.searchParams.has('actual')){
      // Keep the real outfit conversion; disable only WebGL setup.
      response.setHeader('Content-Type','text/javascript');response.end("import {RBXRenderer} from './roavatar-renderer-1.9.12.mjs?actual=1';RBXRenderer.fullSetup=async()=>false;export * from './roavatar-renderer-1.9.12.mjs?actual=1';");return;
    }
    if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404);response.end();return;}
    response.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream');response.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'sandbox-user-avatar');
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.requests=[];window.stored={};window.delayed=[];
    window.fixture={avatarModel:{playerAvatarType:'R15',scales:{height:1.05,width:.9,head:1,depth:1,proportion:.2,bodyType:.3},bodyColors:{headColor:'ABCDEF',torsoColor:'123456',leftArmColor:'ABCDEF',rightArmColor:'ABCDEF',leftLegColor:'123456',rightLegColor:'123456'},assets:[{id:101,name:'Friend hat',assetType:{id:8,name:'Hat'},meta:{position:{X:.1,Y:.2,Z:.3}}},{id:102,name:'Friend shirt',assetType:{id:11,name:'Shirt'}}]}};
    window.userResult={avatar:fixture,user:{id:123,name:'Friend_123',displayName:'A <b>friend</b>'}};
    window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return{}},async set(values){Object.assign(stored,values)}},onChanged:{addListener(){}}},runtime:{lastError:null,sendMessage(message,callback){requests.push(message);queueMicrotask(()=>{
      if(message.action==='search')callback({items:[],cursor:''});
      else if(message.action==='currency')callback({ok:false});
      else if(message.action==='details')callback({items:message.ids.map(id=>({id,name:id===101?'Friend hat':'Friend shirt',price:id===101?50:100,priceKind:'sale',purchase:{id,itemType:'Asset'}}))});
      else if(message.action==='avatar')callback({avatar:{avatarModel:{...fixture.avatarModel,assets:[fixture.avatarModel.assets[1]]}}});
      else if(message.action==='user-avatar'){
        if(message.reference==='Missing')callback({error:'Roblox user not found. Use their username, not their display name.'});
        else if(message.reference==='Slow')delayed.push(()=>callback(userResult));
        else callback(userResult);
      }else callback({error:'Unexpected request'});
    })}}};
  `});
  const url=`http://127.0.0.1:${server.address().port}/src/sandbox/sandbox.html?embedded=1`;
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#equipped .empty',url);
  const submit=reference=>browser.evaluate(`document.querySelector('#user-avatar-reference').value=${JSON.stringify(reference)};document.querySelector('#user-avatar-form').requestSubmit()`);
  await submit('@Friend_123');
  await browser.waitFor("document.querySelector('#equipped-total-value').textContent==='R$ 150'");
  assert.equal(await browser.evaluate("document.querySelector('#equipped-count').textContent"),'2');
  assert.equal(await browser.evaluate("document.querySelector('#user-avatar-profile').textContent"),'A <b>friend</b> (@Friend_123)');
  assert.equal(await browser.evaluate("document.querySelector('#user-avatar-profile').href"),'https://www.roblox.com/users/123/profile');
  assert.equal(await browser.evaluate("document.querySelector('#user-avatar-profile b')"),null,'User-supplied names are rendered as text');
  assert.equal(await browser.evaluate("document.querySelector('[data-color=headColor3]').value"),'#abcdef');
  assert.equal(await browser.evaluate("document.querySelector('[data-scale=height]').value"),'1.05');
  assert.equal(await browser.evaluate("document.querySelector('[data-equipped-id=\"101\"] .item-buy').href"),'https://www.roblox.com/catalog/101');
  await browser.waitFor('stored.rcAvatarSandboxDraft?.avatar.assets.length===2');
  assert.equal(await browser.evaluate('stored.rcAvatarSandboxDraft.avatar.assets[0].meta.position.Y'),.2,'Accessory positions survive import');
  await browser.evaluate("document.querySelector('#undo').click()");
  assert.equal(await browser.evaluate("document.querySelector('#equipped-count').textContent"),'0');
  assert.equal(await browser.evaluate("document.querySelector('#user-avatar-profile').hidden"),true);
  await submit('https://www.roblox.com/users/123/profile');
  await browser.waitFor("document.querySelector('#equipped-count').textContent==='2'&&!document.querySelector('#load-user-avatar').disabled");
  await submit('Missing');
  await browser.waitFor("document.querySelector('#user-avatar-status').hasAttribute('data-error')");
  assert.equal(await browser.evaluate("document.querySelector('#equipped-count').textContent"),'2','Failed lookup preserves the current outfit');
  const before=await browser.evaluate('requests.length');
  await submit('https://evil.test/users/123/profile');
  assert.equal(await browser.evaluate('requests.length'),before,'Invalid inputs do not reach the network bridge');
  await browser.evaluate("RobloxCustomizerI18n.setLanguage('zh-CN')");
  assert.equal(await browser.evaluate("document.querySelector('#load-user-avatar').textContent"),'载入穿搭');
  await submit('Slow');await browser.waitFor('delayed.length===1');
  await browser.evaluate("document.querySelector('#reset').click();delayed.shift()()");
  await browser.waitFor("!document.querySelector('#load-user-avatar').disabled");
  assert.equal(await browser.evaluate("document.querySelector('#equipped-count').textContent"),'0','An old response cannot overwrite a reset');
  await submit('Slow');await browser.waitFor('delayed.length===1');
  await browser.evaluate("document.querySelector('#import-avatar').click()");
  await browser.waitFor("document.querySelector('#equipped-count').textContent==='1'");
  await browser.evaluate('delayed.shift()()');await browser.waitFor("!document.querySelector('#load-user-avatar').disabled");
  assert.equal(await browser.evaluate("document.querySelector('#equipped-count').textContent"),'1','The latest avatar import wins');
  assert.equal(await browser.evaluate("document.querySelector('#user-avatar-form').hasAttribute('aria-busy')"),false);
  assert.deepEqual(browser.errors,[]);
 });
