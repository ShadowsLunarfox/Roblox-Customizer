const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test');
const C=require('../src/pages/games/game-collections-core.js');
const sender={id:'extension',frameId:0,url:'https://www.roblox.com/games/123/Game'};
function worker(fetch){
  const saved={},callbacks=[];let queue=Promise.resolve();
  const root=vm.createContext({URL,URLSearchParams,AbortSignal,Response,fetch,crypto,RobloxCustomizerGameNotesBackground:{withStorageLock(fn){const next=queue.then(fn);queue=next.catch(()=>{});return next;}},chrome:{runtime:{id:'extension',onMessage:{addListener(fn){callbacks.push(fn)}}},storage:{local:{async get(key){return{[key]:saved[key]}},async set(value){Object.assign(saved,value)}}}}});
  for(const path of ['src/shared/routes.js','src/sandbox/sandbox-core.js','src/pages/games/game-collections-core.js','src/background/game-collections-background.js'])vm.runInContext(fs.readFileSync(path,'utf8'),root);
  return{api:root.RobloxCustomizerGameCollectionsBackground,saved};
}
const link=(extra={})=>({id:'saved-1',placeId:123,name:'Friends',note:'Weekend',url:'https://www.roblox.com/games/123/Game?privateServerLinkCode=12345678901234567890123456789012',...extra});
test('Private server collections accept canonical Roblox links, deduplicate and reject unrelated or executable URLs',()=>{
  assert.equal(C.privateLink(link().url+'&tracking=discard',123),'https://www.roblox.com/games/123?privateServerLinkCode=12345678901234567890123456789012');
  assert.equal(C.privateLink('https://roblox.com/share?code=abcdef1234567890&type=Server',123),'https://www.roblox.com/share?code=abcdef1234567890&type=Server');
  for(const url of ['javascript:alert(1)','https://evil.test/games/123?privateServerLinkCode=123456789012','https://user:secret@roblox.com/games/123?privateServerLinkCode=123456789012','https://www.roblox.com/games/456?privateServerLinkCode=123456789012','https://www.roblox.com/share?code=abcdef1234567890&type=Experience'])assert.throws(()=>C.privateLink(url,123));
  const first=C.merge(null,[link()]),next=C.merge(first,[link({id:'other',name:'Renamed'})]);assert.equal(next.links.length,1);assert.equal(next.links[0].id,'saved-1');assert.equal(next.links[0].name,'Renamed');assert.equal(first.links[0].name,'Friends');
  assert.deepEqual(C.normalize({links:[link({url:'javascript:x'})]}),{version:1,links:[]});
});
test('Badge summaries count unique IDs and keep unchecked awards distinct from missing badges',()=>{
  const list=[{id:1},{id:2},{id:2},{id:3}],awards=new Map([[1,'2026-01-01']]);
  assert.deepEqual(C.summary(list,awards,new Set([1,2])),{earned:1,total:3,checked:2,percent:null});
  assert.equal(C.summary(list,awards,new Set([1,2,3])).percent,33);
});
test('Collection writes are local, scoped to the game, merge duplicates and reject imports atomically',async()=>{
  const w=worker(()=>assert.fail('Bookmark mutations do not use the network'));
  const send=(action,extra={})=>w.api.handle({placeId:123,action,...extra},sender);
  await Promise.all([send('save-link',{entry:link()}),send('save-link',{entry:link({url:'https://www.roblox.com/share?code=abcdef1234567890&type=Server',name:'Second'})})]);
  assert.equal((await send('links')).links.length,2);
  const before=JSON.stringify(w.saved);
  await assert.rejects(send('import-links',{data:{format:C.FORMAT,version:1,links:[link(),link({placeId:456,url:'https://www.roblox.com/games/456?privateServerLinkCode=123456789012'})]}}));assert.equal(JSON.stringify(w.saved),before);
  for(const source of [{...sender,id:'other'},{...sender,frameId:1},{...sender,url:'https://roblox.com.evil.test/games/123'},{...sender,url:'https://www.roblox.com/games/456'}])assert.equal(await w.api.handle({placeId:123,action:'links'},source),null);
  const id=(await send('links')).links[0].id;await send('remove-link',{id});assert.equal((await send('links')).links.length,1);
});
test('Badge pages resolve the actual universe and preserve cursors; awards enforce the authenticated account',async()=>{
  const calls=[];let account=5;
  const w=worker(async(url,options)=>{
    calls.push({url,options});assert.equal(options.redirect,'error');
    if(url.startsWith('https://thumbnails.roblox.com/')){assert.equal(options.credentials,'omit');return Response.json({data:[{targetId:1,state:'Completed',imageUrl:'https://tr.rbxcdn.com/first.png'}]});}
    assert.equal(options.credentials,'include');
    if(url.includes('/places/123/universe'))return Response.json({universeId:999});
    if(url.includes('/universes/999/badges'))return Response.json({data:[{id:1,name:'First',enabled:true},{id:2,name:'Second',enabled:false}],nextPageCursor:new URL(url).searchParams.get('cursor')?'':'page2'});
    if(url.endsWith('/authenticated'))return Response.json({id:account});
    if(url.includes('/users/7/badges/awarded-dates'))return Response.json({data:[{badgeId:2,awardedDate:'2026-01-01'},{badgeId:9999,awardedDate:'ignored'}]});
    if(url.includes('/users/5/badges/awarded-dates'))return Response.json({data:[{badgeId:1,awardedDate:'2026-01-01'}]});
    if(url.endsWith('/usernames/users'))return Response.json({data:[{requestedUsername:'Friend',id:7,name:'Friend',displayName:'A friend'}]});
    assert.fail(url);
  });
  const send=(action,extra={})=>w.api.handle({placeId:123,action,...extra},sender);
  const firstPage=await send('badge-page',{cursor:''});assert.equal(firstPage.cursor,'page2');assert.equal(firstPage.items[0].icon,'https://tr.rbxcdn.com/first.png');assert.equal((await send('badge-page',{cursor:'page2'})).cursor,'');assert.equal(calls.filter(c=>c.url.includes('/universe')&&!c.url.includes('/badges')).length,1);
  assert.equal((await send('badge-user',{reference:'@Friend'})).user.id,7);
  const mine=await send('badge-awards',{ids:[1,2]});assert.equal(mine.accountId,5);assert.equal(mine.awards[0].id,1);
  const other=await send('badge-awards',{ids:[1,2],userId:7,accountId:5});assert.equal(other.awards.length,1);assert.equal(other.awards[0].id,2);
  account=6;await assert.rejects(send('badge-awards',{ids:[1,2],accountId:5}),/account changed/);
  await assert.rejects(send('badge-awards',{ids:['1']}));await assert.rejects(send('badge-page',{cursor:'x'.repeat(2049)}));
  assert.ok(calls.filter(c=>c.options.method).every(c=>c.url==='https://users.roblox.com/v1/usernames/users'),'Only the read-only username lookup uses POST');
});

