const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {test}=require('node:test');const {isolatedChrome,waitForDocument}=require('./helpers/chrome.cjs');
const site=path.resolve(__dirname,'../website/rolucustomizer-official');
const {handler}=require(path.join(site,'serve.cjs'));
test('Official website supports bilingual navigation, responsive layouts, real screenshots, installation, legal documents and local support tools',
 {skip:!process.env.CHROME_BIN,timeout:45000},async t=>{
  const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  const base='http://127.0.0.1:'+server.address().port;assert.equal((await fetch(base+'/')).status,200);
  const browser=await isolatedChrome(t,'official-website');
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:"window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{async writeText(value){copied.push(value)}}});addEventListener('DOMContentLoaded',()=>{document.documentElement.style.scrollBehavior='auto';});"});
  for(const page of ['index.html','support.html','privacy.html','terms.html','updates.html']){
    await browser.send('Page.navigate',{url:base+'/'+page});await waitForDocument(browser,'#main');
    for(const lang of ['zh-CN','en']){
      if(await browser.evaluate('document.documentElement.lang')!==lang)await browser.click('.language-toggle');
      for(const width of [1440,1024,768,390,320]){
        await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
        const layout=await browser.evaluate("({overflow:document.documentElement.scrollWidth>innerWidth+1,heading:document.querySelector('h1').textContent,missing:[...document.querySelectorAll('img:not(#media-image)')].filter(img=>img.checkVisibility()&&img.complete&&!img.naturalWidth).map(img=>img.src)})");
        assert.equal(layout.overflow,false,page+'/'+lang+'/'+width+': fits viewport');assert.ok(layout.heading);assert.deepEqual(layout.missing,[]);
      }
    }
  }
  await browser.send('Page.navigate',{url:base+'/index.html'});await waitForDocument(browser,'#gallery-image');
  if(await browser.evaluate('document.documentElement.lang')!=='zh-CN')await browser.click('.language-toggle');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  for(const [index,name]of [[0,'avatar-sandbox.png'],[1,'badge-comparison.png'],[2,'private-server-links.png']]){
    await browser.click('[data-gallery-tab="'+index+'"]');await browser.waitFor("document.querySelector('#gallery-image').complete&&document.querySelector('#gallery-image').naturalWidth>0");
    assert.equal(await browser.evaluate("document.querySelector('#gallery-image').src.endsWith('"+name+"')"),true);
    await browser.click('#gallery-enlarge');await browser.waitFor("document.querySelector('#media-dialog').open");
    await browser.click('.media-close');assert.equal(await browser.evaluate("document.querySelector('#media-dialog').open"),false);
  }
  await browser.click('[data-browser=Edge]');assert.equal(await browser.evaluate("document.querySelector('#install-steps').textContent.includes('其他应用商店')"),true);
  await browser.click('.manual-install summary');assert.equal(await browser.evaluate("document.querySelector('.manual-install').open"),true);
  assert.equal(await browser.evaluate("[...document.querySelectorAll('a')].filter(a=>a.href.includes('chromewebstore.google.com')).every(a=>a.href.endsWith('docflecekjjcekdcapolmneiomimiboi'))"),true);
  await browser.evaluate('scrollTo(0,0)');const desktop=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(site,'.sites-runtime-home-desktop.png'),Buffer.from(desktop.data,'base64'));
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await browser.evaluate('scrollTo(0,0)');const mobile=await browser.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(site,'.sites-runtime-home-mobile.png'),Buffer.from(mobile.data,'base64'));
  await browser.click('.menu-toggle');assert.equal(await browser.evaluate("document.querySelector('.menu-toggle').getAttribute('aria-expanded')"),'true');
  await browser.click('#main-nav a[href="support.html"]');await waitForDocument(browser,'#support-form');
  await browser.click('#copy-qq');assert.equal(await browser.evaluate('copied.at(-1)'),'1129354987');
  await browser.evaluate("document.querySelector('[name=browser]').value='Chrome test';document.querySelector('[name=detail]').value='The item did not load.'");await browser.click('#copy-report');
  assert.equal(await browser.evaluate("copied.at(-1).includes('The item did not load.')&&copied.at(-1).includes('Chrome test')"),true);
  await browser.click('[data-image="assets/qq-group-qr.jpg"]');await browser.waitFor("document.querySelector('#media-image').naturalWidth>0");assert.equal(await browser.evaluate("document.querySelector('#media-dialog').open"),true);await browser.click('.media-close');
  await browser.send('Page.navigate',{url:base+'/privacy.html'});await waitForDocument(browser,'.legal-content');assert.ok(await browser.evaluate("document.querySelector('.locale-panel:not([hidden]) .legal-content').textContent.includes('2026-10-22')"));
  assert.deepEqual(browser.errors,[]);
 });
