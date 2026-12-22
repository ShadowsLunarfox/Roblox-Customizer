(function (root) {
  'use strict';
  const C = root.RobloxCustomizerSandboxCore, page = '/src/sandbox/sandbox.html';
  const positive = C.positive;
  const detailCache=new Map(),bundleParts=new Set([17,27,28,29,30,31,48,49,50,51,52,53,54,55,56,78,79]);
  let csrf='';
  const ownershipCache=new Map();
  async function signedInUser(){const user=await json('https://users.roblox.com/v1/users/authenticated',{},8000,'','Sign in to check owned items.');if(!positive(user.id))throw Error('Sign in to check owned items.');return Number(user.id);}
  async function ownedItems(items,userId){
    let index=0,failed=false;const deadline=Date.now()+12000;
    const result=items.map(item=>({...item}));
    await Promise.all(Array.from({length:Math.min(6,result.length)},async()=>{
      while(index<result.length){
        const item=result[index++],key=`${userId}:${item.itemType}:${item.id}`,cached=ownershipCache.get(key);
        if(cached&&cached.expires>Date.now()){item.owned=cached.owned;continue;}
        if(Date.now()>deadline){failed=true;continue;}
        try{
          const owned=await json(`https://inventory.roblox.com/v1/users/${userId}/items/${item.itemType}/${item.id}/is-owned`,{},3500);
          if(typeof owned!=='boolean')throw Error();item.owned=owned;
          ownershipCache.set(key,{owned,expires:Date.now()+30000});
        }catch{failed=true;}
      }
    }));
    while(ownershipCache.size>1000)ownershipCache.delete(ownershipCache.keys().next().value);
    if(failed)throw Error('Could not check item ownership. Please try again.');
    return result;
  }
  function context(sender) {
    try {
      if (sender.id !== chrome.runtime.id || !(sender.frameId > 0)) return false;
      const url = new URL(sender.url), tab = new URL(sender.tab?.url);
      const pathname = root.RobloxCustomizerRoutes?.pathname(tab.pathname) || tab.pathname;
      return url.protocol === 'chrome-extension:' && url.hostname === chrome.runtime.id && url.pathname === page
        && tab.protocol === 'https:' && ['www.roblox.com','roblox.com'].includes(tab.hostname) && /^\/avatar-sandbox\/?$/.test(pathname);
    } catch { return false; }
  }
  async function json(url,options={},timeout=20000,notFound='',unauthorized='Sign in to Roblox to import your avatar.') {
    const init={...options,credentials:'include',redirect:'error',signal:AbortSignal.timeout(timeout)};
    let response = await fetch(url,init);
    if(url==='https://catalog.roblox.com/v1/catalog/items/details'&&options.method==='POST'&&response.status===403&&response.headers.get('x-csrf-token')){
      csrf=response.headers.get('x-csrf-token');await response.body?.cancel().catch(()=>{});
      response=await fetch(url,{...init,headers:{...init.headers,'x-csrf-token':csrf}});
    }
    if (!response.ok) throw Error(notFound && [400,404].includes(response.status) ? notFound : response.status === 401 ? unauthorized : response.status === 429 ? 'Roblox is busy. Please try again shortly.' : 'Could not load sandbox items.');
    return response.json();
  }
  const imageURL = value => { try { const url = new URL(value); return url.protocol === 'https:' && /^(?:[a-z0-9-]+\.)?rbxcdn\.com$/i.test(url.hostname) ? url.href : ''; } catch { return ''; } };
  async function thumbnails(items) {
    const images = {};
    await Promise.all(['Asset','Bundle'].map(async kind => {
      const ids = items.filter(item => item.itemType === kind).map(item => item.id); if (!ids.length) return;
      await Promise.all(Array.from({length:Math.ceil(ids.length/30)},async(_,index)=>{
        const url = new URL(kind === 'Asset' ? 'https://thumbnails.roblox.com/v1/assets' : 'https://thumbnails.roblox.com/v1/bundles/thumbnails');
        url.searchParams.set(kind === 'Asset' ? 'assetIds' : 'bundleIds', ids.slice(index*30,index*30+30).join(',')); url.searchParams.set('size','150x150'); url.searchParams.set('format','Png'); url.searchParams.set('isCircular','false');
        try { for (const item of (await json(url.href)).data || []) if (item.state === 'Completed') images[`${kind}:${item.targetId}`] = imageURL(item.imageUrl); } catch { /* Item names and try-on still work without thumbnails. */ }
      }));
    }));
    return items.map(item => ({...item,imageUrl:images[`${item.itemType}:${item.id}`] || ''}));
  }
  async function search(message) {
    const url = C.catalogQuery(message), assets = new Set(url.searchParams.getAll('AssetTypeIds').map(Number)), bundles = new Set(url.searchParams.getAll('BundleTypeIds').map(Number));
    const ownership=message.ownership||'all',userId=ownership==='all'?0:await signedInUser();
    const items = [], seen = new Set(); let cursor = message.cursor || '';
    // UGC means a marketplace creator other than the Roblox user account.
    // CategoryFilter=CommunityCreations is currently ignored by the API. Check
    // creator metadata instead, and advance through up to three sparse pages.
    for (let page = 0; page < (ownership==='all'?3:1); page++) {
      url.searchParams.set('Cursor',cursor);
      const data = await json(url.href,{},userId?8000:20000), previous = cursor;
      cursor = typeof data.nextPageCursor === 'string' && data.nextPageCursor !== previous ? data.nextPageCursor : '';
      const matches = (data.data || []).filter(item => positive(item.id)
        && (item.itemType === 'Bundle' ? bundles.has(item.bundleType) : item.itemType === 'Asset' && C.wearable.has(item.assetType) && assets.has(item.assetType))
        && (!message.limited || C.catalogLimited(item)) && (!message.source || message.source === 'all' || C.catalogSource(item) === message.source))
        .slice(0,30).map(item => ({id:Number(item.id),itemType:item.itemType,name:String(item.name || item.id).slice(0,200),creator:String(item.creatorName || '').slice(0,100),assetType:item.assetType,limited:C.catalogLimited(item),source:C.catalogSource(item),...C.catalogListing(item)}));
      const checked=userId?await ownedItems(matches,userId):matches;
      for (const item of checked) {if(userId&&item.owned!==(ownership==='owned'))continue;const key=`${item.itemType}:${item.id}`;if(!seen.has(key)){seen.add(key);items.push(item);}}
      if (items.length >= 12 || !cursor || message.source !== 'ugc' && !message.limited) break;
    }
    if(userId&&await signedInUser()!==userId)throw Error('Your Roblox account changed. Reload the editor.');
    return {items:await thumbnails(items),cursor};
  }
  async function resolve(message) {
    if (!positive(message.id) || !['Asset','Bundle'].includes(message.itemType)) throw Error('Enter a Roblox item link or ID.');
    if (message.itemType === 'Asset') {
      const data = await json(`https://economy.roblox.com/v2/assets/${message.id}/details`);
      if (Number(data.AssetId) !== Number(message.id)) throw Error('Could not load sandbox items.');
      return {assets:[C.asset({id:message.id,name:data.Name,assetType:data.AssetTypeId})]};
    }
    const data = await json(`https://catalog.roblox.com/v1/bundles/${message.id}/details`);
    if (Number(data.id) !== Number(message.id)) throw Error('Could not load sandbox items.');
    const assets = (data.items || []).filter(item => item.type === 'Asset' && C.wearable.has(item.assetType)).map(C.asset);
    if (!assets.length) throw Error('This item cannot be worn in the sandbox.');
    return {assets};
  }
  async function details(message){
    if(!Array.isArray(message.ids)||!message.ids.length||message.ids.length>100||!message.ids.every(id=>typeof id==='number'&&positive(id))||message.force!==undefined&&typeof message.force!=='boolean')throw Error('Invalid sandbox search.');
    const ids=[...new Set(message.ids)],missing=ids.filter(id=>message.force===true||!detailCache.has(id)||detailCache.get(id).expires<Date.now());
    const selected=new Map(ids.filter(id=>detailCache.has(id)).map(id=>[id,detailCache.get(id).value]));
    if(missing.length){
      const data=await json('https://catalog.roblox.com/v1/catalog/items/details',{method:'POST',headers:{'Content-Type':'application/json',...(csrf?{'x-csrf-token':csrf}:{})},body:JSON.stringify({items:missing.map(id=>({id,itemType:'Asset'}))})},10000);
      const wanted=new Set(missing),records=new Map();
      for(const item of data.data||[])if(wanted.has(Number(item.id))&&item.itemType==='Asset')records.set(Number(item.id),item);
      const items=missing.map(id=>{const item=records.get(id)||{};return{id,itemType:'Asset',name:String(item.name||id).slice(0,200),assetType:item.assetType,...C.catalogListing(item),purchase:{id,itemType:'Asset'}};});
      const deadline=Date.now()+20000;let index=0;
      await Promise.all(Array.from({length:Math.min(4,items.length)},async()=>{
        while(index<items.length){
          const item=items[index++];if(item.price!==null||!bundleParts.has(item.assetType))continue;
          if(Date.now()>deadline){item.failed=true;continue;}
          try{
            const bundles=await json(`https://catalog.roblox.com/v1/assets/${item.id}/bundles?limit=10&sortOrder=Asc`,{},5000);
            const candidates=(bundles.data||[]).filter(bundle=>positive(bundle.id)&&(bundle.items||[]).some(part=>part.type==='Asset'&&Number(part.id)===item.id)).map(bundle=>{
              const product=bundle.product||{},collectible=bundle.collectibleItemDetail||{};
              const listing=C.catalogListing({price:product.isForSale===true?(product.isFree===true?0:product.priceInRobux):null,priceStatus:product.isForSale===true?'':'OffSale',lowestPrice:collectible.lowestPrice,lowestResalePrice:collectible.lowestResalePrice,hasResellers:collectible.hasResellers,itemRestrictions:collectible.collectibleItemType==='Limited'?['Collectible']:[]});
              return{...listing,purchase:{id:Number(bundle.id),itemType:'Bundle',name:String(bundle.name||bundle.id).slice(0,200)}};
            });
            candidates.sort((a,b)=>(a.price??Infinity)-(b.price??Infinity));
            if(candidates.length)Object.assign(item,candidates[0]);
          }catch{item.failed=true;}
        }
      }));
      for(const item of await thumbnails(items)){selected.set(item.id,item);detailCache.set(item.id,{value:item,expires:Date.now()+(item.failed?15000:120000)});}
      while(detailCache.size>500)detailCache.delete(detailCache.keys().next().value);
    }
    return{items:ids.map(id=>selected.get(id))};
  }
  async function userAvatar(message) {
    const reference=C.userReference(message.reference),notFound='Roblox user not found. Use their username, not their display name.';
    let user;
    if(reference.username){
      const result=await json('https://users.roblox.com/v1/usernames/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usernames:[reference.username],excludeBannedUsers:true})},10000,notFound);
      user=(result.data||[]).find(item=>String(item.requestedUsername||item.name||'').toLowerCase()===reference.username.toLowerCase());
    }else user=await json(`https://users.roblox.com/v1/users/${reference.id}`,{},10000,notFound);
    if(!user||!positive(user.id)||reference.id&&Number(user.id)!==reference.id||user.isBanned===true||typeof user.name!=='string'||!user.name)throw Error(notFound);
    const id=Number(user.id),avatar=await json(`https://avatar.roblox.com/v4/avatar/users/${id}?selectionTypes=0&selectionTypes=1&selectionTypes=2&selectionTypes=3&selectionTypes=4&selectionTypes=5&selectionTypes=6`,{},20000,'This user\'s avatar is unavailable.');
    if(!avatar.avatarModel||!Array.isArray(avatar.avatarModel.assets))throw Error('This user\'s avatar is unavailable.');
    return{avatar,user:{id,name:user.name.slice(0,100),displayName:String(user.displayName||user.name).slice(0,100)}};
  }
  async function handle(message, sender) {
    if (!context(sender)) return null;
    if (message.action === 'search') return search(message);
    if (message.action === 'currency') return root.RobloxCustomizerCurrencyBackground.getRates(false);
    if (message.action === 'resolve') return resolve(message);
    if (message.action === 'details') return details(message);
    if (message.action === 'user-avatar') return userAvatar(message);
    if (message.action === 'avatar') {
      const user = await json('https://users.roblox.com/v1/users/authenticated');
      if (!positive(user.id)) throw Error('Sign in to Roblox to import your avatar.');
      const avatar = await json('https://avatar.roblox.com/v4/avatar?selectionTypes=0&selectionTypes=1&selectionTypes=2&selectionTypes=3&selectionTypes=4&selectionTypes=5&selectionTypes=6');
      const current = await json('https://users.roblox.com/v1/users/authenticated');
      if (current.id !== user.id) throw Error('Your Roblox account changed. Reload the editor.');
      if (!avatar.avatarModel) throw Error('Could not load sandbox items.');
      return {avatar};
    }
    if (message.action === 'fetch') return root.RobloxCustomizerAnimationPreviewBackground.fetchResource(message);
    throw Error('This sandbox request is not supported.');
  }
  chrome.runtime.onMessage.addListener((message,sender,respond) => {
    if (message?.type !== 'rc-avatar-sandbox' || !context(sender)) return;
    handle(message,sender).then(respond,error=>respond({error:error.message})); return true;
  });
  root.RobloxCustomizerSandboxBackground = Object.freeze({context,handle});
})(globalThis);
