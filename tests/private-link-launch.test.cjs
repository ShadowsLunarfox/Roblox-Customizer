const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {test}=require('node:test');
const url='https://www.roblox.com/games/123?privateServerLinkCode=12345678901234567890123456789012';
function environment(){
  const calls=[],navigations=[],reports=[];let listener,disabled=false;
  const control={disabled:false,dataset:{rcPrivatePlaceId:'123',rcPrivateLink:url,rcPrivateLinkId:'saved-1'},getAttribute:()=>null};
  const location={pathname:'/zh-cn/games/123/Game',assign:value=>navigations.push(value)};
  const window={Roblox:{GameLauncher:{joinPrivateGame(...args){calls.push(args);}}}};
  const context=vm.createContext({window,location,URL,URLSearchParams,CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}},document:{documentElement:{hasAttribute:()=>disabled},addEventListener:(name,fn)=>{listener=fn;},dispatchEvent:event=>reports.push(JSON.parse(event.detail))}});
  for(const file of ['src/shared/routes.js','src/pages/games/game-collections-core.js','src/shared/private-link-launch.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context);
  return{calls,navigations,reports,control,window,location,disable:()=>{disabled=true;},click(extra={}){
    const event={isTrusted:true,button:0,target:{closest:()=>control},defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};listener(event);return event;
  }};
}
test('Saved private links launch only on trusted user clicks for the matching game and retain the native private link code',()=>{
  const env=environment();assert.equal(env.click().defaultPrevented,true);assert.deepEqual(env.calls,[[123,undefined,'12345678901234567890123456789012']]);assert.deepEqual(env.navigations,[]);
  for(const event of [{isTrusted:false},{button:1},{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true}]){
    const other=environment();assert.equal(other.click(event).defaultPrevented,false);assert.equal(other.calls.length,0);
  }
  for(const change of [e=>{e.control.disabled=true;},e=>e.disable(),e=>{e.location.pathname='/home';},e=>{e.control.dataset.rcPrivatePlaceId='456';},e=>{e.control.dataset.rcPrivateLink=url.replace('/123?','/456?');},e=>{e.control.dataset.rcPrivateLink='https://attacker.test/games/123?privateServerLinkCode=123456789012';}]){
    const other=environment();change(other);assert.equal(other.click().defaultPrevented,false);assert.equal(other.calls.length,0);
  }
});
test('Prepared share links invoke the native launcher; all startup failures report an error without navigation',async()=>{
  const share=environment();share.control.dataset.rcPrivateLink='https://www.roblox.com/share?code=abcdef1234567890&type=Server';assert.equal(share.click().defaultPrevented,false);assert.equal(share.calls.length,0);
  share.control.dataset.rcPrivateLinkCode='98765432109876543210';assert.equal(share.click().defaultPrevented,true);assert.deepEqual(share.calls,[[123,undefined,'98765432109876543210']]);assert.equal(share.reports[0].ok,true);assert.deepEqual(share.navigations,[]);
  const absent=environment();absent.window.Roblox.GameLauncher={};assert.equal(absent.click().defaultPrevented,true);assert.equal(absent.reports[0].ok,false);assert.deepEqual(absent.navigations,[]);
  const thrown=environment();thrown.window.Roblox.GameLauncher.joinPrivateGame=()=>{throw Error('Unavailable');};assert.equal(thrown.click().defaultPrevented,true);assert.equal(thrown.reports[0].ok,false);assert.deepEqual(thrown.navigations,[]);
  const rejected=environment();rejected.window.Roblox.GameLauncher.joinPrivateGame=()=>Promise.reject(Error('Unavailable'));rejected.click();await new Promise(resolve=>setImmediate(resolve));assert.equal(rejected.reports[0].ok,false);assert.deepEqual(rejected.navigations,[]);
});
