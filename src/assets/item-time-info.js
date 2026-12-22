(globalThis.RobloxCustomizerCompatibility?.runFeature||(fn=>fn()))(()=>{
  'use strict';
  if(globalThis.top&&globalThis.top!==globalThis)return;
  const C=globalThis.RobloxCustomizerItemTimeCore,I=globalThis.RobloxCustomizerI18n,F=globalThis.RobloxCustomizerFeaturePreferences,U=globalThis.RobloxCustomizerToolsUI;
  const enabled=key=>F?F.enabled(key):true,t=(key,values)=>I?.t(key,values)||key;
  const path=()=>globalThis.RobloxCustomizerRoutes?.pathname()||location.pathname;
  const route=()=>location.pathname+location.search+location.hash;
  const cardFor=node=>node.closest('.list-item')||node.closest('.item-card-container, .inventory-item, .inventory-item-card, .item-card');
  const inventoryUser=()=>Number(path().match(/^\/users\/(\d+)\/inventory\/?$/)?.[1]);
  const date=value=>new Intl.DateTimeFormat(I?.locale()||'en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
  const inventoryLabels=new Map();
  let inventory=null,sale=null,queued=false,timer;
  function clearSale(){clearTimeout(timer);timer=null;sale?.root.remove();sale=null;}
  const current=s=>sale===s&&s.root.isConnected&&enabled('showSaleCountdown')&&path()===s.path;
  function tick(s){
    clearTimeout(timer);timer=null;if(!current(s)||!s.deadline||document.hidden)return;
    const value=C.countdown(s.deadline,s.server+(performance.now()-s.started));if(!value)return;
    const clock=[value.hours,value.minutes,value.seconds].map(n=>String(n).padStart(2,'0')).join(':');
    const duration=value.days?t('{days}d {time}',{days:value.days,time:clock}):clock;
    s.countdown.textContent=value.ended?t('Limited-time sale ended'):t('Sale ends in {time}',{time:duration});
    s.end.textContent=t('Ends at {time}',{time:date(s.deadline)});s.end.dateTime=s.deadline;s.root.dataset.ended=String(value.ended);
    if(!value.ended)timer=setTimeout(()=>tick(s),1000);
    else if(!s.expiryChecked)timer=setTimeout(()=>{s.expiryChecked=true;void loadSale(s,true);},1500);
  }
  async function loadSale(s,refresh=false){
    if(!current(s)||s.loading)return;s.loading=true;s.retry.hidden=true;
    try{
      const data=await U.send({type:'rc-item-time',action:'sale',itemId:s.id,itemType:s.type,...(refresh?{refresh:true}:{})});
      if(!current(s))return;
      const deadline=C.timestamp(data.deadline)===null?null:data.deadline;if(deadline!==s.deadline)s.expiryChecked=false;s.deadline=deadline;
      s.server=C.timestamp(data.serverTime)??Date.now();s.started=performance.now();
      s.root.hidden=!s.deadline;if(s.deadline)tick(s);
    }catch{
      if(!current(s))return;s.root.hidden=false;s.countdown.textContent=t('Could not load the sale end time.');s.end.textContent='';s.retry.hidden=false;
    }finally{s.loading=false;}
  }
  function syncSale(){
    const match=path().match(/^\/(catalog|bundles)\/(\d+)(?:\/|$)/);
    if(!enabled('showSaleCountdown')||!match){clearSale();return;}
    const id=Number(match[2]),type=match[1]==='bundles'?'Bundle':'Asset';if(!C.positive(id)){clearSale();return;}
    const host=document.querySelector('#item-info-container-frontend, #item-container .item-details, #item-details, [data-testid="asset-details"]');
    if(!host||host.hasAttribute('data-target-id')&&Number(host.getAttribute('data-target-id'))!==id){clearSale();return;}
    if(sale&&(sale.id!==id||sale.type!==type||sale.path!==path()||!sale.root.isConnected))clearSale();
    const parent=host.querySelector('.item-details-section')||host;
    if(!sale){
      const root=document.createElement('section');root.id='rc-item-sale-timer';root.className='rc-item-sale-timer';root.dataset.rcToolsRoot='';root.dataset.rcI18nIgnore='';root.hidden=true;
      const countdown=document.createElement('span');countdown.className='rc-sale-countdown';root.append(countdown);
      const end=document.createElement('time');root.append(end);
      const retry=document.createElement('button');retry.type='button';retry.textContent=t('Retry');retry.hidden=true;root.append(retry);
      sale={id,type,path:path(),root,countdown,end,retry,loading:false,expiryChecked:false};const s=sale;
      retry.addEventListener('click',()=>void loadSale(s,true));parent.prepend(root);void loadSale(s);
    }else if(sale.root.parentElement!==parent)parent.prepend(sale.root);
  }
  function syncInventory(){
    const userId=inventoryUser();if(inventory?.route!==route())inventory=null;
    const seen=new Set();
    if(userId&&enabled('showInventoryObtainedDates')&&inventory?.userId===userId){
      const scope=document.querySelector('.assets-explorer-main-content, #inventory-container, #inventory-page-container, .inventory-container')||document.querySelector('#content,main');
      for(const link of scope?.querySelectorAll('a[href]')||[]){
        let url;try{url=new URL(link.href,location.href);}catch{continue;}
        if(url.origin!==location.origin&&!(url.protocol==='https:'&&['www.roblox.com','roblox.com','create.roblox.com'].includes(url.hostname)))continue;
        const match=(globalThis.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname).match(/^\/(?:catalog|library|store\/asset)\/(\d+)(?:\/|$)/);if(!match)continue;
        const card=cardFor(link);if(!card||seen.has(card))continue;seen.add(card);
        const identity=card.matches('[data-user-asset-id],[data-userasset-id],[data-collectible-item-instance-id]')?card:card.querySelector('[data-user-asset-id],[data-userasset-id],[data-collectible-item-instance-id]')||card;
        const instanceId=identity.getAttribute('data-user-asset-id')||identity.getAttribute('data-userasset-id')||identity.getAttribute('data-collectible-item-instance-id')||'';
        const serialNumber=Number(card.querySelector('.item-serial-number')?.textContent?.replace(/\D/g,''))||null;
        const value=C.obtained(inventory.rows,Number(match[1]),{instanceId,serialNumber});
        let label=card.querySelector('.rc-inventory-obtained-date');if(!value){label?.remove();inventoryLabels.delete(card);continue;}
        if(!label){label=document.createElement('time');label.className='rc-inventory-obtained-date';label.dataset.rcToolsRoot='';label.dataset.rcI18nIgnore='';(card.querySelector('.item-card-caption')||card).append(label);}
        inventoryLabels.set(card,label);
        label.dateTime=value.date;const text=t('Obtained {time}',{time:date(value.date)});if(label.textContent!==text)label.textContent=text;
        label.title=value.multiple?t('Earliest acquisition among currently held copies.'):date(value.date);
      }
    }
    for(const [card,label]of inventoryLabels)if(!card.isConnected||!label.isConnected||!seen.has(card)){label.remove();inventoryLabels.delete(card);}
  }
  function sync(){queued=false;syncSale();syncInventory();}
  function queue(){if(!queued){queued=true;queueMicrotask(sync);}}
  function preferences(){
    document.dispatchEvent(new CustomEvent('rc-inventory-dates-preference',{detail:enabled('showInventoryObtainedDates')?'enabled':'disabled'}));queue();
  }
  document.addEventListener('rc-inventory-dates',event=>{
    if(!enabled('showInventoryObtainedDates')||typeof event.detail!=='string'||event.detail.length>2*1024*1024)return;
    try{const value=JSON.parse(event.detail);
      if(value.route!==route()||value.userId!==inventoryUser()||!C.positive(value.userId)||!Array.isArray(value.rows)||value.rows.length>3000)return;
      inventory={route:route(),userId:value.userId,rows:value.rows.filter(row=>C.positive(row?.assetId)&&C.timestamp(row.date)!==null).map(row=>({assetId:row.assetId,date:row.date,instanceId:typeof row.instanceId==='string'?row.instanceId:'',serialNumber:C.positive(row.serialNumber)?row.serialNumber:null}))};queue();
    }catch{}
  });
  new MutationObserver(records=>{if(!sale&&!inventoryLabels.size&&!inventoryUser()&&!/^\/(?:catalog|bundles)\/\d+(?:\/|$)/.test(path()))return;if(records.some(r=>!(r.target.nodeType===1?r.target:r.target.parentElement)?.closest('#rc-item-sale-timer,.rc-inventory-obtained-date')))queue();}).observe(document,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['href','data-target-id','data-user-asset-id','data-userasset-id','data-collectible-item-instance-id']});
  F?.onChange(preferences);
  I?.onChange(()=>{if(sale){sale.retry.textContent=t('Retry');tick(sale);}queue();});
  for(const name of ['popstate','hashchange'])addEventListener(name,preferences);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(timer);timer=null;}else if(sale)tick(sale);});
  document.addEventListener('DOMContentLoaded',preferences,{once:true});preferences();
});
