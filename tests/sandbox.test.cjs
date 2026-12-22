const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const C = require('../src/sandbox/sandbox-core.js');
const sender = {id:'test-extension',frameId:1,url:'chrome-extension://test-extension/src/sandbox/sandbox.html?embedded=1',tab:{url:'https://www.roblox.com/avatar-sandbox'}};
function worker(fetch, tabs = {async create(){}}, currency) {
  const w = vm.createContext({URL,AbortController,AbortSignal,Response,TextDecoder,Uint8Array,atob,btoa,setTimeout,clearTimeout,fetch,RobloxCustomizerCurrencyBackground:currency,
    chrome:{runtime:{id:sender.id,getURL:path=>'chrome-extension://test-extension/'+path,onMessage:{addListener(){}}},tabs}});
  for(const file of ['src/sandbox/sandbox-core.js','src/background/animation-preview-background.js','src/background/sandbox-background.js'])vm.runInContext(fs.readFileSync(file,'utf8'),w);
  return w.RobloxCustomizerSandboxBackground;
}
test('Sandbox references and files validate actual wearables, duplicate IDs and bounded appearance data',()=>{
  assert.deepEqual(C.reference('https://www.roblox.com/ja/catalog/123/Hat'),{id:123,itemType:'Asset'});
  assert.deepEqual(C.reference('https://www.roblox.com/bundles/456/Body'),{id:456,itemType:'Bundle'});
  assert.deepEqual(C.reference('456','Bundle'),{id:456,itemType:'Bundle'});
  for(const reference of ['https://roblox.com.evil.test/catalog/123/Hat','javascript:123','https://user:pass@www.roblox.com/catalog/123/Hat','0','9007199254740992'])assert.throws(()=>C.reference(reference));
  let draft=C.equip(C.blank(),[{id:10,name:'Hat',assetType:8},{id:20,name:'Shirt',assetType:11}]);
  draft=C.equip(draft,[{id:30,name:'New shirt',assetType:11},{id:10,name:'Same hat',assetType:8}]);
  assert.deepEqual(draft.avatar.assets.map(item=>item.id),[10,30],'Singleton clothing replaces its type while accessories can stack');
  assert.equal(C.blank().avatar.assets.length,0,'Equipping does not mutate the previous outfit');
  for(const value of [null,{...draft,version:99},{...draft,avatar:{...draft.avatar,playerAvatarType:'Other'}},
    {...draft,avatar:{...draft.avatar,assets:[...draft.avatar.assets,draft.avatar.assets[0]]}},
    {...draft,avatar:{...draft.avatar,scale:{width:Infinity}}},
    {...draft,avatar:{...draft.avatar,bodyColor3s:{headColor3:'invalid'}}},
    {...draft,avatar:{...draft.avatar,assets:[{id:99,assetType:3}]}}])assert.throws(()=>C.normalize(value));
  const layered=C.equip(draft,[{id:40,assetType:67},{id:50,assetType:65}]);
  assert.notEqual(layered.avatar.assets[2].meta.order,layered.avatar.assets[3].meta.order,'Layered clothing receives distinct stack orders');
});
test('Sandbox background trusts only its packaged frame inside the local Roblox sandbox route',async()=>{
  const w=worker(()=>assert.fail('No network requests'));
  for(const source of [{...sender,frameId:0},{...sender,id:'other'},{...sender,url:'https://www.roblox.com/my/avatar'},{...sender,url:'chrome-extension://test-extension/other.html'},{...sender,tab:{url:'https://www.roblox.com/my/avatar'}},{...sender,tab:{url:'https://www.roblox.com.evil.test/avatar-sandbox'}}])assert.equal(await w.handle({action:'search',keyword:'',category:11},source),null);
  for(const message of [{action:'search',keyword:'x',category:999},{action:'resolve',id:0,itemType:'Asset'},{action:'fetch',url:'https://avatar.roblox.com/v2/avatar/set-wearing-assets',method:'POST',body:'{}'},{action:'equip'},{action:'fetch',url:'https://example.com/model'}])await assert.rejects(w.handle(message,sender));
});

