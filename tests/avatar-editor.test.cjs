const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const E = require('../src/assets/avatar-editor-core.js');
const C = require('../src/assets/asset-core.js');
const bounds = { position: {}, rotation: {}, scale: {} };
for (const axis of E.axes) { bounds.position[axis] = { min: -2, max: 2 }; bounds.rotation[axis] = { min: -90, max: 90 }; bounds.scale[axis] = { min: .5, max: 2 }; }
const rules = { accessoryRefinementTypes: [8], wearableAssetTypes: [{ id: 8, name: 'Hat' }], accessoryRefinementLowerBounds: { Hat: {} }, accessoryRefinementUpperBounds: { Hat: {} } };
for (const group of E.groups) for (const axis of E.axes) {
  rules.accessoryRefinementLowerBounds.Hat[group] ||= {}; rules.accessoryRefinementUpperBounds.Hat[group] ||= {};
  rules.accessoryRefinementLowerBounds.Hat[group][axis.toLowerCase()] = bounds[group][axis].min;
  rules.accessoryRefinementUpperBounds.Hat[group][axis.toLowerCase()] = bounds[group][axis].max;
}
function worker(file, fetch) {
  const context = vm.createContext({ URL, AbortController, setTimeout, clearTimeout, TextDecoder, Uint8Array, btoa, fetch,
    chrome: { runtime: { id: 'ext', onMessage: { addListener() {} } } } });
  for (const source of ['src/shared/routes.js', 'src/assets/asset-core.js', file]) vm.runInContext(fs.readFileSync(source, 'utf8'), context);
  return file.includes('animation-preview') ? context.RobloxCustomizerAnimationPreviewBackground : context.RobloxCustomizerAssetToolsBackground;
}
test('Screen-space dragging resolves local axes and camera planes, clamps Roblox limits, and supports rotate, scale and snapping', () => {
  const start = E.values();
  assert.deepEqual(E.planeDelta(20, -30, { X: [100, 0], Y: [0, -100], Z: [0, 0] }), { X: .2, Y: .3 });
  assert.deepEqual(E.planeDelta(20, -30, { X: [0, 0], Y: [0, -100], Z: [100, 0] }), { Y: .3, Z: .2 });
  const moved = E.drag(start, bounds, 'position', 'X', E.axisDelta(75, 0, [100, 0]));
  assert.equal(moved.position.X, .75); assert.equal(moved.position.Y, 0); assert.equal(start.position.X, 0);
  assert.equal(E.drag(start, bounds, 'position', 'Z', 100).position.Z, 2);
  assert.equal(E.drag(start, bounds, 'position', 'X', .26, true).position.X, .3);
  assert.equal(E.drag(start, bounds, 'rotation', 'Y', 22, true).rotation.Y, 15);
  assert.equal(E.drag(start, bounds, 'rotation', 'X', -200).rotation.X, -90);
  assert.deepEqual(E.drag(start, bounds, 'scale', null, .25).scale, { X: 1.25, Y: 1.25, Z: 1.25 });
  assert.equal(E.drag(start, bounds, 'scale', 'Y', -10).scale.Y, .5);
  assert.deepEqual(C.refinement(moved, bounds), moved);
});
test('Applying multiple accessories validates the whole batch before one write and preserves unedited wearing metadata', async () => {
  let userId = 123; const posts = [];
  const assets = [{ id: 10, assetType: { id: 8 }, meta: { order: 3, version: 1 } }, { id: 20, assetType: { id: 8 }, meta: { order: 5 } }, { id: 30, meta: { order: 7, puffiness: .5 } }];
  const w = worker('src/background/asset-tools-background.js', async (url, options) => {
    if (url.endsWith('/authenticated')) return Response.json({ id: userId });
    if (url.endsWith('/avatar/avatar')) return Response.json({ assets });
    if (url.endsWith('/avatar-rules')) return Response.json(rules);
    if (options.method === 'POST') { posts.push(JSON.parse(options.body)); return Response.json({ success: true }); }
    throw Error(url);
  });
  const sender = { id: 'ext', frameId: 0, url: 'https://www.roblox.com/ja/my/avatar' };
  const changes = [{ assetId: 10, values: E.drag(E.values(), bounds, 'position', 'X', .5) }, { assetId: 20, values: E.drag(E.values(), bounds, 'scale', 'Y', .2) }];
  await w.handle({ type: 'rc-avatar-tools', action: 'accessories', userId: 123, changes }, sender);
  assert.equal(posts.length, 1); assert.equal(posts[0].assets[0].meta.order, 3); assert.equal(posts[0].assets[0].meta.position.X, .5);
  assert.equal(posts[0].assets[1].meta.order, 5); assert.equal(posts[0].assets[1].meta.scale.Y, 1.2); assert.deepEqual(posts[0].assets[2], { id: 30, meta: assets[2].meta });
  await assert.rejects(w.handle({ type: 'rc-avatar-tools', action: 'accessories', userId: 123, changes: [changes[0], { assetId: 999, values: E.values() }] }, sender), /no longer equipped/);
  await assert.rejects(w.handle({ type: 'rc-avatar-tools', action: 'accessories', userId: 123, changes: [{ assetId: 10, values: { ...E.values(), position: { X: 100, Y: 0, Z: 0 } } }] }, sender), /outside Roblox limits/);
  userId = 456; await assert.rejects(w.handle({ type: 'rc-avatar-tools', action: 'accessories', userId: 123, changes }, sender), /account changed/);
  assert.equal(posts.length, 1, 'Invalid batches and changed accounts cannot partially save');
  for (const invalidChanges of [[], [changes[0], changes[0]], [{ assetId: -1 }]]) assert.equal(w.handle({ type: 'rc-avatar-tools', action: 'accessories', userId: 123, changes: invalidChanges }, sender), null);
});
test('The advanced editor frame reads the matching account only and cannot submit avatar writes', async () => {
  let userId = 123; const calls = [];
  const w = worker('src/background/animation-preview-background.js', async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/authenticated')) return Response.json({ id: userId });
    if (url.includes('/v4/avatar')) return Response.json({ avatarModel: { assets: [{ id: 10, name: 'Hat', assetType: { id: 8 } }] } });
    if (url.endsWith('/avatar-rules')) return Response.json(rules);
    return new Response('mesh');
  });
  const sender = { id: 'ext', frameId: 2, url: 'chrome-extension://ext/src/assets/animation-preview/accessory-editor.html?userId=123&session=test', tab: { url: 'https://www.roblox.com/ko/my/avatar' } };
  const message = { type: 'rc-avatar-editor-preview', userId: 123, action: 'load' };
  const result = await w.handle(message, sender); assert.equal(result.userId, 123); assert.equal(result.assets[0].id, 10); assert.ok(result.assets[0].bounds);
  for (const source of [{ ...sender, frameId: 0 }, { ...sender, id: 'other' }, { ...sender, tab: { url: 'https://www.roblox.com/home' } }, { ...sender, url: sender.url + '&userId=123' }]) assert.equal(await w.handle(message, source), null);
  assert.equal(await w.handle({ ...message, userId: 456 }, sender), null);
  await assert.rejects(w.handle({ ...message, action: 'fetch', url: 'https://avatar.roblox.com/v2/avatar/set-wearing-assets', method: 'POST', body: '{}' }, sender), /not supported/);
  assert.equal(await w.handle({ ...message, action: 'accessories', changes: [] }, sender), null);
  userId = 456; await assert.rejects(w.handle(message, sender), /account changed/);
  assert.ok(calls.every(call => call.options.method !== 'POST'), 'The embedded renderer never changes account data');
});
