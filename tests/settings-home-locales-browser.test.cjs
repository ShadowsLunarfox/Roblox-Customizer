const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const workspace = path.resolve(__dirname, '..');
const scripts = ['src/shared/runtime.js', 'src/shared/native-labels.js', 'src/shared/startup.js', 'src/settings/settings.js'];
const styles = ['src/shared/theme.css', 'src/settings/settings.css'];

function fixture() {
  const card = id => `<li class="game-card-container"><a href="https://www.roblox.com/games/${id}/Game"><h3 class="game-card-name">推薦給您</h3></a></li>`;
  return `<!doctype html><html lang="zh-tw"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>*{box-sizing:border-box}body{margin:16px;font:16px Arial;background:#24252c;color:white}a{color:inherit}section{margin:12px 0;padding:12px}ul{list-style:none;padding:0}h2,h3{margin:8px 0}#settings-popover-menu{position:fixed;top:0;right:0;z-index:1000}</style>
    ${styles.map(file => `<link rel="stylesheet" href="/${file}">`).join('')}</head><body class="dark-theme">
    <ul id="settings-popover-menu" role="menu"><li><a href="/my/account">設定</a></li></ul>
    <main id="HomeContainer"><div id="shared-sorts">
      <section id="favorites"><h2><span data-title="favorites">最愛（１２）</span><a href="#all">查看全部 →</a></h2><ul>${card(100)}</ul></section>
      <section id="standout"><h2 data-title="standout">精選遊戲</h2><ul>${card(101)}</ul></section>
      <section id="upper"><h2><span data-title="recommended">推薦給您</span><a href="#all">查看全部 →</a></h2><ul>${card(102)}</ul></section>
      <section id="lower" class="game-grid-container"><h2><span data-title="recommended">推薦給您</span><button aria-label="展開清單">⋯</button></h2><ul>${card(103)}</ul></section>
      <section id="continue"><h2>Continue</h2><ul>${card(104)}</ul></section>
    </div><section class="friend-carousel-container" id="friends"><h2>推薦給您</h2>${card(105)}</section>
    <section id="rc-pinned-games"><h2>推薦給您</h2>${card(106)}</section></main>
    <script>
      const listeners=[];
      const read=()=>JSON.parse(localStorage.getItem('customBackground')||'null')||{source:'none',glassBlur:22,glassOpacity:62,hideFavorites:true,hideStandoutGames:true,hideRecommendedUpper:true,hideRecommendedLower:false};
      window.chrome={storage:{local:{async get(){return {customBackground:read()}},async set(value){localStorage.setItem('customBackground',JSON.stringify(value.customBackground));listeners.forEach(fn=>fn({customBackground:{newValue:value.customBackground}},'local'))}},onChanged:{addListener:fn=>listeners.push(fn)}},runtime:{lastError:null,getURL:file=>'/'+file,sendMessage(message,callback){callback({id:1,name:'Player',displayName:'Player'})}}};
      window.setLocale=locale=>{
        const labels=locale==='zh-tw'?{favorites:'最愛（１２）',standout:'精選遊戲',recommended:'推薦給您'}:locale==='zh-cn'?{favorites:'收藏夹（１２）',standout:'精选游戏',recommended:'推荐给您'}:{favorites:'Favorites (12)',standout:'Standout Games',recommended:'Recommended For You'};
        document.querySelectorAll('[data-title]').forEach(node=>node.textContent=labels[node.dataset.title]);
        document.querySelectorAll('h2>a').forEach(node=>node.textContent=locale==='en'?'See All →':'查看全部 →');
        document.documentElement.lang=locale;
      };
    </script>${scripts.map(file => `<script src="/${file}"></script>`).join('')}</body></html>`;
}