test('Sandbox currency requests reuse the existing rate cache only for the authorized local frame',async()=>{
  let calls=0;const snapshot={ok:true,date:'2026-12-22',rates:{USD:1,CNY:7}};
  const w=worker(()=>assert.fail('The sandbox must delegate rate loading'),undefined,{async getRates(force){calls++;assert.equal(force,false);return snapshot;}});
  for(const source of [{...sender,frameId:0},{...sender,url:'chrome-extension://test-extension/other.html'},{...sender,id:'other'},{...sender,tab:{url:'https://evil.test/avatar-sandbox'}}])assert.equal(await w.handle({action:'currency'},source),null);
  assert.equal(calls,0);assert.equal(await w.handle({action:'currency'},sender),snapshot);assert.equal(calls,1);
});
test('Catalog search preserves cursors and resolves complete supported bundles without purchase or avatar writes',async()=>{
  const calls=[],w=worker(async(url,options)=>{
    calls.push({url,options});
    if(url.includes('/search/'))return Response.json({nextPageCursor:'next',data:[{id:10,itemType:'Asset',name:'Hat',assetType:8,itemRestrictions:['Limited'],price:100,unitsAvailableForConsumption:0,hasResellers:true,lowestResalePrice:500},{id:20,itemType:'Bundle',bundleType:1,name:'Body',price:0,priceStatus:'OffSale'},{id:30,itemType:'Asset',assetType:3}]});
    if(url.includes('thumbnails'))return Response.json({data:[{targetId:url.includes('bundle')?20:10,state:'Completed',imageUrl:url.includes('bundle')?'https://evil.test/image':'https://t1.rbxcdn.com/hat.png'}]});
    if(url.includes('/bundles/'))return Response.json({id:20,items:[{id:40,name:'Head',type:'Asset',assetType:79},{id:50,name:'Hair',type:'Asset',assetType:41},{id:60,type:'UserOutfit'},{id:70,type:'Asset',assetType:3}]});
    return Response.json({AssetId:10,AssetTypeId:8,Name:'Hat'});
  });
  const result=await w.handle({action:'search',keyword:'hat & blue',category:1,cursor:'next=1&x=2'},sender);
  assert.equal(result.cursor,'next');assert.equal(result.items.length,2);assert.equal(result.items[0].imageUrl,'https://t1.rbxcdn.com/hat.png');assert.equal(result.items[1].imageUrl,'');
  assert.equal(result.items[0].price,500);assert.equal(result.items[0].priceKind,'resale');assert.equal(result.items[0].limitedIcon,'limited');assert.equal(result.items[1].price,null);assert.equal(result.items[1].priceKind,'off-sale');
  const query=new URL(calls[0].url).searchParams;assert.equal(query.get('Keyword'),'hat & blue');assert.equal(query.get('Cursor'),'next=1&x=2');
  assert.deepEqual(JSON.parse(JSON.stringify((await w.handle({action:'resolve',id:20,itemType:'Bundle'},sender)).assets)).map(item=>item.id),[40,50]);
  assert.equal((await w.handle({action:'resolve',id:10,itemType:'Asset'},sender)).assets[0].assetType.id,8);
  assert.ok(calls.every(call=>!call.options.method&&call.options.redirect==='error'),'Search and resolution only perform reads');
});

