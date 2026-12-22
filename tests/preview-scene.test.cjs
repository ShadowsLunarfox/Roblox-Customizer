const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const scenes=require('../src/assets/animation-preview/preview-scene.js');

test('Preview scenes accept only bundled presets and switching back restores the original theme',()=>{
  const attributes=new Map(),element={hasAttribute:key=>attributes.has(key),getAttribute:key=>attributes.get(key),setAttribute:(key,value)=>attributes.set(key,value),removeAttribute:key=>attributes.delete(key)};
  for(const [value]of scenes.choices){assert.equal(scenes.valid(value),true);assert.equal(scenes.apply(element,value),value);assert.equal(attributes.get('data-rc-preview-scene'),value==='theme'?undefined:value);}
  for(const value of ['https://evil.test/tracker.svg','url(javascript:alert(1))','__proto__','Park','',null,{},1]){assert.equal(scenes.valid(value),false);assert.equal(scenes.apply(element,value),'theme');assert.equal(attributes.size,0);}
  scenes.apply(element,'park');scenes.apply(element,'theme');assert.equal(attributes.size,0);
});

test('Scenery images and styles are packaged locally and contain no executable or remote content',()=>{
  const root=path.resolve(__dirname,'../src/assets/animation-preview'),css=fs.readFileSync(path.join(root,'preview-scenes.css'),'utf8');
  for(const [value]of scenes.choices.filter(([value])=>!['theme','transparent'].includes(value))){
    assert.ok(css.includes(`scenes/${value}.svg`));
    const svg=fs.readFileSync(path.join(root,'scenes',value+'.svg'),'utf8');
    assert.match(svg,/^<svg\s/);assert.match(svg,/<\/svg>\s*$/);assert.ok(Buffer.byteLength(svg)<8000);
    assert.doesNotMatch(svg,/<script|<foreignObject|\bon\w+\s*=|(?:href|src)\s*=|url\(https?:/i);
  }
  assert.doesNotMatch(css,/url\(['"]?https?:/i);
});
