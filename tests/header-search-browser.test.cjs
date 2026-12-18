const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const workspace = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(workspace, 'manifest.json'), 'utf8'));
const styles = [...new Set(manifest.content_scripts.flatMap(entry => entry.css || []))];

function fixture(legacy) {
  const input = '<input id="navbar-search-input" class="form-control input-field" type="search" placeholder="Search"><span class="clear-search" role="button" tabindex="0" aria-label="Clear Search" onclick="document.querySelector(\'input\').value=\'\';clears++">×</span>';
  const button = '<div class="input-group-btn"><button class="input-addon-btn" type="submit" aria-label="Search" onclick="searches++"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"><circle cx="8" cy="8" r="6"/><path d="m12 12 6 6"/></svg></button></div>';
  // Current Navigation.js puts the button beside the form, outside the input's
  // .form-has-feedback parent. Older navigation puts both in one .input-group.
  const group = legacy ? `<div class="input-group">${input}${button}</div>`
    : `<div class="input-group"><form name="search-form"><div class="form-has-feedback">${input}</div></form>${button}</div>`;
  return `<!doctype html><html class="dark-theme" data-rc-frost-page="messages"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}body{margin:0;font:14px Arial;background:#706982}.rbx-header{container-type:inline-size;height:40px}.container-fluid{padding:0 12px}#right-navigation-header{display:flex;align-items:flex-start;gap:8px}.navbar-search{position:relative;margin-top:5px;width:40%}#right-navigation-header>.navbar-search{flex:0 auto;min-width:0}.navbar-right{flex:none;margin-left:auto}.input-group{display:table;position:relative;width:100%;height:28px}.form-has-feedback{position:relative}.form-control{position:relative;float:left;width:100%;height:28px;padding-left:33px}.input-group-btn{display:block;position:relative;white-space:nowrap;width:1%}.input-addon-btn{display:flex;align-items:center;height:28px;background:white;border:1px solid #aaa}.clear-search{position:absolute;top:5px;right:6px;cursor:pointer}.dropdown-menu{display:none;position:absolute;top:100%;padding:8px;list-style:none}.navbar-search-open>.dropdown-menu{display:block}.dropdown-menu button{position:static;width:auto;height:auto}
    @media(min-width:601px){.logged-in .navbar-search{width:30%}}@media(max-width:600px){.logged-in .navbar-search{width:calc(100% - 24px)}}@media(min-width:651px){.logged-in .navbar-search{width:40%}}@media(min-width:991px){.logged-in .navbar-search{width:15%}}@media(min-width:992px){.logged-in .navbar-search{width:15cqw}}@media(min-width:1521px){.logged-in .navbar-search{width:25cqw}}
    </style>${styles.map(file => `<link rel="stylesheet" href="/${file}">`).join('')}</head><body class="logged-in"><div id="header" class="rbx-header"><div class="container-fluid"><div id="right-navigation-header"><div class="navbar-search">${group}<ul class="dropdown-menu" role="menu"><li><button onclick="suggestions++">Search games</button></li></ul></div><div class="navbar-right"><button>Settings</button></div></div></div></div><main id="container-main"><h1>Messages</h1><div role="tabpanel">Inbox</div></main><script>window.searches=0;window.clears=0;window.suggestions=0;document.addEventListener('submit',e=>e.preventDefault());</script></body></html>`;
}

test('Header search keeps its native responsive width and its sibling-form search button inside the field',
  { skip: !process.env.CHROME_BIN, timeout: 30000 }, async t => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://localhost'), file = url.pathname.slice(1);
      response.setHeader('Content-Type', styles.includes(file) ? 'text/css' : 'text/html; charset=utf-8');
      response.end(styles.includes(file) ? fs.readFileSync(path.join(workspace, file)) : fixture(url.searchParams.has('legacy')));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const browser = await isolatedChrome(t, 'header-search');
    for (const legacy of [false, true]) {
      await browser.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/my/messages/${legacy ? '?legacy' : ''}#!/inbox` });
      await waitForDocument(browser, '#navbar-search-input');
      for (const theme of ['dark', 'light']) for (const width of [320, 390, 600, 768, 991, 992, 1280, 1600]) {
        await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1, mobile: false });
        await browser.evaluate(`document.documentElement.className='${theme}-theme';document.documentElement.removeAttribute('data-rc-ui-active')`);
        const nativeWidth = await browser.evaluate("document.querySelector('.navbar-search').getBoundingClientRect().width");
        await browser.evaluate("document.documentElement.setAttribute('data-rc-ui-active','')");
        const state = await browser.evaluate(`(() => {
          const input=document.querySelector('input'),button=document.querySelector('.input-addon-btn'),field=input.getBoundingClientRect(),icon=button.getBoundingClientRect(),clear=document.querySelector('.clear-search').getBoundingClientRect();
          return {width:document.querySelector('.navbar-search').getBoundingClientRect().width,aligned:icon.left>=field.left && icon.right<=field.right && icon.top>=field.top && icon.bottom<=field.bottom,clearFits:clear.right<=field.right && clear.left>icon.right,bg:getComputedStyle(button).backgroundColor,color:getComputedStyle(button).color,text:getComputedStyle(input).color,overflow:document.documentElement.scrollWidth>innerWidth,groupHeight:document.querySelector('.input-group').getBoundingClientRect().height,fieldHeight:field.height};
        })()`);
        const label = `${legacy ? 'legacy' : 'current'}/${theme}/${width}`;
        assert.equal(state.width, nativeWidth, `${label}: preserve native responsive width`);
        assert.equal(state.aligned, true, `${label}: search icon stays within input bounds`);
        assert.equal(state.clearFits, true, `${label}: clear button stays at the right`);
        assert.equal(state.bg, 'rgba(0, 0, 0, 0)', `${label}: no white button backing`);
        assert.equal(state.color, state.text, `${label}: icon follows field theme`);
        assert.equal(state.overflow, false, `${label}: no horizontal overflow`);
        assert.equal(state.groupHeight, state.fieldHeight, `${label}: dropdown anchor follows input height`);
      }
      await browser.click('.input-addon-btn');
      await browser.click('#navbar-search-input');
      await browser.send('Input.insertText', { text: 'Roblox' });
      assert.equal(await browser.evaluate("document.querySelector('input').value"), 'Roblox');
      await browser.click('.clear-search');
      assert.equal(await browser.evaluate("document.querySelector('input').value"), '');
      await browser.evaluate("document.querySelector('.navbar-search').classList.add('navbar-search-open')");
      await browser.click('.dropdown-menu button');
      assert.deepEqual(await browser.evaluate('[searches,clears,suggestions]'), [1, 1, 1]);
      assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('.dropdown-menu button')).position"), 'static', 'Suggestion controls keep their native layout');
      await browser.evaluate("document.querySelector('#header').setAttribute('data-rc-features-disabled','')");
      assert.notEqual(await browser.evaluate("getComputedStyle(document.querySelector('.input-addon-btn')).position"), 'absolute', 'Language fallback restores native controls');
    }
    assert.deepEqual(browser.errors, []);
  });