test('Catalog filters validate combinations and map wearable categories to the v2 API',()=>{
  for(const [category,rows] of Object.entries(C.catalogGroups))for(const [subcategory,,assets,bundles=[]] of rows){
    const url=C.catalogQuery({keyword:'',category:Number(category),subcategory});
    assert.equal(url.pathname,'/v2/search/items/details');assert.deepEqual(url.searchParams.getAll('AssetTypeIds').map(Number),assets);assert.deepEqual(url.searchParams.getAll('BundleTypeIds').map(Number),bundles);
    assert.ok(assets.every(id=>C.wearable.has(id)));
  }
  const q=C.catalogQuery({keyword:'hat & crown',category:11,subcategory:54,limited:true,source:'roblox',sort:2,period:3,onSale:true,minPrice:0,maxPrice:200,cursor:'page=2&other=1'}).searchParams;
  for(const [key,value]of Object.entries({Keyword:'hat & crown',AssetTypeIds:'8',SalesTypeFilter:'2',CreatorType:'1',CreatorTargetId:'1',SortType:'2',SortAggregation:'3',IncludeNotForSale:'false',MinPrice:'0',MaxPrice:'200',Cursor:'page=2&other=1'}))assert.equal(q.get(key),value);
  assert.equal(C.catalogQuery({keyword:'',category:3,sort:4,period:1}).searchParams.has('SortAggregation'),false,'Price sorting does not send incompatible aggregation');
  for(const values of [{subcategory:56},{subcategory:'54'},{source:'Group'},{sort:6},{period:0},{limited:1},{onSale:'true'},{minPrice:-1},{maxPrice:1.2},{minPrice:100,maxPrice:20},{maxPrice:2147483648},{cursor:1}])assert.throws(()=>C.catalogQuery({keyword:'',category:11,...values}));
  assert.equal(C.catalogSource({creatorType:'User',creatorTargetId:1}),'roblox');
  assert.equal(C.catalogSource({creatorType:'Group',creatorTargetId:1}),'ugc','A group with ID 1 is not the Roblox user');
  assert.equal(C.catalogSource({creatorName:'Roblox'}),'','Names alone cannot identify creators');
});

test('Catalog listings distinguish native limited labels, live prices and unavailable offers',()=>{
  assert.deepEqual(C.catalogListing({price:100}),{price:100,priceKind:'sale',limitedIcon:''});
  assert.deepEqual(C.catalogListing({price:0,priceStatus:'Free'}),{price:0,priceKind:'free',limitedIcon:''});
  assert.deepEqual(C.catalogListing({price:250,itemRestrictions:['Limited'],unitsAvailableForConsumption:0,hasResellers:true,lowestPrice:900,lowestResalePrice:800}),{price:800,priceKind:'resale',limitedIcon:'limited'},'A sold-out limited uses its resale offer instead of its original price');
  assert.deepEqual(C.catalogListing({price:100,itemRestrictions:['Collectible'],unitsAvailableForConsumption:3,hasResellers:true,lowestResalePrice:80}),{price:80,priceKind:'resale',limitedIcon:'unique'},'Collectibles use the same LIMITED U icon as the native catalog');
  assert.deepEqual(C.catalogListing({price:0,priceStatus:'No Resellers',itemRestrictions:['LimitedUnique'],hasResellers:false,unitsAvailableForConsumption:0,lowestResalePrice:0}),{price:null,priceKind:'no-resellers',limitedIcon:'unique'},'Zero resale sentinels must not display as free');
  assert.equal(C.catalogListing({price:500,priceStatus:'Off Sale',lowestPrice:500}).price,null,'Off-sale historical prices are not current offers');
  for(const price of [undefined,null,-1,Infinity,1.1,'100',Number.MAX_SAFE_INTEGER+1])assert.equal(C.catalogListing({price}).price,null);
  assert.equal(C.catalogListing({price:0,itemRestrictions:[9],unitsAvailableForConsumption:5,hasResellers:false,lowestResalePrice:0}).price,0);
  assert.equal(C.catalogListing({price:0,priceStatus:'NoResellers',itemRestrictions:[2],hasResellers:true,lowestResalePrice:150}).price,150);
});

