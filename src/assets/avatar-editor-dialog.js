(() => {
  'use strict';
  if (globalThis.RobloxCustomizerAvatarEditor) return;
  const U = globalThis.RobloxCustomizerToolsUI, C = globalThis.RobloxCustomizerAssetCore;
  let E = globalThis.RobloxCustomizerAvatarEditorCore;
  const scenes=globalThis.RobloxCustomizerPreviewScene;
  let state=null,previewScene='theme',sceneVersion=0,pendingScene=null,sceneWrites=Promise.resolve();
  function syncScene(value){sceneVersion++;previewScene=scenes.normalize(value);if(state){state.scene.value=previewScene;send('scene',{scene:previewScene});}}
  chrome.storage.local.get(scenes.key).then(stored=>{if(sceneVersion===0)syncScene(stored[scenes.key]);}).catch(()=>{});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes[scenes.key]){const value=scenes.normalize(changes[scenes.key].newValue);if(pendingScene===null||pendingScene===value){pendingScene=null;syncScene(value);}}});
  const onPage = () => /^\/my\/avatar(?:\/|$)/i.test(globalThis.RobloxCustomizerRoutes?.pathname() || location.pathname);
  function close({ force = false } = {}) {
    if (!state || state.saving && !force) return;
    const s = state; state = null;
    clearTimeout(s.timer); s.frame.remove(); s.root.close(); s.root.remove(); s.focus?.focus?.();
  }
  function send(action, extra = {}) {
    const s = state;
    // A newly appended iframe still has an about:blank document with the page's
    // origin. Wait for its authenticated boot message before addressing it.
    if (!s?.booted || !s.frame.isConnected) return;
    s.frame.contentWindow?.postMessage({ type: 'rc-avatar-editor-control', session: s.session, action, ...extra }, s.origin);
  }
  const snapshot = s => E.copy(Object.fromEntries(s.items.map(item => [item.id, item.values])));
  function remember(s) {
    const next = snapshot(s);
    if (JSON.stringify(next) === JSON.stringify(s.history[s.index])) return;
    s.history.splice(s.index + 1); s.history.push(next);
    if (s.history.length > 60) s.history.shift();
    s.index = s.history.length - 1; update(s);
  }
  function select(s, id) {
    if (!s.items.some(item => item.id === Number(id))) return;
    s.selected = Number(id); renderFields(s); send('select', { assetId: s.selected }); update(s);
  }
  function renderFields(s) {
    const item = s.items.find(item => item.id === s.selected);
    s.list.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.assetId) === s.selected)));
    s.fields.replaceChildren(); s.inputs = {};
    if (!item) return;
    for (const group of E.groups) {
      const fieldset = U.el('fieldset', '', s.fields); U.el('legend', '', fieldset, { position: 'Position', rotation: 'Rotation', scale: 'Scale' }[group]);
      s.inputs[group] = {};
      for (const axis of E.axes) {
        const label = U.el('label', '', fieldset); U.el('span', '', label, axis);
        const input = U.el('input', '', label), bound = item.bounds[group][axis];
        input.type = 'number'; input.required = true; input.step = 'any'; input.min = bound.min; input.max = bound.max; input.value = item.values[group][axis];
        input.setAttribute('aria-label', `${U.t({ position: 'Position', rotation: 'Rotation', scale: 'Scale' }[group])} ${axis}`);
        input.addEventListener('change', () => {
          if (s.saving || !input.reportValidity()) return;
          const next = E.copy(item.values); next[group][axis] = Number(input.value);
          try { item.values = C.refinement(next, item.bounds); send('values', { assetId: item.id, values: item.values }); remember(s); }
          catch (error) { s.status.textContent = U.t(error.message); }
        });
        s.inputs[group][axis] = input;
      }
    }
    U.localize(s.root);
  }
  function update(s) {
    const changed = s.items.filter(item => JSON.stringify(item.values) !== JSON.stringify(item.saved));
    s.apply.disabled = !s.booted || !s.ready || s.saving || !changed.length;
    s.undo.disabled = s.saving || s.index === 0; s.redo.disabled = s.saving || s.index === s.history.length - 1;
    for (const button of s.list.querySelectorAll('button')) {
      const item = s.items.find(item => item.id === Number(button.dataset.assetId));
      button.dataset.changed = String(JSON.stringify(item.values) !== JSON.stringify(item.saved));
      button.disabled = s.saving;
    }
    for (const input of s.fields.querySelectorAll('input')) input.disabled = s.saving;
    s.count.textContent = U.t('{count} unsaved items', { count: changed.length });
  }
  function restore(s, index) {
    s.index = index;
    for (const item of s.items) item.values = E.copy(s.history[index][item.id]);
    renderFields(s); send('draft', { items: s.items.map(item => ({ id: item.id, values: item.values })) }); update(s);
  }
  async function apply(s) {
    for (const input of s.fields.querySelectorAll('input')) if (!input.reportValidity()) return;
    const changes = s.items.filter(item => JSON.stringify(item.values) !== JSON.stringify(item.saved))
      .map(item => ({ assetId: item.id, values: C.refinement(item.values, item.bounds) }));
    if (!s.booted || !s.ready || !changes.length || s.saving) return;
    s.saving = true; update(s); send('active', { active: false }); s.status.textContent = U.t('Saving…');
    try {
      await s.save(changes);
      if (state !== s) return;
      for (const item of s.items) item.saved = E.copy(item.values);
      s.status.textContent = U.t('Saved. Refresh the Roblox page to update its preview.');
    } catch (error) { if (state === s) s.status.textContent = U.t(error.message); }
    finally { if (state === s) { s.saving = false; send('active', { active: !document.hidden }); update(s); } }
  }
  function open({ data, selected, draft, save }) {
    E ||= globalThis.RobloxCustomizerAvatarEditorCore;
    if(!E)return;
    if (state || !onPage() || !data?.assets.some(item => item.bounds)) return;
    const root = U.el('dialog', 'rc-avatar-editor-dialog', document.body);
    root.id = 'rc-avatar-editor-dialog'; root.dataset.rcToolsRoot = ''; root.setAttribute('aria-labelledby', 'rc-avatar-editor-title');
    const header = U.el('header', 'rc-avatar-editor-heading', root);
    const title = U.el('h2', '', header, 'Advanced 3D editor'); title.id = 'rc-avatar-editor-title';
    const exit = U.button(header, 'Close', close); exit.setAttribute('aria-label', U.t('Close'));
    const toolbar = U.el('div', 'rc-avatar-editor-toolbar', root), modes = U.el('div', 'rc-avatar-editor-modes', toolbar);
    const s = { root, save, session: crypto.randomUUID(), selected: Number(selected), mode: 'position', booted: false, ready: false, saving: false, focus: document.activeElement,
      items: data.assets.filter(item => item.bounds).map(item => ({ ...E.copy(item), values: draft?.assetId === item.id ? E.copy(draft.values) : E.values(item.meta), saved: E.values(item.meta) })), inputs: {} };
    state = s;
    for (const [mode, label] of [['position', 'Move'], ['rotation', 'Rotate'], ['scale', 'Scale']]) {
      const button = U.button(modes, label, () => {
        if (s.saving) return;
        s.mode = mode; for (const child of modes.children) child.setAttribute('aria-pressed', String(child === button)); send('mode', { mode });
      });
      button.setAttribute('aria-pressed', String(mode === s.mode));
    }
    s.undo = U.button(toolbar, 'Undo', () => restore(s, s.index - 1)); s.redo = U.button(toolbar, 'Redo', () => restore(s, s.index + 1));
    U.button(toolbar, 'Reset camera', () => send('camera'));
    const sceneLabel=U.el('label','rc-avatar-editor-scene',toolbar);U.el('span','',sceneLabel,'Preview scene');
    s.scene=U.el('select','',sceneLabel);s.scene.id='rc-avatar-editor-scene';scenes.populate(s.scene);s.scene.value=previewScene;
    s.scene.addEventListener('change',()=>{syncScene(s.scene.value);const value=previewScene;pendingScene=value;sceneWrites=sceneWrites.catch(()=>{}).then(()=>chrome.storage.local.set({[scenes.key]:value})).catch(()=>{if(pendingScene===value)pendingScene=null;if(state===s)s.status.textContent=U.t('Could not save preview scene.');});});
    U.button(toolbar, 'Reset selected item', () => { if (s.saving) return; const item = s.items.find(item => item.id === s.selected); item.values = E.copy(item.saved); renderFields(s); send('values', { assetId: item.id, values: item.values }); remember(s); });
    const workspace = U.el('div', 'rc-avatar-editor-workspace', root), viewport = U.el('div', 'rc-avatar-editor-viewport', workspace);
    const url = new URL(chrome.runtime.getURL('src/assets/animation-preview/accessory-editor.html'));
    url.searchParams.set('userId', data.userId); url.searchParams.set('session', s.session);
    s.frame = U.el('iframe', '', viewport); s.frame.title = U.t('Advanced 3D editor'); s.frame.src = url.href;
    s.origin = url.protocol === 'chrome-extension:' ? `${url.protocol}//${url.host}` : url.origin;
    const sidebar = U.el('aside', 'rc-avatar-editor-sidebar', workspace); U.el('h3', '', sidebar, 'Equipped accessory');
    s.list = U.el('div', 'rc-avatar-editor-list', sidebar);
    for (const item of s.items) {
      const button = U.button(s.list, item.name || String(item.id), () => select(s, item.id));
      button.dataset.assetId = item.id; button.dataset.rcI18nIgnore = ''; button.title = `${item.name || ''} (${item.id})`;
    }
    s.fields = U.el('div', 'rc-avatar-editor-fields', sidebar);
    U.el('p', 'rc-tools-hint', sidebar, 'Drag an item or its X/Y/Z handles. Drag the background to orbit; scroll to zoom. Hold Shift to snap.');
    U.el('p', 'rc-tools-hint', sidebar, 'Changes apply to your Roblox avatar only after you select Apply.');
    const footer = U.el('footer', 'rc-avatar-editor-footer', root);
    s.status = U.el('p', 'rc-tools-status', footer, 'Loading 3D editor…'); s.status.setAttribute('role', 'status');
    s.count = U.el('span', '', footer); s.apply = U.button(footer, 'Apply changes', () => apply(s));
    s.apply.className = 'rc-avatar-primary'; U.button(footer, 'Close', close);
    s.history = [snapshot(s)]; s.index = 0;
    select(s, s.items.some(item => item.id === s.selected) ? s.selected : s.items[0].id);
    root.addEventListener('cancel', event => { event.preventDefault(); close(); });
    root.addEventListener('close', () => { if (state === s) close(); });
    root.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey) || event.target.matches('input,textarea,select')) return;
      if (['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); const target = event.shiftKey || event.key.toLowerCase() === 'y' ? s.index + 1 : s.index - 1; if (!s.saving && target >= 0 && target < s.history.length) restore(s, target); }
    });
    globalThis.RobloxCustomizerDialogs?.dismissOnOutside(root, close);
    U.localize(root); root.showModal(); s.timer = setTimeout(() => { if (state === s && !s.ready) s.status.textContent = U.t('Could not load the 3D editor. Close it and try again.'); }, 95000);
  }
  addEventListener('message', event => {
    const s = state, message = event.data;
    if (!s || event.source !== s.frame.contentWindow || event.origin !== s.origin || message?.type !== 'rc-avatar-editor-event' || message.session !== s.session) return;
    if (message.action === 'boot') {
      s.booted = true;
      send('scene',{scene:previewScene});
      send('draft', { items: s.items.map(item => ({ id: item.id, values: item.values })) });
      send('mode', { mode: s.mode }); send('select', { assetId: s.selected });
      send('active', { active: !document.hidden && !s.saving }); update(s);
    } else if (message.action === 'close') close();
    else if (message.action === 'undo' || message.action === 'redo') {
      const index = s.index + (message.action === 'undo' ? -1 : 1);
      if (!s.saving && index >= 0 && index < s.history.length) restore(s, index);
    }
    else if (message.action === 'ready') {
      clearTimeout(s.timer); s.ready = true; s.status.textContent = U.t('3D editor ready.'); update(s);
    } else if (message.action === 'error') {
      s.ready = false; s.status.textContent = U.t('Could not load the 3D editor. Close it and try again.'); update(s);
    } else if (message.action === 'select') select(s, message.assetId);
    else if (message.action === 'change' && !s.saving) {
      const item = s.items.find(item => item.id === message.assetId);
      if (!item) return;
      try { item.values = C.refinement(message.values, item.bounds); }
      catch { return; }
      if (item.id === s.selected) for (const group of E.groups) for (const axis of E.axes) s.inputs[group][axis].value = item.values[group][axis];
      if (message.commit) remember(s); else update(s);
    }
  });
  document.addEventListener('visibilitychange', () => { if (state) send('active', { active: !document.hidden }); });
  addEventListener('popstate', () => { if (!onPage()) close({ force: true }); });
  globalThis.RobloxCustomizerCompatibility?.onBeforeReload(() => close({ force: true }));
  globalThis.RobloxCustomizerAvatarEditor = Object.freeze({ open, close });
})();
