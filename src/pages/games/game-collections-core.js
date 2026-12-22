(function(root){
  'use strict';
  const KEY='rcPrivateServerLinks',FORMAT='rolu-private-server-links',MAX_LINKS=300;
  const positive=value=>Number.isSafeInteger(value)&&value>0;
  function privateLink(value,placeId){
    if(typeof value!=='string'||value.length>1500||!positive(placeId))throw Error('Enter a Roblox private server link.');
    let url;try{url=new URL(value.trim());}catch{throw Error('Enter a Roblox private server link.');}
    if(url.protocol!=='https:'||!['www.roblox.com','roblox.com'].includes(url.hostname)||url.port||url.username||url.password)throw Error('Enter a Roblox private server link.');
    const path=root.RobloxCustomizerRoutes?.pathname(url.pathname)||url.pathname;
    if(/^\/share\/?$/i.test(path)&&url.searchParams.get('type')==='Server'&&/^[a-z\d]{16,100}$/i.test(url.searchParams.get('code')||''))return 'https://www.roblox.com/share?'+new URLSearchParams({code:url.searchParams.get('code'),type:'Server'});
    const match=path.match(/^\/games\/(\d+)(?:\/|$)/i),code=url.searchParams.get('privateServerLinkCode');
    if(!match||!positive(Number(match[1]))||!/^[a-z\d_-]{10,200}$/i.test(code||''))throw Error('Enter a Roblox private server link.');
    if(Number(match[1])!==placeId)throw Error('This private server link belongs to another game.');
    return `https://www.roblox.com/games/${placeId}?privateServerLinkCode=${encodeURIComponent(code)}`;
  }
  function entry(value){
    if(!value||typeof value.id!=='string'||!/^[\w-]{1,80}$/.test(value.id)||!positive(value.placeId)
      ||typeof value.name!=='string'||value.name.length>100||!value.name.trim()||typeof value.note!=='string'||value.note.length>500)throw Error('Invalid private server collection.');
    return{id:value.id,placeId:value.placeId,name:value.name.trim(),note:value.note,url:privateLink(value.url,value.placeId)};
  }
  function normalize(value){
    const links=[],seen=new Set();
    for(const raw of Array.isArray(value?.links)?value.links:[]){try{const clean=entry(raw),key=`${clean.placeId}:${clean.url}`;if(seen.has(key)||links.some(l=>l.id===clean.id))continue;seen.add(key);links.push(clean);if(links.length>=MAX_LINKS)break;}catch{}}
    return{version:1,links};
  }
  function merge(value,entries){
    const state=normalize(value);
    for(const raw of entries){const clean=entry(raw),old=state.links.find(l=>l.placeId===clean.placeId&&l.url===clean.url);if(old)Object.assign(old,clean,{id:old.id});else{if(state.links.length>=MAX_LINKS)throw Error('Private server collection is full.');state.links.unshift(clean);}}
    return state;
  }
  function summary(badges,awards,checked){
    const ids=[...new Set(badges.map(b=>b.id))],known=ids.filter(id=>checked.has(id)),earned=known.filter(id=>awards.has(id));
    return{earned:earned.length,total:ids.length,checked:known.length,percent:known.length===ids.length&&ids.length?Math.round(earned.length/ids.length*100):null};
  }
  function thumbnailURL(value){
    try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&/^(?:[a-z0-9-]+\.)*rbxcdn\.com$/i.test(url.hostname)?url.href:'';}catch{return '';}
  }
  const api=Object.freeze({KEY,FORMAT,MAX_LINKS,positive,privateLink,entry,normalize,merge,summary,thumbnailURL});root.RobloxCustomizerGameCollections=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
