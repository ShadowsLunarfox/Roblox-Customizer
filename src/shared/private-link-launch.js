/* Keep native app launches on the original trusted click in Roblox's page context. */
(globalThis.RobloxCustomizerCompatibility?.runFeature||(fn=>fn()))(()=>{
  'use strict';
  const C=globalThis.RobloxCustomizerGameCollections;
  document.addEventListener('click',event=>{
    if(!event.isTrusted||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey
      ||document.documentElement?.hasAttribute('data-rc-features-disabled'))return;
    const control=event.target?.closest?.('#rc-private-link-collection .rc-private-link-join');
    if(!control||control.disabled||control.getAttribute('aria-disabled')==='true')return;
    const path=globalThis.RobloxCustomizerRoutes?.pathname()||location.pathname;
    const placeId=Number(path.match(/^\/games\/(\d+)(?:\/|$)/)?.[1]);
    if(!C.positive(placeId)||Number(control.dataset.rcPrivatePlaceId)!==placeId)return;
    let url;try{url=new URL(C.privateLink(control.dataset.rcPrivateLink,placeId));}catch{return;}
    const linkCode=url.searchParams.get('privateServerLinkCode')||control.dataset.rcPrivateLinkCode,launcher=window.Roblox?.GameLauncher;
    // Share links are resolved before the button is enabled, keeping the launch on this click.
    if(typeof linkCode!=='string'||!/^[a-z\d_-]{10,200}$/i.test(linkCode))return;
    event.preventDefault();
    const report=ok=>document.dispatchEvent(new CustomEvent('rc-private-link-launch-result',{detail:JSON.stringify({placeId,id:control.dataset.rcPrivateLinkId,ok})}));
    if(typeof launcher?.joinPrivateGame!=='function'){report(false);return;}
    try{const result=launcher.joinPrivateGame(placeId,undefined,linkCode);if(typeof result?.then==='function')result.then(()=>report(true),()=>report(false));else report(true);}
    catch{report(false);}
  },true);
});
