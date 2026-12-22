const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');
const source = fs.readFileSync('src/shared/feature-preferences.js', 'utf8');
const keys = ['showAvatarSandbox', 'showBadgeComparison', 'showPrivateServerLinks', 'showInventoryObtainedDates', 'showSaleCountdown'];
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let resolve, reject, changed;
  const pending = new Promise((yes,no) => { resolve=yes; reject=no; });
  const context = vm.createContext({chrome:{storage:{local:{get:()=>pending},onChanged:{addListener:fn=>{changed=fn;}}}}});
  vm.runInContext(source, context);
  return {api:context.RobloxCustomizerFeaturePreferences, resolve, reject,
    change:(value,area='local')=>changed({customBackground:{newValue:value}},area)};
}
test('Feature preferences wait for stored choices, default on for older profiles and notify only on feature changes', async () => {
  const f=fixture();let count=0;const unsubscribe=f.api.onChange(()=>count++);
  assert.ok(keys.every(key=>!f.api.enabled(key)), 'Do not flash disabled features before storage loads');
  f.resolve({customBackground:{showBadgeComparison:false}});await settle();
  assert.equal(f.api.enabled('showBadgeComparison'),false);
  assert.equal(f.api.enabled('showAvatarSandbox'),true);assert.equal(count,1);
  f.change({showBadgeComparison:false,glassBlur:24});assert.equal(count,1);
  f.change({showAvatarSandbox:false,showPrivateServerLinks:false});
  assert.equal(f.api.enabled('showBadgeComparison'),true);assert.equal(count,2);
  f.change(undefined,'sync');assert.equal(count,2);
  unsubscribe();f.change(undefined);assert.ok(keys.every(key=>f.api.enabled(key)));assert.equal(count,2);
});
test('Late initial reads cannot override a user toggle or a change from another tab', async () => {
  for (const viaStorage of [false,true]) {
    const f=fixture();const value=Object.fromEntries(keys.map(key=>[key,false]));
    if(viaStorage)f.change(value);else f.api.set(value);
    f.resolve({customBackground:{}});await settle();
    assert.ok(keys.every(key=>!f.api.enabled(key)));
  }
});
test('Unavailable storage falls back to existing default behavior', async () => {
  const f=fixture();f.reject(Error('Storage unavailable'));await settle();
  assert.ok(keys.every(key=>f.api.enabled(key)));
  assert.equal(f.api.enabled('unknown'),false);
});
