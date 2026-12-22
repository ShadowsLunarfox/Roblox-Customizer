(function (root) {
  'use strict';
  const tokens = Object.freeze([
    '--rc-color-scheme','--rc-logo-filter','--rc-glass-color','--rc-foreground-rgb',
    '--rc-text','--rc-text-secondary','--rc-text-muted','--rc-surface','--rc-control-bg',
    '--rc-control-hover','--rc-control-border','--rc-inset-bg','--rc-link','--rc-focus',
    '--rc-success','--rc-error','--rc-accent','--rc-accent-text','--rc-accent-hover',
    '--rc-glass-blur','--rc-glass-opacity','--rc-page-panel-opacity','--rc-surface-opacity',
    '--rc-panel-opacity','--rc-surface-opacity-floor','--rc-backdrop-filter','--rc-website-font'
  ]);
  const flags = ['data-rc-custom-colors','data-rc-disable-transparency','data-rc-disable-blur'];
  function snapshot(doc = document) {
    const style = doc.defaultView.getComputedStyle(doc.body || doc.documentElement);
    return {theme:style.getPropertyValue('--rc-color-scheme').trim() === 'light' ? 'light' : 'dark',
      flags:Object.fromEntries(flags.map(name=>[name,doc.documentElement.hasAttribute(name)])),
      variables:Object.fromEntries(tokens.map(name=>[name,style.getPropertyValue(name).trim()]))};
  }
  function apply(doc, value) {
    if (!value || !['light','dark'].includes(value.theme) || !value.variables || !value.flags) return false;
    if (tokens.some(name=>typeof value.variables[name] !== 'string' || value.variables[name].length > 512 || /url\s*\(|@import|[{};]/i.test(value.variables[name]))) return false;
    doc.body.classList.toggle('light-theme',value.theme === 'light');
    doc.body.classList.toggle('dark-theme',value.theme !== 'light');
    for (const flag of flags) doc.documentElement.toggleAttribute(flag,value.flags[flag] === true);
    // Native theme classes declare their own tokens on body. Inline both roots
    // so the iframe uses the resolved parent palette instead of shadowing it.
    for (const node of [doc.documentElement,doc.body]) for (const name of tokens) {
      const text=value.variables[name];if(text)node.style.setProperty(name,text);else node.style.removeProperty(name);
    }
    return true;
  }
  const api = Object.freeze({tokens,snapshot,apply});
  root.RobloxCustomizerSandboxAppearanceCore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
