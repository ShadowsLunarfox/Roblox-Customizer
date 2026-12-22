const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { isolatedChrome, waitForDocument } = require('./helpers/chrome.cjs');
const E = require('../src/assets/avatar-editor-core.js');
const workspace = path.resolve(__dirname, '..'), rendererRoot = 'src/assets/animation-preview/';
const bounds = { position: {}, rotation: {}, scale: {} };
for (const axis of E.axes) { bounds.position[axis] = { min: -2, max: 2 }; bounds.rotation[axis] = { min: -90, max: 90 }; bounds.scale[axis] = { min: .5, max: 2 }; }
const items = [10, 20].map(id => ({ id, name: id === 10 ? 'Hat' : 'Shoulder accessory', typeId: 8, assetType: { id: 8, name: 'Hat' }, meta: {}, bounds }));
items[0].meta = { position: { X: .2, Y: 0, Z: 0 }, rotation: { X: 0, Y: 0, Z: 15 }, scale: { X: 1.1, Y: 1, Z: 1 } };
const bodyColors = Object.fromEntries(['headColor3', 'torsoColor3', 'leftArmColor3', 'rightArmColor3', 'leftLegColor3', 'rightLegColor3'].map(key => [key, '#AABBCC']));
const fixture = { userId: 123, bodyColors, assets: items, avatar: { avatarModel: { playerAvatarType: 'R15', bodyColor3s: bodyColors, assets: items } } };
const scripts = ['src/shared/dialogs.js', 'src/shared/routes.js', 'src/shared/i18n.js', 'src/assets/asset-core.js', 'src/assets/tools-ui.js', 'src/assets/avatar-editor-core.js', 'src/assets/animation-preview/preview-scene.js', 'src/assets/avatar-editor-dialog.js', 'src/assets/avatar-tools.js'];
const styles = ['src/shared/theme.css', 'src/assets/tools.css', 'src/assets/avatar-editor.css'];

// Use the actual packaged Three.js/WebGL renderer and procedural Roblox Parts.
// Account/asset loading is replaced. Real attachment refinement, AccessoryWelds
// and assembly traversal must move the meshes; the fixture never sets a handle's
// world transform from the editor values.
const proceduralRenderer = `
export * from '/real-renderer.mjs';
import * as R from '/real-renderer.mjs';
const instance=type=>{const value=new R.Instance(type);if(!value.HasProperty('Name'))value.addProperty(new R.Property('Name',R.DataType.String),type);return value;};
export class OutfitRenderer {
  onSuccess=new R.Event();onRenderSuccess=new R.Event();onError=new R.Event();onRenderError=new R.Event();
  constructor(auth,model){
    this.auth=auth;this.currentRig=instance('Model');this.parts=new Map();window.fixtureModel=this;window.fixtureRenderer=R;
    const humanoid=instance('Humanoid');humanoid.addProperty(new R.Property('RigType',R.DataType.Enum),R.HumanoidRigType.R6);humanoid.setParent(this.currentRig);this.humanoid=humanoid;
    const part=(name,size,position,parent)=>{const p=instance('Part');p.setProperty('Name',name);p.setProperty('size',new R.Vector3(...size));p.setProperty('CFrame',new R.CFrame(...position));p.addProperty(new R.Property('Color3uint8',R.DataType.Color3uint8),new R.Color3uint8(130,175,230));p.setParent(parent);return p;};
    part('Body',[2,2,1],[0,1.4,0],this.currentRig);const head=part('Head',[1,1,1],[0,3,0],this.currentRig),headCF=head.Prop('CFrame').clone();headCF.Orientation=[0,25,0];head.setProperty('CFrame',headCF);head.addProperty(new R.Property('Anchored',R.DataType.Bool),true);
    const attachment=(name,position,parent)=>{const a=instance('Attachment');a.setProperty('Name',name);a.setProperty('CFrame',new R.CFrame(...position));a.setParent(parent);return a;};
    for(const [index,item]of model.outfit.assets.entries()){
      const accessory=instance('Accessory');accessory.setParent(this.currentRig);
      const handle=part('Handle',[.8,.8,.8],[0,8,0],accessory);this.parts.set(item.id,{handle,index,accessory});
      attachment('Fixture'+item.id,[index?-1.3:1.3,-.5,1],head);
      const a=attachment('Fixture'+item.id,[.1,.2,0],handle),cf=a.Prop('CFrame').clone();cf.Orientation=[0,0,20];a.setProperty('CFrame',cf);
      new R.AccessoryWrapper(accessory).AccessoryBuildWeld();
    }
    this.setOutfitModel(model);const scene=R.RBXRenderer.firstScene;scene.camera.position.set(5,4,9);scene.controls.target.set(0,1.8,0);scene.controls.update();
    this.wait=setInterval(()=>{if([...R.RBXRenderer.firstScene.renderDescs.values()].filter(d=>d.results?.length).length>=4){clearInterval(this.wait);this.onSuccess.Fire();this.onRenderSuccess.Fire();}},20);
  }
  setOutfitModel(model){this.outfitModel=model;const desc=instance('HumanoidDescription'),wrapper=new R.HumanoidDescriptionWrapper(desc);wrapper.fromOutfit(model.outfit).then(()=>{for(const [id,record]of this.parts)wrapper.getAccessoryDescriptionWithId(BigInt(id)).setProperty('Instance',record.accessory);this.humanoid.FindFirstChildOfClass('HumanoidDescription')?.Destroy();desc.setParent(this.humanoid);wrapper._applyScale(this.humanoid);R.RBXRenderer.addInstance(this.currentRig,this.auth);this.onSuccess.Fire();});}
  centerCamera(){const scene=R.RBXRenderer.firstScene,offset=scene.camera.position.clone().sub(scene.controls.target);scene.controls.target.set(0,1.8,0);scene.camera.position.copy(scene.controls.target).add(offset);scene.controls.update();}
  destroy(){clearInterval(this.wait);this.currentRig.Destroy();window.fixtureDestroyed=true;}
}
`;

