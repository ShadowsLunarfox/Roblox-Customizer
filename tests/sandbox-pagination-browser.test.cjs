const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {test}=require('node:test');
const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const workspace=path.resolve(__dirname,'..');

test('Automatic catalog pagination handles bottom scrolling, retries, stale searches and empty pages',
 {skip:!process.env.CHROME_BIN,timeout:30000},async t=>{
  // Exercise the real sandbox DOM, layout and search code. The GPU renderer
  // is unavailable in this fixture so unrelated model/decoder loading cannot
  // obscure pagination failures.
  const server=http.createServer((request,response)=>{
    const pathname=new URL(request.url,'http://localhost').pathname.slice(1),file=path.resolve(workspace,pathname),relative=path.relative(workspace,file);
    if(pathname==='src/assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs'){
      response.setHeader('Content-Type','text/javascript');response.end('export const FLAGS={},RBXRenderer={fullSetup:async()=>false,scenes:[]};export class Authentication{};export class OutfitModel{};export class OutfitRenderer{}');return;
    }
    if(relative.startsWith('..')||path.isAbsolute(relative)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404);response.end();return;}
    response.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':/\.m?js$/.test(file)?'text/javascript':'application/octet-stream');response.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'sandbox-pagination');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.requests=[];window.pageSize=30;window.nextCursor='page-two';window.searchDelay=0;window.failNext=false;window.reply=null;
    window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return{}},async set(){}},onChanged:{addListener(){}}},runtime:{lastError:null,sendMessage(message,callback){requests.push(message);setTimeout(()=>{
      if(message.action==='currency'){callback({ok:false});return}
      if(message.action!=='search'){callback({error:'Unexpected action'});return}
      if(reply){callback(reply(message));return}
      if(message.cursor&&failNext){failNext=false;callback({error:'Could not load sandbox items.'});return}
      const count=message.cursor?30:pageSize,base=message.cursor?1000:100;
      callback({items:Array.from({length:count},(_,i)=>({id:base+i,itemType:'Asset',name:'Item '+(base+i),creator:'Creator',price:50,priceKind:'sale'})),cursor:nextCursor});
    },message.action==='search'?searchDelay:0)}}};
  `});
  const url=`http://127.0.0.1:${server.address().port}/src/sandbox/sandbox.html`;
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#catalog .item-card',url);
  const done=()=>browser.waitFor("document.querySelector('#catalog').getAttribute('aria-busy')==='false'");await done();
  const count=()=>browser.evaluate("requests.filter(message=>message.action==='search').length");
  const cards=()=>browser.evaluate("document.querySelectorAll('#catalog .item-card').length");
  const scroll=()=>browser.evaluate("(()=>{const list=document.querySelector('.catalog-results');list.scrollTop=list.scrollHeight;for(let i=0;i<5;i++)list.dispatchEvent(new Event('scroll'))})()");
  const pause=()=>browser.evaluate('new Promise(resolve=>setTimeout(resolve,160))');
  await browser.waitFor("getComputedStyle(document.querySelector('.catalog-results')).overflowY==='auto'");
  assert.equal(await cards(),30,JSON.stringify(await browser.evaluate("(()=>{const list=document.querySelector('.catalog-results');return{height:list.clientHeight,content:list.scrollHeight,width:innerWidth,grid:getComputedStyle(document.querySelector('#catalog')).display,requests}})()")));assert.equal(await browser.evaluate("document.querySelector('#load-more')===null"),true);
  const firstCount=await count();
  await browser.evaluate("document.querySelector('#keyword').value='unsubmitted';searchDelay=80;failNext=true");await scroll();
  await browser.waitFor("!document.querySelector('#catalog-retry').hidden&&document.querySelector('#catalog').getAttribute('aria-busy')==='false'");
  assert.equal(await count(),firstCount+1,'Multiple scroll events start only one request');assert.equal(await cards(),30,'Failure preserves existing items');
  assert.equal(await browser.evaluate("requests.filter(message=>message.action==='search').at(-1).keyword"),'','Pagination uses the submitted search snapshot');
  await scroll();await pause();assert.equal(await count(),firstCount+1,'A failure does not retry automatically');
  await browser.click('#catalog-retry');await done();assert.equal(await cards(),60);
  const endCount=await count();await scroll();await pause();assert.equal(await count(),endCount,'Repeated cursors stop pagination');

  await browser.evaluate("searchDelay=0;nextCursor='old-page';document.querySelector('#search-form').requestSubmit()");await done();
  await browser.evaluate('searchDelay=120');await scroll();await browser.waitFor("requests.filter(message=>message.action==='search').at(-1).cursor==='old-page'");
  await browser.evaluate("pageSize=3;nextCursor='';searchDelay=0;document.querySelector('#keyword').value='fresh';document.querySelector('#search-form').requestSubmit()");await done();await pause();assert.equal(await cards(),3,'A stale next page cannot append to the new search');
  assert.equal(await browser.evaluate("document.querySelector('.catalog-results').scrollTop"),0,'A new search returns to the top');

  const fillCount=await count();await browser.evaluate("nextCursor='fill-page';document.querySelector('#search-form').requestSubmit()");
  await browser.waitFor("document.querySelectorAll('#catalog .item-card').length===33&&document.querySelector('#catalog').getAttribute('aria-busy')==='false'");
  assert.equal(await count(),fillCount+2,'Short results automatically fill the viewport');

  const emptyCount=await count();await browser.evaluate("window.emptyReplies=0;reply=()=>({items:[],cursor:'empty-'+(++emptyReplies)});document.querySelector('#search-form').requestSubmit()");
  await browser.waitFor("!document.querySelector('#catalog-retry').hidden&&document.querySelector('#catalog-retry').textContent==='Continue searching'");
  assert.equal(await count(),emptyCount+3,'Long empty runs are bounded');await pause();assert.equal(await count(),emptyCount+3);
  await browser.evaluate("reply=()=>({items:[],cursor:''})");await browser.click('#catalog-retry');await done();assert.equal(await browser.evaluate("document.querySelector('#catalog-retry').hidden"),true);
  await browser.evaluate("reply=message=>({items:[{id:800,itemType:'Asset',name:'Owned hat',creator:'Creator',price:50,owned:true},{id:801,itemType:'Asset',name:'New hat',creator:'Creator',price:75,owned:false}].filter(item=>message.ownership==='all'||item.owned===(message.ownership==='owned')),cursor:''});const select=document.querySelector('#ownership');select.value='owned';select.dispatchEvent(new Event('change'))");
  await done();assert.equal(await cards(),1);assert.equal(await browser.evaluate("document.querySelector('.item-ownership').textContent"),'Owned');
  await browser.evaluate("(()=>{const select=document.querySelector('#ownership');select.value='unowned';select.dispatchEvent(new Event('change'))})()");
  await done();assert.equal(await cards(),1);assert.equal(await browser.evaluate("document.querySelector('.item-ownership').textContent"),'Not owned');
  await browser.evaluate("document.querySelector('#reset-filters').click()");await done();assert.equal(await browser.evaluate("document.querySelector('#ownership').value"),'all');assert.equal(await cards(),2);
  assert.deepEqual(browser.errors,[]);
 });