test('UGC and limited filters check actual metadata, advance sparse pages and preserve a usable cursor',async()=>{
  const requests=[],hat=(id,more={})=>({id,itemType:'Asset',assetType:8,creatorType:'User',creatorTargetId:1,itemRestrictions:[],...more});
  const w=worker(async address=>{
    const url=new URL(address);if(url.hostname==='thumbnails.roblox.com')return Response.json({data:[]});
    requests.push(url);const page=url.searchParams.get('Cursor');
    return Response.json(page===''?{nextPageCursor:'page2',data:[hat(10),hat(20,{creatorType:'Group',creatorTargetId:2})]}:page==='page2'?{nextPageCursor:'page3',data:[hat(30,{itemRestrictions:['Limited']})]}:{nextPageCursor:'page4',data:[hat(40,{creatorType:'Group',creatorTargetId:1,itemRestrictions:['Collectible']}),hat(50,{creatorTargetId:42,itemRestrictions:[2]}),hat(60,{assetType:41,creatorTargetId:42,itemRestrictions:['Limited']}),hat(70,{creatorTargetId:42}),hat(80,{creatorTargetId:undefined,itemRestrictions:['Limited']})]});
  });
  const message={action:'search',keyword:'',category:11,subcategory:54,source:'ugc',limited:true,sort:2,period:3,maxPrice:500};
  const result=await w.handle(message,sender);
  assert.deepEqual(Array.from(result.items,item=>item.id),[40,50]);assert.equal(result.cursor,'page4');assert.ok(result.items.every(item=>item.source==='ugc'&&item.limited));
  assert.deepEqual(requests.map(url=>url.searchParams.get('Cursor')),['','page2','page3']);
  assert.ok(requests.every(url=>url.searchParams.get('MaxPrice')==='500'&&url.searchParams.get('SalesTypeFilter')==='2'&&url.searchParams.get('SortAggregation')==='3'));
  requests.length=0;const next=await w.handle({...message,cursor:result.cursor},sender);assert.equal(requests[0].searchParams.get('Cursor'),'page4');assert.equal(next.cursor,'','A repeated cursor stops pagination');
  let count=0;const sparse=worker(async()=>Response.json({data:[],nextPageCursor:'cursor'+(++count)}));
  const empty=await sparse.handle(message,sender);assert.equal(count,3,'Sparse searches are bounded');assert.equal(empty.cursor,'cursor3');
});
test('Importing the current avatar detects account changes and never saves it back',async()=>{
  let auth=0;const calls=[],w=worker(async(url,options)=>{calls.push(url);return Response.json(url.includes('authenticated')?{id:++auth===1?123:456}:{avatarModel:{assets:[]}});});
  await assert.rejects(w.handle({action:'avatar'},sender),/account changed/);assert.equal(calls.length,3);
});

test('Owned catalog filters check assets and bundles, isolate caches by account and never treat failures as unowned',async()=>{
  const calls=[];let userId=5,fail=false;
  const w=worker(async(url,options)=>{
    calls.push(url);
    if(url.endsWith('/authenticated'))return Response.json({id:userId});
    if(url.includes('/search/items/details'))return Response.json({data:[{id:10,itemType:'Asset',name:'Hat',assetType:8},{id:20,itemType:'Bundle',bundleType:1,name:'Body'}],nextPageCursor:'next'});
    if(url.includes('/is-owned'))return fail?Response.json({},{status:403}):Response.json(url.includes('/Asset/')?userId===5:false);
    if(url.includes('thumbnails'))return Response.json({data:[]});assert.fail(url);
  });
  const search=ownership=>w.handle({action:'search',keyword:'',category:1,ownership},sender);
  assert.deepEqual([...(await search('owned')).items].map(i=>i.id),[10]);assert.equal((await search('unowned')).items[0].id,20);
  assert.equal(calls.filter(url=>url.includes('/is-owned')).length,2,'Ownership quotes are cached only for this account');
  userId=6;assert.equal((await search('owned')).items.length,0);assert.equal(calls.filter(url=>url.includes('/is-owned')).length,4);
  userId=7;fail=true;await assert.rejects(search('unowned'),/Could not check item ownership/);
  assert.throws(()=>C.catalogQuery({keyword:'',category:1,ownership:'other'}));
});