// Also exercise the original OutfitRenderer update queue, description diffing
// and event lifecycle. Replace only asset/animation loading and camera framing.
const nativeRenderer = `
export * from '/real-renderer.mjs';
import * as R from '/real-renderer.mjs';
const parts=new Map();
const instance=type=>{const value=new R.Instance(type);if(!value.HasProperty('Name'))value.addProperty(new R.Property('Name',R.DataType.String),type);return value;};
const part=(name,size,position,parent)=>{const p=instance('Part');p.setProperty('Name',name);p.setProperty('size',new R.Vector3(...size));p.setProperty('CFrame',new R.CFrame(...position));p.addProperty(new R.Property('Color3uint8',R.DataType.Color3uint8),new R.Color3uint8(130,175,230));p.setParent(parent);return p;};
const attachment=(name,position,parent)=>{const a=instance('Attachment');a.setProperty('Name',name);a.setProperty('CFrame',new R.CFrame(...position));a.setParent(parent);return a;};
R.HumanoidDescriptionWrapper.prototype._loadDefaultAnimation=async()=>{};
R.API.Asset.GetRBX=async url=>{
  const rbx=new R.RBX();rbx.treeGenerated=true;
  if(String(url).startsWith('roavatar://')){
    await new Promise(resolve=>setTimeout(resolve,200));
    const rig=instance('Model');rig.setParent(rbx.dataModel);
    const humanoid=instance('Humanoid');humanoid.addProperty(new R.Property('RigType',R.DataType.Enum),R.HumanoidRigType.R6);humanoid.setParent(rig);
    const animator=instance('Animator');animator.addProperty(new R.Property('_HasLoadedAnimation',R.DataType.Bool),true);animator.setParent(humanoid);
    part('Body',[2,2,1],[0,1.4,0],rig);const head=part('Head',[1,1,1],[0,3,0],rig),cf=head.Prop('CFrame').clone();cf.Orientation=[0,25,0];head.setProperty('CFrame',cf);head.addProperty(new R.Property('Anchored',R.DataType.Bool),true);
    attachment('Fixture10',[1.3,-.5,1],head);attachment('Fixture20',[-1.3,-.5,1],head);
  }else{
    const id=Number(String(url).match(/(\\d+)$/)?.[1]);
    if([855760101,855780360].includes(id)){const type=id===855760101?'Shirt':'Pants',clothing=instance(type);clothing.addProperty(new R.Property(type+'Template',R.DataType.Content),'');clothing.setParent(rbx.dataModel);return rbx;}
    if(![10,20].includes(id))throw Error('Unexpected model '+url);
    const accessory=instance('Accessory');accessory.setParent(rbx.dataModel);
    const handle=part('Handle',[.8,.8,.8],[0,8,0],accessory);parts.set(id,{handle,accessory});
    const a=attachment('Fixture'+id,[.1,.2,0],handle),cf=a.Prop('CFrame').clone();cf.Orientation=[0,0,20];a.setProperty('CFrame',cf);
  }
  return rbx;
};
export class OutfitRenderer extends R.OutfitRenderer{
  constructor(auth,model){super(auth,model);this.parts=parts;window.fixtureModel=this;window.fixtureRenderer=R;const scene=R.RBXRenderer.firstScene;scene.camera.position.set(5,4,9);scene.controls.target.set(0,1.8,0);scene.controls.update();}
  centerCamera(){const scene=R.RBXRenderer.firstScene,offset=scene.camera.position.clone().sub(scene.controls.target);scene.controls.target.set(0,1.8,0);scene.camera.position.copy(scene.controls.target).add(offset);scene.controls.update();}
}
`;

