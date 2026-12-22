(() => {
  'use strict';
  if (globalThis.RobloxCustomizerFeaturePreferences) return;
  const keys = ['showAvatarSandbox', 'showBadgeComparison', 'showPrivateServerLinks', 'showInventoryObtainedDates', 'showSaleCountdown'];
  const listeners = new Set();
  let preferences = {}, ready = false, revision = 0;
  function apply(value) {
    const next = Object.fromEntries(keys.map(key => [key, value?.[key] !== false]));
    const changed = !ready || keys.some(key => next[key] !== preferences[key]);
    preferences = next; ready = true;
    if (changed) for (const listener of listeners) listener();
  }
  function set(value) { revision++; apply(value); }
  globalThis.RobloxCustomizerFeaturePreferences = Object.freeze({
    enabled: key => ready && keys.includes(key) && preferences[key],
    set,
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
  chrome.storage?.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.customBackground) set(changes.customBackground.newValue);
  });
  const initial = revision;
  Promise.resolve(chrome.storage?.local.get('customBackground')).then(result => {
    if (initial === revision) apply(result?.customBackground);
  }).catch(() => { if (initial === revision) apply({}); });
})();