test('Settings sliders align with their labels and Chinese Home switches persist independently',
  { skip: !process.env.CHROME_BIN, timeout: 45000 }, async t => {
    const files = new Set([...scripts, ...styles, 'icons/icon-48.png', 'icons/icon-128.png']);
    const server = http.createServer((request, response) => {
      const file = new URL(request.url, 'http://localhost').pathname.slice(1);
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8');
      response.end(files.has(file) ? fs.readFileSync(path.join(workspace, file)) : fixture());
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const browser = await isolatedChrome(t, 'settings-home-locales');
    await browser.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const url = `http://127.0.0.1:${server.address().port}/home`;
    await browser.send('Page.navigate', { url });
    await waitForDocument(browser, '#HomeContainer', url);
    const ready = "document.querySelector('#upper').dataset.rcRecommendedSection==='upper' && document.querySelector('#lower').dataset.rcRecommendedSection==='lower' && !!document.querySelector('.rc-settings-menu-entry')";
    await browser.waitFor(ready);
    const visibility = async (upper, lower) => {
      assert.deepEqual(await browser.evaluate("['favorites','standout','upper','lower','continue','friends','rc-pinned-games','shared-sorts'].map(id=>document.getElementById(id).checkVisibility())"), [false, false, upper, lower, true, true, true, true]);
      assert.equal(await browser.evaluate("!!document.querySelector('#continue .rc-hide-recommended-game')"), false, 'A translated game title cannot classify Continue as recommendations');
    };
    await visibility(false, true);
    await browser.click('.rc-settings-menu-entry');
    await browser.waitFor("!!document.querySelector('#rc-settings-overlay .rc-settings-glass')");
    assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('input[name=rc-source]')].map(n=>n.value)"), ['none', 'file']);
    assert.equal(await browser.evaluate("!!document.querySelector('#rc-url,#rc-url-type')"), false);
    assert.equal(await browser.evaluate("document.documentElement.hasAttribute('data-rc-background-active')"), false, 'No wallpaper is needed');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('.rc-settings-nav-button')].map(n=>n.dataset.rcSettingsCategory)"),
      ['appearance', 'theme', 'fonts', 'home', 'features', 'social', 'games', 'pinned-games', 'private-servers', 'currency', 'data', 'support']);
    assert.equal(await browser.evaluate("document.querySelectorAll('.rc-settings-nav-group').length"),4,'Settings categories have four named groups');
    assert.equal(await browser.evaluate("(()=>{const dialog=document.querySelector('.rc-settings-dialog').getBoundingClientRect(),nav=document.querySelector('.rc-settings-nav').getBoundingClientRect(),content=document.querySelector('.rc-settings-content').getBoundingClientRect();return dialog.width>=850&&nav.right<content.left})()"),
      true, 'Desktop settings use a wider panel with a category rail');
    for (const category of ['features', 'home', 'pinned-games', 'private-servers', 'social', 'games', 'currency', 'data', 'fonts', 'appearance', 'theme']) {
      await browser.click(`.rc-settings-nav-button[data-rc-settings-category="${category}"]`);
      assert.equal(await browser.evaluate(`(()=>{const content=document.querySelector('.rc-settings-content').getBoundingClientRect(),section=document.querySelector('#rc-settings-category-${category}').getBoundingClientRect(),button=document.querySelector('.rc-settings-nav-button[data-rc-settings-category="${category}"]');return button.getAttribute('aria-current')==='true'&&section.top>=content.top-2&&section.top<content.bottom})()`),
        true, `${category} navigation opens its panel`);
      assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('.rc-settings-category')].filter(n=>n.checkVisibility()).map(n=>n.dataset.rcSettingsCategory)"),[category],'Only the selected settings panel is visible');
      assert.equal(await browser.evaluate("document.querySelector('#rc-reset-all').checkVisibility()"),category==='data','Reset is contained in data management');
    }
    assert.equal(await browser.evaluate("[...document.querySelectorAll('#rc-settings-overlay input,#rc-settings-overlay select,#rc-settings-overlay textarea')].every(n=>n.closest('.rc-settings-category'))"),true,'Every setting belongs to a section');
    await browser.evaluate("document.querySelector('#rc-settings-tab-appearance').focus()");
    for(const [key,category]of [['ArrowDown','theme'],['ArrowDown','fonts'],['End','support'],['Home','appearance']]){
      await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key});
      assert.equal(await browser.evaluate("document.activeElement.dataset.rcSettingsCategory"),category,'Keyboard moves between settings tabs');
      assert.equal(await browser.evaluate("document.querySelector('.rc-settings-nav-button[aria-selected=true]').dataset.rcSettingsCategory"),category);
    }
    await browser.click('.rc-settings-nav-button[data-rc-settings-category="theme"]');
    for (const theme of ['light', 'dark']) for (const width of [1280, 390, 320]) {
      await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await browser.evaluate(`document.body.className='${theme}-theme'`);
      const layout = await browser.evaluate(`(()=>{
        const glass=document.querySelector('.rc-settings-glass'),dialog=document.querySelector('.rc-settings-dialog');
        const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,center:r.top+r.height/2}};
        return {glass:rect(glass),innerWidth:glass.clientWidth-parseFloat(getComputedStyle(glass).paddingLeft)-parseFloat(getComputedStyle(glass).paddingRight),hint:rect(glass.querySelector('.rc-settings-hint')),rows:['rc-glass-blur','rc-glass-opacity'].map(id=>({label:rect(glass.querySelector('label[for="'+id+'"]')),slider:rect(document.getElementById(id))})),overflow:glass.scrollWidth>glass.clientWidth+1||dialog.scrollWidth>dialog.clientWidth+1||document.documentElement.scrollWidth>innerWidth};
      })()`);
      assert.ok(Math.abs(layout.hint.width - layout.innerWidth) < 2, `${theme}/${width}: the hint spans both columns within the card`);
      for (const row of layout.rows) {
        assert.ok(row.label.right < row.slider.left, `${theme}/${width}: the slider is right of its label`);
        assert.ok(Math.abs(row.label.center - row.slider.center) < 2, `${theme}/${width}: the label and slider share a row`);
        assert.ok(row.label.top >= layout.hint.bottom, 'Controls follow the hint');
      }
      assert.ok(layout.rows[0].slider.bottom < layout.rows[1].slider.top, 'Blur precedes opacity');
      assert.equal(layout.overflow, false, `${theme}/${width}: no horizontal overflow`);
      if (width === 320) assert.equal(await browser.evaluate("(()=>{const nav=document.querySelector('.rc-settings-nav').getBoundingClientRect(),content=document.querySelector('.rc-settings-content').getBoundingClientRect();return nav.bottom<=content.top+1})()"),
        true, `${theme}/${width}: categories sit above content on narrow screens`);
    }
    const key = async name => {
      await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name });
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name });
    };
    await browser.click('#rc-glass-blur'); await key('End'); await key('ArrowLeft');
    await browser.waitFor("JSON.parse(localStorage.getItem('customBackground'))?.glassBlur===39");
    await browser.click('#rc-glass-opacity'); await key('Home'); await key('ArrowRight');
    await browser.waitFor("JSON.parse(localStorage.getItem('customBackground')).glassOpacity===26");
    assert.deepEqual(await browser.evaluate("[document.querySelector('#rc-glass-blur-value').value,document.querySelector('#rc-glass-opacity-value').value,document.documentElement.style.getPropertyValue('--rc-glass-blur'),document.documentElement.style.getPropertyValue('--rc-glass-opacity')]"), ['39px', '26%', '39px', '0.26']);
    await browser.click('.rc-settings-nav-button[data-rc-settings-category="home"]');
    await browser.evaluate("document.querySelector('.rc-settings-content').scrollTop=75");
    await browser.click('.rc-settings-nav-button[data-rc-settings-category="theme"]');
    await browser.click('.rc-settings-nav-button[data-rc-settings-category="home"]');
    assert.equal(await browser.evaluate("document.querySelector('.rc-settings-content').scrollTop"),75,'Switching sections preserves their scroll position');
    await browser.click('#rc-hide-recommended-upper'); await visibility(true, true);
    await browser.click('#rc-hide-recommended-lower'); await visibility(true, false);
    await browser.click('#rc-hide-recommended-upper'); await visibility(false, false);
    await browser.click('#rc-hide-recommended-lower'); await visibility(false, true);
    await browser.waitFor("JSON.parse(localStorage.getItem('customBackground')).hideRecommendedUpper===true && JSON.parse(localStorage.getItem('customBackground')).hideRecommendedLower===false");
    await browser.click('#rc-done');
    for (const locale of ['zh-cn', 'en', 'zh-tw']) {
      await browser.evaluate(`setLocale('${locale}');document.querySelector('#upper').outerHTML=document.querySelector('#upper').outerHTML;document.querySelector('#lower').outerHTML=document.querySelector('#lower').outerHTML`);
      await browser.waitFor(ready); await visibility(false, true);
    }
    await browser.send('Page.reload'); await waitForDocument(browser, '#HomeContainer', url);
    await browser.waitFor(ready); await visibility(false, true);
    await browser.click('.rc-settings-menu-entry');
    assert.deepEqual(await browser.evaluate("[document.querySelector('#rc-glass-blur').value,document.querySelector('#rc-glass-opacity').value,document.querySelector('#rc-hide-recommended-upper').checked,document.querySelector('#rc-hide-recommended-lower').checked]"), ['39', '26', true, false]);
    await browser.click('#rc-done');
    await browser.evaluate("chrome.storage.local.set({customBackground:{...JSON.parse(localStorage.getItem('customBackground')),source:'url',url:location.origin+'/icons/icon-128.png',urlType:'auto'}})");
    await browser.waitFor("document.querySelector('#rc-background-layer img')?.naturalWidth>0");
    await browser.click('.rc-settings-menu-entry');
    assert.equal(await browser.evaluate("!!document.querySelector('input[name=rc-source]:checked')"), false, 'Opening settings keeps the previously saved background');
    await browser.click('.rc-settings-nav-button[data-rc-settings-category="appearance"]');
    await browser.click('input[name="rc-source"][value="none"]');
    await browser.waitFor("JSON.parse(localStorage.getItem('customBackground')).source==='none'&&!document.documentElement.hasAttribute('data-rc-background-active')");
    await browser.click('input[name=rc-source][value=file]');
    assert.equal(await browser.evaluate("document.querySelector('#rc-file').disabled"), false);
    await browser.evaluate(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="blue"/></svg>'],'wallpaper.svg',{type:'image/svg+xml'}));const input=document.querySelector('#rc-file');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await browser.waitFor("JSON.parse(localStorage.getItem('customBackground')).source==='file'&&document.querySelector('#rc-background-layer img')?.naturalWidth===10");
    await browser.click('#rc-done');
    assert.deepEqual(browser.errors, []);
  });