test('User avatar references accept exact usernames and Roblox profiles without fetching arbitrary URLs',()=>{
  for(const name of ['Friend_123','@Friend_123','  @Friend_123  '])assert.deepEqual(C.userReference(name),{username:'Friend_123'});
  assert.deepEqual(C.userReference('12345'),{username:'12345'},'Numeric usernames are not silently treated as user IDs');
  for(const url of ['https://www.roblox.com/users/123/profile','https://roblox.com/zh-cn/users/123/profile/?friend=1#about','www.roblox.com/users/123/profile'])assert.deepEqual(C.userReference(url),{id:123});
  for(const value of [null,123,'','Display Name','@','x'.repeat(21),'https://roblox.com.evil.test/users/123/profile','https://evil.test/users/123/profile','http://roblox.com/users/123/profile','https://a:b@roblox.com/users/123/profile','https://roblox.com:444/users/123/profile','https://roblox.com/users/0/profile','https://roblox.com/users/9007199254740992/profile','https://roblox.com/users/123/profile/other','https://roblox.com/catalog/123','javascript:123'])assert.throws(()=>C.userReference(value));
});

test('User avatar lookup resolves public usernames or profile IDs and only reads their current outfit',async()=>{
  const calls=[],avatar={avatarModel:{assets:[{id:10,name:'Hat',assetType:{id:8}}],playerAvatarType:'R15'}};
  const w=worker(async(url,options)=>{
    calls.push({url,options});
    if(url==='https://users.roblox.com/v1/usernames/users')return Response.json({data:[{requestedUsername:'Friend_123',id:123,name:'Friend_123',displayName:'My friend'}]});
    if(url==='https://users.roblox.com/v1/users/123')return Response.json({id:123,name:'Friend_123',displayName:'My friend',isBanned:false});
    assert.equal(url,'https://avatar.roblox.com/v4/avatar/users/123?selectionTypes=0&selectionTypes=1&selectionTypes=2&selectionTypes=3&selectionTypes=4&selectionTypes=5&selectionTypes=6');return Response.json(avatar);
  });
  for(const reference of ['@Friend_123','https://www.roblox.com/ja/users/123/profile']){
    const result=await w.handle({action:'user-avatar',reference},sender);
    assert.deepEqual(JSON.parse(JSON.stringify(result)),{avatar,user:{id:123,name:'Friend_123',displayName:'My friend'}});
  }
  assert.deepEqual(JSON.parse(calls[0].options.body),{usernames:['Friend_123'],excludeBannedUsers:true});
  assert.ok(calls.every(call=>call.options.redirect==='error'&&(!call.options.method||call.url==='https://users.roblox.com/v1/usernames/users'&&call.options.method==='POST')));
  const before=calls.length;
  assert.equal(await w.handle({action:'user-avatar',reference:'Friend_123'},{...sender,frameId:0}),null);
  await assert.rejects(w.handle({action:'user-avatar',reference:'https://evil.test/'},sender));assert.equal(calls.length,before);
  for(const data of [{data:[]},{data:[{requestedUsername:'Other',id:123,name:'Other'}]},{data:[{requestedUsername:'Friend_123',id:0,name:'Friend_123'}]}])await assert.rejects(worker(async()=>Response.json(data)).handle({action:'user-avatar',reference:'Friend_123'},sender),/user not found/);
  for(const data of [{id:999,name:'Other'},{id:123,name:'Friend_123',isBanned:true}])await assert.rejects(worker(async()=>Response.json(data)).handle({action:'user-avatar',reference:'https://roblox.com/users/123/profile'},sender),/user not found/);
  await assert.rejects(worker(async()=>Response.json({},{status:404})).handle({action:'user-avatar',reference:'https://roblox.com/users/123/profile'},sender),/user not found/);
  let requests=0;await assert.rejects(worker(async()=>Response.json(++requests===1?{id:123,name:'Friend_123'}:{})).handle({action:'user-avatar',reference:'https://roblox.com/users/123/profile'},sender),/avatar is unavailable/);
});

