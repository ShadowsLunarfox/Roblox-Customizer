(function(root){
  'use strict';
  const key='rcAvatarPreviewScene';
  const choices=Object.freeze([['theme','Default background'],['transparent','Transparent'],['studio','Photo studio'],['park','Park'],['sunset','Sunset'],['night','Starry night']].map(Object.freeze));
  const allowed=new Set(choices.map(row=>row[0]));
  const valid=value=>typeof value==='string'&&allowed.has(value);
  const normalize=value=>valid(value)?value:'theme';
  function apply(element,value){
    const scene=normalize(value);
    if(scene==='theme'){if(element.hasAttribute('data-rc-preview-scene'))element.removeAttribute('data-rc-preview-scene');}
    else if(element.getAttribute('data-rc-preview-scene')!==scene)element.setAttribute('data-rc-preview-scene',scene);
    return scene;
  }
  function populate(select){
    select.replaceChildren();
    for(const[value,label]of choices){const option=select.ownerDocument.createElement('option');option.value=value;option.textContent=label;select.append(option);}
  }
  const api=Object.freeze({key,choices,valid,normalize,apply,populate});
  root.RobloxCustomizerPreviewScene=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
