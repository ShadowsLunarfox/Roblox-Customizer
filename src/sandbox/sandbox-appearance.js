(() => {
  'use strict';
  const params=new URL(location.href).searchParams, embedded=params.get('embedded')==='1';
  if(!embedded)return;
  document.body.classList.add('embedded');
  const session=params.get('session');
  if(!session || session.length>100 || parent===window)return;
  let origin;
  try{origin=new URL(document.referrer).origin;}catch{return;}
  let font=null,fontVersion=0,fontKey='',closed=false;
  const post=action=>parent.postMessage({type:'rc-sandbox-appearance',session,action},origin);
  async function applyFont(data) {
    const version=++fontVersion;
    if(!data.key){if(font)document.fonts.delete(font);font=null;fontKey='';document.documentElement.removeAttribute('data-rc-custom-font');return;}
    if(data.key===fontKey)return;
    if(!(data.bytes instanceof ArrayBuffer)||!data.bytes.byteLength||data.bytes.byteLength>32*1024*1024)return;
    try{
      const face=await new FontFace('Roblox Customizer Local',data.bytes,{display:'swap'}).load();
      if(closed||version!==fontVersion)return;
      if(font)document.fonts.delete(font);font=face;fontKey=data.key;document.fonts.add(face);
      document.documentElement.setAttribute('data-rc-custom-font','');
    }catch{if(version===fontVersion){if(font)document.fonts.delete(font);font=null;fontKey='';document.documentElement.removeAttribute('data-rc-custom-font');}}
  }
  addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==parent||event.origin!==origin||data?.type!=='rc-sandbox-appearance'||data.session!==session)return;
    if(data.action==='apply'){
      if(globalThis.RobloxCustomizerSandboxAppearanceCore?.apply(document,data.appearance)&&['en','zh-CN','zh-TW','id','ja','th','ko'].includes(data.appearance.language))globalThis.RobloxCustomizerI18n?.setLanguage(data.appearance.language);
    }
    else if(data.action==='font')void applyFont(data);
  });
  globalThis.RobloxCustomizerSandboxAppearance=Object.freeze({openSettings(){post('settings');}});
  addEventListener('pagehide',()=>{closed=true;fontVersion++;if(font)document.fonts.delete(font);},{once:true});
  post('ready');
})();
