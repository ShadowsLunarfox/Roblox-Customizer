(() => {
  'use strict';
  if (globalThis.RobloxCustomizerSandboxPage) return;
  const path = '/avatar-sandbox';
  const chromeUI = '#header, .rbx-header, header[role="banner"], #navigation, #left-navigation-container, .left-nav, #chat-container, #chat-main';
  const navigationUI = '#navigation, #left-navigation-container, .left-nav';
  const active = () => (globalThis.RobloxCustomizerRoutes?.pathname() || location.pathname).replace(/\/$/,'') === path;
  const selectionClasses = ['active','selected','current','bg-shift-200'];
  const nativeSelection = new Map();
  const navigationEntries = new Map();
  const features = globalThis.RobloxCustomizerFeaturePreferences;
  const enabled = () => features ? features.enabled('showAvatarSandbox') : true;
  let state, queued = false;
  function syncAvatarSelection(avatar) {
    for(const node of [avatar,avatar.closest('li')].filter(Boolean)){
      let saved=nativeSelection.get(node);
      if(!saved){saved={avatar,classes:new Set(),attributes:new Map()};nativeSelection.set(node,saved);}
      for(const name of selectionClasses)if(node.classList.contains(name)){saved.classes.add(name);node.classList.remove(name);}
      for(const name of ['aria-current','aria-selected','data-state']){
        const value=node.getAttribute(name);
        if(value!==null&&(name==='aria-current'?value!=='false':['true','active','selected','current'].includes(value))){saved.attributes.set(name,value);node.removeAttribute(name);}
      }
    }
  }
  function restoreAvatarSelection() {
    const current=(globalThis.RobloxCustomizerRoutes?.pathname()||location.pathname).replace(/\/$/,'');
    for(const [node,saved]of nativeSelection){
      if(!node.isConnected||!saved.avatar.isConnected)continue;
      const url=new URL(saved.avatar.href,location.href),target=(globalThis.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname).replace(/\/$/,'');
      if(url.origin!==location.origin||target!==current)continue;
      for(const name of saved.classes)node.classList.add(name);
      for(const [name,value]of saved.attributes)if(!node.hasAttribute(name))node.setAttribute(name,value);
    }
    nativeSelection.clear();
  }
  function syncNavigation() {
    if (!enabled()) {
      for (const entry of navigationEntries.values()) entry.row.remove();
      navigationEntries.clear(); restoreAvatarSelection(); return;
    }
    const current=active();if(!current)restoreAvatarSelection();
    const avatars=new Set([...document.querySelectorAll(`${navigationUI.split(', ').map(selector=>selector+' a[href]').join(', ')}`)].filter(link=>{
      try {const url=new URL(link.href,location.href);return url.origin===location.origin&&(globalThis.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname).replace(/\/$/,'')==='/my/avatar';}catch{return false;}
    }));
    for (const [avatar,entry] of navigationEntries) if (!avatars.has(avatar)) {entry.row.remove();navigationEntries.delete(avatar);}
    for(const [node,saved]of nativeSelection)if(!node.isConnected||!avatars.has(saved.avatar))nativeSelection.delete(node);
    for (const avatar of avatars) {
      let entry=navigationEntries.get(avatar);
      if(!entry){
        const nativeRow=avatar.closest('li'),row=nativeRow&&nativeRow.closest(navigationUI)?document.createElement('li'):document.createElement('a');
        const link=row.tagName==='A'?row:document.createElement('a');if(link!==row)row.append(link);
        const cleanClasses=node=>[...node.classList].filter(value=>!selectionClasses.includes(value)).join(' ');
        if(link!==row)row.className=cleanClasses(nativeRow);
        row.setAttribute('data-rc-sandbox-nav','');link.className=cleanClasses(avatar);link.classList.add('rc-sandbox-nav-link');link.href=path;
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linejoin','round');
        const cube=document.createElementNS(svg.namespaceURI,'path');cube.setAttribute('d','M12 3 3.5 7.5v9L12 21l8.5-4.5v-9L12 3ZM3.5 7.5 12 12l8.5-4.5M12 12v9M7.8 5.2l8.5 4.6');svg.append(cube);link.append(svg);
        const nativeLabel=[...avatar.querySelectorAll('span')].find(node=>node.textContent.trim());
        const label=document.createElement('span');label.className=(nativeLabel?.className || '')+' rc-sandbox-nav-label';label.textContent='Model sandbox';link.append(label);
        link.addEventListener('click',event=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();event.stopPropagation();open();});
        entry={row,link,label};navigationEntries.set(avatar,entry);
      }
      const anchor=avatar.closest('li') || avatar;
      if(anchor.nextElementSibling!==entry.row)anchor.after(entry.row);
      if(current)syncAvatarSelection(avatar);
      if(current&&entry.link.getAttribute('aria-current')!=='page')entry.link.setAttribute('aria-current','page');else if(!current&&entry.link.hasAttribute('aria-current'))entry.link.removeAttribute('aria-current');
      globalThis.RobloxCustomizerI18n?.localize(entry.row);
    }
  }
  function restore() {
    if (!state) return;
    const previous = state; state = null; previous.fontVersion++; previous.chromeObserver.disconnect(); previous.panel.remove();
    if (previous.fallback) previous.host.remove();
    for (const restoreContent of previous.content) restoreContent();
    document.title = previous.title;
    document.documentElement?.removeAttribute('data-rc-sandbox-route');
  }
  function preserveContent(host) {
    const content=[];
    function detach(parent) {
      for (const node of [...parent.childNodes]) {
        if (node.nodeType===1) {
          if (node.matches(chromeUI+', script, style, link, template')) continue;
          if (node.querySelector(chromeUI)) { detach(node); continue; }
        }
        if(node.nodeType===1){
          const display=node.style.getPropertyValue('display'),priority=node.style.getPropertyPriority('display'),hidden=node.hidden,inert=node.inert;
          node.style.setProperty('display','none','important');node.hidden=true;node.inert=true;
          content.push(()=>{if(!node.isConnected)return;if(display)node.style.setProperty('display',display,priority);else node.style.removeProperty('display');node.hidden=hidden;node.inert=inert;});
        }else{
          const placeholder=document.createComment('Roblox content');node.replaceWith(placeholder);content.push(()=>{if(placeholder.parentNode)placeholder.replaceWith(node);});
        }
      }
    }
    detach(host);return content;
  }
  function fitChrome(s) {
    if(state!==s||!s.panel.isConnected)return;
    const chromeNodes=new Set(document.querySelectorAll(chromeUI));
    for(const node of s.chromeNodes)if(!chromeNodes.has(node)){s.chromeObserver.unobserve(node);s.chromeNodes.delete(node);}
    for(const node of chromeNodes)if(!s.chromeNodes.has(node)){s.chromeNodes.add(node);s.chromeObserver.observe(node);}
    let top=0,left=0;
    for(const node of document.querySelectorAll('#header, .rbx-header, header[role="banner"]')) {
      const box=node.getBoundingClientRect(),style=getComputedStyle(node);
      if(style.display!=='none'&&style.visibility!=='hidden'&&box.width>innerWidth*.4&&box.top<100&&box.bottom>0&&box.height<Math.min(200,innerHeight*.4))top=Math.max(top,box.bottom);
    }
    for(const node of document.querySelectorAll('#navigation, #left-navigation-container, .left-nav')) {
      const box=node.getBoundingClientRect(),style=getComputedStyle(node);
      if(style.display!=='none'&&style.visibility!=='hidden'&&box.width>0&&box.height>0&&box.left<24&&box.right>0&&box.width<=Math.min(420,innerWidth*.65))left=Math.max(left,box.right);
    }
    for(const [key,value]of [['--rc-sandbox-top',Math.max(12,Math.ceil(top)+12)+'px'],['--rc-sandbox-left',Math.max(16,Math.ceil(left)+12)+'px']])if(s.panel.style.getPropertyValue(key)!==value)s.panel.style.setProperty(key,value);
  }
  async function appearance(s) {
    const core=globalThis.RobloxCustomizerSandboxAppearanceCore;
    if(state!==s||!s.ready||!core)return;
    const value=core.snapshot();value.language=globalThis.RobloxCustomizerI18n?.locale?.();
    const signature=JSON.stringify(value);
    if(signature!==s.appearance){s.appearance=signature;s.frame.contentWindow?.postMessage({type:'rc-sandbox-appearance',session:s.session,action:'apply',appearance:value},s.origin);}
    const fonts=globalThis.RobloxCustomizerFonts,info=fonts?.state();
    if(info?.loading)return;
    const key=document.documentElement.hasAttribute('data-rc-custom-font')&&info?.customFontEnabled&&!info.error?info.fontFileKey:'';
    if(key===s.fontKey)return;
    s.fontKey=key;const version=++s.fontVersion;
    let data=null;
    try{if(key)data=await fonts?.activeFontData?.();}catch{ /* The parent keeps reporting unavailable fonts in its settings. */ }
    if(state!==s||!s.ready||version!==s.fontVersion)return;
    const message={type:'rc-sandbox-appearance',session:s.session,action:'font',key:data?.key||'',bytes:data?.bytes};
    s.frame.contentWindow?.postMessage(message,s.origin,data?.bytes?[data.bytes]:[]);
  }
  function sync() {
    queued = false;
    syncNavigation();
    if (!active()) { restore(); document.documentElement?.removeAttribute('data-rc-sandbox-route'); return; }
    document.documentElement?.setAttribute('data-rc-sandbox-route','');
    if (state?.panel.isConnected && state.enabled === enabled()) { document.title=(globalThis.RobloxCustomizerI18n?.t('Avatar sandbox')||'Avatar sandbox')+' · Roblox';fitChrome(state);void appearance(state); return; }
    restore();
    document.documentElement?.setAttribute('data-rc-sandbox-route','');
    let host = document.querySelector('#content') || document.querySelector('#container-main main, #container-main, main:not(#rc-sandbox-main)');
    let fallback = false;
    if (!host) {
      if (!document.body || document.readyState === 'loading') return;
      host = document.createElement('main'); host.id = 'rc-sandbox-main'; document.body.append(host); fallback = true;
    }
    const content = preserveContent(host);
    const panel = document.createElement('section'); panel.id = 'rc-sandbox-page';
    const back = document.createElement('button'); back.type = 'button'; back.textContent = 'Back to Roblox'; panel.append(back);
    back.addEventListener('click',()=>{
      if (history.state?.rcAvatarSandbox) history.back(); else location.assign('/my/avatar');
    });
    const frame = enabled() ? document.createElement('iframe') : null;
    const session=crypto.randomUUID();
    let origin='';
    if(frame){
      frame.title = 'Avatar sandbox';frame.referrerPolicy='origin';
      frame.src = chrome.runtime.getURL('src/sandbox/sandbox.html') + '?embedded=1&session='+encodeURIComponent(session); panel.append(frame);
      const address=new URL(frame.src);origin=address.origin==='null'?address.protocol+'//'+address.host:address.origin;
    }else{
      const notice=document.createElement('p');notice.className='rc-sandbox-disabled';notice.textContent='Avatar sandbox is disabled in settings.';panel.append(notice);
      const settings=document.createElement('button');settings.type='button';settings.textContent='Open settings';settings.addEventListener('click',()=>globalThis.RobloxCustomizerSettings?.open());panel.append(settings);
    }
    const chromeObserver=new ResizeObserver(()=>{if(state?.panel===panel)fitChrome(state);});
    state = {host,panel,frame,session,origin,enabled:enabled(),ready:false,fontVersion:0,chromeObserver,chromeNodes:new Set(),content,fallback,title:document.title};
    // Keep the sandbox out of avatar wrappers that can have transforms,
    // oversized workspaces or native navigation as siblings of the editor.
    (fallback?host:document.body).append(panel);
    fitChrome(state);
    document.title = (globalThis.RobloxCustomizerI18n?.t('Avatar sandbox') || 'Avatar sandbox') + ' · Roblox';
    globalThis.RobloxCustomizerI18n?.localize(panel);
  }
  function queue() { if (!queued) { queued = true; queueMicrotask(sync); } }
  function open() {
    if (!enabled()) return {opened:false};
    if (!active()) {
      history.pushState({rcAvatarSandbox:true},'',path);
      // Mounting the local page triggers extension observers. A synthetic
      // popstate would also send Roblox's router to a server-side 404 route.
    }
    globalThis.RobloxCustomizerStartup?.syncRoute();
    window.scrollTo({top:0,left:0,behavior:'instant'});
    sync(); return {opened:true};
  }
  globalThis.RobloxCustomizerSandboxPage = Object.freeze({open,path});
  addEventListener('message',event=>{
    const s=state,data=event.data;
    if(!s?.frame||event.source!==s.frame.contentWindow||event.origin!==s.origin||data?.type!=='rc-sandbox-appearance'||data.session!==s.session)return;
    if(data.action==='ready'){s.ready=true;s.appearance='';s.fontKey=undefined;s.fontVersion++;void appearance(s);}
    else if(data.action==='settings'&&s.ready){globalThis.RobloxCustomizerSettings?.open();requestAnimationFrame(()=>document.querySelector('#rc-settings-overlay button[data-rc-settings-category="appearance"]')?.click());}
  });
  addEventListener('popstate',queue);addEventListener('hashchange',queue);
  addEventListener('resize',()=>{if(state)fitChrome(state);});
  document.addEventListener('DOMContentLoaded',queue,{once:true});
  globalThis.RobloxCustomizerI18n?.onChange(queue);
  features?.onChange(queue);
  globalThis.RobloxCustomizerFonts?.onChange(queue);
  new MutationObserver(records=>{if(state&&records.some(record=>record.target===document.documentElement||record.target===document.body||record.target.closest(chromeUI)))queue();}).observe(document,{subtree:true,attributes:true,attributeFilter:['class','style','href','aria-current','aria-selected','data-state','data-rc-custom-colors','data-rc-disable-transparency','data-rc-disable-blur','data-rc-custom-font']});
  new MutationObserver(records=>{
    if(records.some(record=>record.target.closest?.(navigationUI)||[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches(navigationUI)||node.querySelector(navigationUI)))))queue();
    if(active()){
      if(!state?.panel.isConnected||records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches(chromeUI)||node.querySelector(chromeUI)))))queue();
    }else if(state)queue();
  }).observe(document,{childList:true,subtree:true});
  queue();
})();
