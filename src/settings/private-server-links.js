(() => {
  'use strict';
  const C=globalThis.RobloxCustomizerGameCollections,I=globalThis.RobloxCustomizerI18n;
  if(!C)return;
  const t=(text,values)=>I?.t(text,values)||text;
  let state=null;
  const current=s=>state===s&&s.host.isConnected;
  function el(tag,parent,text,cls){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;parent?.append(node);return node;}
  function literal(node,text){node.dataset.rcI18nIgnore='';node.textContent=text;return node;}
  function button(parent,text,action){const node=el('button',parent,text,'rc-button rc-button-secondary');node.type='button';node.addEventListener('click',action);return node;}
  function request(action,extra={}){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('This tool is unavailable.')),15000);
      try{
        const send=globalThis.RobloxCustomizerRuntime?.sendMessage||((...args)=>chrome.runtime.sendMessage(...args));
        send({type:'rc-private-links-manager',action,...extra},result=>{
          clearTimeout(timer);
          if(chrome.runtime.lastError||!result?.ok)reject(Error(result?.error||'This tool is unavailable.'));
          else resolve(result);
        });
      }catch(error){clearTimeout(timer);reject(error);}
    });
  }
  function cancelEdit(s){s.editing=null;s.form.hidden=true;s.form.reset();}
  function edit(s,item){
    s.editing=item.id;s.form.hidden=false;s.name.value=item.name;s.url.value=item.url;s.note.value=item.note;
    s.form.querySelector('.rc-private-edit-game').textContent=t('Game {id}',{id:item.placeId});
    s.form.scrollIntoView({block:'nearest'});s.name.focus();
  }
  function render(s){
    if(!current(s))return;
    const games=[...new Set(s.links.map(item=>item.placeId))].sort((a,b)=>a-b);
    if(s.game!=='*'&&!games.includes(Number(s.game)))s.game='*';
    s.filter.replaceChildren(...[['*',t('All games')],...games.map(id=>[String(id),t('Game {id}',{id})])].map(([id,name])=>{
      const option=el('option',null,name);option.value=id;return option;
    }));s.filter.value=s.game;
    const term=s.search.value.trim().toLocaleLowerCase();
    const links=s.links.filter(item=>(s.game==='*'||item.placeId===Number(s.game))
      &&(!term||`${item.name}\n${item.note}\n${item.placeId}`.toLocaleLowerCase().includes(term)));
    s.count.textContent=t('{count} saved links',{count:s.links.length});
    s.list.replaceChildren(...links.slice(0,s.limit).map(item=>{
      const row=el('li',null,undefined,'rc-private-settings-row');row.dataset.linkId=item.id;
      const info=el('div',row,undefined,'rc-private-settings-info');
      literal(el('strong',info),item.name);
      const game=literal(el('a',info),t('Game {id}',{id:item.placeId}));game.href=`https://www.roblox.com/games/${item.placeId}`;
      if(item.note)literal(el('p',info,undefined,'rc-private-settings-note'),item.note);
      const address=literal(el('p',info,undefined,'rc-private-settings-url'),item.url);address.title=item.url;
      const actions=el('div',row,undefined,'rc-private-settings-actions');
      button(actions,'Edit',()=>edit(s,item)).dataset.editLink='';
      button(actions,'Copy link',async()=>{
        try{await navigator.clipboard.writeText(item.url);if(current(s))s.message='Copied';}
        catch{if(current(s)){s.message='Select the text and copy it.';getSelection()?.selectAllChildren(address);}}
        if(current(s))s.status.textContent=t(s.message);
      }).dataset.copyLink='';
      button(actions,'Remove',()=>void operate(s,'remove-link',{id:item.id},()=>{
        s.undo=item;if(s.editing===item.id)cancelEdit(s);
      })).dataset.removeLink='';
      return row;
    }));
    s.empty.textContent=t(s.links.length?'No saved links match your search.':'No saved private server links.');
    s.empty.hidden=!s.ready||links.length>0;
    s.more.hidden=links.length<=s.limit;
    s.undoButton.hidden=!s.undo;
    s.status.textContent=t(s.busy?'Loading...':s.message||'');
    for(const node of s.host.querySelectorAll('button,input,select,textarea'))node.disabled=s.busy||!s.ready;
    s.reload.disabled=s.busy;
    s.exportButton.disabled=s.busy||!s.links.length;
    I?.localize(s.host);
  }
  async function operate(s,action,extra={},done){
    if(!current(s)||s.busy)return false;
    const version=s.version;s.busy=true;s.message='';render(s);
    try{
      const result=await request(action,extra);if(!current(s))return false;
      if(version===s.version)s.links=C.normalize({links:result.links}).links;
      s.ready=true;done?.();return true;
    }catch(error){if(current(s)){s.ready=true;s.message=error.message;}return false;}
    finally{s.busy=false;render(s);}
  }
  function exportLinks(s){
    const address=URL.createObjectURL(new Blob([JSON.stringify({format:C.FORMAT,version:1,links:s.links},null,2)],{type:'application/json'}));
    const anchor=el('a',document.body);anchor.href=address;anchor.download='private-server-links.json';anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(address),1000);
  }
  function mountSettings(host){
    if(!host)return;
    const s={host,links:[],ready:false,busy:false,version:0,game:'*',limit:50,message:'',editing:null,undo:null};state=s;host.replaceChildren();
    el('p',host,'Manage links saved on game pages. Changes apply to the same collection.','rc-settings-hint');
    el('p',host,'Saved in this browser. Export this collection separately to back it up.','rc-settings-hint');
    const controls=el('div',host,undefined,'rc-private-settings-filters');
    const searchLabel=el('label',controls);el('span',searchLabel,'Search saved links');s.search=el('input',searchLabel);s.search.type='search';s.search.maxLength=200;
    const gameLabel=el('label',controls);el('span',gameLabel,'Game');s.filter=el('select',gameLabel);s.filter.dataset.rcI18nIgnore='';
    const actions=el('div',host,undefined,'rc-private-settings-actions');
    s.exportButton=button(actions,'Export all links',()=>exportLinks(s));
    const file=el('input',host);file.type='file';file.accept='.json,application/json';file.hidden=true;file.setAttribute('aria-label','Import links');
    button(actions,'Import links',()=>file.click());
    s.reload=button(actions,'Reload',()=>void operate(s,'links'));
    s.undoButton=button(actions,'Undo',()=>{if(s.undo)void operate(s,'save-link',{entry:s.undo},()=>{s.undo=null;});});
    s.count=el('p',host,undefined,'rc-settings-hint');s.count.dataset.rcI18nIgnore='';
    s.status=el('p',host,undefined,'rc-settings-hint');s.status.setAttribute('role','status');s.status.dataset.rcI18nIgnore='';
    s.form=el('form',host,undefined,'rc-private-settings-editor');s.form.hidden=true;
    el('h4',s.form,'Edit saved link');el('p',s.form,undefined,'rc-private-edit-game');
    const field=(text,type,max)=>{const label=el('label',s.form);el('span',label,text);const input=el(type==='textarea'?'textarea':'input',label);if(type!=='textarea')input.type=type;input.maxLength=max;return input;};
    s.name=field('Server name','text',100);s.name.required=true;
    s.url=field('Private server link','url',1500);s.url.required=true;
    s.note=field('Note','textarea',500);s.note.rows=2;
    s.name.name='name';s.url.name='url';s.note.name='note';
    const formActions=el('div',s.form,undefined,'rc-private-settings-actions');
    const save=el('button',formActions,'Save changes','rc-button');save.type='submit';
    button(formActions,'Cancel',()=>cancelEdit(s));
    s.form.addEventListener('submit',event=>{
      event.preventDefault();if(!s.form.reportValidity())return;
      const old=s.links.find(link=>link.id===s.editing);if(!old){s.message='This saved link no longer exists.';render(s);return;}
      try{C.privateLink(s.url.value,old.placeId);}catch(error){s.message=error.message;render(s);return;}
      void operate(s,'update-link',{id:old.id,entry:{name:s.name.value,url:s.url.value,note:s.note.value}},()=>{cancelEdit(s);s.message='Changes saved.';});
    });
    s.list=el('ul',host,undefined,'rc-private-settings-list');
    s.empty=el('p',host,undefined,'rc-settings-hint');s.empty.dataset.rcI18nIgnore='';
    s.more=button(host,'Show more',()=>{s.limit+=50;render(s);});
    s.search.addEventListener('input',()=>{s.limit=50;render(s);});
    s.filter.addEventListener('change',()=>{s.game=s.filter.value;s.limit=50;render(s);});
    file.addEventListener('change',async()=>{
      const selected=file.files[0];file.value='';if(!selected||s.busy)return;
      try{if(selected.size>1024*1024)throw Error('Invalid private server collection.');const data=JSON.parse(await selected.text());
        if(current(s))await operate(s,'import-links',{data},()=>{s.undo=null;});
      }catch(error){if(current(s)){s.message=error instanceof SyntaxError?'Invalid private server collection.':error.message;render(s);}}
    });
    void operate(s,'links');
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    const s=state;if(area!=='local'||!changes[C.KEY]||!s||!current(s))return;
    ++s.version;s.links=C.normalize(changes[C.KEY].newValue).links;s.ready=true;
    if(!changes[C.KEY].newValue){s.undo=null;cancelEdit(s);}
    render(s);
  });
  I?.onChange(()=>{if(state)render(state);});
  globalThis.RobloxCustomizerPrivateLinksSettings=Object.freeze({mountSettings});
})();
