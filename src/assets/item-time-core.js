(function(root){
  'use strict';
  const positive=value=>Number.isSafeInteger(value)&&value>0;
  function timestamp(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value))return null;
    const time=Date.parse(value);return Number.isFinite(time)?time:null;
  }
  function endpoint(value){
    try{const u=new URL(value);const m=u.pathname.match(/^\/v2\/users\/(\d+)\/inventory(?:\/(\d+))?\/?$/);
      if(u.protocol!=='https:'||u.hostname!=='inventory.roblox.com'||u.port||u.username||u.password||!m||!positive(Number(m[1])))return null;
      return{userId:Number(m[1]),assetTypeId:m[2]?Number(m[2]):0,first:!u.searchParams.get('cursor')};
    }catch{return null;}
  }
  function inventoryRows(data){
    if(!Array.isArray(data?.data)||data.data.length>1000)return null;
    return data.data.filter(row=>positive(row?.assetId)&&timestamp(row.created)!==null).map(row=>({
      assetId:row.assetId,date:new Date(timestamp(row.created)).toISOString(),
      instanceId:positive(row.userAssetId)?String(row.userAssetId):typeof row.collectibleItemInstanceId==='string'?row.collectibleItemInstanceId.slice(0,80):'',
      serialNumber:positive(row.serialNumber)?row.serialNumber:null
    }));
  }
  function obtained(rows,assetId,{instanceId='',serialNumber=null}={}){
    let matches=rows.filter(row=>row.assetId===assetId);
    if(instanceId)matches=matches.filter(row=>row.instanceId===instanceId);
    else if(positive(serialNumber))matches=matches.filter(row=>row.serialNumber===serialNumber);
    if(!matches.length)return null;
    const date=matches.reduce((a,b)=>timestamp(a.date)<timestamp(b.date)?a:b).date;
    return{date,multiple:!instanceId&&!serialNumber&&matches.length>1};
  }
  function countdown(deadline,now){
    const end=timestamp(deadline);if(end===null||!Number.isFinite(now))return null;
    let seconds=Math.max(0,Math.ceil((end-now)/1000));const days=Math.floor(seconds/86400);seconds%=86400;
    const hours=Math.floor(seconds/3600);seconds%=3600;const minutes=Math.floor(seconds/60);seconds%=60;
    return{days,hours,minutes,seconds,ended:end<=now};
  }
  const api=Object.freeze({positive,timestamp,endpoint,inventoryRows,obtained,countdown});
  root.RobloxCustomizerItemTimeCore=api;if(typeof module==='object')module.exports=api;
})(globalThis);
