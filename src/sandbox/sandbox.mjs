import { FLAGS, Authentication, OutfitModel, OutfitRenderer, RBXRenderer } from '../assets/animation-preview/vendor/roavatar-renderer-1.9.12.mjs';
import { builtinAssets } from '../assets/animation-preview/vendor/assets.mjs';
import { resetAvatarCamera } from '../assets/animation-preview/avatar-camera.mjs';

const C = globalThis.RobloxCustomizerSandboxCore, I = globalThis.RobloxCustomizerI18n;
const currencyCore = globalThis.RobloxCustomizerCurrencyCore;
const scenes=globalThis.RobloxCustomizerPreviewScene;
let previewSceneVersion=0,pendingPreviewScene=null;
const $ = selector => document.querySelector(selector), t = (key, values) => I?.t(key, values) || key;
if (new URL(location.href).searchParams.get('embedded') === '1') document.body.classList.add('embedded');
const embedded = document.body.classList.contains('embedded');
if (embedded) { $('.preview-actions').append($('#theme')); $('#theme').textContent='Customize appearance'; }
let draft = C.blank(), presets = [], undo = [], redo = [], cursor = '', searchVersion = 0, epoch = 0, disposed = false;
let model, renderReady = false, dirty = true, rigDirty = true, playing = false, frame = 0, last = 0, interactionUntil = 0, storageTail = Promise.resolve();
let resizeObserver, renderTimer;
let awaitingRender = false;
let avatarLoadVersion=0;
let activeSearch;
let catalogLoading=false,catalogPaused=false,retryAppend=false,emptyPages=0,loadFrame=0;
const pageCursors=new Set();
let currencySettings=currencyCore.normalizeSettings(),currencySnapshot=null,currencyLoading=false;
const urls = new Set(), pendingWear = new Set(), resolved = new Map();
const equippedDetails=new Map();let equippedLoading=false;
const status = (selector, text = '', error = false) => { const node = $(selector); node.textContent = t(text); node.toggleAttribute('data-error',error); };
function send(action, extra = {}) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(()=>reject(Error('Could not load sandbox items.')),65000);
    chrome.runtime.sendMessage({type:'rc-avatar-sandbox',action,...extra}, result => {
      clearTimeout(timer); const error = chrome.runtime.lastError;
      if (error || !result || result.error) reject(Error(result?.error || 'This tool is unavailable.')); else resolve(result);
    });
  });
}
function persist(values) {
  storageTail = storageTail.catch(()=>{}).then(()=>chrome.storage.local.set(values));
  storageTail.catch(()=>status('#action-status','Could not save the sandbox locally.',true));
  return storageTail;
}
function applyPreviewScene(value){previewSceneVersion++;const scene=scenes.apply($('.stage'),value);$('#preview-scene').value=scene;}
scenes.populate($('#preview-scene'));
$('#preview-scene').addEventListener('change',()=>{applyPreviewScene($('#preview-scene').value);pendingPreviewScene=$('#preview-scene').value;const selected=pendingPreviewScene;void persist({[scenes.key]:selected}).catch(()=>{if(pendingPreviewScene===selected)pendingPreviewScene=null;});});
const literal = (node, value) => { node.dataset.rcI18nIgnore = ''; node.textContent = String(value); return node; };
function el(tag, parent, text, className) {
  const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; parent?.append(node); return node;
}
function button(parent, label, action) { const node = el('button',parent,label); node.type = 'button'; node.addEventListener('click',()=>void busy(node,action)); return node; }
async function busy(button, action) {
  button.disabled = true; status('#action-status');
  try { await action(); } catch(error) { status('#action-status',error.message,true); }
  finally { button.disabled = false; syncButtons(); }
}
function syncButtons() {
  $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  for (const node of document.querySelectorAll('[data-try-on]')) {
    const key = node.dataset.tryOn, item = resolved.get(key), id = Number(key.split(':')[1]);
    const wearing = key.startsWith('Asset:') ? draft.avatar.assets.some(a=>a.id===id) : !!item?.length && item.every(a=>draft.avatar.assets.some(worn=>worn.id===a.id));
    node.textContent = t(wearing ? 'Remove' : 'Try on'); node.setAttribute('aria-pressed',String(wearing)); node.disabled = pendingWear.has(key);
  }
}
function paintDraft() {
  $('#rig-r6').setAttribute('aria-pressed',String(draft.avatar.playerAvatarType === 'R6'));
  $('#rig-r15').setAttribute('aria-pressed',String(draft.avatar.playerAvatarType === 'R15'));
  $('#equipped-count').textContent = String(draft.avatar.assets.length);
  $('#equipped-toggle-count').textContent=String(draft.avatar.assets.length);
  const list = $('#equipped'); list.replaceChildren();
  if (!draft.avatar.assets.length) el('li',list,'No items equipped.','empty');
  for (const item of draft.avatar.assets) {
    const row=el('li',list,undefined,'equipped-item');row.dataset.equippedId=String(item.id);
    const art=el('div',row,undefined,'equipped-thumb'),placeholder=el('span',art,'◇');placeholder.setAttribute('aria-hidden','true');
    const image=el('img',art);image.alt='';image.loading='lazy';image.hidden=true;image.addEventListener('error',()=>{image.hidden=true;placeholder.hidden=false;});
    const info=el('div',row,undefined,'equipped-info'),name=literal(el('a',info,undefined,'equipped-name'),item.name);name.title=item.name;
    literal(el('small',info),item.id);
    const prices=el('div',info,undefined,'item-pricing');el('span',prices,undefined,'item-price');el('small',prices,undefined,'item-equivalent');
    el('small',info,undefined,'equipped-bundle');
    const actions=el('div',info,undefined,'equipped-actions');const buy=el('a',actions,'Buy','item-buy primary');buy.title='Buy on Roblox';
    for(const link of [name,buy]){link.href=`https://www.roblox.com/catalog/${item.id}`;link.target='_blank';link.rel='noopener noreferrer';}
    button(actions,'Remove',()=>remove([item.id]));
  }
  for (const part of C.colorKeys) $(`[data-color="${part}"]`).value = '#' + draft.avatar.bodyColor3s[part];
  for (const part of C.scaleKeys) $(`[data-scale="${part}"]`).value = String(draft.avatar.scale[part]);
  refreshEquippedDetails();void loadEquippedDetails();syncButtons(); I?.localize($('#rc-avatar-sandbox'));
}
function refreshEquippedDetails(){
  for(const row of document.querySelectorAll('[data-equipped-id]')){
    const id=Number(row.dataset.equippedId),detail=equippedDetails.get(id),prices=row.querySelector('.item-pricing');
    prices.dataset.robuxPrice=Number.isSafeInteger(detail?.price)&&detail.price>=0?String(detail.price):'';prices.dataset.priceKind=detail?.priceKind||(detail?'unavailable':'loading');
    const purchase=detail?.purchase,valid=purchase&&C.positive(purchase.id)&&['Asset','Bundle'].includes(purchase.itemType),href=`https://www.roblox.com/${valid&&purchase.itemType==='Bundle'?'bundles':'catalog'}/${valid?purchase.id:id}`;
    for(const link of row.querySelectorAll('a'))link.href=href;
    if(detail?.name&&detail.name!==String(id)){const name=row.querySelector('.equipped-name');literal(name,detail.name);name.title=detail.name;}
    const bundle=row.querySelector('.equipped-bundle');bundle.hidden=!(valid&&purchase.itemType==='Bundle');literal(bundle,bundle.hidden?'':t('Bundle price')+': '+(purchase.name||purchase.id));
    const image=row.querySelector('img');if(detail?.imageUrl&&/^https:\/\/(?:[a-z0-9-]+\.)?rbxcdn\.com\//i.test(detail.imageUrl)){if(image.src!==detail.imageUrl)image.src=detail.imageUrl;image.hidden=false;row.querySelector('.equipped-thumb span').hidden=true;}
  }
  paintPrices();I?.localize($('#equipped-panel'));
}
function paintEquippedTotal(){
  const {total,missing}=C.equippedTotal(draft.avatar.assets,equippedDetails),loading=equippedLoading&&draft.avatar.assets.length>0;
  $('#equipped-total-label').textContent=t(missing?'Known-price subtotal':'Estimated total');
  $('#equipped-total-value').textContent=loading&&missing?'—':`R$ ${new Intl.NumberFormat(I?.locale()||navigator.language).format(total)}`;
  const estimate=$('#equipped-total-equivalent'),converted=currencyCore.convert(total,currencySettings.currency,currencySnapshot);estimate.hidden=!currencySettings.enabled||loading&&missing>0;
  estimate.textContent=converted?currencyCore.format(converted,I?.locale()||navigator.language):'';estimate.title=t(currencyCore.description(converted));
  status('#equipped-price-status',loading?'Loading item prices…':missing?t('Items without available prices: {count}.',{count:missing}):'');
  $('#equipped-retry').hidden=loading||!draft.avatar.assets.some(item=>equippedDetails.get(item.id)?.failed);
}
async function loadEquippedDetails(force=false){
  if(disposed||equippedLoading)return;
  const ids=draft.avatar.assets.filter(item=>!equippedDetails.has(item.id)||force&&equippedDetails.get(item.id)?.failed).map(item=>item.id);
  if(!ids.length)return;
  equippedLoading=true;paintEquippedTotal();
  try{
    const result=await send('details',{ids,...(force?{force:true}:{})}),wanted=new Set(ids);
    for(const item of result.items||[])if(wanted.has(item.id))equippedDetails.set(item.id,item);
    for(const id of ids)if(!equippedDetails.has(id))equippedDetails.set(id,{price:null,priceKind:'unavailable',failed:true});
  }catch{for(const id of ids)if(!equippedDetails.has(id)||force)equippedDetails.set(id,{price:null,priceKind:'unavailable',failed:true});}
  finally{equippedLoading=false;if(!disposed){refreshEquippedDetails();void loadEquippedDetails();}}
}
function renderDraft() {
  if (!renderReady || disposed) return;
  const outfit = new OutfitModel().fromJson({avatarModel:C.clone(draft.avatar)});
  awaitingRender = true;
  if (model) { status('#render-status','Loading 3D preview…'); model.setOutfitModel(outfit); }
  else {
    model = new OutfitRenderer(new Authentication(),outfit);
    model.onRenderSuccess.Connect(()=>{if(disposed)return;awaitingRender=false;clearTimeout(renderTimer);status('#render-status');dirty=true;});
    model.onSuccess.Connect(()=>{if(disposed)return;rigDirty=true;dirty=true;RBXRenderer.renderer.shadowMap.needsUpdate=true;if(playing)void model.setMainAnimation($('#motion').value).catch(()=>{});});
    model.onError.Connect(()=>{awaitingRender=false;status('#render-status','Some items could not be rendered.',true);});
    model.onRenderError.Connect(()=>{awaitingRender=false;status('#render-status','Some items could not be rendered.',true);});
  }
  clearTimeout(renderTimer); renderTimer = setTimeout(()=>status('#render-status','Some items could not be rendered.',true),90000);
  rigDirty = true; dirty = true; resume();
}
function commit(value, record = true) {
  const next = C.normalize(value); if (JSON.stringify(next) === JSON.stringify(draft)) return;
  if (record) { undo.push(C.clone(draft)); if (undo.length > 30) undo.shift(); redo = []; }
  draft = next; $('#user-avatar-profile').hidden=true;persist({[C.key]:C.clone(draft)}); paintDraft(); renderDraft();
}
function remove(ids) { const next = C.clone(draft); next.avatar.assets = next.avatar.assets.filter(item=>!ids.includes(item.id)); commit(next); }
async function tryOn(reference) {
  const key = `${reference.itemType}:${reference.id}`;
  if (pendingWear.has(key)) return;
  if (reference.itemType === 'Asset' && draft.avatar.assets.some(item=>item.id===reference.id)) { remove([reference.id]); return; }
  const previous = resolved.get(key);
  if (previous?.length && previous.every(item=>draft.avatar.assets.some(worn=>worn.id===item.id))) { remove(previous.map(item=>item.id)); return; }
  const started = epoch; pendingWear.add(key); syncButtons();
  try {
    const {assets} = await send('resolve',reference); if (disposed || started !== epoch) return;
    resolved.set(key,assets); commit(C.equip(draft,assets));
  } finally { pendingWear.delete(key); syncButtons(); }
}
function paintPrices() {
  const locale=I?.locale() || navigator.language;
  for (const box of document.querySelectorAll('.item-pricing')) {
    const amount=box.dataset.robuxPrice === '' ? null : Number(box.dataset.robuxPrice),kind=box.dataset.priceKind;
    const price=box.querySelector('.item-price'),estimate=box.querySelector('.item-equivalent');
    price.textContent=amount === null ? t(({'off-sale':'Not for sale','no-resellers':'No resellers',loading:'Loading…'})[kind] || 'Price unavailable') : `R$ ${new Intl.NumberFormat(locale).format(amount)}${amount===0?' · '+t('Free'):''}`;
    price.title=kind === 'resale' ? t('Lowest reseller price') : '';
    estimate.hidden=!currencySettings.enabled||kind==='loading';
    if(estimate.hidden)continue;
    const result=amount === null ? null : currencyCore.convert(amount,currencySettings.currency,currencySnapshot);
    estimate.textContent=amount === null ? '—' : result ? currencyCore.format(result,locale) : t('Currency estimate unavailable.');
    estimate.title=t(currencyCore.description(result));
  }
  paintEquippedTotal();
}
async function loadCurrency() {
  if(currencyLoading || !currencySettings.enabled)return;
  currencyLoading=true;
  try {const result=await send('currency');if(result.ok&&currencyCore.sanitizeRates(result))currencySnapshot=result;}
  catch { /* Reference prices and cached rates still work offline. */ }
  finally {currencyLoading=false;if(!disposed)paintPrices();}
}
function paintCatalog(items, append) {
  const catalog = $('#catalog'); if (!append) { catalog.replaceChildren(); $('.catalog-results').scrollTop = 0; }
  const existing = new Set([...catalog.children].map(node=>node.dataset.key));
  for (const item of items) {
    const key = `${item.itemType}:${item.id}`; if (existing.has(key)) continue; existing.add(key);
    const card = el('article',catalog,undefined,'item-card'); card.dataset.key = key;
    const artwork=el('div',card,undefined,'item-artwork');
    if (item.imageUrl && /^https:\/\/(?:[a-z0-9-]+\.)?rbxcdn\.com\//i.test(item.imageUrl)) {
      const image = el('img',artwork,undefined,'item-art'); image.alt = ''; image.loading = 'lazy'; image.src = item.imageUrl;
    } else { const placeholder = el('div',artwork,'◇','item-art item-placeholder'); placeholder.setAttribute('aria-hidden','true'); }
    if (['limited','unique'].includes(item.limitedIcon)) {
      const icon=el('span',artwork,undefined,`item-limited-icon ${item.limitedIcon === 'unique' ? 'icon-limited-unique-label' : 'icon-limited-label'}`);
      icon.setAttribute('role','img');icon.setAttribute('aria-label',item.limitedIcon === 'unique' ? 'Limited unique item' : 'Limited items');icon.title=item.limitedIcon === 'unique' ? 'Limited unique item' : 'Limited items';
    }
    const description = el('div',card,undefined,'item-description');
    const link = literal(el('a',description,undefined,'item-title'),item.name); link.href = `https://www.roblox.com/${item.itemType==='Bundle'?'bundles':'catalog'}/${item.id}`; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.title = item.name;
    literal(el('span',description,undefined,'item-creator'),item.creator || `#${item.id}`);
    if (item.source) {
      const badges = el('div',description,undefined,'item-badges');
      el('span',badges,item.source === 'ugc' ? 'UGC' : 'Roblox');
    }
    if(typeof item.owned==='boolean')el('span',description,item.owned?'Owned':'Not owned','item-ownership');
    const prices=el('div',description,undefined,'item-pricing');prices.dataset.robuxPrice=typeof item.price === 'number'&&Number.isSafeInteger(item.price)&&item.price>=0?String(item.price):'';prices.dataset.priceKind=item.priceKind || 'unavailable';
    el('span',prices,undefined,'item-price');el('small',prices,undefined,'item-equivalent');
    const actions=el('div',description,undefined,'item-actions');
    const action = button(actions,'Try on',()=>tryOn({id:item.id,itemType:item.itemType})); action.dataset.tryOn = key;
    const buy=el('a',actions,'Buy','item-buy primary');buy.href=link.href;buy.target='_blank';buy.rel='noopener noreferrer';buy.title='Buy on Roblox';
  }
  syncButtons();paintPrices();I?.localize(catalog);
}
function paintSubcategories() {
  const select = $('#subcategory'), category = Number($('#category').value); select.replaceChildren();
  const option = (parent,value,label) => {const node=el('option',parent,label);node.value=String(value);};
  option(select,0,'All categories');
  if (category === 1) for (const [key,rows] of Object.entries(C.catalogGroups)) {
    const group=el('optgroup',select);group.dataset.sourceLabel=({3:'Clothing',4:'Body',11:'Accessories',12:'Animations'})[key];group.label=t(group.dataset.sourceLabel);
    for (const [id,label] of rows) option(group,id,label);
  } else for (const [id,label] of C.catalogGroups[category]) option(select,id,label);
  I?.localize(select);
}
function syncFilters() {
  $('#filter-popular').setAttribute('aria-pressed',String($('#sort').value === '2'));
  $('#filter-ugc').setAttribute('aria-pressed',String($('#item-source').value === 'ugc'));
  $('#filter-free').setAttribute('aria-pressed',String($('#max-price').value === '0' && $('#on-sale').checked));
  $('#sort-period').disabled = !['1','2'].includes($('#sort').value);
}
function readFilters() {
  return {keyword:$('#keyword').value.trim(),category:Number($('#category').value),subcategory:Number($('#subcategory').value),
    source:$('#item-source').value,ownership:$('#ownership').value,sort:Number($('#sort').value),period:Number($('#sort-period').value),
    limited:$('#filter-limited').getAttribute('aria-pressed') === 'true',onSale:$('#on-sale').checked,
    minPrice:$('#min-price').value === '' ? null : Number($('#min-price').value),maxPrice:$('#max-price').value === '' ? null : Number($('#max-price').value)};
}
function queueMoreItems(){
  if(disposed||loadFrame)return;
  loadFrame=requestAnimationFrame(()=>{
    loadFrame=0;
    if(disposed||document.hidden||catalogLoading||catalogPaused||!cursor)return;
    const list=$('.catalog-results');
    // Do not prefetch against the unstyled, full-height list during startup.
    if(['auto','scroll'].includes(getComputedStyle(list).overflowY)&&list.clientHeight>0&&list.scrollHeight-list.clientHeight-list.scrollTop<=160)void search(true);
  });
}
async function search(append = false,retry = false) {
  if(disposed||append&&(catalogLoading||!cursor||catalogPaused&&!retry))return;
  const version=++searchVersion;
  if (!append&&!retry) {
    cursor='';pageCursors.clear();emptyPages=0;catalogLoading=false;catalogPaused=false;$('#catalog-retry').hidden=true;status('#catalog-load-status');$('#catalog').setAttribute('aria-busy','false');syncFilters();
    if (!$('#search-form').reportValidity()) return;
    const filters=readFilters();
    if (filters.minPrice !== null && filters.maxPrice !== null && filters.minPrice > filters.maxPrice) {status('#catalog-status','Minimum price cannot exceed maximum price.',true);return;}
    activeSearch=filters;syncFilters();$('#catalog').replaceChildren();$('.catalog-results').scrollTop=0;
  }
  const next = append ? cursor : '';
  catalogLoading=true;catalogPaused=false;retryAppend=append;
  if(retry)emptyPages=0;
  $('#catalog').setAttribute('aria-busy','true');$('#catalog-retry').hidden=true;
  status('#catalog-status',append?'':'Loading…');status('#catalog-load-status',append?'Loading…':'');
  try {
    const result = await send('search',{...activeSearch,cursor:next}); if (disposed || version !== searchVersion) return;
    pageCursors.add(next);cursor=typeof result.cursor==='string'&&!pageCursors.has(result.cursor)?result.cursor:'';
    const before=append?$('#catalog').children.length:0;
    paintCatalog(result.items,append);
    const count=$('#catalog').children.length;
    emptyPages=count>before?0:emptyPages+1;
    status('#catalog-status',!count&&!cursor?'No items found.':'');
    status('#catalog-load-status',!cursor&&count?'No more items.':'');
    // Stop automatic crawling through long runs of filtered-out pages.
    if(cursor&&emptyPages>=3){catalogPaused=true;retryAppend=true;$('#catalog-retry').textContent=t('Continue searching');$('#catalog-retry').hidden=false;status('#catalog-load-status','No matching items on these pages.');}
  } catch(error) {
    if(version===searchVersion){catalogPaused=true;$('#catalog-retry').textContent=t('Retry');$('#catalog-retry').hidden=false;status(append?'#catalog-load-status':'#catalog-status',error.message,true);}
  }
  finally { if(version===searchVersion){catalogLoading=false;$('#catalog').setAttribute('aria-busy','false');queueMoreItems();} }
}
function paintPresets() {
  const list = $('#presets'); list.replaceChildren();
  if (!presets.length) el('p',list,'No saved outfits yet.');
  for (const preset of presets) {
    const row = el('div',list,undefined,'preset-row'); literal(el('span',row),preset.draft.name);
    button(row,'Load',()=>{epoch++;commit(preset.draft);});
    button(row,'Delete',()=>{presets=presets.filter(item=>item.id!==preset.id);persist({[C.presetsKey]:C.clone(presets)});paintPresets();});
  }
  I?.localize(list);
}
function history(action) {
  const source = action === 'undo' ? undo : redo, target = action === 'undo' ? redo : undo;
  if (!source.length) return; epoch++; target.push(C.clone(draft)); commit(source.pop(),false);
}
async function resource(value, options = {}) {
  if (disposed) throw Error('Preview closed.');
  const address = new URL(String(value),location.href), local = new URL('../assets/animation-preview/vendor/asset-data/',import.meta.url);
  if (address.origin === local.origin && address.pathname.startsWith(local.pathname)) return fetch(address.href);
  const builtin = address.hostname === 'assetdelivery.roblox.com' && builtinAssets[address.searchParams.get('id')];
  if (builtin && (options.method || 'GET') === 'GET') return Response.json({locations:[{location:new URL(builtin,new URL('../assets/animation-preview/vendor/',import.meta.url)).href}]});
  const result = await send('fetch',{url:String(value),method:options.method || 'GET',body:options.body,headers:Object.fromEntries(new Headers(options.headers))});
  const encoded = result.base64, bytes = new Uint8Array(encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0)); let offset = 0, started = performance.now();
  for (let index=0;index<encoded.length;index+=131072) {
    if (disposed) throw Error('Preview closed.');
    const text = atob(encoded.slice(index,index+131072)); for(let i=0;i<text.length;i++)bytes[offset++]=text.charCodeAt(i);
    if(performance.now()-started>=4){await new Promise(resolve=>setTimeout(resolve,0));started=performance.now();}
  }
  return new Response(bytes,{status:result.status,headers:{'content-type':result.mime}});
}
function tick(time) {
  frame = 0; if (disposed || document.hidden || !model) return;
  if (rigDirty && model.currentRig && !model.currentlyUpdating) {
    rigDirty=false;model.currentRig.preRender();RBXRenderer.addInstance(model.currentRig,model.auth);
    dirty=true;RBXRenderer.renderer.shadowMap.needsUpdate=true;
  }
  if (playing && time-last >= 1000/30-.5) { model.animateOnce(Math.min((time-last)/1000,.1)); last=time;dirty=true;RBXRenderer.renderer.shadowMap.needsUpdate=true; }
  if (dirty || time < interactionUntil) { dirty=false;RBXRenderer.animateAll(false); }
  if (awaitingRender && !model.currentlyUpdating) {
    let visible = 0;
    for (const [part,desc] of RBXRenderer.firstScene.renderDescs) {
      if (!desc.results?.some(mesh=>mesh.visible && mesh.geometry)) continue;
      let owner=part;while(owner&&owner!==model.currentRig)owner=owner.parent;
      if(owner&&++visible>=2){awaitingRender=false;status('#render-status');break;}
    }
  }
  frame=requestAnimationFrame(tick);
}
function resume(){if(!frame&&!disposed&&!document.hidden&&model){last=performance.now();frame=requestAnimationFrame(tick);}}
async function initRenderer() {
  FLAGS.ONLINE_ASSETS=true;FLAGS.USE_WORKERS=false;FLAGS.FETCH_FUNC=resource;FLAGS.API_REQUEST_RETRY=false;FLAGS.GEAR_ENABLED=true;
  FLAGS.IMAGE_FUNC=async url=>{const response=await resource(url);if(!response.ok)throw Error('Texture unavailable.');const object=URL.createObjectURL(await response.blob());urls.add(object);return object;};
  try {
    RBXRenderer.createLoadingIcon=false;
    if (!await RBXRenderer.fullSetup(true,true,false) || disposed) throw Error('3D preview is unavailable in this browser.');
    RBXRenderer.setBackgroundTransparent(true);RBXRenderer.renderer.setPixelRatio(Math.min(devicePixelRatio || 1,1.5));
    RBXRenderer.renderer.shadowMap.autoUpdate=false;RBXRenderer.renderer.shadowMap.needsUpdate=true;
    const scene=RBXRenderer.firstScene;scene.wellLitDirectionalLightIntensity*=2.5;
    scene.controls.addEventListener('change',()=>{dirty=true;interactionUntil=performance.now()+180;resume();});
    for(const signal of [scene.compiledRenderDesc,scene.failedRenderDesc])signal.Connect(()=>{dirty=true;RBXRenderer.renderer.shadowMap.needsUpdate=true;resume();});
    $('#viewport').append(RBXRenderer.getRendererElement());
    resizeObserver=new ResizeObserver(()=>{if(disposed)return;const box=$('#viewport');RBXRenderer.setRendererSize(Math.max(1,box.clientWidth),Math.max(1,box.clientHeight));dirty=true;resume();});resizeObserver.observe($('#viewport'));
    renderReady=true;renderDraft();
  }catch(error){status('#render-status',error.message,true);}
}
for(const [part,label]of C.colorKeys.map((part,i)=>[part,['Head','Torso','Left arm','Right arm','Left leg','Right leg'][i]])) {
  const node=el('label',$('#body-colors'));el('span',node,label);const input=el('input',node);input.type='color';input.dataset.color=part;input.setAttribute('aria-label',label);
  input.addEventListener('change',()=>{const next=C.clone(draft);next.avatar.bodyColor3s[part]=input.value.slice(1);commit(next);});
}
for(const [part,label]of C.scaleKeys.map((part,i)=>[part,['Height','Width','Head','Depth','Proportions','Body type'][i]])) {
  const node=el('label',$('#body-scales'));el('span',node,label);const input=el('input',node);input.type='range';input.dataset.scale=part;input.min=['proportion','bodyType'].includes(part)?'0':'.5';input.max=['proportion','bodyType'].includes(part)?'1':'2';input.step='.01';input.setAttribute('aria-label',label);
  input.addEventListener('change',()=>{const next=C.clone(draft);next.avatar.scale[part]=Number(input.value);commit(next);});
}
paintSubcategories();
I?.onChange(()=>{for(const group of document.querySelectorAll('#subcategory optgroup'))group.label=t(group.dataset.sourceLabel);if(!$('#catalog-filters').hidden)requestAnimationFrame(fitFilters);});
$('#search-form').addEventListener('submit',event=>{event.preventDefault();void search();});$('#category').addEventListener('change',()=>{paintSubcategories();void search();});$('#catalog-retry').addEventListener('click',()=>void search(retryAppend,true));
$('.catalog-results').addEventListener('scroll',queueMoreItems,{passive:true});
const paginationResize=new ResizeObserver(queueMoreItems);paginationResize.observe($('.catalog-results'));paginationResize.observe($('#catalog'));
addEventListener('resize',queueMoreItems);
for (const id of ['subcategory','item-source','ownership','sort','sort-period','min-price','max-price','on-sale']) $(`#${id}`).addEventListener('change',()=>void search());
function fitFilters() {$('#catalog-filters').style.setProperty('--rc-filter-space',`${Math.max(80,innerHeight-$('.catalog-tools').getBoundingClientRect().bottom-24)}px`);}
$('#more-filters').addEventListener('click',()=>{const open=$('#catalog-filters').hidden;if(open)fitFilters();$('#catalog-filters').hidden=!open;$('#more-filters').setAttribute('aria-expanded',String(open));});
addEventListener('resize',()=>{if(!$('#catalog-filters').hidden)fitFilters();});
function closeFilters() {$('#catalog-filters').hidden=true;$('#more-filters').setAttribute('aria-expanded','false');}
document.addEventListener('pointerdown',event=>{if(!event.target.closest('#catalog-filters,#more-filters'))closeFilters();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('#catalog-filters').hidden){closeFilters();$('#more-filters').focus();}});
$('#filter-limited').addEventListener('click',event=>{event.currentTarget.setAttribute('aria-pressed',String(event.currentTarget.getAttribute('aria-pressed') !== 'true'));void search();});
$('#filter-ugc').addEventListener('click',()=>{$('#item-source').value=$('#item-source').value === 'ugc' ? 'all' : 'ugc';void search();});
$('#filter-popular').addEventListener('click',()=>{const enabled=$('#sort').value !== '2';$('#sort').value=enabled?'2':'0';$('#sort-period').value=enabled?'3':'5';void search();});
$('#filter-free').addEventListener('click',()=>{const enabled=$('#filter-free').getAttribute('aria-pressed') !== 'true';$('#min-price').value=enabled?'0':'';$('#max-price').value=enabled?'0':'';$('#on-sale').checked=enabled;void search();});
$('#reset-filters').addEventListener('click',()=>{$('#category').value='11';paintSubcategories();$('#item-source').value='all';$('#ownership').value='all';$('#sort').value='0';$('#sort-period').value='5';$('#min-price').value='';$('#max-price').value='';$('#on-sale').checked=false;$('#filter-limited').setAttribute('aria-pressed','false');void search();});
$('#item-form').addEventListener('submit',event=>{event.preventDefault();const b=event.currentTarget.querySelector('button');void busy(b,()=>tryOn(C.reference($('#item-reference').value,$('#item-kind').value)));});
for(const rig of ['R6','R15'])$(`#rig-${rig.toLowerCase()}`).addEventListener('click',()=>{const next=C.clone(draft);next.avatar.playerAvatarType=rig;commit(next);});
$('#undo').addEventListener('click',()=>history('undo'));$('#redo').addEventListener('click',()=>history('redo'));
$('#reset').addEventListener('click',()=>{epoch++;commit(C.blank());});$('#camera').addEventListener('click',()=>{if(resetAvatarCamera(model,RBXRenderer)){dirty=true;interactionUntil=performance.now()+180;resume();}});
function closeEquipped(focus=false){document.body.removeAttribute('data-equipped-open');$('#equipped-toggle').setAttribute('aria-expanded','false');if(focus)$('#equipped-toggle').focus({preventScroll:true});}
$('#equipped-toggle').addEventListener('click',()=>{const open=!document.body.hasAttribute('data-equipped-open');document.body.toggleAttribute('data-equipped-open',open);$('#equipped-toggle').setAttribute('aria-expanded',String(open));if(open)$('#equipped').focus({preventScroll:true});});
$('#equipped-close').addEventListener('click',()=>closeEquipped(true));
$('#equipped-retry').addEventListener('click',()=>void loadEquippedDetails(true));
document.addEventListener('pointerdown',event=>{if(document.body.hasAttribute('data-equipped-open')&&!event.target.closest('#equipped-panel,#equipped-toggle'))closeEquipped();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.body.hasAttribute('data-equipped-open')){event.preventDefault();closeEquipped(true);}});
matchMedia('(min-width:1200px)').addEventListener('change',event=>{if(event.matches)closeEquipped();});
$('#motion').addEventListener('change',()=>{
  const choice=$('#motion').value;playing=choice!=='pause';
  if(playing&&model)void model.setMainAnimation(choice).catch(()=>status('#render-status','Some items could not be rendered.',true));
  dirty=true;resume();
});
$('#import-avatar').addEventListener('click',event=>void busy(event.currentTarget,async()=>{
  const version=++avatarLoadVersion,started=epoch,{avatar}=await send('avatar');if(disposed||started!==epoch||version!==avatarLoadVersion)return;
  const outfit=new OutfitModel().fromJson(avatar).outfit.toJson();outfit.assets=outfit.assets.filter(item=>C.wearable.has(item.assetType.id));epoch++;
  commit({version:1,name:draft.name,avatar:outfit});status('#action-status','Avatar imported into the sandbox.');
}));
$('#user-avatar-form').addEventListener('submit',event=>{
  event.preventDefault();const form=event.currentTarget,button=$('#load-user-avatar');if(button.disabled||!form.reportValidity())return;
  const reference=$('#user-avatar-reference').value;
  try{C.userReference(reference);}catch(error){status('#user-avatar-status',error.message,true);return;}
  const started=epoch,version=++avatarLoadVersion;button.disabled=true;form.setAttribute('aria-busy','true');status('#user-avatar-status','Loading user avatar…');$('#user-avatar-profile').hidden=true;
  void (async()=>{
    try{
      const {avatar,user}=await send('user-avatar',{reference});if(disposed||started!==epoch||version!==avatarLoadVersion)return;
      const outfit=new OutfitModel().fromJson(avatar).outfit.toJson();outfit.assets=outfit.assets.filter(item=>C.wearable.has(item.assetType.id));
      const next=C.normalize({version:1,name:draft.name,avatar:outfit});epoch++;commit(next);
      const link=$('#user-avatar-profile');literal(link,`${user.displayName} (@${user.name})`);link.href=`https://www.roblox.com/users/${user.id}/profile`;link.hidden=false;
      status('#user-avatar-status','Avatar imported into the sandbox.');
    }catch(error){if(!disposed&&started===epoch&&version===avatarLoadVersion)status('#user-avatar-status',error.message,true);}
    finally{button.disabled=false;form.removeAttribute('aria-busy');if(!disposed&&(started!==epoch||version!==avatarLoadVersion)&&$('#user-avatar-status').textContent===t('Loading user avatar…'))status('#user-avatar-status');}
  })();
});
$('#save-outfit').addEventListener('click',()=>{
  if(presets.length>=20){status('#action-status','You can save up to 20 sandbox outfits.',true);return;}
  const saved=C.clone(draft);saved.name=$('#outfit-name').value.trim() || t('Sandbox outfit');presets.push({id:crypto.randomUUID(),draft:saved});persist({[C.presetsKey]:C.clone(presets)});paintPresets();status('#action-status','Outfit saved locally.');
});
$('#export').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(C.normalize(draft),null,2)],{type:'application/json'}));const link=el('a',document.body);link.href=url;link.download='avatar-sandbox.json';link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('#import').addEventListener('click',()=>$('#import-file').click());$('#import-file').addEventListener('change',event=>void busy($('#import'),async()=>{
  const file=event.target.files[0];event.target.value='';if(!file)return;if(file.size>256*1024)throw Error('Invalid sandbox file.');let value;
  try{value=C.normalize(JSON.parse(await file.text()));}catch{throw Error('Invalid sandbox file.');}
  epoch++;commit(value);status('#action-status','Outfit imported.');
}));
$('#theme').addEventListener('click',()=>{
  if(embedded){globalThis.RobloxCustomizerSandboxAppearance?.openSettings();return;}
  const next=document.body.classList.contains('dark-theme')?'light':'dark';document.body.className=`${next}-theme`;persist({rcAvatarSandboxTheme:next});
});
I?.onChange(()=>{paintDraft();paintPresets();paintPrices();document.title=t('Avatar sandbox')+' · ROLUCustomizer';});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local')return;
  if(changes[scenes.key]){const value=scenes.normalize(changes[scenes.key].newValue);if(pendingPreviewScene===null||pendingPreviewScene===value){pendingPreviewScene=null;applyPreviewScene(value);}}
  if(changes[currencyCore.STORAGE_KEY]){currencySettings=currencyCore.normalizeSettings(changes[currencyCore.STORAGE_KEY].newValue);paintPrices();if(currencySettings.enabled)void loadCurrency();}
  if(changes[currencyCore.RATE_STORAGE_KEY]){const value=changes[currencyCore.RATE_STORAGE_KEY].newValue,clean=currencyCore.sanitizeRates(value);currencySnapshot=clean&&Number.isFinite(value.fetchedAt)&&value.fetchedAt<=Date.now()&&Date.now()-value.fetchedAt<30*86400000?{...clean,stale:Date.now()-value.fetchedAt>86400000}:null;paintPrices();}
});
document.addEventListener('keydown',event=>{if(event.target.closest('input,select,textarea'))return;if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())){event.preventDefault();history(event.key.toLowerCase()==='y'||event.shiftKey?'redo':'undo');}});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;}else{dirty=true;resume();queueMoreItems();}});
addEventListener('pagehide',()=>{disposed=true;clearTimeout(renderTimer);cancelAnimationFrame(frame);cancelAnimationFrame(loadFrame);paginationResize.disconnect();resizeObserver?.disconnect();model?.destroy();for(const scene of [...RBXRenderer.scenes])scene.destroy();RBXRenderer.renderer?.dispose();for(const url of urls)URL.revokeObjectURL(url);},{once:true});
paintDraft();paintPresets();
try {
  const sceneVersion=previewSceneVersion;
  const stored=await chrome.storage.local.get([C.key,C.presetsKey,'rcAvatarSandboxTheme',currencyCore.STORAGE_KEY,currencyCore.RATE_STORAGE_KEY,scenes.key]);
  if(sceneVersion===previewSceneVersion)applyPreviewScene(stored[scenes.key]);
  currencySettings=currencyCore.normalizeSettings(stored[currencyCore.STORAGE_KEY]);
  const cached=stored[currencyCore.RATE_STORAGE_KEY],clean=currencyCore.sanitizeRates(cached);
  if(clean&&Number.isFinite(cached.fetchedAt)&&cached.fetchedAt<=Date.now()&&Date.now()-cached.fetchedAt<30*86400000)currencySnapshot={...clean,stale:Date.now()-cached.fetchedAt>86400000};
  if(stored[C.key])draft=C.normalize(stored[C.key]);
  if(Array.isArray(stored[C.presetsKey]))presets=stored[C.presetsKey].slice(0,20).flatMap(item=>{try{return[{id:String(item.id).slice(0,100),draft:C.normalize(item.draft)}]}catch{return[]}});
  if(!embedded){const theme=stored.rcAvatarSandboxTheme || (matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.body.className=theme==='light'?'light-theme':'dark-theme';}
}catch{status('#action-status','Could not restore the sandbox draft.',true);}
paintDraft();paintPresets();void initRenderer();void search();if(currencySettings.enabled)void loadCurrency();
