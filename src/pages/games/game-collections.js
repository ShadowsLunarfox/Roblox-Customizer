(globalThis.RobloxCustomizerCompatibility?.runFeature || (init=>init()))(()=>{
  'use strict';
  if(globalThis.top&&globalThis.top!==globalThis)return;
  const C=globalThis.RobloxCustomizerGameCollections,I=globalThis.RobloxCustomizerI18n;
  const t=(key,values)=>I?.t(key,values)||key;
  const el=(tag,parent,text,cls)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;parent?.append(node);return node;};
  const literal=(node,value)=>{node.dataset.rcI18nIgnore='';node.textContent=String(value);return node;};
  const button=(parent,key,fn)=>{const node=el('button',parent,key);node.type='button';node.addEventListener('click',fn);return node;};
  let state=null,queued=false;
  const features=globalThis.RobloxCustomizerFeaturePreferences;
  const enabled=key=>features?features.enabled(key):true;
  function context(){
    const placeId=Number((globalThis.RobloxCustomizerRoutes?.pathname()||location.pathname).match(/^\/games\/(\d+)(?:\/|$)/)?.[1]);
    const page=document.querySelector('#game-detail-page'),rendered=Number(page?.dataset.placeId||page?.querySelector('#game-detail-meta-data')?.dataset.placeId);
    return C.positive(placeId)&&page&&(!rendered||rendered===placeId)?{placeId,page}:null;
  }
  function current(s,version){const c=context();return state===s&&c?.page===s.page&&c.placeId===s.placeId&&(version===undefined||(enabled('showBadgeComparison')&&version===s.version));}
  function request(s,action,extra={}){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('This tool is unavailable.')),65000);
      try{chrome.runtime.sendMessage({type:'rc-game-collections',placeId:s.placeId,action,...extra},result=>{clearTimeout(timer);if(chrome.runtime.lastError||!result?.ok)reject(Error(result?.error||'This tool is unavailable.'));else resolve(result);});}
      catch{clearTimeout(timer);reject(Error('This tool is unavailable.'));}
    });
  }
  function field(form,key,type,max){
    const label=el('label',form),text=el('span',label,key),input=el(type==='textarea'?'textarea':'input',label);input.setAttribute('aria-label',key);
    if(type!=='textarea')input.type=type;input.maxLength=max;return input;
  }
  function prepareJoins(s){
    if(!current(s)||!enabled('showPrivateServerLinks')||s.linksBusy||!s.linksReady)return;
    s.joinData||=new Map();s.joinActive||=0;
    for(const item of s.links){
      if(s.joinActive>=3)break;
      if(new URL(item.url).searchParams.has('privateServerLinkCode')||s.joinData.has(item.url))continue;
      const entry={loading:true};s.joinData.set(item.url,entry);s.joinActive++;
      void request(s,'prepare-private-join',{id:item.id}).then(data=>{
        if(data.placeId!==s.placeId||typeof data.linkCode!=='string'||!/^[a-z\d_-]{10,200}$/i.test(data.linkCode))throw Error('Could not prepare this private server. Try again.');
        entry.linkCode=data.linkCode;
      }).catch(error=>{entry.error=error.message;}).finally(()=>{entry.loading=false;s.joinActive--;if(current(s))paintLinks(s);});
    }
  }
  function paintLinks(s){
    if(!current(s)||!s.linkPanel)return;const p=s.linkPanel,list=p.querySelector('.rc-collection-links');list.replaceChildren();
    for(const item of s.links){
      const row=el('article',list,undefined,'rc-collection-link'),info=el('div',row);literal(el('span',info),item.name);
      if(item.note)literal(el('p',info),item.note);
      const prepared=s.joinData?.get(item.url),linkCode=new URL(item.url).searchParams.get('privateServerLinkCode')||prepared?.linkCode||'';
      if(!linkCode)el('p',info,prepared?.error?t(prepared.error):t('Preparing private server…'),'rc-collection-muted');
      const join=button(row,prepared?.error?'Retry':'Join',event=>{
        if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||!enabled('showPrivateServerLinks')||!current(s))return;
        if(!linkCode){s.joinData?.delete(item.url);paintLinks(s);return;}
        s.linksError='Could not launch Roblox. Refresh this page and try again.';paintLinks(s);
      });join.className='rc-private-link-join';join.dataset.rcPrivateLink=item.url;join.dataset.rcPrivatePlaceId=String(s.placeId);join.dataset.rcPrivateLinkCode=linkCode;join.dataset.rcPrivateLinkId=item.id;join.dataset.preparing=String(!linkCode&&!prepared?.error);
      button(row,'Remove',()=>void mutateLinks(s,'remove-link',{id:item.id},()=>{s.undoLink=item;})).dataset.removeLink='';
    }
    if(s.linksReady&&!s.links.length)el('p',list,'No saved private server links.','rc-collection-muted');
    for(const node of p.querySelectorAll('button,input,textarea'))node.disabled=s.linksBusy||!s.linksReady||node.dataset.preparing==='true';
    p.querySelector('[data-export-links]').disabled=s.linksBusy||!s.links.length;
    p.querySelector('[data-undo-link]').hidden=!s.undoLink;
    p.querySelector('.rc-collection-link-status').textContent=t(s.linksError||'');
    I?.localize(p);prepareJoins(s);
  }
  async function mutateLinks(s,action,extra={},done){
    if(!enabled('showPrivateServerLinks')||s.linksBusy||!current(s))return;const version=s.linksVersion||0;s.linksBusy=true;s.linksError='';paintLinks(s);
    try{const result=await request(s,action,extra);if(!current(s))return;if(version===(s.linksVersion||0))s.links=result.links;s.linksReady=true;done?.();}
    catch(error){if(current(s)){s.linksError=error.message;s.linksReady=true;}}
    finally{s.linksBusy=false;paintLinks(s);}
  }
  function createLinks(s){
    const p=el('section',null,undefined,'rc-game-collection');p.id='rc-private-link-collection';s.linkPanel=p;
    el('h2',p,'Saved private server links');
    el('p',p,'Saved in this browser. Export this collection separately to back it up.','rc-collection-muted');
    const form=el('form',p,undefined,'rc-collection-form');
    const name=field(form,'Server name','text',100),url=field(form,'Private server link','url',1500),note=field(form,'Note','textarea',500);name.required=true;url.required=true;note.rows=2;
    try{url.value=C.privateLink(location.href,s.placeId);}catch{}
    const save=el('button',form,'Save link');save.type='submit';
    form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;try{C.privateLink(url.value,s.placeId);}catch(error){s.linksError=error.message;paintLinks(s);return;}
      void mutateLinks(s,'save-link',{entry:{name:name.value,note:note.value,url:url.value}},()=>{name.value='';note.value='';url.value='';});});
    const actions=el('div',p,undefined,'rc-collection-actions');
    const undo=button(actions,'Undo',()=>{const item=s.undoLink;if(item)void mutateLinks(s,'save-link',{entry:item},()=>{s.undoLink=null;});});undo.dataset.undoLink='';undo.hidden=true;
    const exportButton=button(actions,'Export links',()=>{
      const address=URL.createObjectURL(new Blob([JSON.stringify({format:C.FORMAT,version:1,links:s.links},null,2)],{type:'application/json'}));
      const a=el('a',document.body);a.href=address;a.download=`private-server-links-${s.placeId}.json`;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(address),1000);
    });exportButton.dataset.exportLinks='';
    const file=el('input',p);file.type='file';file.accept='.json,application/json';file.hidden=true;
    button(actions,'Import links',()=>file.click());
    button(actions,'Reload',()=>void mutateLinks(s,'links'));
    file.addEventListener('change',async()=>{const selected=file.files[0];file.value='';if(!selected||s.linksBusy)return;try{
      if(selected.size>256*1024)throw Error('Invalid private server collection.');const data=JSON.parse(await selected.text());
      if(!current(s))return;await mutateLinks(s,'import-links',{data});
    }catch(error){s.linksError=error instanceof SyntaxError?'Invalid private server collection.':error.message;paintLinks(s);}});
    el('div',p,undefined,'rc-collection-links');
    const status=el('p',p,undefined,'rc-collection-link-status');status.setAttribute('role','status');
    void mutateLinks(s,'links');return p;
  }
  function resetBadges(s){s.badges=[];s.cursor='';s.seenCursors=new Set();s.complete=false;s.mine=new Map();s.mineChecked=new Set();s.theirs=new Map();s.theirsChecked=new Set();s.badgePage=0;}
  function badgeFailure(s,error){
    s.badgeError=error.message;
    if(error.message==='Your Roblox account changed. Reload the editor.'){s.mine.clear();s.mineChecked.clear();s.theirs.clear();s.theirsChecked.clear();}
  }
  function paintBadges(s){
    if(!current(s)||!s.badgePanel)return;const p=s.badgePanel;
    const sum=C.summary(s.badges,s.mine,s.mineChecked),other=C.summary(s.badges,s.theirs,s.theirsChecked);
    const progress=p.querySelector('progress');progress.max=Math.max(1,sum.total);progress.value=sum.earned;
    const count=(value)=>t('{earned} / {total} badges',{earned:value.earned,total:value.total})+(value.percent===null?'':` (${value.percent}%)`);
    p.querySelector('.rc-badge-mine').textContent=t('You')+': '+count(sum);
    const comparison=p.querySelector('.rc-badge-theirs');comparison.hidden=!s.friend;literal(comparison,s.friend?`${s.friend.displayName} (@${s.friend.name}): ${count(other)}`:'');
    p.querySelector('.rc-badge-scope').textContent=t(!s.complete?'Loaded badges only. Load all pages for the full completion rate.':sum.checked<sum.total?'Checking badges…':'All badge pages loaded.');
    const load=p.querySelector('[data-load-badges]');load.textContent=t(s.complete&&sum.checked===sum.total?'Refresh badge progress':s.badges.length?'Continue loading badges':'Load badge progress');
    load.disabled=!!s.busy;const stop=p.querySelector('[data-stop-badges]');stop.hidden=!s.busy;
    for(const node of p.querySelectorAll('form input,form button'))node.disabled=!!s.busy;
    p.querySelector('[data-clear-comparison]').disabled=!!s.busy||!s.friend;
    p.querySelector('.rc-badge-comparison-status').textContent=t(s.badgeError||'');
    const q=p.querySelector('[data-badge-search]').value.trim().toLocaleLowerCase(),filter=p.querySelector('[data-badge-filter]').value;
    const matches=s.badges.filter(b=>{
      if(q&&!`${b.name} ${b.id}`.toLocaleLowerCase().includes(q))return false;
      const mine=s.mine.has(b.id),theirs=s.theirs.has(b.id),known=s.mineChecked.has(b.id),both=known&&s.friend&&s.theirsChecked.has(b.id);
      return filter==='all'||filter==='mine'&&known&&mine||filter==='missing'&&known&&!mine||filter==='both'&&both&&mine&&theirs||filter==='only-mine'&&both&&mine&&!theirs||filter==='only-theirs'&&both&&!mine&&theirs;
    });
    const list=p.querySelector('.rc-badge-comparison-list');list.replaceChildren();
    s.badgePage=Math.min(s.badgePage,Math.max(0,Math.ceil(matches.length/20)-1));
    const earned=(map,checked,id)=>!checked.has(id)?t('Not checked'):map.has(id)?t('Earned'):t('Not earned');
    for(const badge of matches.slice(s.badgePage*20,s.badgePage*20+20)){
      const row=el('article',list,undefined,'rc-badge-comparison-row'),link=el('a',row,undefined,'rc-badge-identity');link.href=`https://www.roblox.com/badges/${badge.id}`;link.target='_blank';link.rel='noopener noreferrer';
      const frame=el('span',link,undefined,'rc-badge-icon');frame.setAttribute('aria-hidden','true');
      const icon=C.thumbnailURL(badge.icon);
      if(icon){
        const image=el('img',frame);image.alt='';image.width=48;image.height=48;image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';
        image.addEventListener('load',()=>frame.classList.add('rc-badge-icon-ready'),{once:true});image.addEventListener('error',()=>image.remove(),{once:true});image.src=icon;
      }
      literal(el('span',link,undefined,'rc-badge-name'),badge.name);
      const mine=el('span',row,t('You')+': '+earned(s.mine,s.mineChecked,badge.id));
      const date=s.mine.get(badge.id);if(date&&Number.isFinite(Date.parse(date)))mine.title=new Intl.DateTimeFormat(I?.locale()||'en',{dateStyle:'medium'}).format(new Date(date));
      if(s.friend)el('span',row,t('Comparison')+': '+earned(s.theirs,s.theirsChecked,badge.id));
      if(!badge.enabled)el('small',row,'Not currently awarded');
    }
    if(s.badges.length&&!matches.length)el('p',list,'No matching badges.');
    p.querySelector('[data-badge-previous]').disabled=s.badgePage===0;
    p.querySelector('[data-badge-next]').disabled=(s.badgePage+1)*20>=matches.length;
    p.querySelector('.rc-badge-page-count').textContent=t('Page {count}',{count:s.badgePage+1});I?.localize(p);
  }
  async function checkBadges(s,version,friend=false){
    const checked=friend?s.theirsChecked:s.mineChecked,map=friend?s.theirs:s.mine;
    const pending=s.badges.filter(b=>!checked.has(b.id));
    for(let start=0;start<pending.length;start+=100){
      const ids=pending.slice(start,start+100).map(b=>b.id),result=await request(s,'badge-awards',{ids,...(s.accountId?{accountId:s.accountId}:{}),...(friend?{userId:s.friend.id}:{})});
      if(!current(s,version))return false;s.accountId=result.accountId;
      for(const id of result.checked)checked.add(id);for(const award of result.awards)map.set(award.id,award.date);paintBadges(s);
    }
    return true;
  }
  async function loadBadges(s){
    if(!enabled('showBadgeComparison')||s.busy)return;if(s.complete&&s.mineChecked.size===s.badges.length)resetBadges(s);
    const version=++s.version;s.busy='load';s.badgeError='Loading…';paintBadges(s);
    try{
      if(!await checkBadges(s,version))return;
      for(let page=0;page<50&&!s.complete;page++){
        const cursor=s.cursor;if(s.seenCursors.has(cursor))throw Error('Could not load badge progress. Please try again.');
        const result=await request(s,'badge-page',{cursor});if(!current(s,version))return;
        s.seenCursors.add(cursor);const existing=new Set(s.badges.map(b=>b.id));for(const b of result.items)if(!existing.has(b.id)){s.badges.push(b);existing.add(b.id);}
        s.cursor=result.cursor;s.complete=!s.cursor;paintBadges(s);if(!await checkBadges(s,version))return;
      }
      if(s.friend&&!await checkBadges(s,version,true))return;s.badgeError='';
    }catch(error){if(current(s,version))badgeFailure(s,error);}
    finally{if(current(s,version)){s.busy='';paintBadges(s);}}
  }
  function createBadges(s){
    const panel=el('section',null,undefined,'rc-game-collection');panel.id='rc-badge-comparison';panel.dataset.expanded='false';s.badgePanel=panel;
    const heading=el('h2',panel),toggle=button(heading,'Badge completion & comparison',()=>{
      p.hidden=!p.hidden;toggle.setAttribute('aria-expanded',String(!p.hidden));panel.dataset.expanded=String(!p.hidden);
    });toggle.className='rc-badge-toggle';toggle.dataset.badgeToggle='';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','rc-badge-comparison-body');
    const p=el('div',panel,undefined,'rc-badge-comparison-body');p.id='rc-badge-comparison-body';p.hidden=true;
    const actions=el('div',p,undefined,'rc-collection-actions');button(actions,'Load badge progress',()=>void loadBadges(s)).dataset.loadBadges='';
    const stop=button(actions,'Stop',()=>{s.version++;s.busy='';s.badgeError='Loading stopped.';paintBadges(s);});stop.dataset.stopBadges='';stop.hidden=true;
    el('p',p,undefined,'rc-badge-mine');el('progress',p).setAttribute('aria-label','Badge completion');
    el('p',p,undefined,'rc-badge-theirs');el('p',p,undefined,'rc-badge-scope rc-collection-muted');
    const form=el('form',p,undefined,'rc-badge-compare-form'),input=field(form,'Username or profile link','text',300);input.required=true;input.autocomplete='off';input.spellcheck=false;
    const submit=el('button',form,'Compare badges');submit.type='submit';
    form.addEventListener('submit',event=>{
      event.preventDefault();if(!enabled('showBadgeComparison')||s.busy||!form.reportValidity())return;
      const version=++s.version;s.busy='compare';s.badgeError='Loading…';s.friend=null;s.theirs.clear();s.theirsChecked.clear();paintBadges(s);
      void(async()=>{try{const result=await request(s,'badge-user',{reference:input.value});if(!current(s,version))return;s.friend=result.user;if(!s.badges.length&&!s.complete){s.busy='';await loadBadges(s);return;}if(!await checkBadges(s,version,true))return;s.badgeError='';}
        catch(error){if(current(s,version))badgeFailure(s,error);}finally{if(current(s,version)){s.busy='';paintBadges(s);}}})();
    });
    button(p,'Clear comparison',()=>{s.friend=null;s.theirs.clear();s.theirsChecked.clear();p.querySelector('[data-badge-filter]').value='all';s.badgePage=0;paintBadges(s);}).dataset.clearComparison='';
    const controls=el('div',p,undefined,'rc-collection-actions'),search=el('input',controls);search.type='search';search.maxLength=100;search.placeholder='Search badges';search.setAttribute('aria-label','Search badges');search.dataset.badgeSearch='';
    const filter=el('select',controls);filter.dataset.badgeFilter='';filter.setAttribute('aria-label','Filter badges');
    for(const [value,key]of [['all','All badges'],['mine','Earned by me'],['missing','Not earned by me'],['both','Earned by both'],['only-mine','Only mine'],['only-theirs','Only theirs']]){const opt=el('option',filter,key);opt.value=value;}
    for(const node of [search,filter])node.addEventListener(node===search?'input':'change',()=>{s.badgePage=0;paintBadges(s);});
    el('div',p,undefined,'rc-badge-comparison-list');const pages=el('div',p,undefined,'rc-collection-actions');
    button(pages,'Previous',()=>{s.badgePage--;paintBadges(s);}).dataset.badgePrevious='';el('span',pages,undefined,'rc-badge-page-count');
    button(pages,'Next',()=>{s.badgePage++;paintBadges(s);}).dataset.badgeNext='';
    const message=el('p',p,undefined,'rc-badge-comparison-status');message.setAttribute('role','status');paintBadges(s);return panel;
  }
  function badgeMount(page){
    // Roblox uses both the legacy ID and sections containing only badge rows.
    // Keep our section outside native lists, whose children must remain cards.
    const container=page.querySelector('#game-badges-container, #badges-container, [data-testid="badges-container"], [data-testid="game-badges"]');
    if(container){
      if(container.matches('ul,ol'))return{parent:container.parentElement,before:container};
      return{parent:container,before:[...container.childNodes].find(node=>node!==state?.badgePanel)||null};
    }
    const row=page.querySelector('.badge-row');if(!row)return null;
    const list=row.closest('.badge-container, .badge-list, .badges-list, ul, ol');
    if(list&&page.contains(list))return{parent:list.parentElement,before:list};
    let first=row;
    // A non-list layout can wrap each row separately. Insert before that
    // group when it has its own badge heading, rather than inside the first row.
    for(let parent=row.parentElement;parent&&parent!==page;parent=parent.parentElement){
      if(parent.querySelector('h2,h3,h4,.container-header'))return{parent,before:first};
      first=parent;
      if(parent.matches('#about, [role="tabpanel"], .tab-pane'))break;
    }
    return{parent:row.parentElement,before:row};
  }
  function sync(){
    queued=false;const c=context();
    if(!c){if(state){state.version++;state.linkPanel?.remove();state.badgePanel?.remove();state=null;}return;}
    if(!state||state.page!==c.page||state.placeId!==c.placeId){if(state){state.version++;state.linkPanel?.remove();state.badgePanel?.remove();}state={...c,links:[],linksReady:false,linksBusy:false,version:0,busy:'',friend:null};resetBadges(state);}
    const s=state,servers=c.page.querySelector('#game-instances'),badges=badgeMount(c.page);
    if(!enabled('showPrivateServerLinks'))s.linkPanel?.remove();
    else if(servers&&!s.linkPanel?.isConnected)servers.append(s.linkPanel||createLinks(s));
    if(!enabled('showBadgeComparison')){if(s.busy){s.version++;s.busy='';s.badgeError='Loading stopped.';paintBadges(s);}s.badgePanel?.remove();}
    else if(badges){const panel=s.badgePanel||createBadges(s);if(panel.parentElement!==badges.parent||panel.nextSibling!==badges.before)badges.parent.insertBefore(panel,badges.before);}
    if(s.linkPanel)I?.localize(s.linkPanel);if(s.badgePanel)I?.localize(s.badgePanel);
  }
  function queue(){if(!queued){queued=true;queueMicrotask(sync);}}
  new MutationObserver(records=>{if(records.some(r=>!r.target.closest?.('#rc-private-link-collection,#rc-badge-comparison')))queue();}).observe(document,{childList:true,subtree:true});
  addEventListener('popstate',queue);document.addEventListener('DOMContentLoaded',queue,{once:true});
  I?.onChange(()=>{if(state){paintLinks(state);paintBadges(state);}queue();});
  features?.onChange(queue);
  document.addEventListener('rc-private-link-launch-result',event=>{
    if(typeof event.detail!=='string'||event.detail.length>500)return;
    try{const data=JSON.parse(event.detail),s=state;if(!s||!current(s)||!enabled('showPrivateServerLinks')||data.placeId!==s.placeId||!s.links.some(item=>item.id===data.id))return;
      s.linksError=data.ok===true?'':'Could not launch Roblox. Refresh this page and try again.';paintLinks(s);
    }catch{}
  });
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes[C.KEY]&&state){state.linksVersion=(state.linksVersion||0)+1;state.links=C.normalize(changes[C.KEY].newValue).links.filter(l=>l.placeId===state.placeId);state.linksReady=true;paintLinks(state);}});
  queue();
});
