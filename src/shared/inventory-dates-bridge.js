/* Observe native inventory reads without delaying or changing their responses. */
(globalThis.RobloxCustomizerCompatibility?.runFeature||(fn=>fn()))(()=>{
  'use strict';
  if(globalThis.RobloxCustomizerInventoryDatesBridge)return;
  globalThis.RobloxCustomizerInventoryDatesBridge=true;
  const C=globalThis.RobloxCustomizerItemTimeCore,cache=new Map(),lastRequests=new Map();
  let enabled=true,sequence=0;
  const path=()=>globalThis.RobloxCustomizerRoutes?.pathname()||location.pathname;
  const route=()=>location.pathname+location.search+location.hash;
  const user=()=>Number(path().match(/^\/users\/(\d+)\/inventory\/?$/)?.[1]);
  const originalFetch=globalThis.fetch;
  const emit=value=>document.dispatchEvent(new CustomEvent('rc-inventory-dates',{detail:JSON.stringify({userId:value.userId,assetTypeId:value.assetTypeId,route:value.route,rows:value.rows})}));
  function begin(value){
    const userId=user();if(!userId)return null;const context=C.endpoint(value);if(!context||context.userId!==userId)return null;
    const key=route()+'|'+context.assetTypeId,entry={...context,key,route:route(),url:String(value)};
    lastRequests.delete(key);lastRequests.set(key,entry);if(lastRequests.size>8)lastRequests.delete(lastRequests.keys().next().value);
    if(!enabled){cache.delete(key);return null;}
    if(context.first||!cache.has(key))cache.set(key,{...entry,version:++sequence,rows:[],time:Date.now(),pending:0,complete:false});
    if(cache.size>8)cache.delete(cache.keys().next().value);
    cache.get(key).pending++;
    return{...entry,version:cache.get(key).version};
  }
  function settle(ticket){if(!ticket)return;const value=cache.get(ticket.key);if(value?.version===ticket.version)value.pending=Math.max(0,value.pending-1);}
  function accept(ticket,data){
    if(!enabled||!ticket||ticket.route!==route()||ticket.userId!==user())return;
    const current=cache.get(ticket.key),rows=C.inventoryRows(data);if(!current||current.version!==ticket.version||!rows)return;
    const ids=new Set(current.rows.map(row=>JSON.stringify(row)));
    for(const row of rows){const id=JSON.stringify(row);if(!ids.has(id)){current.rows.push(row);ids.add(id);}}
    current.rows=current.rows.slice(-3000);current.time=Date.now();current.complete=true;emit(current);
  }
  function read(response,ticket){
    if(!ticket)return;if(!response?.ok){settle(ticket);return;}
    // Native pages are small; do not parse unexpectedly large responses.
    if(Number(response.headers?.get('content-length'))>2*1024*1024){settle(ticket);return;}
    try{void response.clone().text().then(text=>{if(text.length<=2*1024*1024)accept(ticket,JSON.parse(text));}).catch(()=>{}).finally(()=>settle(ticket));}catch{settle(ticket);}
  }
  if(typeof originalFetch==='function')globalThis.fetch=function(...args){
    let ticket;try{if(String(args[1]?.method||args[0]?.method||'GET').toUpperCase()==='GET')ticket=begin(typeof args[0]==='string'||args[0] instanceof URL?String(args[0]):args[0]?.url);}catch{}
    let result;try{result=Reflect.apply(originalFetch,this,args);}catch(error){settle(ticket);throw error;}
    if(ticket)void result.then(response=>read(response,ticket)).catch(()=>settle(ticket));
    return result;
  };
  if(globalThis.XMLHttpRequest){
    const proto=XMLHttpRequest.prototype,open=proto.open,send=proto.send,urls=new WeakMap();
    proto.open=function(method,url,...rest){urls.set(this,{url:String(url),get:String(method).toUpperCase()==='GET'});return Reflect.apply(open,this,[method,url,...rest]);};
    proto.send=function(...args){
      const info=urls.get(this),ticket=info?.get?begin(info.url):null;
      if(ticket)this.addEventListener('loadend',()=>{try{if(this.status!==200)return;if(this.responseType==='json')accept(ticket,this.response);else if(!this.responseType||this.responseType==='text'){const text=this.responseText;if(text.length<=2*1024*1024)accept(ticket,JSON.parse(text));}}catch{}finally{settle(ticket);}},{once:true});
      try{return Reflect.apply(send,this,args);}catch(error){settle(ticket);throw error;}
    };
  }
  document.addEventListener('rc-inventory-dates-preference',event=>{enabled=event.detail==='enabled';if(!enabled)return;
    const last=[...lastRequests.values()].reverse().find(value=>value.route===route()&&value.userId===user());
    const cached=last&&cache.get(last.key),fresh=cached?.complete&&Date.now()-cached.time<300000;
    if(fresh)emit(cached);
    // Enabling on an already-loaded inventory needs only its last native page.
    if(!fresh&&!cached?.pending&&typeof originalFetch==='function'){
      if(last){const ticket=begin(last.url);void Reflect.apply(originalFetch,globalThis,[last.url,{credentials:'include'}]).then(response=>read(response,ticket)).catch(()=>{});}
    }
  });
});
