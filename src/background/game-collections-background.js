(function(root){
  'use strict';
  const C=root.RobloxCustomizerGameCollections,users=root.RobloxCustomizerSandboxCore;
  const universeCache=new Map(),badgeIconCache=new Map();let storageQueue=Promise.resolve();
  async function json(url,options={}){
    const response=await fetch(url,{...options,credentials:'include',redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error(response.status===401?'Sign in to view badge progress.':'Could not load badge progress. Please try again.');
    return response.json();
  }
  async function context(sender,placeId){
    if(sender.id!==chrome.runtime.id||(sender.frameId??0)!==0||!C.positive(placeId))return false;
    try{
      const helper=root.RobloxCustomizerPageContext,url=helper?.canResolve(sender)?await helper.resolve(sender):new URL(sender.url);
      if(!url||url.protocol!=='https:'||!['www.roblox.com','roblox.com'].includes(url.hostname))return false;
      return Number((root.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname).match(/^\/games\/(\d+)(?:\/|$)/)?.[1])===placeId;
    }catch{return false;}
  }
  async function user(reference){
    const ref=users.userReference(reference);let value;
    if(ref.id)value=await json(`https://users.roblox.com/v1/users/${ref.id}`);
    else{const result=await json('https://users.roblox.com/v1/usernames/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usernames:[ref.username],excludeBannedUsers:true})});value=(result.data||[]).find(v=>String(v.requestedUsername||v.name||'').toLowerCase()===ref.username.toLowerCase());}
    if(!value||!C.positive(Number(value.id))||ref.id&&Number(value.id)!==ref.id||value.isBanned||typeof value.name!=='string')throw Error('Roblox user not found. Use their username, not their display name.');
    return{id:Number(value.id),name:value.name.slice(0,100),displayName:String(value.displayName||value.name).slice(0,100)};
  }
  async function badgeIcons(items){
    const ids=[...new Set(items.map(item=>item.id))],missing=ids.filter(id=>!badgeIconCache.has(id)||Date.now()-badgeIconCache.get(id).time>300000);
    const batches=[];for(let start=0;start<missing.length;start+=50)batches.push(missing.slice(start,start+50));
    await Promise.all(batches.map(async batch=>{
      try{
        const url=new URL('https://thumbnails.roblox.com/v1/badges/icons');url.search=new URLSearchParams({badgeIds:batch.join(','),size:'150x150',format:'Png',isCircular:'false'});
        const response=await fetch(url.href,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4000)});if(!response.ok)return;
        const data=await response.json();for(const item of Array.isArray(data?.data)?data.data:[]){
          const icon=C.thumbnailURL(item?.imageUrl);if(batch.includes(item?.targetId)&&item.state==='Completed'&&icon)badgeIconCache.set(item.targetId,{icon,time:Date.now()});
        }
      }catch{ /* Missing thumbnails must not prevent badge progress from loading. */ }
    }));
    while(badgeIconCache.size>2000)badgeIconCache.delete(badgeIconCache.keys().next().value);
    return items.map(item=>({...item,icon:badgeIconCache.get(item.id)?.icon||''}));
  }
  async function badges(message){
    if(typeof message.cursor!=='string'||message.cursor.length>2048)throw Error('Invalid badge request.');
    let universeId=universeCache.get(message.placeId);
    if(!universeId){const data=await json(`https://apis.roblox.com/universes/v1/places/${message.placeId}/universe`);if(!C.positive(data.universeId))throw Error('Could not load badge progress. Please try again.');universeId=data.universeId;universeCache.set(message.placeId,universeId);if(universeCache.size>100)universeCache.delete(universeCache.keys().next().value);}
    const url=new URL(`https://badges.roblox.com/v1/universes/${universeId}/badges`);url.search=new URLSearchParams({limit:100,sortOrder:'Asc',cursor:message.cursor});
    const data=await json(url.href);if(!Array.isArray(data.data))throw Error('Invalid badge request.');
    const items=data.data.filter(b=>C.positive(b.id)).map(b=>({id:b.id,name:String(b.name||b.id).slice(0,200),enabled:b.enabled!==false}));
    if(data.nextPageCursor&&data.nextPageCursor===message.cursor)throw Error('Could not load badge progress. Please try again.');
    const cursor=typeof data.nextPageCursor==='string'?data.nextPageCursor:'';
    return{items:await badgeIcons(items),cursor};
  }
  async function awards(message){
    if(!Array.isArray(message.ids)||!message.ids.length||message.ids.length>100||!message.ids.every(C.positive)
      ||message.userId!==undefined&&!C.positive(message.userId)||message.accountId!==undefined&&!C.positive(message.accountId))throw Error('Invalid badge request.');
    const account=await json('https://users.roblox.com/v1/users/authenticated');
    if(!C.positive(account.id))throw Error('Sign in to view badge progress.');
    if(message.accountId&&message.accountId!==account.id)throw Error('Your Roblox account changed. Reload the editor.');
    const target=message.userId||account.id,ids=[...new Set(message.ids)],found=[];
    for(let offset=0;offset<ids.length;offset+=50){
      const batch=ids.slice(offset,offset+50),data=await json(`https://badges.roblox.com/v1/users/${target}/badges/awarded-dates?badgeIds=${batch.join(',')}`);
      if(!Array.isArray(data.data))throw Error('Could not load badge progress. Please try again.');
      for(const item of data.data)if(batch.includes(item.badgeId))found.push({id:item.badgeId,date:typeof item.awardedDate==='string'?item.awardedDate:null});
    }
    const after=await json('https://users.roblox.com/v1/users/authenticated');if(after.id!==account.id)throw Error('Your Roblox account changed. Reload the editor.');
    return{accountId:account.id,userId:target,checked:ids,awards:found};
  }
  async function links(message){
    const run=async()=>{
      const saved=await chrome.storage.local.get(C.KEY);let state=C.normalize(saved[C.KEY]);
      if(message.action==='links')return{links:state.links.filter(l=>l.placeId===message.placeId)};
      if(message.action==='save-link'){
        const item=C.entry({...message.entry,id:crypto.randomUUID(),placeId:message.placeId});state=C.merge(state,[item]);
      }else if(message.action==='remove-link'){
        if(typeof message.id!=='string')throw Error('Invalid private server collection.');
        state.links=state.links.filter(l=>l.placeId!==message.placeId||l.id!==message.id);
      }else if(message.action==='import-links'){
        const data=message.data;if(data?.format!==C.FORMAT||data.version!==1||!Array.isArray(data.links)||!data.links.length||data.links.length>100)throw Error('Invalid private server collection.');
        const entries=data.links.map(v=>C.entry({...v,id:crypto.randomUUID()}));if(entries.some(v=>v.placeId!==message.placeId))throw Error('This private server link belongs to another game.');
        state=C.merge(state,entries);
      }else throw Error('Invalid private server collection.');
      await chrome.storage.local.set({[C.KEY]:state});return{links:state.links.filter(l=>l.placeId===message.placeId)};
    };
    // Use the same lock as settings Reset so a late bookmark write cannot undo it.
    if(root.RobloxCustomizerGameNotesBackground)return root.RobloxCustomizerGameNotesBackground.withStorageLock(run);
    const result=storageQueue.then(run);storageQueue=result.catch(()=>{});return result;
  }
  async function handle(message,sender){
    if(!await context(sender,message.placeId))return null;
    if(message.action==='badge-page')return badges(message);
    if(message.action==='badge-user')return{user:await user(message.reference)};
    if(message.action==='badge-awards')return awards(message);
    return links(message);
  }
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(message?.type!=='rc-game-collections')return;
    handle(message,sender).then(result=>respond(result?{ok:true,...result}:{ok:false,error:'This tool is unavailable.'}),error=>respond({ok:false,error:error.message}));return true;
  });
  root.RobloxCustomizerGameCollectionsBackground=Object.freeze({handle});
})(globalThis);
