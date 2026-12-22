const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const workspace = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(workspace, 'manifest.json'), 'utf8'));
const styles = [...new Set(manifest.content_scripts.flatMap(entry => entry.css || []))];

function fixture() {
  const names = ['Jailbreak', 'Piggy [NEW CHAPTER]', 'Mega Mansion Tycoon 2 🌴', '超长的游戏名称：一起探索全新世界', 'Public Test Realm Bee Swarm'];
  const cards = names.map((name, i) => {
    const art = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="${['#5186b6','#6c478e','#365e8c','#427f79','#9c794a'][i]}"/><stop offset="1" stop-color="#172941"/></linearGradient></defs><path fill="url(#a)" d="M0 0h150v150H0z"/><circle cx="102" cy="50" r="36" fill="#fff" opacity=".14"/><path d="M0 130 70 55l80 95H0" fill="#fff" opacity=".2"/><text x="12" y="134" fill="white" font-family="Arial" font-weight="700" font-size="20">${['JAILBREAK','PIGGY','MANSION','ADVENTURE','BEE SWARM'][i]}</text></svg>`);
    return `<li class="list-item game-card game-tile"><div class="game-card-container"><a class="game-card-link" href="/games/${100 + i}/Game"><div class="game-card-thumb-container"><span class="thumbnail-2d-container game-card-thumb"><img src="${art}" alt=""></span></div><div class="game-card-name game-name-title">${name}</div><div class="game-card-info"><span class="info-label">♧</span><span class="info-label vote-percentage-label">94%</span><span class="info-label">♙</span><span class="info-label playing-counts-label">5.3K</span><span class="info-label hidden" hidden>Hidden</span></div></a></div></li>`;
  }).join('');
  const arrow = (kind = 'scroller') => {
    const icon = text => kind === 'scroller-new' ? `<span>${text}</span>` : `<div class="arrow"><span>${text}</span></div><div class="spacer"></div>`;
    return `<div class="${kind} prev disabled" role="button" aria-disabled="true" tabindex="0">${icon('‹')}</div><div class="${kind} next" role="button" aria-label="Next" aria-disabled="false" tabindex="0">${icon('›')}</div>`;
  };
  const row = (title, modern = false) => `<div class="game-sort-header-container"><div class="container-header"><h2>${title}</h2></div></div><div class="horizontal-scroller"><div class="horizontal-scroll-window"><div class="horizontally-scrollable" style="left:0px"><ul class="hlist game-cards">${cards}</ul></div>${arrow(modern ? 'scroller-new' : 'scroller')}</div></div>`;
  return `<!doctype html><html lang="en" data-rc-ui-active data-rc-frost-page="avatar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}body{margin:0;font:14px/1.4 Arial;background:linear-gradient(120deg,#596180,#ad6975);min-height:100vh;color:#f4f6fb}a{color:inherit;text-decoration:none}header{height:48px}.game-card-container{background:#fff;border-radius:8px;width:150px;height:240px;position:relative}.game-card-link{display:block}.game-card-thumb-container,.game-card-thumb{display:block;width:150px;height:150px}.game-card-thumb img{display:block;width:100%;height:100%}.game-card-name{margin:6px 0;max-height:32px;overflow:hidden}.game-card-info{position:absolute;bottom:6px;margin:0 6px;width:100%}.info-label{font-size:12px}.vote-percentage-label{padding-right:12px}.hidden{display:none!important}.container-header{background:#405482}.container-header h2{font-size:20px;margin:0}.search-landing-container{position:fixed;top:48px;left:50%;transform:translateX(-50%);min-width:800px;max-width:800px;padding:15px;overflow-x:hidden;background:#555;border-radius:3px}.horizontal-scroller{position:relative}.horizontal-scroll-window{position:relative;overflow:hidden}.horizontally-scrollable{position:relative;transition:left .2s}.game-cards{white-space:nowrap;margin:0;padding:0;list-style:none}.game-card{display:inline-block;vertical-align:top;width:164px;height:240px;padding-right:14px;margin-bottom:12px;white-space:normal}.scroller,.scroller-new{position:absolute;top:0;right:0;width:30px;height:240px;background:#fff;border-radius:0}.scroller .arrow{position:absolute;right:10px;width:27px;height:100%}.scroller .arrow span{position:absolute;top:calc(50% - 16px);left:7px;font-size:24px;line-height:20px}.scroller .spacer{position:absolute;left:30px;width:20px;height:100%;background:white}.scroller.prev,.scroller-new.prev{left:0;right:auto}.scroller-new{display:flex;align-items:center;justify-content:center;right:-12px}.scroller-new .spacer{display:none}.search-pill-carousel-container{position:relative;margin-bottom:20px}.search-pill-carousel-container [data-testid]{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}.search-pill-carousel-container [data-testid]>div{flex-shrink:0}.pill{padding:7px 12px;border-radius:999px;background:#445379;font-weight:600}.search-pill-carousel-container .scroller{height:35px}#outside{position:absolute;top:900px}
    @media(max-width:543px){.game-card{width:102px;height:160px;padding-right:12px}.game-card-container{width:90px;height:150px}.game-card-thumb-container,.game-card-thumb{width:90px;height:90px}.game-card-name{font-size:10px}.scroller{display:none}}
    </style>${styles.map(file => `<link rel="stylesheet" href="/${file}">`).join('')}</head><body class="dark-theme"><header><input id="search-input" placeholder="Search"></header><div id="outside" class="game-card-container">Unrelated page card</div><div id="search-landing-root"><section class="search-landing-container" role="presentation">${row('Recently Visited')}<div class="container-header"><h2>Try searching for</h2></div><div class="search-pill-carousel-container"><div data-testid="variable-item-width-scroll-container">${['Tycoon','Escape','Survival','Story','Sandbox','Escape Room','Tower Defense','RPG','Life','探索世界'].map(text=>`<div><a href="/discover/?Keyword=${encodeURIComponent(text)}"><div class="pill">${text}</div></a></div>`).join('')}</div>${arrow()}</div>${row('Trending Games in Malaysia', true)}</section></div><script>
    window.nativeClicks={games:0,pills:0,arrows:0};window.originalGame=document.querySelector('.game-card-link');
    function activate(event){const arrow=event.target.closest('[role="button"]');if(arrow&&arrow.getAttribute('aria-disabled')!=='true'){nativeClicks.arrows++;const row=arrow.closest('.horizontal-scroller');if(row)row.querySelector('.horizontally-scrollable').style.left='-164px';else arrow.parentElement.querySelector('[data-testid]').scrollLeft+=240}}
    document.addEventListener('click',event=>{activate(event);const link=event.target.closest('a');if(link){event.preventDefault();if(link.classList.contains('game-card-link'))nativeClicks.games++;else nativeClicks.pills++}});
    document.addEventListener('keydown',event=>{if(event.code==='Enter')activate(event)});
    </script></body></html>`;
}

test('Search landing cards, pills and carousel controls follow the theme without clipping or replacing native interactions',
  { skip: !process.env.CHROME_BIN, timeout: 30000 }, async t => {
    const server = http.createServer((request, response) => {
      const file = new URL(request.url, 'http://localhost').pathname.slice(1);
      if (styles.includes(file)) { response.setHeader('Content-Type', 'text/css'); response.end(fs.readFileSync(path.join(workspace, file))); return; }
      response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(fixture());
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const browser = await isolatedChrome(t, 'search-landing');
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/my/avatar` });
    await waitForDocument(browser, '.search-landing-container');
    for (const theme of ['dark', 'light']) for (const width of [1360, 859, 390]) {
      await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await browser.evaluate(`document.body.className='${theme}-theme';document.documentElement.lang='${width===390?'zh-CN':'en'}';new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
      const state = await browser.evaluate(`(()=>{
        const panel=document.querySelector('.search-landing-container'),card=panel.querySelector('.game-card-container'),title=card.querySelector('.game-card-name'),stats=card.querySelector('.game-card-info'),button=panel.querySelector('.scroller.next'),bounds=node=>node.getBoundingClientRect().toJSON(),style=node=>getComputedStyle(node);
        return{panel:bounds(panel),card:bounds(card),title:bounds(title),stats:bounds(stats),thumb:bounds(card.querySelector('.game-card-thumb-container')),cardBg:style(card).backgroundColor,text:style(title).color,expected:style(panel).getPropertyValue('--rc-text').trim(),statsColor:style(stats).color,statsExpected:style(panel).getPropertyValue('--rc-text-secondary').trim(),arrow:bounds(button),icon:bounds(button.querySelector('span')),spacer:style(button.querySelector('.spacer')).display,hidden:style(card.querySelector('[hidden]')).display,overflow:document.documentElement.scrollWidth>innerWidth,unrelated:style(document.querySelector('#outside')).backgroundColor,headerBg:style(panel.querySelector('.container-header')).backgroundColor,heights:[...panel.querySelectorAll('.game-card-container')].map(node=>bounds(node).height)};
      })()`);
      const label = `${theme}/${width}`;
      assert.ok(state.panel.left >= 11 && state.panel.right <= width - 11, `${label}: popup stays inside viewport ${JSON.stringify(state.panel)}`);
      assert.equal(state.overflow, false, `${label}: no page horizontal scrollbar`);
      assert.notEqual(state.cardBg, 'rgb(255, 255, 255)', `${label}: native white card backing is replaced`);
      assert.equal(state.headerBg, 'rgba(0, 0, 0, 0)', `${label}: no solid heading strips`);
      const toRgb = hex => `rgb(${hex.slice(1).match(/../g).map(part=>parseInt(part,16)).join(', ')})`;
      assert.equal(state.text, toRgb(state.expected), `${label}: title follows the portal theme`);
      assert.equal(state.statsColor, toRgb(state.statsExpected), `${label}: metadata follows the portal theme`);
      assert.ok(state.title.top >= state.thumb.bottom && state.stats.top >= state.title.bottom, `${label}: title and stats do not overlap`);
      assert.ok(state.stats.bottom <= state.card.bottom + 1, `${label}: metadata fits inside the card`);
      assert.ok(Math.max(...state.heights) - Math.min(...state.heights) < 1, `${label}: cards have equal heights with long translated titles`);
      assert.equal(state.hidden, 'none', `${label}: native hidden metadata stays hidden`);
      assert.equal(state.unrelated, 'rgb(255, 255, 255)', `${label}: styling is confined to the search portal`);
      if (width > 543) {
        assert.equal(state.arrow.width, 32); assert.equal(state.arrow.height, 32);
        assert.ok(state.icon.left >= state.arrow.left && state.icon.right <= state.arrow.right, `${label}: arrow artwork stays inside the circular button`);
        assert.equal(state.spacer, 'none', `${label}: no full-height side mask`);
      }
    }
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 859, height: 900, deviceScaleFactor: 1, mobile: false });
    await browser.evaluate("document.body.className='dark-theme';document.documentElement.lang='en'");
    await browser.click('.game-card-link');
    await browser.click('.search-pill-carousel-container a');
    await browser.click('.horizontal-scroller .scroller.next');
    assert.equal(await browser.evaluate("document.querySelector('.horizontally-scrollable').style.left"), '-164px');
    await browser.evaluate("document.querySelector('.search-pill-carousel-container .scroller.next').focus()");
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    assert.deepEqual(await browser.evaluate('nativeClicks'), { games: 1, pills: 1, arrows: 2 });
    assert.equal(await browser.evaluate("originalGame===document.querySelector('.game-card-link')&&originalGame.getAttribute('href')==='/games/100/Game'"), true, 'Native game nodes and destinations are preserved');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 859, height: 420, deviceScaleFactor: 1, mobile: false });
    assert.equal(await browser.evaluate("(()=>{const p=document.querySelector('.search-landing-container');return p.getBoundingClientRect().bottom<=innerHeight&&p.scrollHeight>p.clientHeight&&getComputedStyle(p).overflowY==='auto'})()"), true, 'Short windows can scroll the menu vertically');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 859, height: 900, deviceScaleFactor: 1, mobile: false });
    if (process.env.RC_SEARCH_MENU_SCREENSHOT) {
      const { data } = await browser.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(process.env.RC_SEARCH_MENU_SCREENSHOT, Buffer.from(data, 'base64'));
    }
    await browser.evaluate("document.querySelector('#search-landing-root').setAttribute('data-rc-features-disabled','')");
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#search-landing-root .game-card-container')).backgroundColor"), 'rgb(255, 255, 255)', 'Disabling enhancement restores native menu styling');
    assert.deepEqual(browser.errors, []);
  });
