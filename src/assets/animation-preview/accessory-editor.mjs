import { FLAGS, Authentication, OutfitModel, OutfitRenderer, RBXRenderer, AssetMeta, HumanoidDescriptionWrapper, GetAttachedPart } from './vendor/roavatar-renderer-1.9.12.mjs';
import { builtinAssets } from './vendor/assets.mjs';
import { resetAvatarCamera } from './avatar-camera.mjs';

const E = globalThis.RobloxCustomizerAvatarEditorCore, C = globalThis.RobloxCustomizerAssetCore;
const scenes=globalThis.RobloxCustomizerPreviewScene;
const params = new URL(location.href).searchParams, userId = Number(params.get('userId')), session = params.get('session');
const parentOrigin = new URL(document.referrer || 'https://www.roblox.com').origin;
const viewport = document.querySelector('#viewport'), gizmo = document.querySelector('#gizmo'), selection = document.querySelector('#selection');
const objectURLs = new Set(), pending = new Set(), items = new Map();
let model, outfit, selected = 0, mode = 'position', active = true, disposed = false, rendered = false, drag = null;
let frame = 0, dirty = false, rigDirty = true, viewDirty = true, resizeObserver, loadTimer, lastProjection, changeNotice;
const sceneConnections = [];
const outline = document.querySelector('#outline'), middle = document.querySelector('#move-center');
const handles = E.axes.map(axis => ({ axis, path: gizmo.querySelector(`[data-axis="${axis}"]`), label: gizmo.querySelector(`[data-label="${axis}"]`) }));
const post = (action, extra = {}) => { if (!disposed) parent.postMessage({ type: 'rc-avatar-editor-event', session, action, ...extra }, parentOrigin); };
function request(action, extra = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(cancel); reject(Error('Preview request timed out.')); }, 65000);
    const cancel = () => { clearTimeout(timer); reject(Error('Preview closed.')); }; pending.add(cancel);
    chrome.runtime.sendMessage({ type: 'rc-avatar-editor-preview', userId, action, ...extra }, result => {
      clearTimeout(timer); pending.delete(cancel);
      if (chrome.runtime.lastError || !result || result.error) reject(Error(result?.error || chrome.runtime.lastError?.message || 'Preview unavailable.'));
      else resolve(result);
    });
  });
}
async function resource(url, options = {}) {
  if (disposed) throw Error('Preview closed.');
  const address = new URL(String(url), location.href), local = new URL('./vendor/asset-data/', import.meta.url);
  if (address.protocol === local.protocol && address.host === local.host && address.pathname.startsWith(local.pathname)) return fetch(address.href);
  const builtin = address.hostname === 'assetdelivery.roblox.com' && Object.hasOwn(builtinAssets, address.searchParams.get('id')) ? builtinAssets[address.searchParams.get('id')] : null;
  if (builtin && (options.method || 'GET') === 'GET') return Response.json({ locations: [{ location: new URL(builtin, new URL('./vendor/', import.meta.url)).href }] });
  const data = await request('fetch', { url: String(url), method: options.method || 'GET', body: options.body, headers: Object.fromEntries(new Headers(options.headers)) });
  const encoded = data.base64, bytes = new Uint8Array(encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0));
  let offset = 0;
  for (let start = 0; start < encoded.length; start += 131072) {
    if (disposed) throw Error('Preview closed.');
    const text = atob(encoded.slice(start, start + 131072)); for (let i = 0; i < text.length; i++) bytes[offset++] = text.charCodeAt(i);
    if (start + 131072 < encoded.length) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return new Response(bytes, { status: data.status, headers: { 'content-type': data.mime } });
}
FLAGS.ONLINE_ASSETS = true; FLAGS.USE_WORKERS = false; FLAGS.FETCH_FUNC = resource; FLAGS.API_REQUEST_RETRY = false; FLAGS.GEAR_ENABLED = false; FLAGS.AUDIO_ENABLED = false;
FLAGS.IMAGE_FUNC = async url => { const response = await resource(url); if (!response.ok) throw Error('Texture unavailable.'); const address = URL.createObjectURL(await response.blob()); objectURLs.add(address); return address; };
function vector(x = 0, y = 0, z = 0) { return RBXRenderer.firstScene.camera.position.clone().set(x, y, z); }
function project(point) { const v = point.clone().project(RBXRenderer.firstScene.camera); return { x: (v.x + 1) * viewport.clientWidth / 2, y: (1 - v.y) * viewport.clientHeight / 2, z: v.z }; }
function accessory(id) {
  const humanoid = model?.currentRig?.FindFirstChildOfClass('Humanoid'), description = humanoid?.FindFirstChildOfClass('HumanoidDescription');
  return description ? new HumanoidDescriptionWrapper(description).getAccessoryDescriptionWithId(BigInt(id))?.Prop('Instance') : null;
}
function projection(id) {
  const instance = accessory(id); if (!instance) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, depth = Infinity, count = 0;
  const center = vector();
  for (const [part, description] of RBXRenderer.firstScene.renderDescs) {
    let owner = part; while (owner && owner !== instance) owner = owner.parent;
    if (!owner) continue;
    for (const mesh of description.results || []) {
      const geometry = mesh.geometry; if (!geometry || !mesh.visible) continue;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const box = geometry.boundingBox; if (!box) continue;
      mesh.updateWorldMatrix(true, false);
      center.add(box.min.clone().add(box.max).multiplyScalar(.5).applyMatrix4(mesh.matrixWorld)); count++;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const p = project(vector(x, y, z).applyMatrix4(mesh.matrixWorld)); if (p.z < -1 || p.z > 1) continue;
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); depth = Math.min(depth, p.z);
      }
    }
  }
  if (!count || !Number.isFinite(minX)) return null;
  center.multiplyScalar(1 / count);
  const p = project(center), part = GetAttachedPart(instance, model.currentRig), cf = part?.Prop('CFrame');
  const basis = cf ? { X: cf.rightVector(), Y: cf.upVector(), Z: cf.lookVector().map(v => -v) } : { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
  const vectors = Object.fromEntries(E.axes.map(axis => { const end = project(center.clone().add(vector(...basis[axis]))); return [axis, [end.x - p.x, end.y - p.y]]; }));
  return { id, minX, minY, maxX, maxY, depth, center, point: p, vectors, basis };
}
function paintGizmo() {
  const p = projection(selected); lastProjection = p;
  selection.toggleAttribute('hidden', !p); if (!p) return;
  outline.setAttribute('d', `M${p.minX},${p.minY}H${p.maxX}V${p.maxY}H${p.minX}Z`);
  const radius = Math.max(35, Math.min(90, Math.max(p.maxX - p.minX, p.maxY - p.minY) * .65));
  for (const { axis, path, label } of handles) {
    const direction = p.vectors[axis];
    const length = Math.hypot(...direction), dx = length > 4 ? direction[0] / length : .7, dy = length > 4 ? direction[1] / length : -.7;
    let end = { x: p.point.x + dx * 75, y: p.point.y + dy * 75 }, d;
    if (mode === 'rotation') {
      const others = E.axes.filter(value => value !== axis), a = vector(...p.basis[others[0]]), b = vector(...p.basis[others[1]]);
      const worldRadius = radius / Math.max(1, Math.hypot(...p.vectors[others[0]]), Math.hypot(...p.vectors[others[1]]));
      const points = Array.from({ length: 49 }, (_, i) => project(p.center.clone().addScaledVector(a, Math.cos(i * Math.PI / 24) * worldRadius).addScaledVector(b, Math.sin(i * Math.PI / 24) * worldRadius)));
      d = points.map((value, i) => `${i ? 'L' : 'M'}${value.x},${value.y}`).join(''); end = points[6];
    } else {
      d = `M${p.point.x},${p.point.y}L${end.x},${end.y}`;
      d += mode === 'scale' ? `m-4,-4h8v8h-8Z` : `m${-dx * 11 - dy * 5},${-dy * 11 + dx * 5}L${end.x},${end.y}l${-dx * 11 + dy * 5},${-dy * 11 - dx * 5}`;
    }
    path.setAttribute('d', d); label.setAttribute('x', end.x + 8); label.setAttribute('y', end.y - 8);
  }
  middle.setAttribute('cx', p.point.x); middle.setAttribute('cy', p.point.y);
}
function refreshModel() {
  if (!dirty || !outfit || !model || model.currentlyUpdating) return; dirty = false;
  const next = outfit.clone();
  for (const asset of next.outfit.assets) {
    const item = items.get(asset.id); if (!item) continue;
    if (!asset.meta) asset.meta = new AssetMeta();
    for (const group of E.groups) asset.meta[group] = { ...item.values[group] };
  }
  outfit = next; rigDirty = true; model.setOutfitModel(next);
}
function announceUsableScene() {
  if (rendered || disposed || !model?.currentRig) return;
  // One unrelated failed mesh must not disable every visible accessory. The
  // renderer's onRenderSuccess waits for the entire avatar to compile.
  if (![...items.keys()].some(id => projection(id))) return;
  rendered = true; clearTimeout(loadTimer); post('ready');
}
function tick() {
  frame = 0; if (disposed || !active || document.hidden || !model) return;
  refreshModel();
  // Keep the weld/assembly pass after model updates, without rebuilding every
  // render description while only the camera is moving.
  if (rigDirty && model.currentRig) {
    rigDirty = false; model.currentRig.preRender();
    RBXRenderer.addInstance(model.currentRig, model.auth);
    RBXRenderer.renderer.shadowMap.needsUpdate = true; viewDirty = true;
  }
  // Draw at the display refresh rate. Camera input and object edits no longer
  // share the old 30 Hz gate with expensive avatar-description updates.
  if (viewDirty) { viewDirty = false; RBXRenderer.animateAll(false); paintGizmo(); }
  announceUsableScene(); flushChange();
  frame = requestAnimationFrame(tick);
}
function resume() { if (!frame && !disposed && active && !document.hidden && model) frame = requestAnimationFrame(tick); }
function flushChange() {
  if (!changeNotice) return;
  post('change', changeNotice); changeNotice = null;
}
function valueChange(id, next, commit = false) {
  const item = items.get(id); if (!item) return;
  try { item.values = C.refinement(next, item.bounds); } catch { return; }
  dirty = true; changeNotice = { assetId: id, values: item.values, commit }; resume();
}
function endDrag(event, cancel = false) {
  if (!drag || event && event.pointerId !== drag.pointerId) return;
  const previous = drag; drag = null;
  if (cancel) valueChange(previous.id, previous.values, false);
  else changeNotice = { assetId: previous.id, values: items.get(previous.id).values, commit: true };
  flushChange();
  previous.target.releasePointerCapture?.(previous.pointerId);
  RBXRenderer.firstScene.controls.enabled = true; document.body.removeAttribute('data-dragging');
}
function planePoint(x, y, center, normal) {
  const camera = RBXRenderer.firstScene.camera, origin = camera.position.clone();
  const direction = vector(x / viewport.clientWidth * 2 - 1, 1 - y / viewport.clientHeight * 2, .5).unproject(camera).sub(origin).normalize();
  const denominator = direction.dot(normal);
  return Math.abs(denominator) < 1e-5 ? null : origin.addScaledVector(direction, center.clone().sub(origin).dot(normal) / denominator);
}
function moveDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  let delta;
  if (mode === 'position') delta = drag.axis ? E.axisDelta(dx, dy, drag.vectors[drag.axis]) : E.planeDelta(dx, dy, drag.vectors);
  else if (mode === 'rotation') {
    const normal = vector(...drag.basis[drag.axis || 'Y']);
    const start = planePoint(drag.x, drag.y, drag.worldCenter, normal), end = planePoint(event.clientX, event.clientY, drag.worldCenter, normal);
    if (start && end) {
      const a = start.sub(drag.worldCenter).normalize(), b = end.sub(drag.worldCenter).normalize();
      delta = Math.atan2(normal.dot(a.clone().cross(b)), a.dot(b)) * 180 / Math.PI;
    } else {
      const a = Math.atan2(drag.y - drag.center.y, drag.x - drag.center.x), b = Math.atan2(event.clientY - drag.center.y, event.clientX - drag.center.x);
      delta = Math.atan2(Math.sin(b - a), Math.cos(b - a)) * 180 / Math.PI;
    }
  } else if (drag.axis) {
    const direction = drag.vectors[drag.axis], length = Math.hypot(...direction);
    delta = E.axisDelta(dx, dy, direction.map(value => value / length * 100));
  } else delta = (dx - dy) / 150;
  valueChange(drag.id, E.drag(drag.values, items.get(drag.id).bounds, mode, drag.axis || (mode === 'rotation' ? 'Y' : null), delta, event.shiftKey));
}
document.addEventListener('pointerdown', event => {
  if (!model?.currentRig || !active || event.button !== 0 || drag) return;
  const axis = event.target.getAttribute?.('data-axis'), center = event.target.id === 'move-center';
  let p = lastProjection;
  if (!axis && !center) {
    const candidates = [...items.keys()].map(projection).filter(p => p && event.clientX >= p.minX && event.clientX <= p.maxX && event.clientY >= p.minY && event.clientY <= p.maxY).sort((a, b) => a.depth - b.depth);
    p = candidates[0]; if (!p) return;
    selected = p.id; post('select', { assetId: selected }); paintGizmo();
  }
  if (!p || !items.has(selected)) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const vectors = E.copy(p.vectors);
  if (axis && Math.hypot(...vectors[axis]) < 4) vectors[axis] = [40, -40];
  drag = { id: selected, axis: axis || null, x: event.clientX, y: event.clientY, center: p.point, worldCenter: p.center.clone(), basis: E.copy(p.basis), vectors, values: E.copy(items.get(selected).values), pointerId: event.pointerId, target: event.target };
  RBXRenderer.firstScene.controls.enabled = false; event.target.setPointerCapture?.(event.pointerId); document.body.setAttribute('data-dragging', '');
}, true);
document.addEventListener('pointermove', moveDrag, true);
document.addEventListener('pointerup', event => endDrag(event), true);
document.addEventListener('pointercancel', event => endDrag(event, true), true);
addEventListener('blur', () => endDrag(null, true));
addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); if (drag) endDrag(null, true); else post('close'); }
  else if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
    event.preventDefault(); endDrag(null); post(event.shiftKey || event.key.toLowerCase() === 'y' ? 'redo' : 'undo');
  }
});
addEventListener('message', event => {
  const data = event.data;
  if (event.source !== parent || event.origin !== parentOrigin || data?.type !== 'rc-avatar-editor-control' || data.session !== session) return;
  if (data.action === 'select' && items.has(data.assetId)) { if (selected !== data.assetId) endDrag(null); selected = data.assetId; viewDirty = true; }
  else if (data.action === 'mode' && E.groups.includes(data.mode)) { endDrag(null); mode = data.mode; viewDirty = true; }
  else if (data.action === 'values' || data.action === 'draft') {
    for (const change of data.action === 'values' ? [{ id: data.assetId, values: data.values }] : data.items || []) {
      const item = items.get(change.id); if (!item) continue;
      try { item.values = C.refinement(change.values, item.bounds); dirty = true; } catch { /* Ignore invalid coordinates. */ }
    }
  } else if (data.action === 'camera') { endDrag(null); if(resetAvatarCamera(model,RBXRenderer)){viewDirty=true;resume();} }
  else if(data.action==='scene'&&scenes.valid(data.scene))scenes.apply(document.body,data.scene);
  else if (data.action === 'active') { if (!data.active) endDrag(null); active = data.active === true; if (!active) { cancelAnimationFrame(frame); frame = 0; } else resume(); }
});
async function load() {
  try {
    const data = await request('load'); if (disposed) return;
    for (const item of data.assets) items.set(item.id, { ...item, values: E.values(item.meta) });
    if (!items.size) throw Error('No adjustable accessories.');
    selected = items.keys().next().value;
    RBXRenderer.createLoadingIcon = false;
    if (!await RBXRenderer.fullSetup(true, true, false) || disposed) throw Error('WebGL unavailable.');
    RBXRenderer.setBackgroundTransparent(true); RBXRenderer.renderer?.setPixelRatio?.(Math.min(devicePixelRatio || 1, 1.5));
    // Camera movement does not change lighting or geometry in the shadow map.
    RBXRenderer.renderer.shadowMap.autoUpdate = false;
    // Prime the shadow depth texture even if the first frame precedes the rig.
    // A shadow sampler cannot use the renderer's fallback color texture.
    RBXRenderer.renderer.shadowMap.needsUpdate = true;
    const scene = RBXRenderer.firstScene;
    const invalidateView = () => { viewDirty = true; resume(); };
    scene.controls.addEventListener('change', invalidateView);
    const meshChanged = () => { RBXRenderer.renderer.shadowMap.needsUpdate = true; invalidateView(); };
    sceneConnections.push(scene.compiledRenderDesc.Connect(meshChanged), scene.failedRenderDesc.Connect(meshChanged));
    RBXRenderer.firstScene.wellLitDirectionalLightIntensity *= 2.5;
    viewport.append(RBXRenderer.getRendererElement());
    outfit = new OutfitModel().fromJson(data.avatar); outfit.background = undefined; outfit.emotes.clear();
    for (const type of [48, 50, 51, 52, 53, 54, 55, 61]) outfit.outfit.removeAssetType(type);
    model = new OutfitRenderer(new Authentication(), outfit); model.doCameraUpdateOnLoad = false;
    let initial = true;
    const initialized = () => { if (disposed) return; rigDirty = true; if (initial) { model.centerCamera(); initial = false; } announceUsableScene(); resume(); };
    model.onSuccess.Connect(initialized);
    model.onRenderSuccess.Connect(initialized);
    model.onError.Connect(() => post('error'));
    model.onRenderError.Connect(() => { announceUsableScene(); if (!rendered) post('error'); });
    loadTimer = setTimeout(() => { if (!rendered) post('error'); }, 90000);
    let width = 0, height = 0;
    resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const nextWidth = Math.max(1, viewport.clientWidth), nextHeight = Math.max(1, viewport.clientHeight);
      if (nextWidth !== width || nextHeight !== height) { width = nextWidth; height = nextHeight; RBXRenderer.setRendererSize(width, height); viewDirty = true; }
    });
    resizeObserver.observe(viewport); post('boot'); resume();
  } catch (error) { console.warn('ROLUCustomizer: Could not initialize the 3D accessory editor.', error); post('error'); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { endDrag(null, true); cancelAnimationFrame(frame); frame = 0; } else resume(); });
addEventListener('pagehide', () => {
  disposed = true; cancelAnimationFrame(frame); clearTimeout(loadTimer); resizeObserver?.disconnect(); model?.destroy();
  for (const connection of sceneConnections) connection.Disconnect();
  for (const scene of [...RBXRenderer.scenes]) scene.destroy(); RBXRenderer.renderer?.dispose();
  for (const url of objectURLs) URL.revokeObjectURL(url); for (const cancel of pending) cancel(); pending.clear();
}, { once: true });
void load();