test('Badge icons are batched, cached, matched by badge ID and optional when thumbnails fail',async()=>{
  const calls=[];let fail=false;
  const w=worker(async(url,options)=>{
    if(url.includes('/places/123/universe'))return Response.json({universeId:999});
    if(url.includes('/universes/999/badges'))return Response.json({data:Array.from({length:60},(_,i)=>({id:i+1,name:'Badge '+(i+1),enabled:true})),nextPageCursor:null});
    const query=new URL(url);assert.equal(query.origin+query.pathname,'https://thumbnails.roblox.com/v1/badges/icons');assert.equal(options.credentials,'omit');
    const ids=query.searchParams.get('badgeIds').split(',').map(Number);calls.push(ids);assert.ok(ids.length<=50);assert.equal(query.searchParams.get('size'),'150x150');
    if(fail)return new Response('',{status:503});
    return Response.json({data:ids.map(id=>({targetId:id,state:id===2?'Pending':'Completed',imageUrl:id===3?'https://rbxcdn.com.attacker.test/icon':id===4?'javascript:bad':`https://tr.rbxcdn.com/${id}.png`})).concat({targetId:999,state:'Completed',imageUrl:'https://tr.rbxcdn.com/not-requested.png'})});
  });
  const request=()=>w.api.handle({placeId:123,action:'badge-page',cursor:''},sender);
  const first=await request();assert.equal(first.items.length,60);assert.equal(calls.length,2);assert.equal(first.items[0].icon,'https://tr.rbxcdn.com/1.png');
  for(const id of [2,3,4])assert.equal(first.items[id-1].icon,'');
  fail=true;const second=await request();assert.equal(second.items.length,60);assert.equal(second.items[0].icon,first.items[0].icon);assert.deepEqual(calls.at(-1),[2,3,4],'Only missing icons are requested again');
  for(const value of ['http://tr.rbxcdn.com/a','https://user:secret@tr.rbxcdn.com/a','https://tr.rbxcdn.com:8443/a','data:image/png;base64,AA'])assert.equal(C.thumbnailURL(value),'');
});