const performanceProbe = `
const perf=window.fixturePerf={draws:0,rootScans:0,outfitUpdates:0};
const draw=R.RBXRenderer.animateAll,scan=R.RBXRenderer.addInstance,update=OutfitRenderer.prototype.setOutfitModel;
R.RBXRenderer.animateAll=function(...args){perf.draws++;return draw.apply(this,args)};
R.RBXRenderer.addInstance=function(...args){if(args[0]?.className==='Model')perf.rootScans++;return scan.apply(this,args)};
OutfitRenderer.prototype.setOutfitModel=function(...args){perf.outfitUpdates++;return update.apply(this,args)};
`;

for (const variant of ['complete', 'incomplete', 'original renderer']) test(`Advanced accessory editor with ${variant} scene drags real WebGL objects, isolates drafts and applies a validated batch`,
  { skip: !process.env.CHROME_BIN, timeout: 60000 }, async t => {
    const files = new Set([...scripts, ...styles]);
    const server = http.createServer((request, response) => {
      const file = new URL(request.url, 'http://localhost').pathname.slice(1);
      if (file === 'real-renderer.mjs') { response.setHeader('Content-Type', 'text/javascript'); response.end(fs.readFileSync(path.join(workspace, rendererRoot, 'vendor/roavatar-renderer-1.9.12.mjs'))); return; }
      if (file === rendererRoot + 'vendor/roavatar-renderer-1.9.12.mjs') { response.setHeader('Content-Type', 'text/javascript'); response.end((variant === 'original renderer' ? nativeRenderer : variant === 'incomplete' ? proceduralRenderer.replace('this.onSuccess.Fire();this.onRenderSuccess.Fire();', 'this.onSuccess.Fire();this.onRenderError.Fire();') : proceduralRenderer) + performanceProbe); return; }
      if (files.has(file) || file.startsWith(rendererRoot) && !file.includes('..') && fs.existsSync(path.join(workspace, file))) {
        response.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.js') || file.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream');
        response.end(fs.readFileSync(path.join(workspace, file))); return;
      }
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(`<!doctype html><html lang="en" class="dark-theme" data-rc-ui-active data-rc-frost-page="avatar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        ${styles.map(file => `<link rel="stylesheet" href="/${file}">`).join('')}<style>body{margin:16px;font:14px Arial}main{max-width:1000px;margin:auto}button{font:inherit}</style></head>
        <body class="dark-theme"><main id="content"><div id="avatar-container"></div></main>${scripts.map(file => `<script src="/${file}"></script>`).join('')}</body></html>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const browser = await isolatedChrome(t, 'avatar-editor');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.fixture=${JSON.stringify(fixture)};window.requests=[];window.fixtureEditorChanges=[];
      window.fixtureGlErrors=[];
      for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
        const draw=WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name]=function(...args){const result=draw.apply(this,args),error=this.getError();if(error!==this.NO_ERROR){const record={operation:name,error};fixtureGlErrors.push(record);if(parent!==window)parent.fixtureGlErrors.push(record)}return result;};
      }
      addEventListener('pointerdown',event=>window.fixturePointerId=event.pointerId,true);
      addEventListener('message',event=>{if(event.data?.type==='rc-avatar-editor-event'&&event.data.action==='change')fixtureEditorChanges.push(event.data)});
      window.previewLog=[];const warn=console.warn;console.warn=(...args)=>{previewLog.push(args.map(value=>value?.stack||String(value)).join(' '));warn(...args)};
      window.chrome={i18n:{getUILanguage:()=> 'en'},storage:{local:{async get(){return{rcAvatarPreviewScene:localStorage.getItem('fixturePreviewScene')||'theme'};},async set(values){if(values.rcAvatarPreviewScene)localStorage.setItem('fixturePreviewScene',values.rcAvatarPreviewScene)}},onChanged:{addListener(){}}},runtime:{lastError:null,getURL:file=>location.origin+'/'+file,sendMessage(message,callback){requests.push(message);
        queueMicrotask(()=>callback(message.action==='load'?structuredClone(fixture):message.type==='rc-avatar-tools'?{ok:true}:{error:'Unexpected resource fetch'}));}}};
    ` });
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/my/avatar` });
    await waitForDocument(browser, '#rc-avatar-enhancements',`http://127.0.0.1:${server.address().port}/my/avatar`);
    await browser.waitFor('!!globalThis.RobloxCustomizerI18n&&!!globalThis.RobloxCustomizerAvatarEditor&&!!globalThis.RobloxCustomizerPreviewScene');
    await browser.click('#rc-avatar-enhancements > summary');
    await browser.waitFor("!document.querySelector('#rc-avatar-enhancements select').disabled");
    assert.deepEqual(browser.errors, [], 'Extension scripts initialize without errors');
    const click = async label => {
      const selector = await browser.evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(button=>button.textContent===RobloxCustomizerI18n.t(${JSON.stringify(label)}));if(!button)throw Error('Missing '+${JSON.stringify(label)});button.dataset.editorAction='current';return '[data-editor-action=current]'})()`);
      await browser.click(selector); await browser.evaluate("document.querySelector('[data-editor-action=current]')?.removeAttribute('data-editor-action')");
    };
    await click('Advanced 3D editor');
    try { await browser.waitFor("!!document.querySelector('#rc-avatar-editor-dialog:modal')"); }
    catch (error) { console.log('Editor startup:', await browser.evaluate("({editor:!!window.RobloxCustomizerAvatarEditor,dialog:document.querySelector('#rc-avatar-editor-dialog')?.outerHTML,errors:document.querySelector('#rc-avatar-enhancements .rc-tools-status')?.textContent,inputs:[...document.querySelectorAll('.rc-avatar-refinement input')].map(n=>({value:n.value,valid:n.checkValidity()}))})"), browser.errors); throw error; }
    try { await browser.waitFor("document.querySelector('#rc-avatar-editor-dialog .rc-tools-status').textContent==='3D editor ready.'"); }
    catch (error) { console.log('Scene startup:', await browser.evaluate("(()=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow;return{status:document.querySelector('#rc-avatar-editor-dialog .rc-tools-status').textContent,logs:w.previewLog,requests:w.requests,model:!!w.fixtureModel}})()"), browser.errors); throw error; }
    assert.deepEqual(await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureGlErrors"), [], 'Initial rendering is valid even before the avatar rig finishes loading');
    if (variant === 'original renderer') assert.equal(await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.hasFiredFullyRendered"), false, 'The real renderer remains partially compiled while visible objects are editable');
    const size = await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog').getBoundingClientRect().toJSON()");
    assert.ok(size.width > 1300 && size.height > 900, 'The editor fills most of the browser viewport: '+JSON.stringify(size));
    await browser.waitFor("!!document.querySelector('#rc-avatar-editor-dialog iframe').contentDocument.querySelector('#selection:not([hidden])')");
    const position = () => browser.evaluate("Number(document.querySelector('.rc-avatar-editor-fields input[aria-label=\"Position X\"]').value)");
    const worldMatrix = () => browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.parts.get(10).handle.Prop('CFrame').getMatrix()");
    const attached = async (id = 10) => {
      await browser.waitFor(`(()=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow,handle=w.fixtureModel.parts.get(${id}).handle,weld=handle.FindFirstChild('AccessoryWeld'),expected=weld.Prop('Part0').Prop('CFrame').multiply(weld.Prop('C0')).multiply(weld.Prop('C1').inverse()).getMatrix(),actual=handle.Prop('CFrame').getMatrix(),mesh=w.fixtureRenderer.RBXRenderer.firstScene.renderDescs.get(handle).results[0];mesh.updateWorldMatrix(true,false);return expected.every((v,i)=>Math.abs(v-actual[i])<1e-6)&&[12,13,14].every(i=>Math.abs(mesh.matrixWorld.elements[i]-expected[i])<1e-6)})()`);
    };
    await browser.waitFor("Math.abs(document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.parts.get(10).handle.Prop('CFrame').Position[1]-8)>1");
    await attached();
    await browser.waitFor("!document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.currentlyUpdating");
    const sceneCoordinates=await position();
    for(const scene of ['studio','park','sunset','night','transparent','theme']){
      await browser.evaluate(`document.querySelector('#rc-avatar-editor-scene').value='${scene}';document.querySelector('#rc-avatar-editor-scene').dispatchEvent(new Event('change'))`);
      await browser.waitFor(`document.querySelector('#rc-avatar-editor-dialog iframe').contentDocument.body.getAttribute('data-rc-preview-scene')===${scene==='theme'?'null':JSON.stringify(scene)}`);
      assert.equal(await position(),sceneCoordinates,'Switching the preview scenery does not modify coordinates');
      if(!['theme','transparent'].includes(scene))assert.equal(await browser.evaluate(`(async()=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow,image=new w.Image();image.src=w.getComputedStyle(w.document.body).backgroundImage.slice(5,-2);await image.decode();return image.naturalWidth>0})()`),true,'The selected packaged scenery image actually loads');
    }
    await browser.evaluate("document.querySelector('#rc-avatar-editor-scene').value='night';document.querySelector('#rc-avatar-editor-scene').dispatchEvent(new Event('change'))");
    const orbitPerformance = await browser.evaluate(`new Promise(resolve=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow;let count=0,start;function sample(){const controls=w.fixtureRenderer.RBXRenderer.firstScene.controls;if(count===3)start={...w.fixturePerf};if(count>=3){controls.target.x+=.01;controls.update()}if(++count<28)w.requestAnimationFrame(sample);else resolve({draws:w.fixturePerf.draws-start.draws,rootScans:w.fixturePerf.rootScans-start.rootScans,outfitUpdates:w.fixturePerf.outfitUpdates-start.outfitUpdates,displayFrames:24})}w.requestAnimationFrame(sample)})`);
    console.log(variant, 'camera performance:', orbitPerformance);
    assert.ok(orbitPerformance.draws >= orbitPerformance.displayFrames - 2, 'Camera movement follows display frames without the old 30 FPS cap');
    assert.equal(orbitPerformance.rootScans, 0, 'Orbiting does not rebuild every avatar render description');
    assert.equal(orbitPerformance.outfitUpdates, 0, 'Camera movement does not reapply avatar metadata');
    const idlePerformance = await browser.evaluate(`new Promise(resolve=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow;let count=0,start;function sample(){if(count===3)start={...w.fixturePerf};if(++count<16)w.requestAnimationFrame(sample);else resolve({draws:w.fixturePerf.draws-start.draws,rootScans:w.fixturePerf.rootScans-start.rootScans})}w.requestAnimationFrame(sample)})`);
    assert.equal(idlePerformance.draws, 0, 'An unchanged editor does not redraw the same scene continuously');
    assert.equal(idlePerformance.rootScans, 0, 'An unchanged avatar does not repeat the assembly/description pass');
    const beforeMove = await worldMatrix();
    const start = await position();
    const point = await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-avatar-editor-dialog iframe'),r=frame.getBoundingClientRect(),path=frame.contentDocument.querySelector('[data-axis=X]'),p=path.getPointAtLength(45);return{x:r.left+p.x,y:r.top+p.y}})()`);
    const noticesBefore = await browser.evaluate('fixtureEditorChanges.length');
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...point });
    await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-avatar-editor-dialog iframe'),w=frame.contentWindow,r=frame.getBoundingClientRect();for(let i=1;i<=60;i++)w.document.dispatchEvent(new w.PointerEvent('pointermove',{pointerId:w.fixturePointerId,clientX:${point.x}-r.left+40*i/60,clientY:${point.y}-r.top-10*i/60,bubbles:true,cancelable:true}))})()`);
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: point.x + 40, y: point.y - 10 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: point.x + 40, y: point.y - 10 });
    await browser.waitFor(`Number(document.querySelector('.rc-avatar-editor-fields input[aria-label="Position X"]').value)!==${start}`);
    const moved = await position(); assert.ok(Math.abs(moved - start) > .05, 'Dragging the X handle changes the selected object position');
    assert.ok(await browser.evaluate('fixtureEditorChanges.length') - noticesBefore <= 8, 'High-frequency pointer input is coalesced without losing the final drag value');
    await browser.waitFor(`document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.outfitModel.outfit.assets[0].meta?.position.X===${moved}`);
    await browser.waitFor(`JSON.stringify(document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.parts.get(10).handle.Prop('CFrame').getMatrix())!==${JSON.stringify(JSON.stringify(beforeMove))}`);
    await attached();
    const movedMatrix = await worldMatrix();
    assert.equal(await browser.evaluate("requests.filter(message=>message.action==='accessories'||message.action==='accessory').length"), 0, 'Dragging is local until Apply');
    await click('Undo'); assert.equal(await position(), start);
    await browser.waitFor(`(()=>{const matrix=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.parts.get(10).handle.Prop('CFrame').getMatrix();return ${JSON.stringify(beforeMove)}.every((v,i)=>Math.abs(v-matrix[i])<1e-6)})()`);
    await attached();
    await click('Redo'); assert.equal(await position(), moved);
    await browser.waitFor(`(()=>{const matrix=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureModel.parts.get(10).handle.Prop('CFrame').getMatrix();return ${JSON.stringify(movedMatrix)}.every((v,i)=>Math.abs(v-matrix[i])<1e-6)})()`);
    await click('Rotate');
    for (const axis of E.axes) {
      await browser.waitFor(`document.querySelector('#rc-avatar-editor-dialog iframe').contentDocument.querySelector('[data-axis=${axis}]').getAttribute('d').split('L').length>20`);
      const beforeAngle = await browser.evaluate(`Number(document.querySelector('.rc-avatar-editor-fields input[aria-label="Rotation ${axis}"]').value)`);
      const ring = await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-avatar-editor-dialog iframe'),r=frame.getBoundingClientRect(),doc=frame.contentDocument,path=doc.querySelector('[data-axis=${axis}]'),center=doc.querySelector('#move-center');for(let i=1;i<40;i++){const p=path.getPointAtLength(path.getTotalLength()*i/40);if(doc.elementFromPoint(p.x,p.y)?.getAttribute('data-axis')!=='${axis}')continue;const dx=p.x-center.cx.baseVal.value,dy=p.y-center.cy.baseVal.value,length=Math.hypot(dx,dy);return{x:r.left+p.x,y:r.top+p.y,dx:-dy/length*25,dy:dx/length*25}}throw Error('No clickable ${axis} ring')})()`);
      const point = { x: ring.x, y: ring.y }, end = { x: ring.x + ring.dx, y: ring.y + ring.dy };
      await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...point });
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, ...end });
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...end });
      await browser.waitFor(`Number(document.querySelector('.rc-avatar-editor-fields input[aria-label="Rotation ${axis}"]').value)!==${beforeAngle}`);
      await browser.waitFor(`(()=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow,model=w.fixtureModel,description=model.currentRig.FindFirstChildOfClass('Humanoid').FindFirstChildOfClass('HumanoidDescription');return new w.fixtureRenderer.HumanoidDescriptionWrapper(description).getAccessoryDescriptionWithId(10n).Prop('Rotation').${axis}===Number(document.querySelector('.rc-avatar-editor-fields input[aria-label="Rotation ${axis}"]').value)})()`);
      await attached();
    }
    await browser.click('.rc-avatar-editor-list button[data-asset-id="20"]');
    await click('Scale');
    await browser.waitFor("document.querySelector('#rc-avatar-editor-dialog iframe').contentDocument.querySelector('[data-axis=Y]').getAttribute('d').includes('h8')");
    const scale = await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-avatar-editor-dialog iframe'),r=frame.getBoundingClientRect(),path=frame.contentDocument.querySelector('[data-axis=Y]'),p=path.getPointAtLength(55);return{x:r.left+p.x,y:r.top+p.y}})()`);
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...scale });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: scale.x, y: scale.y - 25 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: scale.x, y: scale.y - 25 });
    await browser.waitFor("Number(document.querySelector('.rc-avatar-editor-fields input[aria-label=\"Scale Y\"]').value)>1.05");
    await attached(20);
    await browser.evaluate(`const input=document.querySelector('.rc-avatar-editor-fields input[aria-label="Scale Y"]');input.value='1.25';input.dispatchEvent(new Event('change',{bubbles:true}))`);
    await click('Apply changes');
    await browser.waitFor("requests.some(message=>message.action==='accessories')");
    const saved = await browser.evaluate("requests.find(message=>message.action==='accessories')");
    assert.equal(saved.userId, 123); assert.equal(saved.changes.length, 2); assert.equal(saved.changes[0].values.position.X, moved); assert.equal(saved.changes[1].values.scale.Y, 1.25);
    assert.equal(await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog .rc-avatar-primary').disabled"), true);
    for (const language of ['en', 'zh-CN', 'zh-TW', 'id', 'ja', 'th', 'ko']) for (const width of [1440, 390, 320]) {
      await browser.evaluate(`RobloxCustomizerI18n.setLanguage('${language}')`);
      assert.equal(await browser.evaluate("document.querySelector('#rc-avatar-editor-title').textContent===RobloxCustomizerI18n.t('Advanced 3D editor')"), true, `${language}: dialog title is translated`);
      await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      assert.equal(await browser.evaluate("(()=>{const dialog=document.querySelector('#rc-avatar-editor-dialog'),r=dialog.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1})()"), true, `${language}/${width}: dialog fits`);
    }
    for (const theme of ['light', 'dark']) {
      await browser.evaluate(`document.body.className='${theme}-theme'`);
      const colors = await browser.evaluate("(()=>{const s=getComputedStyle(document.querySelector('#rc-avatar-editor-dialog'));return{color:s.color,background:s.backgroundColor}})()");
      assert.notEqual(colors.color, colors.background, `${theme}: editor text remains visible`);
    }
    if (process.env.AVATAR_EDITOR_SCREENSHOT) {
      await browser.evaluate("RobloxCustomizerI18n.setLanguage('zh-CN')");
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      const shot = await browser.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(workspace, '.tmp-avatar-editor.png'), Buffer.from(shot.data, 'base64'));
    }
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await browser.waitFor("!document.querySelector('#rc-avatar-editor-dialog')");
    await browser.evaluate("RobloxCustomizerI18n.setLanguage('en')");
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await click('Advanced 3D editor');
    await browser.waitFor("document.querySelector('#rc-avatar-editor-dialog .rc-tools-status').textContent==='3D editor ready.'");
    assert.equal(await browser.evaluate("document.querySelector('#rc-avatar-editor-scene').value"),'night','Reopening retains the preview scenery');
    await browser.evaluate("document.querySelector('#rc-avatar-editor-scene').value='theme';document.querySelector('#rc-avatar-editor-scene').dispatchEvent(new Event('change'))");
    assert.equal(await position(), moved, 'Reopening starts with the successfully saved position');
    const camera = () => browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureRenderer.RBXRenderer.firstScene.camera.position.toArray()");
    const beforeOrbit = await camera();
    const background = await browser.evaluate("(()=>{const r=document.querySelector('#rc-avatar-editor-dialog iframe').getBoundingClientRect();return{x:r.left+35,y:r.top+35}})()");
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...background });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: background.x + 60, y: background.y + 20 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: background.x + 60, y: background.y + 20 });
    assert.notDeepEqual(await camera(), beforeOrbit, 'Dragging the background orbits the camera');
    const object = await browser.evaluate(`(()=>{const frame=document.querySelector('#rc-avatar-editor-dialog iframe'),w=frame.contentWindow,r=frame.getBoundingClientRect(),R=w.fixtureRenderer,handle=w.fixtureModel.parts.get(20).handle,mesh=R.RBXRenderer.firstScene.renderDescs.get(handle).results[0];mesh.updateWorldMatrix(true,false);const p=mesh.geometry.boundingBox.min.clone().add(mesh.geometry.boundingBox.max).multiplyScalar(.5).applyMatrix4(mesh.matrixWorld).project(R.RBXRenderer.firstScene.camera);return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2}})()`);
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...object });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: object.x + 30, y: object.y - 20 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: object.x + 30, y: object.y - 20 });
    await browser.waitFor("document.querySelector('.rc-avatar-editor-list button[data-asset-id=\"20\"]').getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('.rc-avatar-editor-fields fieldset:first-child input')].some(input=>Number(input.value)!==0)");
    await click('Close');
    await click('Advanced 3D editor');
    await browser.waitFor("document.querySelector('#rc-avatar-editor-dialog .rc-tools-status').textContent==='3D editor ready.'");
    await browser.click('.rc-avatar-editor-list button[data-asset-id="20"]');
    assert.equal(await position(), 0, 'Closing discards changes that were not applied');
    assert.equal(await browser.evaluate("Number(document.querySelector('.rc-avatar-editor-fields input[aria-label=\"Scale Y\"]').value)"), 1.25, 'Saved changes are retained after reopening');
    const cameraPose=()=>browser.evaluate("(()=>{const w=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow,s=w.fixtureRenderer.RBXRenderer.firstScene;return{position:s.camera.position.toArray(),target:s.controls.target.toArray(),rotation:s.camera.quaternion.toArray(),zoom:s.camera.zoom}})()");
    const initialDraws=await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixturePerf.draws");
    await click('Reset camera');await browser.waitFor(`document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixturePerf.draws>${initialDraws}`);const home=await cameraPose(),coordinateBefore=await position();
    const cameraPoint=await browser.evaluate("(()=>{const r=document.querySelector('#rc-avatar-editor-dialog iframe').getBoundingClientRect();return{x:r.left+30,y:r.top+30}})()");
    await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...cameraPoint});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,x:cameraPoint.x+80,y:cameraPoint.y+30});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:cameraPoint.x+80,y:cameraPoint.y+30});
    assert.notDeepEqual((await cameraPose()).rotation,home.rotation,'Orbiting changes the editor view before reset');
    const distanceExpression="(()=>{const s=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureRenderer.RBXRenderer.firstScene;return s.camera.position.distanceTo(s.controls.target)})()",orbitDistance=await browser.evaluate(distanceExpression);
    await browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',deltaX:0,deltaY:-150,...cameraPoint});await browser.waitFor(`Math.abs(${distanceExpression}-${orbitDistance})>.1`);
    await browser.evaluate("(()=>{const s=document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixtureRenderer.RBXRenderer.firstScene;s.controls.pan(80,35);s.controls.update()})()");
    assert.notDeepEqual((await cameraPose()).target,home.target,'Panning changes the editor focus before reset');
    const draws=await browser.evaluate("document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixturePerf.draws");
    await click('Reset camera');await browser.waitFor(`document.querySelector('#rc-avatar-editor-dialog iframe').contentWindow.fixturePerf.draws>${draws}`);
    await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const resetView=await cameraPose();for(const key of ['position','target','rotation'])assert.ok(resetView[key].every((value,i)=>Math.abs(value-home[key][i])<1e-6),`${variant}: reset restores ${key}`);assert.equal(resetView.zoom,home.zoom);assert.equal(await position(),coordinateBefore,'Camera reset does not change accessory coordinates');
    await click('Close');
    assert.equal(await browser.evaluate("requests.filter(message=>message.action==='accessories').length"), 1, 'Closing and reopening never save implicitly');
    assert.deepEqual(await browser.evaluate('fixtureGlErrors'), [], 'Loading, editing, orbiting, resizing and reopening do not produce WebGL draw errors');
    assert.deepEqual(browser.errors, []);
  });
