const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test');
const C=require('../src/assets/item-time-core.js');
const core=fs.readFileSync('src/assets/item-time-core.js','utf8');
const worker=fs.readFileSync('src/background/item-time-background.js','utf8');
const sender={id:'ext',frameId:0,url:'https://www.roblox.com/zh-cn/catalog/123/Item'};
const message={type:'rc-item-time',action:'sale',itemId:123,itemType:'Asset'};
function background(fetch,extra={}){
  const context=vm.createContext({URL,AbortSignal,Date,fetch,chrome:{runtime:{id:'ext',onMessage:{addListener(){}}}},...extra});
  vm.runInContext(fs.readFileSync('src/shared/routes.js','utf8'),context);vm.runInContext(core,context);vm.runInContext(worker,context);return context.RobloxCustomizerItemTimeBackground;
}
test('Acquisition dates use ownership records and identify individual Limited copies without substituting creation or update metadata',()=>{
  const rows=C.inventoryRows({data:[{assetId:123,userAssetId:111,serialNumber:1,created:'2026-12-01T10:20:30Z',updated:'2099-01-01T00:00:00Z'},
    {assetId:123,userAssetId:222,serialNumber:2,created:'2026-12-05T10:20:30Z'},
    {assetId:456,created:'invalid',updated:'2026-12-01T10:20:30Z'},
    {assetId:789,Created:'2026-01-01T00:00:00Z'},{assetId:0,created:'2026-01-01T00:00:00Z'}]});
  assert.equal(rows.length,2);assert.equal(C.obtained(rows,123,{instanceId:'222'}).date,'2026-12-05T10:20:30.000Z');
  assert.equal(C.obtained(rows,123,{serialNumber:1}).date,'2026-12-01T10:20:30.000Z');
  assert.equal(C.obtained(rows,123,{serialNumber:9}),null);assert.equal(C.obtained(rows,123,{instanceId:'999'}),null);
  assert.equal(C.obtained(rows,123).multiple,true);assert.equal(C.obtained(rows,456),null);
  assert.equal(C.timestamp(null),null);assert.equal(C.timestamp('2026'),null);
  assert.equal(C.endpoint('https://inventory.roblox.com/v2/users/7/inventory/8?cursor=next').first,false);
  for(const url of ['https://inventory.roblox.com.attacker.test/v2/users/7/inventory/8','https://inventory.roblox.com/v2/assets/7/details','http://inventory.roblox.com/v2/users/7/inventory/8'])assert.equal(C.endpoint(url),null);
});
test('Countdowns round up partial seconds, stop at zero and retain days for long sales',()=>{
  const end='2026-12-23T12:00:00Z',now=Date.parse(end);
  assert.deepEqual(C.countdown(end,now-86465001),{days:1,hours:0,minutes:1,seconds:6,ended:false});
  assert.equal(C.countdown(end,now-1).seconds,1);
  assert.deepEqual(C.countdown(end,now+1000),{days:0,hours:0,minutes:0,seconds:0,ended:true});
  assert.equal(C.countdown('bad',now),null);
});
test('Sale times validate the current item, use Roblox deadlines and server time, deduplicate requests, refresh and recover from errors',async()=>{
  let calls=0,deadline='2027-01-01T10:00:00Z',fail=false;
  const w=background(async(url,options)=>{calls++;assert.equal(url,'https://catalog.roblox.com/v1/catalog/items/details');assert.equal(options.credentials,'include');assert.equal(options.redirect,'error');assert.deepEqual(JSON.parse(options.body),{items:[{id:123,itemType:'Asset'}]});
    if(fail)return new Response('',{status:429});return Response.json({data:[{id:123,itemType:'Asset',offSaleDeadline:deadline}]},{headers:{date:'Wed, 23 Dec 2026 10:00:00 GMT'}});});
  const values=await Promise.all([w.handle(message,sender),w.handle(message,sender)]);assert.equal(calls,1);assert.equal(values[0].deadline,deadline.replace('Z','.000Z'));
  assert.ok(Math.abs(Date.parse(values[0].serverTime)-Date.parse('2026-12-23T10:00:00Z'))<1000);
  deadline='2027-02-01T10:00:00Z';assert.equal((await w.handle({...message,refresh:true},sender)).deadline,'2027-02-01T10:00:00.000Z');assert.equal(calls,2);
  fail=true;await assert.rejects(w.handle({...message,refresh:true},sender),/sale end/);fail=false;
  assert.equal((await w.handle(message,sender)).deadline,'2027-02-01T10:00:00.000Z');assert.equal(calls,4,'Failed reads are not cached');
  const before=calls;
  for(const invalid of [{...sender,id:'other'},{...sender,frameId:1},{...sender,url:'https://www.roblox.com/users/7/inventory'},{...sender,url:'https://www.roblox.com/catalog/124/Other'},{...sender,url:'https://attacker.test/catalog/123'}])assert.equal(await w.handle(message,invalid),null);
  assert.equal(await w.handle({...message,itemType:'Bundle'},sender),null);assert.equal(calls,before);
});
test('Collectible sale fallback matches the target and handles CSRF read challenges without treating every Limited item as timed',async()=>{
  const id='12345678-1234-1234-1234-123456789abc';let challenged=false,mode='timed',calls=[];
  const w=background(async(url,options)=>{calls.push({url,options});
    if(url.includes('catalog.roblox.com'))return Response.json({data:[{id:123,itemType:'Asset',collectibleItemId:id,...(mode==='off'?{isOffSale:true}:{})}]});
    assert.equal(url,'https://apis.roblox.com/marketplace-items/v1/items/details');assert.deepEqual(JSON.parse(options.body),{itemIds:[id]});
    if(!challenged){challenged=true;return new Response('',{status:403,headers:{'x-csrf-token':'read-token'}});}
    assert.equal(options.headers['x-csrf-token'],'read-token');
    return Response.json([{collectibleItemId:id,itemTargetId:mode==='wrong'?999:123,itemTargetType:1,...(mode==='timed'?{offSaleDeadline:'2027-01-01T00:00:00Z'}:{})}]);});
  assert.equal((await w.handle(message,sender)).deadline,'2027-01-01T00:00:00.000Z');assert.equal(calls.length,3);
  for(const value of ['wrong','untimed','off']){mode=value;assert.equal((await w.handle({...message,refresh:true},sender)).deadline,null);}
  assert.equal(calls.at(-1).url,'https://catalog.roblox.com/v1/catalog/items/details','Explicitly off-sale items do not get an active countdown');
});
test('Sale time requests resolve the live SPA route instead of the original content-script URL',async()=>{
  const w=background(async()=>Response.json({data:[{id:456,itemType:'Bundle',offSaleDeadline:'2027-01-01T00:00:00Z'}]}),
    {RobloxCustomizerPageContext:{canResolve:()=>true,resolve:async()=>new URL('https://www.roblox.com/ko/bundles/456/Bundle')}});
  assert.equal((await w.handle({...message,itemId:456,itemType:'Bundle'},sender)).deadline,'2027-01-01T00:00:00.000Z');
  assert.equal(await w.handle(message,sender),null);
});
