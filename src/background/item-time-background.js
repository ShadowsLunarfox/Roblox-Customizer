(function(root){
  'use strict';
  const C=root.RobloxCustomizerItemTimeCore,cache=new Map();let csrf='',offset=0;
  async function post(url,body){
    const options={method:'POST',credentials:'include',redirect:'error',headers:{'Content-Type':'application/json',...(csrf?{'x-csrf-token':csrf}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)};
    let response=await fetch(url,options);
    if(response.status===403&&response.headers.get('x-csrf-token')){csrf=response.headers.get('x-csrf-token');options.headers['x-csrf-token']=csrf;response=await fetch(url,options);}
    if(!response.ok)throw Error('Could not load the sale end time.');
    const server=Date.parse(response.headers.get('date'));if(Number.isFinite(server))offset=server-Date.now();
    return response.json();
  }
  async function deadline(id,itemType){
    const data=await post('https://catalog.roblox.com/v1/catalog/items/details',{items:[{id,itemType}]});
    const item=data?.data?.find(value=>value.id===id&&value.itemType===itemType);
    if(!item)throw Error('Could not load the sale end time.');
    if(item.isOffSale===true)return null;
    if(C.timestamp(item.offSaleDeadline)!==null)return new Date(C.timestamp(item.offSaleDeadline)).toISOString();
    const collectible=item.collectibleItemId;
    if(typeof collectible==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(collectible)){
      const items=await post('https://apis.roblox.com/marketplace-items/v1/items/details',{itemIds:[collectible]});
      const detail=Array.isArray(items)&&items.find(value=>value.collectibleItemId===collectible&&value.itemTargetId===id&&value.itemTargetType===(itemType==='Asset'?1:2));
      if(detail&&C.timestamp(detail.offSaleDeadline)!==null)return new Date(C.timestamp(detail.offSaleDeadline)).toISOString();
    }
    return null;
  }
  async function handle(message,sender){
    if(sender.id!==chrome.runtime.id||(sender.frameId??0)!==0||!C.positive(message.itemId)||!['Asset','Bundle'].includes(message.itemType)||message.action!=='sale')return null;
    const helper=root.RobloxCustomizerPageContext;
    let url;try{url=helper?.canResolve(sender)?await helper.resolve(sender):new URL(sender.url);}catch{return null;}
    if(!url||url.protocol!=='https:'||!['www.roblox.com','roblox.com'].includes(url.hostname))return null;
    const route=root.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname,match=route.match(/^\/(catalog|bundles)\/(\d+)(?:\/|$)/);
    if(!match||Number(match[2])!==message.itemId||(match[1]==='bundles'?'Bundle':'Asset')!==message.itemType)return null;
    const key=message.itemType+':'+message.itemId;let entry=cache.get(key);
    if(!entry||Date.now()-entry.time>30000||message.refresh===true){
      entry={time:Date.now(),promise:deadline(message.itemId,message.itemType)};cache.set(key,entry);
      entry.promise.catch(()=>{if(cache.get(key)===entry)cache.delete(key);});
      if(cache.size>100)cache.delete(cache.keys().next().value);
    }
    return{deadline:await entry.promise,serverTime:new Date(Date.now()+offset).toISOString()};
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=='rc-item-time')return;
    void handle(message,sender).then(value=>respond(value||{error:'This request does not match the current item page.'}),()=>respond({error:'Could not load the sale end time.'}));return true;
  });
  root.RobloxCustomizerItemTimeBackground=Object.freeze({handle});
})(globalThis);
