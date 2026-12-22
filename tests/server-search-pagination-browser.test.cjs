const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {test}=require('node:test');
const {isolatedChrome,waitForDocument,pause}=require('./helpers/chrome.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../src/pages/games/game-page.js'),'utf8');

test('Server Search and Next serially load native pages until eight country/player matches, with Stop and exhausted lists',
 {skip:!process.env.CHROME_BIN,timeout:45000},async t=>{
  const server=http.createServer((_request,response)=>{
    response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><style>[data-rc-server-filtered],[data-rc-server-page-hidden]{display:none!important}</style><body>
      <main id="game-detail-page" data-place-id="606849621"><section id="game-instances"><section id="running-game-instances-container"><h2>Other Servers</h2><div id="grid" class="card-list"></div></section></section></main>
      <script>
        window.batchCalls=0;window.activeRequests=0;window.maxActive=0;window.joins=[];window.geoRequests=0;window.freeze=false;window.finishNative=null;
        const partial=new URL(location.href).searchParams.has('partial');
        window.makeCard=(players,country,id)=>{const node=document.createElement('div');node.className='card-item';node.dataset.playing=players;node.dataset.ping='60';if(country)node.dataset.countryCode=country;if(id)node.dataset.gameId='12345678-0000-4444-8888-'+String(id).padStart(12,'0');node.innerHTML='<div class="game-server-status">'+players+' of 30 people max</div><button>Join</button>';node.querySelector('button').onclick=()=>joins.push(id||country);return node};
        const grid=document.querySelector('#grid');grid.append(makeCard(20,'MY'),makeCard(4,'US'));
        const loader=document.createElement('button');loader.className='rbx-running-games-load-more';loader.textContent='Load More';document.querySelector('#running-game-instances-container').append(loader);
        loader.onclick=()=>{if(loader.disabled)throw Error('Duplicate native pagination request');loader.disabled=true;batchCalls++;activeRequests++;maxActive=Math.max(maxActive,activeRequests);const batch=batchCalls;
          const finish=()=>{grid.append(partial?makeCard(5,batch===1?'MY':'US'):batch<=21?makeCard(5,'US'):makeCard(5,'',batch));
            // Cards arrive before the native button becomes available again.
            setTimeout(()=>{activeRequests--;if(partial&&batch===3)loader.remove();else loader.disabled=false;},20)};
          if(freeze)finishNative=finish;else setTimeout(finish,20);
        };
        window.chrome={runtime:{lastError:null,sendMessage(message,callback){
          if(message.type==='rc-public-server-country'){geoRequests++;setTimeout(()=>callback({countryCode:'MY',placeVersion:1}),40);}
          else callback({error:'No optional fixture metadata'});
        }}};
        window.edit=(key,value)=>{const input=document.querySelector('[data-rc-server-filter="'+key+'"]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}))};
      </script></body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const browser=await isolatedChrome(t,'server-search-pagination');
  const wait=async expression=>{for(let i=0;i<400;i++){if(await browser.evaluate(expression))return;await pause(30);}assert.fail('Timed out: '+expression);};
  const url=`http://127.0.0.1:${server.address().port}/games/606849621/JAILBREAK`;
  await browser.send('Page.navigate',{url});await waitForDocument(browser,'#grid',url);await browser.evaluate(source);
  await wait("!!document.querySelector('.rc-public-server-filter-search')");
  await browser.evaluate("edit('country','MY');edit('minPlayers','3');edit('maxPlayers','6');document.querySelector('.rc-public-server-filter-search').click()");
  await wait("!document.querySelector('.rc-public-server-filter-search').disabled");
  assert.equal(await browser.evaluate('batchCalls'),29,'Search proceeds beyond the old twenty-page cutoff');
  assert.equal(await browser.evaluate('maxActive'),1,'The native loader is never invoked while its request is pending');
  assert.equal(await browser.evaluate('geoRequests'),8,'Country lookup finishes before each candidate is judged');
  assert.equal(await browser.evaluate("document.querySelector('.rc-public-server-page-message').textContent"),'Found 8 matching servers.');
  assert.equal(await browser.evaluate("[...document.querySelectorAll('.card-item')].filter(n=>!n.hasAttribute('data-rc-server-filtered')&&!n.hasAttribute('data-rc-server-page-hidden')).length"),8);
  assert.deepEqual(await browser.evaluate('joins'),[],'Searching never joins a server');
  await browser.evaluate("document.querySelector('.rc-public-server-next').click()");
  await wait("!document.querySelector('.rc-public-server-filter-search').disabled");
  assert.equal(await browser.evaluate('batchCalls'),37,'Next fills another page with eight matches');
  assert.equal(await browser.evaluate("document.querySelector('.rc-public-server-page-number').textContent"),'Page 2');
  await browser.evaluate("document.querySelector('.rc-public-server-previous').click()");
  assert.equal(await browser.evaluate('batchCalls'),37,'Previous reuses loaded servers');
  await browser.evaluate("freeze=true;edit('minPlayers','99');edit('maxPlayers','');document.querySelector('.rc-public-server-filter-search').click()");
  await wait('!!finishNative');
  await browser.evaluate("document.querySelector('.rc-public-server-filter-stop').click();finishNative();finishNative=null");
  await wait("!document.querySelector('.rc-public-server-filter-search').disabled&&activeRequests===0");
  assert.equal(await browser.evaluate('batchCalls'),38,'A late native response does not restart the stopped search');
  assert.equal(await browser.evaluate("document.querySelector('.rc-public-server-page-message').textContent"),'Search stopped.');
  await browser.send('Page.navigate',{url:url+'?partial=1'});await waitForDocument(browser,'#grid',url+'?partial=1');await browser.evaluate(source);
  await wait("!!document.querySelector('.rc-public-server-filter-search')");
  await browser.evaluate("edit('country','MY');edit('minPlayers','3');edit('maxPlayers','6');document.querySelector('.rc-public-server-filter-search').click()");
  await wait("!document.querySelector('.rc-public-server-filter-search').disabled");
  assert.equal(await browser.evaluate('batchCalls'),3,'The final native page ends an incomplete search');
  assert.equal(await browser.evaluate("document.querySelector('.rc-public-server-page-message').textContent"),'Found 1 matching server.');
  assert.equal(await browser.evaluate("document.querySelector('.rc-public-server-next').disabled"),true);
  assert.deepEqual(browser.errors,[]);
 });