test('Equipped totals count a bundle once and keep unknown prices separate from free items',()=>{
  const assets=[1,2,3,4,5].map(id=>({id})),details=new Map([
    [1,{price:75,purchase:{id:1,itemType:'Asset'}}],
    [2,{price:175,purchase:{id:99,itemType:'Bundle'}}],
    [3,{price:175,purchase:{id:99,itemType:'Bundle'}}],
    [4,{price:0,purchase:{id:4,itemType:'Asset'}}]
  ]);
  assert.deepEqual(C.equippedTotal(assets,details),{total:250,missing:1});
  assert.deepEqual(C.equippedTotal(assets.filter(item=>item.id!==1),details),{total:175,missing:1});
  assert.deepEqual(C.equippedTotal([],details),{total:0,missing:0});
  details.set(3,{price:null,purchase:{id:99,itemType:'Bundle'}});assert.deepEqual(C.equippedTotal(assets,details),{total:250,missing:1},'A known bundle quote covers its other equipped parts');
  details.set(5,{price:Number.MAX_SAFE_INTEGER,purchase:{id:5,itemType:'Asset'}});assert.deepEqual(C.equippedTotal(assets,details),{total:250,missing:1},'Totals never silently lose integer precision');
});

test('Equipped metadata batches reads, retries the CSRF challenge, resolves bundle prices and caches results',async()=>{
  const calls=[];let challenged=false;
  const w=worker(async(url,options)=>{
    calls.push({url,options});
    if(url.endsWith('/v1/catalog/items/details')){
      if(!challenged){challenged=true;return Response.json({},{status:403,headers:{'x-csrf-token':'fixture-token'}});}
      return Response.json({data:[{id:10,itemType:'Asset',assetType:8,name:'Hat',price:75},{id:20,itemType:'Asset',assetType:28,name:'Arm',isOffSale:true},{id:21,itemType:'Asset',assetType:29,name:'Other arm',isOffSale:true}]});
    }
    if(url.includes('/assets/')&&url.includes('/bundles?'))return Response.json({data:[{id:99,name:'Body bundle',items:[{id:20,type:'Asset'},{id:21,type:'Asset'}],product:{isForSale:true,priceInRobux:175,isFree:false}}]});
    if(url.includes('thumbnails'))return Response.json({data:[10,20,21].map(id=>({targetId:id,state:'Completed',imageUrl:`https://t1.rbxcdn.com/${id}.png`}))});
    assert.fail('Unexpected endpoint '+url);
  });
  const result=await w.handle({action:'details',ids:[10,20,21,404]},sender),map=new Map(result.items.map(item=>[item.id,item]));
  assert.equal(map.get(10).price,75);assert.equal(map.get(20).purchase.itemType,'Bundle');assert.equal(map.get(20).purchase.id,99);assert.equal(map.get(20).price,175);assert.equal(map.get(21).imageUrl,'https://t1.rbxcdn.com/21.png');
  assert.deepEqual(C.equippedTotal([10,20,21,404].map(id=>({id})),map),{total:250,missing:1});
  const posts=calls.filter(call=>call.options.method==='POST');assert.equal(posts.length,2);assert.equal(posts[1].options.headers['x-csrf-token'],'fixture-token');
  assert.deepEqual(JSON.parse(posts[1].options.body).items,[10,20,21,404].map(id=>({id,itemType:'Asset'})));
  assert.ok(calls.every(call=>call.options.redirect==='error'&&call.options.credentials==='include'));
  const count=calls.length;await w.handle({action:'details',ids:[20,21]},sender);assert.equal(calls.length,count,'Cached prices do not refetch on each repaint');
  assert.equal(await w.handle({action:'details',ids:[10]},{...sender,frameId:0}),null);
  for(const ids of [[],[0],['10'],Array.from({length:101},(_,i)=>i+1)])await assert.rejects(w.handle({action:'details',ids},sender));
  assert.ok(calls.every(call=>call.options.method!=='POST'||call.url==='https://catalog.roblox.com/v1/catalog/items/details'),'The only POST is the fixed read-only metadata endpoint');
});
