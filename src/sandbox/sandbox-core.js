(function (root) {
  'use strict';
  const key = 'rcAvatarSandboxDraft', presetsKey = 'rcAvatarSandboxPresets';
  const wearable = new Set([2,8,11,12,17,18,19,27,28,29,30,31,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,64,65,66,67,68,69,70,71,72,76,77,78,79,88,89,90]);
  const single = new Set([2,11,12,17,18,19,27,28,29,30,31,48,49,50,51,52,53,54,55,56,76,77,78,79]);
  const colorKeys = ['headColor3','torsoColor3','leftArmColor3','rightArmColor3','leftLegColor3','rightLegColor3'];
  const scaleKeys = ['height','width','head','depth','proportion','bodyType'];
  const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const clone = value => JSON.parse(JSON.stringify(value));
  function reference(value, kind = 'Asset') {
    const text = String(value).trim();
    if (/^\d+$/.test(text) && positive(text)) return { id: Number(text), itemType: kind === 'Bundle' ? 'Bundle' : 'Asset' };
    try {
      const url = new URL(text), match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(catalog|bundles)\/(\d+)(?:\/|$)/i);
      if (url.protocol === 'https:' && ['www.roblox.com','roblox.com'].includes(url.hostname) && !url.username && !url.password && match && positive(match[2]))
        return { id: Number(match[2]), itemType: match[1].toLowerCase() === 'bundles' ? 'Bundle' : 'Asset' };
    } catch { /* A reference must be an ID or a Roblox item URL. */ }
    throw Error('Enter a Roblox item link or ID.');
  }
  function userReference(value) {
    if (typeof value !== 'string' || value.length > 300) throw Error('Enter a Roblox username or profile link.');
    const text = value.trim();
    if (/^@?[a-z\d_]{1,20}$/i.test(text)) return {username:text.replace(/^@/,'')};
    try {
      const url = new URL(/^(?:www\.)?roblox\.com\//i.test(text) ? 'https://' + text : text);
      const match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?users\/(\d+)\/profile\/?$/i);
      if (url.protocol === 'https:' && ['www.roblox.com','roblox.com'].includes(url.hostname) && !url.port && !url.username && !url.password && match && positive(match[1])) return {id:Number(match[1])};
    } catch { /* Only Roblox profile URLs and exact usernames are accepted. */ }
    throw Error('Enter a Roblox username or profile link.');
  }
  function asset(value) {
    const type = Number(value?.assetType?.id ?? value?.assetType);
    if (!positive(value?.id) || !wearable.has(type)) throw Error('This item cannot be worn in the sandbox.');
    const result = { id: Number(value.id), name: String(value.name || value.id).slice(0,200), assetType: { id: type } };
    if (value.supportsHeadShapes === true) result.supportsHeadShapes = true;
    if (value.meta && typeof value.meta === 'object') {
      const meta = {};
      if (Number.isInteger(value.meta.order) && value.meta.order >= 0 && value.meta.order <= 100) meta.order = value.meta.order;
      for (const [group, min, max] of [['position',-10,10],['rotation',-360,360],['scale',.1,5]]) {
        if (!value.meta[group]) continue;
        const axes = {};
        for (const axis of ['X','Y','Z']) {
          const number = value.meta[group][axis] ?? value.meta[group][axis.toLowerCase()];
          if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max) throw Error('Invalid sandbox file.');
          axes[axis] = number;
        }
        meta[group] = axes;
      }
      if (typeof value.meta.headShape === 'string' && value.meta.headShape.length <= 100) meta.headShape = value.meta.headShape;
      if (typeof value.meta.staticFacialAnimation === 'boolean') meta.staticFacialAnimation = value.meta.staticFacialAnimation;
      result.meta = meta;
    }
    return result;
  }
  function blank() {
    return { version: 1, name: 'Sandbox outfit', avatar: { playerAvatarType: 'R15', assets: [], scale: {height:1,width:1,head:1,depth:1,proportion:0,bodyType:0},
      bodyColor3s: {headColor3:'F2C75C',torsoColor3:'5786DA',leftArmColor3:'F2C75C',rightArmColor3:'F2C75C',leftLegColor3:'6C9875',rightLegColor3:'6C9875'} } };
  }
  function normalize(value) {
    if (!value || value.version !== 1 || !value.avatar || !Array.isArray(value.avatar.assets) || value.avatar.assets.length > 100) throw Error('Invalid sandbox file.');
    const result = blank(), avatar = value.avatar;
    if (!['R6','R15'].includes(avatar.playerAvatarType)) throw Error('Invalid sandbox file.');
    result.name = String(value.name || 'Sandbox outfit').slice(0,80); result.avatar.playerAvatarType = avatar.playerAvatarType;
    const ids = new Set();
    result.avatar.assets = avatar.assets.map(item => { const clean = asset(item); if (ids.has(clean.id)) throw Error('Invalid sandbox file.'); ids.add(clean.id); return clean; });
    for (const part of colorKeys) {
      const color = String(avatar.bodyColor3s?.[part] || result.avatar.bodyColor3s[part]).replace(/^#/,'');
      if (!/^[a-f\d]{6}$/i.test(color)) throw Error('Invalid sandbox file.');
      result.avatar.bodyColor3s[part] = color.toUpperCase();
    }
    for (const part of scaleKeys) {
      const number = avatar.scale?.[part] ?? result.avatar.scale[part], min = ['bodyType','proportion'].includes(part) ? 0 : .5;
      if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > (min ? 2 : 1)) throw Error('Invalid sandbox file.');
      result.avatar.scale[part] = number;
    }
    return result;
  }
  function equip(draft, items) {
    const next = normalize(draft);
    for (const value of items) {
      const item = asset(value), type = item.assetType.id;
      if (next.avatar.assets.some(current => current.id === item.id)) continue;
      next.avatar.assets = next.avatar.assets.filter(current => !(single.has(type) && current.assetType.id === type)
        && !([17,79].includes(type) && [17,79,78].includes(current.assetType.id)));
      if (type >= 64 && type <= 77) item.meta = { ...item.meta, order: next.avatar.assets.filter(current => current.meta?.order !== undefined).length + 1 };
      next.avatar.assets.push(item);
    }
    return normalize(next);
  }
  // Catalog v2 accepts repeated type IDs. Keep UI choices and request validation
  // together; legacy CommunityCreations/Collectibles categories no longer work.
  const catalogGroups = {
    11: [[54,'Hats',[8]], [20,'Hair',[41]], [21,'Face accessories',[42]], [22,'Neck accessories',[43]], [23,'Shoulder accessories',[44]], [24,'Front accessories',[45]], [25,'Back accessories',[46]], [26,'Waist accessories',[47]], [5,'Gear',[19]]],
    3: [[58,'T-Shirts',[64]], [59,'Shirts',[65]], [60,'Pants',[66]], [61,'Jackets',[67]], [62,'Sweaters',[68]], [63,'Shorts',[69]], [65,'Dresses & skirts',[72]], [64,'Shoes',[],[3]], [55,'Classic T-Shirts',[2]], [56,'Classic shirts',[11]], [57,'Classic pants',[12]]],
    4: [[37,'Full bodies',[],[1]], [66,'Dynamic heads',[],[4]], [15,'Classic heads',[17]], [10,'Classic faces',[18]]],
    12: [[38,'Animation bundles',[],[2]]]
  };
  const catalogTypes = category => category === 1 ? {assets:[...wearable],bundles:[1,2,3,4]} : category === 12
    ? {assets:[48,49,50,51,52,53,54,55,56],bundles:[2]}
    : {assets:catalogGroups[category].flatMap(row=>row[2]),bundles:catalogGroups[category].flatMap(row=>row[3] || [])};
  function catalogQuery(message) {
    const {keyword,category,cursor='',subcategory=0,source='all',ownership='all',sort=0,period=5,limited=false,onSale=false,minPrice=null,maxPrice=null} = message;
    const price = value => value === null || Number.isInteger(value) && value >= 0 && value <= 2147483647;
    if (typeof keyword !== 'string' || keyword.length > 100 || ![1,3,4,11,12].includes(category)
      || typeof cursor !== 'string' || cursor.length > 2000 || !['all','ugc','roblox'].includes(source) || !['all','owned','unowned'].includes(ownership)
      || ![0,1,2,3,4,5].includes(sort) || ![1,3,4,5].includes(period)
      || typeof limited !== 'boolean' || typeof onSale !== 'boolean' || !price(minPrice) || !price(maxPrice)
      || minPrice !== null && maxPrice !== null && minPrice > maxPrice) throw Error('Invalid sandbox search.');
    const rows = category === 1 ? Object.values(catalogGroups).flat() : catalogGroups[category];
    const row = subcategory === 0 ? null : rows.find(row=>row[0] === subcategory);
    if (subcategory !== 0 && !row) throw Error('Invalid sandbox search.');
    const types = row ? {assets:row[2],bundles:row[3] || []} : catalogTypes(category);
    const url = new URL('https://catalog.roblox.com/v2/search/items/details');
    for (const id of types.assets) url.searchParams.append('AssetTypeIds',String(id));
    for (const id of types.bundles) url.searchParams.append('BundleTypeIds',String(id));
    for (const [key,value] of Object.entries({Keyword:keyword,SortType:sort,Limit:30,IncludeNotForSale:!onSale,Cursor:cursor})) url.searchParams.set(key,String(value));
    if ([1,2].includes(sort)) url.searchParams.set('SortAggregation',String(period));
    if (limited) url.searchParams.set('SalesTypeFilter','2');
    if (source === 'roblox') { url.searchParams.set('CreatorType','1'); url.searchParams.set('CreatorTargetId','1'); }
    if (minPrice !== null) url.searchParams.set('MinPrice',String(minPrice));
    if (maxPrice !== null) url.searchParams.set('MaxPrice',String(maxPrice));
    return url;
  }
  function catalogSource(item) {
    const user = ['User',1].includes(item.creatorType), group = ['Group',2].includes(item.creatorType);
    return positive(item.creatorTargetId) && (user || group) ? user && Number(item.creatorTargetId) === 1 ? 'roblox' : 'ugc' : '';
  }
  const catalogLimited = item => (item.itemRestrictions || []).some(flag=>['Limited','LimitedUnique','Collectible',2,3,9].includes(flag));
  function catalogListing(item) {
    const restrictions = Array.isArray(item.itemRestrictions) ? item.itemRestrictions : [];
    const limitedIcon = restrictions.some(flag=>['LimitedUnique','Collectible',2,9].includes(flag)) ? 'unique' : restrictions.some(flag=>['Limited',3].includes(flag)) ? 'limited' : '';
    const valid = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    const state = String(item.priceStatus || (item.isOffSale===true?'OffSale':'')).replace(/[\s_-]/g,'').toLowerCase();
    const unavailable = ['offsale','notforsale','noresellers'].includes(state);
    const soldOut = !!limitedIcon && item.unitsAvailableForConsumption === 0;
    const primary = !unavailable && !soldOut && valid(item.price) ? item.price : !unavailable && !soldOut && state === 'free' ? 0 : null;
    // Zero resale fields are sentinels, not free offers. An off-sale item's
    // historical listing price must never replace its current reseller price.
    const offers = item.hasResellers !== false && (!unavailable || item.hasResellers === true)
      ? [item.lowestPrice,item.lowestResalePrice].filter(value=>valid(value) && value > 0) : [];
    const resale = limitedIcon && offers.length ? Math.min(...offers) : null;
    const useResale = resale !== null && (primary === null || resale < primary);
    const price = useResale ? resale : primary;
    const priceKind = price !== null ? price === 0 ? 'free' : useResale ? 'resale' : 'sale' : state === 'noresellers' || soldOut && item.hasResellers === false ? 'no-resellers' : unavailable ? 'off-sale' : 'unavailable';
    return {price,priceKind,limitedIcon};
  }
  function equippedTotal(assets,details){
    let total=0,missing=0;const groups=new Map();
    for(const item of assets){
      const info=details.get(Number(item.id)),purchase=info?.purchase;
      const offer=purchase&&positive(purchase.id)&&['Asset','Bundle'].includes(purchase.itemType)?`${purchase.itemType}:${Number(purchase.id)}`:`Asset:${Number(item.id)}`;
      const group=groups.get(offer)||{count:0,price:null};group.count++;
      if(info&&Number.isSafeInteger(info.price)&&info.price>=0)group.price=group.price===null?info.price:Math.min(group.price,info.price);
      groups.set(offer,group);
    }
    for(const group of groups.values())if(group.price===null||!Number.isSafeInteger(total+group.price))missing+=group.count;else total+=group.price;
    return{total,missing};
  }
  const api = Object.freeze({ key, presetsKey, wearable, colorKeys, scaleKeys, positive, reference, userReference, asset, blank, normalize, equip, clone, catalogGroups, catalogQuery, catalogSource, catalogLimited, catalogListing, equippedTotal });
  root.RobloxCustomizerSandboxCore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
