const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const E = require('../src/assets/avatar-editor-core.js');
const workspace = path.resolve(__dirname, '..');
const scripts = ['src/assets/asset-core.js', 'src/assets/tools-ui.js', 'src/assets/avatar-editor-core.js', 'src/assets/animation-preview/preview-scene.js', 'src/assets/avatar-editor-dialog.js'];
const bounds = Object.fromEntries(E.groups.map(group => [group, Object.fromEntries(E.axes.map(axis => [axis, { min: group === 'scale' ? .5 : -2, max: 2 }]))]));
const data = { userId: 123, assets: [10, 20].map(id => ({ id, name: `Item ${id}`, meta: {}, bounds })) };

test('The editor waits for the exact cross-origin frame handshake and sends the latest loading-time edits',
  { skip: !process.env.CHROME_BIN, timeout: 30000 }, async t => {
    let releaseFrame;
    const child = http.createServer((request, response) => {
      releaseFrame = () => {
        response.setHeader('Content-Type', 'text/html');
        response.end(`<!doctype html><script>
          const origin=new URL(document.referrer).origin,session=new URL(location.href).searchParams.get('session');
          const post=message=>parent.postMessage(message,origin);
          addEventListener('message',event=>{
            if(event.origin===origin&&event.source===parent)post({type:'fixture-control',message:event.data});
          });
          post({type:'rc-avatar-editor-event',session:'wrong-session',action:'boot'});
          setTimeout(()=>{post({type:'rc-avatar-editor-event',session,action:'boot'});post({type:'rc-avatar-editor-event',session,action:'ready'});},50);
        </script>`);
      };
    });
    await new Promise(resolve => child.listen(0, '127.0.0.1', resolve));
    const childOrigin = `http://127.0.0.1:${child.address().port}`;
    const parent = http.createServer((request, response) => {
      const file = new URL(request.url, 'http://localhost').pathname.slice(1);
      if (scripts.includes(file)) { response.setHeader('Content-Type', 'text/javascript'); response.end(fs.readFileSync(path.join(workspace, file))); return; }
      response.setHeader('Content-Type', 'text/html');
      response.end(`<!doctype html><body>${scripts.map(file => `<script src="/${file}"></script>`).join('')}</body>`);
    });
    await new Promise(resolve => parent.listen(0, '127.0.0.1', resolve));
    t.after(() => Promise.all([child, parent].map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }))));
    const browser = await isolatedChrome(t, 'avatar-editor-startup'), errors = [];
    browser.socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry.text);
    });
    await browser.send('Log.enable');
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.controls=[];window.earlyControls=[];window.chrome={storage:{local:{async get(){return{}},async set(){}},onChanged:{addListener(){}}},runtime:{getURL:file=>${JSON.stringify(childOrigin)}+'/'+file}};
      const append=Element.prototype.append;
      Element.prototype.append=function(...nodes){append.apply(this,nodes);for(const node of nodes){if(node?.localName==='iframe'){const target=node.contentWindow,post=target.postMessage;target.postMessage=function(...args){earlyControls.push(args[0]);return post.apply(this,args)};}}};
      addEventListener('message',event=>{if(event.origin===${JSON.stringify(childOrigin)}&&event.data?.type==='fixture-control')controls.push(event.data.message)});
    ` });
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${parent.address().port}/my/avatar` });
    await waitForDocument(browser, 'body',`http://127.0.0.1:${parent.address().port}/my/avatar`);
    await browser.waitFor('!!globalThis.RobloxCustomizerAvatarEditor&&!!globalThis.RobloxCustomizerPreviewScene&&!!globalThis.RobloxCustomizerAvatarEditorCore');
    await browser.evaluate(`RobloxCustomizerAvatarEditor.open({data:${JSON.stringify(data)},selected:10,save:async()=>{}})`);
    await browser.waitFor("!!document.querySelector('#rc-avatar-editor-dialog:modal')");
    await browser.evaluate(`const input=document.querySelector('.rc-avatar-editor-fields input[aria-label="Position X"]');input.value='.45';input.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.rc-avatar-editor-list button[data-asset-id="20"]').click();[...document.querySelectorAll('button')].find(button=>button.textContent==='Scale').click();`);
    await browser.evaluate("document.querySelector('#rc-avatar-editor-scene').value='park';document.querySelector('#rc-avatar-editor-scene').dispatchEvent(new Event('change'))");
    await browser.evaluate("dispatchEvent(new MessageEvent('message',{source:window,origin:location.origin,data:{type:'rc-avatar-editor-event',action:'boot'}}))");
    assert.deepEqual(await browser.evaluate('controls'), [], 'No messages before the frame starts');
    assert.deepEqual(await browser.evaluate('earlyControls'), [], 'Never post to the initial about:blank window before navigation');
    assert.deepEqual(errors, [], 'Opening the still-loading cross-origin iframe must not produce target-origin errors');
    assert.ok(releaseFrame, 'The iframe navigation started'); releaseFrame();
    await browser.waitFor("document.querySelector('#rc-avatar-editor-dialog .rc-tools-status').textContent==='3D editor ready.'&&controls.some(message=>message.action==='select')");
    const received = await browser.evaluate('controls');
    assert.equal(received.filter(message => message.action === 'draft').length, 1, 'Only the valid handshake initializes the frame');
    assert.equal(received.find(message => message.action === 'draft').items[0].values.position.X, .45);
    assert.equal(received.find(message => message.action === 'mode').mode, 'scale');
    assert.equal(received.find(message => message.action === 'select').assetId, 20);
    assert.equal(received.find(message => message.action === 'active').active, true);
    assert.equal(received.find(message => message.action === 'scene').scene,'park','The authenticated frame receives the scene selected while loading');
    await browser.evaluate('RobloxCustomizerAvatarEditor.close()');
    assert.deepEqual(errors, []); assert.deepEqual(browser.errors, []);
  });
