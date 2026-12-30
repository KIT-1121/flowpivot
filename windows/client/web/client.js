'use strict';
const $ = (s,el=document) => el.querySelector(s);
const all = (s,el=document) => [...el.querySelectorAll(s)];
const html = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[a]);
const native = window.chrome?.webview;
const page = $('#page');
let windowChrome=null;
const observedHeights=new WeakMap();
const pageSizes=new ResizeObserver(entries=>{
  for(const entry of entries){
    const target=entry.target;
    const chromeSize=target.id==='sidebar'?'--compact-nav-height':target.id==='traffic'?'--traffic-height':null;
    if(!chromeSize&&!page.contains(target))continue;
    const height=Math.round(entry.borderBoxSize?.[0]?.blockSize??target.offsetHeight);
    if(observedHeights.get(target)===height)continue;
    observedHeights.set(target,height);
    const area=chromeSize?document.documentElement:page;
    area.style.setProperty(chromeSize??'--page-title-height',height+'px');
  }
});
pageSizes.observe($('#sidebar'),{box:'border-box'});
pageSizes.observe($('#traffic'),{box:'border-box'});
const requests = new Map();
const labels = {home:'首页',sources:'订阅',nodes:'节点',connections:'连接',usage:'统计',reach:'连通性检测',ip:'IP 纯净度检测',settings:'设置'};
const book = [['YouTube','https://www.youtube.com/'],['ChatGPT','https://chatgpt.com/'],['Netflix','https://www.netflix.com/']];
let route='home', checksOpen=false, working='', snapshot=null, pending=0, polling=null, serial=0, menuId=null, editor=null, toastTimer, mode='system', reach=new Map(), reachRun=null;
let switchingNode=null;
const ipSources=['ipwho.is','api.ip.sb','api.ipquery.io','proxycheck.io'];
const selectedIpSources=new Set(), ipReports=new Map();
let ipRun=null;
function load(key, fallback) { try{return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch{return fallback;} }
function store(key,v) { try{localStorage.setItem(key,JSON.stringify(v));}catch{} }
function setupSidebarResize(){
  const divider=$('#sidebar-divider'), sidebar=$('#sidebar'), shell=sidebar.parentElement;
  const narrowDefault=matchMedia('(max-width:1050px)'), minimum=208;
  const maxWidth=()=>{
    const width=document.documentElement.clientWidth;
    return Math.max(minimum,Math.min(360,Math.floor(width*.32),width-510));
  };
  const clamp=(width,maximum)=>Math.min(maximum,Math.max(minimum,Math.round(width)));
  const stored=load('sidebar-width',null);
  let preferred=Number.isFinite(stored)?stored:null, drag=null, visibleWidth, visibleMaximum;
  divider.setAttribute('aria-valuemin',minimum);
  const update=(width,maximum=maxWidth())=>{
    const visible=clamp(width??(narrowDefault.matches?192:224),maximum);
    if(visible!==visibleWidth){
      visibleWidth=visible;
      shell.style.setProperty('--sidebar-width',visible+'px');
      divider.setAttribute('aria-valuenow',visible);
    }
    if(maximum!==visibleMaximum){
      visibleMaximum=maximum;
      divider.setAttribute('aria-valuemax',maximum);
    }
  };
  const save=width=>{
    const maximum=maxWidth();
    preferred=clamp(width,maximum);
    store('sidebar-width',preferred);
    update(preferred,maximum);
  };
  const scheduleDrag=()=>{
    if(drag.frame)return;
    const active=drag;
    active.frame=requestAnimationFrame(()=>{
      active.frame=0;
      if(drag===active)update(active.nextWidth,active.maximum);
    });
  };
  divider.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||drag)return;
    const width=sidebar.getBoundingClientRect().width;
    drag={id:e.pointerId,x:e.clientX,width,nextWidth:width,maximum:maxWidth(),frame:0};
    shell.dataset.resizing='';
    divider.setPointerCapture(e.pointerId);
    divider.focus({preventScroll:true});
    e.preventDefault();
  });
  divider.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    drag.nextWidth=drag.width+e.clientX-drag.x;
    scheduleDrag();
  });
  const finish=e=>{
    if(drag?.id!==e.pointerId)return;
    const active=drag;
    drag=null;
    if(active.frame)cancelAnimationFrame(active.frame);
    delete shell.dataset.resizing;
    if(e.type==='pointerup'&&e.clientX!==active.x)save(active.width+e.clientX-active.x);
    else update(preferred);
  };
  for(const event of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(event,finish);
  divider.addEventListener('keydown',e=>{
    const width=sidebar.getBoundingClientRect().width;
    const keys={ArrowLeft:width-16,ArrowRight:width+16,Home:minimum,End:maxWidth()};
    if(!Object.hasOwn(keys,e.key))return;
    e.preventDefault();save(keys[e.key]);
  });
  addEventListener('resize',()=>{
    if(!drag){update(preferred);return;}
    drag.maximum=maxWidth();
    scheduleDrag();
  });
  update(preferred);
}
setupSidebarResize();
let language=load('language','zh-CN')==='en'?'en':'zh-CN';
let sourceError='';
const isSubscriptionNetworkError=message=>Boolean(message?.startsWith('网络：'));
const subscriptionNetworkHelp='其他 VPN 或代理可能影响订阅下载。如果你正在使用，请先断开其他 VPN，关闭其系统代理或 TUN 模式，再回到 ZPN 重试。';
function tr(value){
  if(language!=='en'||typeof value!=='string')return value;
  if(english.has(value))return english.get(value);
  for(const [rx,replace] of translationRules){const m=value.match(rx);if(m)return replace(...m);}
  return value;
}
const staticLabels=new WeakMap();
function localize(root){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const n=walker.currentNode, original=staticLabels.get(n)??n.data, key=original.trim();
    if(n.parentElement.closest('[data-verbatim],[data-verbatim-content]')||!key)continue;
    const localized=tr(key);
    if(localized!==key||staticLabels.has(n)){staticLabels.set(n,original);n.data=original.replace(key,()=>localized);}
  }
  for(const element of [root,...all('[aria-label],[placeholder],[title]',root)]){
    if(element.closest('[data-verbatim],[data-verbatim-label]')===element||element.closest('[data-verbatim]'))continue;
    const labels=element._flowLabels??={};
    for(const a of ['aria-label','placeholder','title']){
      if(!element.hasAttribute(a))continue;
      const original=labels[a]??element.getAttribute(a);
      labels[a]=original;element.setAttribute(a,tr(original));
    }
  }
}
function applyLanguage(){
  document.documentElement.lang=language;
  for(const element of all('.side > :not(#nav), body > dialog, #source-menu, #startup, #stale-status'))localize(element);
  $('#nav').setAttribute('aria-label',tr('工作台'));
  page.setAttribute('aria-label',tr('页面内容'));
  if(windowChrome)paintWindowControls(windowChrome);
  void nativeCall('language',{value:language}).catch(()=>{});
}
function address(v) {
  if(!String(v).trim())return null;
  try{const u=new URL(/^[a-z]+:\/\//i.test(v.trim())?v.trim():'https://'+v.trim());return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
const latencyRuns={single:null,batch:null};
let latencyError=null, importStage='', importPreview=null;
const importCores=new Set();
let update={checking:false,started:false,offer:null,text:"",promptAfterEditor:false};
let sites=load('sites',[]); sites=Array.isArray(sites)?sites.map(address).filter(Boolean).slice(0,20):[];
const connectionColumns={host:'目标',process:'进程',route:'走向',rule:'规则',network:'协议',up:'上传',down:'下载'};
const savedConnections=load('connection-view',{});
const connectionPrefs={
  filter:['all','direct','routed'].includes(savedConnections.filter)?savedConnections.filter:'all',
  sort:['original','host','up','down'].includes(savedConnections.sort)?savedConnections.sort:'original',
  columns:Array.isArray(savedConnections.columns)?Object.keys(connectionColumns).filter(k=>k==='host'||savedConnections.columns.includes(k)):['host','route','rule']
};
let connectionQuery='';
const routeLabels={direct:'直连',proxy:'代理'};
const routeKinds={keyword:'域名关键词',regex:'域名正则',exact:'精确域名',ip:'IP 地址',process:'进程名称'};
const themes={clarity:'澄光',glass:'玻璃',candy:'云朵奶糖',light:'浅色',dark:'深色',mist:'雾蓝',paper:'暖纸',ink:'墨蓝'};
const layouts={
  classic:['经典布局','链路示意图','network'],flclash:['FlClash','实时仪表盘','layers'],
  verge:['Clash Verge','网络概览','activity'],hiddify:['Hiddify','一键连接','power'],
  v2rayn:['v2rayN','节点表格','file'],cfw:['Clash for Windows','快捷设置','settings'],
  rocket:['Shadowrocket','分组列表','archive']
};
const savedLayout=load('home-layout','classic');
let layout=typeof savedLayout==='string'&&Object.hasOwn(layouts,savedLayout)?savedLayout:'classic';
const defaultTheme='clarity', savedTheme=load('theme',defaultTheme);
// Older clients used Glass as their default. Keep the old preference intact
// until a user explicitly opts into the new luminous variant.
const initialTheme=savedTheme==='glass'&&!load('luminous-glass',false)?defaultTheme:savedTheme;
// The old Cloud Candy shortcut overwrote the theme without saving a return choice.
const previousTheme=load('theme-before-candy',null);
let legacyCandy=savedTheme==='candy'&&previousTheme===null;
let returnTheme=typeof previousTheme==='string'&&previousTheme!=='candy'&&Object.hasOwn(themes,previousTheme)?previousTheme:defaultTheme;
function chooseTheme(theme){
  if(!Object.hasOwn(themes,theme))return;
  const current=document.documentElement.dataset.theme;
  if(theme==='candy'){
    if(current!=='candy')returnTheme=current;
    store('theme-before-candy',returnTheme);
  }
  if(theme==='glass')store('luminous-glass',true);
  legacyCandy=false;
  hideGlow();applyTheme(theme);store('theme',theme);
}
function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  void nativeCall('theme',{value:theme}).catch(()=>{});
}
applyTheme(typeof initialTheme==='string'&&Object.hasOwn(themes,initialTheme)?initialTheme:defaultTheme);
function nativeCall(action,args={},onProgress) {
  if(!native)return Promise.reject(new Error('请在 ZPN Windows 客户端中打开。'));
  const id=++serial;
  return new Promise((resolve,reject)=>{
    const expire=()=>{requests.delete(id);reject(new Error('后台操作超时。'));};
    const request={resolve,reject,timeout:setTimeout(expire,125000),onProgress,extend:action==='delay'?expire:null};
    requests.set(id,request);native.postMessage({id,action,args});
  });
}
function paintWindowControls(state){
  if(typeof state?.custom!=='boolean')return;
  windowChrome=state;
  const controls=$('#window-controls'), maximize=$('[data-act=window-maximize]',controls);
  document.documentElement.classList.toggle('has-window-controls',state.custom);
  document.documentElement.classList.toggle('window-maximized',state.custom&&state.maximized);
  controls.hidden=!state.custom;
  $('#window-resize-edges').hidden=!state.custom||state.maximized;
  controls.setAttribute('aria-label',tr('窗口操作'));
  $('[data-act=window-minimize]',controls).setAttribute('aria-label',tr('最小化'));
  $('[data-act=window-close]',controls).setAttribute('aria-label',tr('关闭窗口'));
  maximize.setAttribute('aria-label',tr(state.maximized?'还原窗口':'最大化'));
  maximize.classList.toggle('restore',state.maximized);
  for(const button of all('button',controls))button.title=button.getAttribute('aria-label');
}
native?.addEventListener('message',e=>{
  const d=e.data;
  if(d?.windowChrome){paintWindowControls(d.windowChrome);return;}
  if(['system','tun'].includes(d?.proxyMode)){mode=d.proxyMode;paint();return;}
  const r=requests.get(d?.id);
  if(!r)return;
  if(d.progress){
    if(r.extend){clearTimeout(r.timeout);r.timeout=setTimeout(r.extend,125000);}
    r.onProgress?.(d.progress);return;
  }
  requests.delete(d.id);clearTimeout(r.timeout);d.ok?r.resolve(d.body):r.reject(new Error(d.body));
});
function toast(message){const t=$('#toast');t.textContent=tr(message);t.classList.add('visible','show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('visible','show'),3800);}
let disconnectNoticeTimer;
function takeSnapshot(next){
  const previous=snapshot;
  snapshot=next;
  $('#stale-status').hidden=true;
  sampleDashboard(next,previous);
  if(next.autoDelayRunning&&!previous?.autoDelayRunning&&latencyError?.run.groupId==='')latencyError=null;
  const selectedMode=next.online?next.mode:next.proxyMode;
  if(['system','tun'].includes(selectedMode))mode=selectedMode;
  const diagnosticsChanged=!!previous&&['online','source','node','engine','mode','port','proxyRevision']
    .some(key=>previous[key]!==next[key]);
  if(diagnosticsChanged){
    reach.clear();ipReports.clear();
    if(reachRun)reachRun.invalidated=true;
    if(ipRun)ipRun.invalidated=true;
  }
  const disconnected=(next.subscriptionDisconnectRevision??0)>(previous?.subscriptionDisconnectRevision??0);
  if(disconnected){
    const notice=$('#subscription-disconnect');
    $('span',notice).textContent=tr('当前节点已变更或被移除，代理已断开。');
    notice.hidden=false;
    clearTimeout(disconnectNoticeTimer);
    disconnectNoticeTimer=setTimeout(()=>{notice.hidden=true;},3000);
  }
  return diagnosticsChanged;
}
const glyphs={home:'home',sources:'archive',nodes:'network',connections:'activity',usage:'chart',settings:'settings',reach:'activity',ip:'globe'};
const badge=(text,kind='')=>`<span class="badge ${kind}">${html(text)}</span>`;
const square=glyph=>`<span class="square">${icon(glyph)}</span>`;
function heading(action=''){return `<header class="page-head"><h1 tabindex="-1">${labels[route]}</h1>${action}</header>`;}
function button(text,act,extra='',primary=false,glyph='',classes=''){return `<button class="button${primary?' primary':''} ${classes}" type="button" data-act="${act}" ${extra}>${glyph?icon(glyph):''}${html(tr(text))}</button>`;}
function empty(text,glyph='activity'){return `<div class="empty">${square(glyph)}<p>${html(text)}</p></div>`;}
function active(){return (snapshot?.nodes||[]).find(n=>n.id===snapshot.node);}
function nodeCaption(){
  if(snapshot.online&&snapshot.runningNodeName)return snapshot.runningNodeName+' · '+snapshot.engine;
  const node=active();
  const group=nodeGroups().find(g=>g.Id===snapshot.activeGroup);
  return node?(group?group.Name+' · '+tr('自动选择')+' → ':'')+node.name+' · '+(snapshot.engine||node.engine):tr('未选择节点');
}
function diagnosticRoute(){return route==='reach'||route==='ip';}
const compactNavigation=matchMedia('(max-width: 760px)');
compactNavigation.addEventListener('change',()=>{
  checksOpen=!compactNavigation.matches&&diagnosticRoute();
  if($('#nav-group'))nav();
});
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');

// Quick navigation only opens a destination. It never starts a connection or changes a setting.
const quickDialog=$('#quick-dialog'), quickSearch=$('#quick-search'), quickResults=$('#quick-results');
const quickTargets=[
  ...Object.entries(labels).map(([to,title])=>[to,title]),
  ['home','布局与主题','.layout-button'],['sources','导入链接','[data-act=import]'],
  ['nodes','定位当前节点','[data-act=locate-node]'],['nodes','分组管理','[data-act=node-groups]'],['connections','分流规则','#domain-rules-open'],
  ['settings','界面主题','#theme'],['settings','界面语言','#language'],['settings','关闭窗口时','#close-behavior'],
  ['settings','开机启动','[data-act=autostart]'],['settings','通用 JSON 首选核心','#preferred'],
  ['settings','本机代理端口','#proxy-port'],['settings','延迟检测地址','#delay-url'],
  ['settings','自动测速间隔（分钟）','#auto-delay-minutes'],['settings','软件更新','[data-act=app-check]'],
  ['settings','运行日志','[data-act=logs-view]']
];
function highlightQuick(option){
  const previous=$('[aria-selected=true]',quickResults);
  if(previous)previous.setAttribute('aria-selected','false');
  if(!option){quickSearch.removeAttribute('aria-activedescendant');return;}
  option.setAttribute('aria-selected','true');
  quickSearch.setAttribute('aria-activedescendant',option.id);
  option.scrollIntoView({block:'nearest'});
}
function filterQuick(){
  const query=quickSearch.value.trim().toLowerCase();
  // An English word match such as “port” in “Local proxy port” outranks “Import”.
  const score=text=>text===query?0:text.split(' ').some(word=>word.startsWith(query))?1:text.includes(query)?2:3;
  const matches=quickTargets.map(([,title],i)=>({i,rank:Math.min(score(title.toLowerCase()),score((english.get(title)||title).toLowerCase()))}))
    .filter(item=>item.rank<3).sort((a,b)=>a.rank-b.rank);
  quickResults.innerHTML=matches.map(({i})=>{
    const [to,title,selector]=quickTargets[i];
    return `<div id="quick-${i}" role="option" aria-selected="false" data-target="${i}">${icon(glyphs[to])}<span>${html(tr(title))}</span><small>${selector?tr(labels[to]):''}</small>${icon('right')}</div>`;
  }).join('');
  $('#quick-empty').hidden=!!quickResults.childElementCount;
  quickResults.scrollTop=0;highlightQuick(quickResults.firstElementChild);
}
function openQuick(){
  if(!snapshot||$('dialog[open]'))return;
  menuClose();quickSearch.value='';quickDialog.showModal();filterQuick();quickSearch.focus();
}
function jumpQuick(option){
  if(!option)return;
  const [to,,selector]=quickTargets[option.dataset.target];
  quickDialog.close();navigate(to);
  if(to==='settings'&&$('#settings-find').value)resetSearch($('#settings-find'));
  const target=selector?$(selector,page):$('h1',page);
  if(!target||target.hidden){$('h1',page).focus();return;}
  if(target.dataset.act==='locate-node'){locateNode();return;}
  const row=target.closest('.row')||target;
  if(target.disabled)row.tabIndex=-1;
  (target.disabled?row:target).focus({preventScroll:true});
  row.scrollIntoView({block:selector?'center':'start'});
  if(selector&&!reduceMotion.matches)row.animate([{boxShadow:'inset 0 0 0 2px var(--accent)'},{boxShadow:'inset 0 0 0 2px transparent'}],{duration:950});
}
quickSearch.addEventListener('input',filterQuick);
quickSearch.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();quickDialog.close();return;}
  const option=$('[aria-selected=true]',quickResults);
  if(e.key==='Enter'){e.preventDefault();jumpQuick(option);}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    highlightQuick(e.key==='ArrowDown'?option?.nextElementSibling||quickResults.firstElementChild:option?.previousElementSibling||quickResults.lastElementChild);
  }
});
quickResults.addEventListener('click',e=>jumpQuick(e.target.closest('[data-target]')));
function resetSearch(input){
  input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
}


// Move only the selection surface. The label, focus outline and click target stay put.
const selectionAnimations=new WeakMap();
reduceMotion.addEventListener('change',()=>{
  if(reduceMotion.matches){
    for(const animation of document.getAnimations()){
      if(animation.id==='selection'||animation.id==='node-sort')animation.cancel();
    }
  }
});
function moveSelection(previous,next){
  if(!previous||!next||previous===next||document.documentElement.dataset.theme!=='clarity')return;
  const group=next.closest('.seg,#nav');
  const running=selectionAnimations.get(group);
  if(reduceMotion.matches){running?.animation.cancel();return;}
  const from=previous.getBoundingClientRect(),to=next.getBoundingClientRect();
  if(!from.width||!to.width)return;
  const remaining=running?1-(running.animation.effect.getComputedTiming().progress??1):0;
  const x=from.x-to.x+(running?.x||0)*remaining,y=from.y-to.y+(running?.y||0)*remaining;
  running?.animation.cancel();
  const animation=next.animate([
    {transform:'translate('+x+'px,'+y+'px) scaleX('+from.width/to.width+')'},
    {transform:'none'}
  ],{id:'selection',pseudoElement:'::after',duration:295,easing:'cubic-bezier(.2,.85,.24,1.045)'});
  selectionAnimations.set(group,{animation,x,y});
  animation.onfinish=animation.oncancel=()=>{
    if(selectionAnimations.get(group)?.animation===animation)selectionAnimations.delete(group);
  };
}
function selectSegment(key,value){
  const group=$('.seg',page);
  if(!group)return;
  const previous=$('[aria-pressed=true]',group);
  const buttons=all('button',group);
  const next=buttons.find(b=>b.dataset[key]===value);
  if(previous!==next||!previous){
    for(const button of buttons)button.setAttribute('aria-pressed',String(button===next));
    moveSelection(previous,next);
  }
  for(const button of buttons)button.disabled=!!pending;
}
function nav(){
  const previous=$('#nav [aria-current=page]');
  if(!$('#nav .nav-stage')){
    const item=(k,sub=false)=>`<button type="button" class="nav-link${sub?' sub-link':''}" data-route="${k}">${icon(glyphs[k])}<span>${labels[k]}</span></button>`;
    $('#nav').innerHTML=`<div class="nav-stage">`+['home','sources','nodes','connections','usage'].map(k=>item(k)).join('')+`<div id="nav-group" class="nav-group"><button class="nav-link nav-parent" id="checks-toggle" type="button" data-act="checks-toggle" aria-label="检测" aria-controls="checks-subnav">${icon('scan')}<span>检测</span>${icon('chevron','nav-chevron')}</button><div class="subnav" id="checks-subnav"><div class="subnav-inner">${item('reach',true)}${item('ip',true)}</div></div></div>`+item('settings')+`</div>`;
  }
  all('[data-route]',$('#nav')).forEach(link=>{
    $('span',link).textContent=tr(labels[link.dataset.route]);
    if(link.dataset.route===route)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
  $('#checks-toggle span').textContent=tr('检测');$('#checks-toggle').setAttribute('aria-label',tr('检测'));
  paintNav();
  moveSelection(previous,$('#nav [aria-current=page]'));
}
function paintNav(){
  const group=$('#nav-group'), toggle=$('#checks-toggle');
  const collapseActive=diagnosticRoute()&&!checksOpen;
  group.classList.toggle('nav-group-open',checksOpen);
  group.classList.toggle('nav-group-active',diagnosticRoute());
  toggle.setAttribute('aria-expanded',String(checksOpen));
  if(collapseActive)toggle.setAttribute('aria-current','page');else toggle.removeAttribute('aria-current');
  $('#checks-subnav').inert=!checksOpen;
}
const pointer=$('#pointer-glow'), precisePointer=matchMedia('(hover: hover) and (pointer: fine)');
let pointerFrame=0,pointerX=0,pointerY=0;
const clearGlass=matchMedia('(prefers-reduced-transparency:no-preference) and (forced-colors:none)');
let reflection=null;
function clearReflection(){
  if(!reflection)return;
  reflection.style.removeProperty('--shine-x');
  reflection.style.removeProperty('--shine-y');
  reflection=null;
}
function hideGlow(){
  if(pointerFrame)cancelAnimationFrame(pointerFrame);
  pointerFrame=0;pointer.removeAttribute('data-on');
  clearReflection();
}
page.addEventListener('pointermove',event=>{
  const theme=document.documentElement.dataset.theme;
  if(event.pointerType!=='mouse'||reduceMotion.matches||!precisePointer.matches)return;
  if(theme==='glass'&&clearGlass.matches){
    const surface=event.target.closest('.hero,.source-card,.mode-card,.home-actions,.usage-overview,.check-panel,.tile');
    if(surface!==reflection){clearReflection();reflection=surface;}
    if(!reflection)return;
  }else if(theme!=='light'&&theme!=='dark')return;
  pointerX=event.clientX;pointerY=event.clientY;
  if(!pointerFrame)pointerFrame=requestAnimationFrame(()=>{
    pointerFrame=0;
    if(theme==='glass'){
      if(!reflection)return;
      const bounds=reflection.getBoundingClientRect();
      reflection.style.setProperty('--shine-x',(pointerX-bounds.left)+'px');
      reflection.style.setProperty('--shine-y',(pointerY-bounds.top)+'px');
      return;
    }
    pointer.style.setProperty('--glow-x',pointerX+'px');pointer.style.setProperty('--glow-y',pointerY+'px');pointer.dataset.on='yes';
  });
});
clearGlass.addEventListener('change',hideGlow);
$('.shell').addEventListener('scroll',hideGlow,{passive:true});
page.addEventListener('pointerleave',hideGlow);
window.addEventListener('blur',hideGlow);
reduceMotion.addEventListener('change',hideGlow);precisePointer.addEventListener('change',hideGlow);
function home(){
  const address=`<button type="button" id="local-proxy" class="local-proxy" data-act="copy-proxy" title="复制本机代理地址" hidden>${icon('copy')}<span></span></button>`;
  return heading()+`<section class="hero enter" id="session" data-status="offline" aria-label="启停控制">
    <svg class="launch-stream" viewBox="0 0 400 140" preserveAspectRatio="none" aria-hidden="true" fill="none">
      <defs><linearGradient id="launch-light"><stop stop-color="currentColor" stop-opacity="0"/><stop offset=".43" stop-color="currentColor"/><stop offset="1" stop-color="var(--hero-accent)"/></linearGradient></defs>
      ${Array.from({length:9},(_,i)=>`<path d="M0 ${12+14*i} C90 ${12+14*i} 112 70 175 70 C248 70 257 ${-12+i*20} 305 ${46+i*6} S362 70 400 70" stroke="url(#launch-light)" pathLength="100"/>`).join('')}
    </svg>
    <div class="hero-content">
      <button type="button" class="power" id="power" data-act="power" disabled>${icon('power')}<span id="power-label">启动</span></button>
    </div>
    <div class="home-route">
      <div class="route-state"><div class="home-status" role="status"><i class="dot" aria-hidden="true"></i><span id="session-title">未连接</span></div><span id="home-duration" hidden></span></div>
      ${routeDiagram(address)}
    </div>
  </section>
  <section class="card mode-card enter" aria-labelledby="mode-title">
    <div class="mode-label">${square('layers')}<div><h2 id="mode-title">代理模式</h2><small id="mode-summary" role="status"></small></div></div>
    <div class="seg" role="group" aria-label="代理模式"><button type="button" data-act="mode" data-mode="system">系统代理</button><button type="button" data-act="mode" data-mode="tun">TUN</button></div>
  </section>`;
}
function elapsedTime(seconds=0){
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function nodeLatency(node){
  const ms=delayRank(node?.delay);
  return ms>0&&ms<Number.MAX_SAFE_INTEGER?ms+' ms':tr(node?.delay==='failed'?'未测通':'未测速');
}
function homeActions(){
  const step=(to,label)=>`<button type="button" data-act="dash-page" data-page="${to}">${square(glyphs[to])}<span><small>${label}</small><strong data-verbatim></strong><small class="action-detail" data-verbatim></small></span>${icon('right')}</button>`;
  return `<section id="start-guide" class="card action-guide" hidden>${square('archive')}<div><h2></h2><p></p></div>${button('','dash-page','data-page="sources"',true)}</section>
    ${layout==='classic'?`<section class="card home-actions enter" aria-label="连接快捷操作">${step('sources','当前订阅')}${step('nodes','当前节点')}${step('reach','连通性检测')}</section>${trafficTimeline()}`:''}`;
}
function paintHomeActions(){
  const guide=$('#start-guide'), source=snapshot.sources.find(s=>s.id===snapshot.source), node=active();
  const blocked=mode==='tun'&&(!snapshot.canTun||node?.engine!=='Mihomo');
  guide.hidden=snapshot.online||!!(source&&node?.ready&&(layout==='classic'||!blocked));
  if(!guide.hidden){
    const [title,note,action,to]=!snapshot.sources.length?
      ['先导入一个订阅','支持 HTTPS 订阅、节点链接或本地文件。导入后由你决定何时连接。','去导入','sources']:
      !source?['请选择订阅','选择后即可查看可用节点。','选择订阅','sources']:
      !node?.ready?['请选择可用节点','查看节点和内核状态，再尝试连接。','查看节点','nodes']:
      ['当前无法使用 TUN','可切换到系统代理，或检查管理员权限和节点类型。','查看节点','nodes'];
    $('h2',guide).textContent=tr(title);$('p',guide).textContent=tr(note);
    $('button',guide).textContent=tr(action);$('button',guide).dataset.page=to;
  }
  const actions=$('.home-actions');
  if(!actions)return;
  const duration=$('#home-duration');
  duration.hidden=!snapshot.online||!Number.isFinite(snapshot.uptimeSeconds)||working==='proxy-mode';
  if(!duration.hidden)duration.textContent=elapsedTime(snapshot.uptimeSeconds);
  const useTun=(snapshot.online?snapshot.mode:mode)==='tun';
  const summary=$('#mode-summary');
  const description=tr(!useTun?'为使用系统代理的应用转发流量':
    !snapshot.online&&!snapshot.canTun?'请从托盘退出并以管理员身份重启 ZPN':
    !snapshot.online&&node&&node.engine!=='Mihomo'?'请切换到 Mihomo 节点以使用 TUN':'通过虚拟网卡接管路由和 DNS');
  const busy=working==='proxy-mode'||(working==='start'&&useTun);
  const warning=busy?'':snapshot.warning||(!snapshot.online&&node&&!node.ready?'内置内核文件缺失，请重新安装或完整解压 ZPN。':'');
  const message=busy?tr(working==='start'?'正在启动 TUN，等待网卡就绪…':'正在切换代理模式…'):warning?tr(warning):description;
  summary.classList.toggle('blocked',!snapshot.online&&blocked&&!!node&&!busy);
  summary.classList.toggle('warning',!!warning);
  if(summary.textContent!==message)summary.textContent=summary.title=message;
  actions.hidden=!source;
  $('.trend').hidden=!source;
  if(source)paintTimeline();
  if(!source)return;
  const configured=targets(),results=configured.map(([,url])=>reach.get(url)).filter(Boolean);
  const passed=results.filter(r=>r.status>=200&&r.status<400).length;
  const quota=source.quota;
  const details=[
    [tr((source.count??snapshot.nodes?.length??0)+' 个节点'),quota?.remaining!=null?tr('剩余')+' '+bytes(quota.remaining):source.format],
    [snapshot.engine||node?.engine,node?.kind?.toUpperCase(),node&&nodeLatency(node)],
    [tr('已配置站点')+' '+configured.length,reachRun&&!reachRun.invalidated?tr('检测中…'):results.length?tr('上次可达')+' '+passed+' / '+results.length:'']
  ];
  const values=[source.name||'—',snapshot.runningNodeName||node?.name||tr('未选择节点'),tr(snapshot.online?'检查网站访问':'连接后检测')];
  all('button',actions).forEach((item,i)=>{
    const title=$('strong',item),note=$('.action-detail',item),detail=details[i].filter(Boolean).join(' · ');
    if(title.textContent!==values[i])title.textContent=title.title=values[i];
    if(note.textContent!==detail)note.textContent=note.title=detail;
  });
}
const historyWindow=600000, rateHistory=[];
let trendMinutes=10;

function trafficTimeline(){
  const series=['down','up'].map(key=>`<g class="trend-${key}">
    <linearGradient id="shade-${key}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/></linearGradient>
    <path fill="url(#shade-${key})"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </g>`).join('');
  return `<section class="card trend enter" aria-labelledby="trend-title">
    <header>${square('chart')}<h2 id="trend-title">流量分时</h2>
      <div class="trend-legend"><span class="trend-down">↓ 下载</span><b></b><span class="trend-up">↑ 上传</span><b></b></div>
      <div class="trend-ranges" role="group" aria-label="时间范围">${[1,5,10].map(n=>`<button type="button" aria-pressed="${trendMinutes===n}" data-minutes="${n}">${n} 分钟</button>`).join('')}</div>
    </header>
    <div class="trend-plot">
      <div class="trend-scale" aria-hidden="true"><span></span><span></span><span>0</span></div>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${series}</svg>
      <div class="trend-ticks" aria-hidden="true">${'<span></span>'.repeat(6)}</div>
      <span class="trend-empty"></span>
      <input type="range" min="0" max="1000" value="1000" aria-label="查看分时速率" disabled>
      <div class="trend-cursor" hidden><output></output></div>
    </div>
  </section>`;
}
function clockLabel(time,seconds=false){
  const date=new Date(time);
  return date.toTimeString().slice(0,seconds?8:5);
}
function bindTimeline(){
  const plot=$('.trend-plot'),slider=$('input',plot),cursor=$('.trend-cursor',plot);
  for(const button of all('.trend-ranges button'))button.onclick=()=>{
    trendMinutes=Number(button.dataset.minutes);
    for(const b of all('.trend-ranges button'))b.setAttribute('aria-pressed',String(b===button));
    cursor.hidden=true;
    paintTimeline();
  };
  slider.onpointermove=event=>{
    if(slider.disabled)return;
    slider.value=Math.round(slider.max*event.offsetX/slider.clientWidth);
    showRate();
  };
  function showRate(){
    cursor.hidden=false;
    inspectRate(plot);
  }
  slider.oninput=slider.onfocus=showRate;
  slider.onblur=slider.onpointerleave=()=>{cursor.hidden=true;};
  slider.onkeydown=event=>{if(event.key==='Escape')cursor.hidden=true;};
}
function inspectRate(plot){
  const slider=$('input',plot),cursor=$('.trend-cursor',plot);
  const fraction=slider.valueAsNumber/Number(slider.max), time=Number(plot.dataset.end)-(1-fraction)*trendMinutes*60000;
  const nearest=rateHistory.reduce((a,b)=>Math.abs(b.time-time)<Math.abs(a.time-time)?b:a);
  const found=Math.abs(nearest.time-time)<1500;
  const text=clockLabel(found?nearest.time:time,true)+'  '+(found?'↓ '+bytes(nearest.down)+'/s   ↑ '+bytes(nearest.up)+'/s':tr('暂无采样'));
  slider.setAttribute('aria-valuetext',text);
  $('output',cursor).textContent=text;
  cursor.style.left=fraction*100+'%';
  cursor.style.setProperty('--offset',-fraction*100+'%');
}
function paintTimeline(){
  const root=$('.trend'),plot=$('.trend-plot',root),slider=$('input',plot);
  const end=Date.now(), span=trendMinutes*60000, start=end-span;
  if(plot.dataset.range!==String(span)){
    plot.dataset.range=span;
    slider.max=span/1000;
    slider.value=slider.max;
  }
  const points=rateHistory.filter(p=>p.time>=start);
  const peak=Math.max(0,...points.map(p=>Math.max(p.down,p.up)));
  const scale=Math.max(2,2**Math.ceil(Math.log2(peak)));
  const labels=all('.trend-scale span',plot);
  labels[0].textContent=bytes(scale)+'/s';
  labels[1].textContent=bytes(scale/2)+'/s';
  $('.trend-scale',plot).hidden=!peak;
  all('.trend-ticks span',plot).forEach((el,i)=>el.textContent=clockLabel(start+span*i/5,trendMinutes===1));
  const rates=all('.trend-legend b',root);
  for(const [index,key] of ['down','up'].entries()){
    const value=key==='down'?snapshot.traffic.rateDown:snapshot.traffic.rateUp;
    rates[index].textContent=bytes(snapshot.online?value:0)+'/s';
    let line='',area='',segment='',firstX,lastX,lastY;
    const finish=()=>{
      if(!segment)return;
      line+=segment;
      area+=segment+'V100H'+firstX+'Z';
    };
    for(const [i,p] of points.entries()){
      const x=Number((1000*(p.time-start)/span).toFixed(2)),y=Number((100-99*p[key]/scale).toFixed(2));
      // Keep gaps between sessions and after sleep. Horizontal tangents avoid overshooting spikes.
      if(!i||p.breakBefore||p.time-points[i-1].time>3000){
        finish();
        segment='M'+x+' '+y+'h0';
        firstX=x;
      }else{
        const mid=((lastX+x)/2).toFixed(2);
        segment+=`C${mid} ${lastY} ${mid} ${y} ${x} ${y}`;
      }
      lastX=x;lastY=y;
    }
    finish();
    const paths=all('.trend-'+key+' path',plot);
    paths[0].setAttribute('d',area);
    paths[1].setAttribute('d',line);
  }
  const graph=$('svg',plot);
  for(const animation of graph.getAnimations())animation.cancel();
  if(snapshot.online&&points.length>1&&!reduceMotion.matches){
    graph.animate([{translate:'0'},{translate:(-100000/span)+'% 0'}],{duration:1000,fill:'forwards'});
  }
  const empty=$('.trend-empty',plot);
  empty.hidden=points.length>0;
  empty.textContent=tr(snapshot.online?'等待流量采样':'连接后显示实时流量');
  plot.dataset.end=end;
  slider.disabled=!points.length;
  if(slider.disabled)$('.trend-cursor',plot).hidden=true;
  else inspectRate(plot);
}

const samples=[];
function sampleDashboard(next,previous){
  const now=performance.now();
  const reset=!previous||next.online!==previous.online||next.uptimeSeconds<previous.uptimeSeconds;
  if(reset)samples.length=0;
  const time=Date.now();
  if(time<rateHistory.at(-1)?.time)rateHistory.length=0;
  while(rateHistory.length&&time-rateHistory[0].time>historyWindow)rateHistory.shift();
  if(samples.length&&now-samples.at(-1).time<750)return;
  if(next.online)rateHistory.push({time,up:next.traffic.rateUp,down:next.traffic.rateDown,breakBefore:reset});
  samples.push({time:now,up:next.traffic.rateUp,down:next.traffic.rateDown,memory:(next.appMemory||0)+(next.coreMemory||0)});
  while(samples.length&&now-samples[0].time>60000)samples.shift();
}
function updateThemePicker(){
  const theme=document.documentElement.dataset.theme;
  for(const item of all('[data-choice-theme]',$('#layout-dialog')))
    item.setAttribute('aria-pressed',String(item.dataset.choiceTheme===theme));
  const restore=$('[data-act=restore-theme]');
  restore.hidden=theme!=='candy';
  restore.textContent=tr('切回')+'「'+tr(themes[returnTheme])+'」';
}
function showLayoutPicker(){
  const dialog=$('#layout-dialog');
  const options=Object.entries(layouts).map(([key,[name,detail,glyph]])=>
    `<button type="button" data-act="choose-layout" data-layout="${key}" aria-pressed="${layout===key}">
      <span class="layout-sketch" aria-hidden="true">${icon(glyph)}<i></i><i></i><i></i><i></i></span>
      <strong>${tr(name)}</strong><small>${tr(detail)}${key==='classic'?' · '+tr('默认'):''}</small>
      ${layout===key?icon('check'):''}</button>`).join('');
  const swatches=Object.entries(themes).map(([key,name])=>
    `<button type="button" data-act="choose-theme" data-choice-theme="${key}">
      ${key==='candy'?'<img src="cloud-bunny.png" alt="">':'<i aria-hidden="true"></i>'}
      ${tr(name)}${key===defaultTheme?'<small>'+tr('默认')+'</small>':''}${icon('check')}</button>`).join('');
  dialog.innerHTML=`<div class="dialog-body"><div class="dialog-head"><h2 id="layout-title">${tr('布局与主题')}</h2>${button('完成','layout-close')}</div>
    <section aria-labelledby="palette-title"><div class="palette-head"><h3 id="palette-title">${tr('界面主题')}</h3>${button('切回','restore-theme')}</div>
      <div class="theme-grid">${swatches}</div></section>
    <section aria-labelledby="home-layout-title"><h3 id="home-layout-title">${tr('首页布局')}</h3>
      <div class="layout-grid">${options}</div></section></div>`;
  updateThemePicker();
  dialog.showModal();
  $('[data-act=layout-close]',dialog).focus({preventScroll:true});
}
function alternateHome({jump,speed,title}){
  const status=`<span class="home-status" role="status"><i class="dot"></i><span id="session-title"></span></span>`;
  const power=`<button class="button primary" id="power" data-act="power" type="button" disabled>${icon('power')}<span id="power-label"></span></button>`;
  const node=`<button class="home-link" type="button" data-act="dash-page" data-page="nodes" id="session-node" data-verbatim></button>`;
  const delay='<span id="dash-delay"></span>';
  const timer='<b id="dash-time"></b>';
  const mode=`<div class="seg" role="group" aria-label="代理模式"><button type="button" data-act="mode" data-mode="system">系统代理</button><button type="button" data-act="mode" data-mode="tun">TUN</button></div>`;
  const port=`<button type="button" class="home-link" id="local-proxy" data-act="copy-proxy" title="复制本机代理地址" hidden>${icon('copy')}<span></span></button><span id="dash-off-port"></span>`;
  const row=(glyph,label,control)=>`<div class="home-setting">${title(glyph,label)}<div>${control}</div></div>`;
  const source=jump('sources','file','当前订阅','source');
  const rates=speed('down','下载')+speed('up','上传');
  const top=`<div class="home-bar card">${status}${timer}${mode}${power}</div>`;
  const current=`<div class="home-bar card">${title('network','当前节点')}${node}${delay}${port}</div>`;
  let body;
  if(layout==='verge'){
    body=`${top}<div class="verge-grid dashboard">
      ${source}
      <section class="tile">${title('network','当前节点')}${node}<small id="dash-strategy" data-verbatim></small>${delay}</section>
      <section class="tile">${title('link','本机代理')}${port}${button('设置','dash-page','data-page="settings"')}</section>
      ${jump('ip','globe','出口 IP','ip')}${rates}</div>`;
  }else if(layout==='hiddify'){
    body=`<section class="card focus-panel">${status}${power}${timer}
      <div class="focus-node">${icon('network')}${node}${delay}</div>
      ${mode}${port}</section><div class="dashboard home-rates">${rates}</div>`;
  }else if(layout==='cfw'){
    body=`<section class="card home-settings">
      ${row('power','代理状态',status+power)}
      ${row('layers','代理模式',mode)}
      ${row('network','当前节点',node+delay)}
      ${row('file','当前订阅','<button class="home-link" type="button" id="dash-source" data-act="dash-page" data-page="sources"></button>')}
      ${row('link','本机代理',port)}
      ${row('activity','运行时间',timer)}
      ${row('globe','出口 IP','<button class="home-link" type="button" id="dash-ip" data-act="dash-page" data-page="ip"></button>')}
      </section>`;
  }else{
    const table=layout==='v2rayn';
    body=`${top}${current}<section class="card home-picker">
      <div class="home-bar">${table?'<input class="field" id="home-query" type="search" aria-label="搜索节点" placeholder="搜索节点名称、协议或内核">':'<select class="field themed-select" id="home-group" aria-label="节点分组"></select>'}
      ${button('节点','dash-page','data-page="nodes"',false,'right')}</div>
      ${table?'<div class="server-line server-heading"><span>节点名称</span><span>协议</span><span>内核</span><span>节点延迟</span></div>':''}
      <div id="home-servers"></div></section>`;
  }
  return heading()+`<div id="session" class="home-alt ${layout} enter" data-status="offline"><p id="session-warning" role="status" hidden></p>${body}</div>`;
}
function paintHomeServers(){
  const select=$('#home-group'), list=$('#home-servers');
  if(select){
    const options=nodeGroupOptions('默认分组');
    if(select._options!==options||select.dataset.source!==snapshot.source){
      const old=select.dataset.source===snapshot.source?select.value:'';
      select.innerHTML=options;select._options=options;select.dataset.source=snapshot.source;
      select.value=nodeGroups().some(g=>g.Id===old)?old:'';
    }
  }
  const query=$('#home-query')?.value.trim().toLowerCase();
  const rows=nodesInGroup(select?.value).filter(n=>!query||[n.name,n.engine,n.kind].some(v=>v.toLowerCase().includes(query)));
  const content=rows.map(n=>{
    const ms=delayRank(n.delay);
    const delay=ms>0&&ms<Number.MAX_SAFE_INTEGER?ms+' ms':n.delay==='failed'?tr('未测通'):'—';
    const name=`<strong data-verbatim>${html(n.name)}</strong>`;
    const protocol=html(n.kind.toUpperCase()),engine=html(n.engine);
    return `<button type="button" class="server-line" data-act="select-node" data-id="${html(n.id)}" aria-pressed="${n.id===snapshot.node}" ${pending?'disabled':''}>
      ${select?`${icon(n.id===snapshot.node?'check':'network')}<span>${name}<small>${protocol} · ${engine}</small></span>`:`${name}<span>${protocol}</span><span>${engine}</span>`}
      <span>${delay}</span></button>`;
  }).join('')||`<p>${tr(snapshot.source?'没有匹配的节点':'请先在「订阅」选择一个订阅')}</p>`;
  if(list._rows!==content){list.innerHTML=content;list._rows=content;}
}
page.addEventListener('input',event=>{
  if(event.target.id==='home-query'||event.target.id==='home-group')paintHomeServers();
});

function dashboard(){
  const title=(glyph,name)=>`<span class="tile-label">${icon(glyph)}${tr(name)}</span>`;
  const jump=(to,glyph,name,id)=>`<button class="tile jump" type="button" data-act="dash-page" data-page="${to}">
    <span class="tile-top">${title(glyph,name)}${icon('right')}</span><span class="tile-value" id="dash-${id}"></span><span class="tile-note" id="dash-${id}-note"></span>${id==='source'?'<progress id="dash-quota" aria-label="套餐流量已用比例" hidden></progress>':''}</button>`;
  const plot=key=>`<svg class="speed-plot" viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true" id="plot-${key}"><path class="area"/><path class="trace"/></svg>`;
  const speed=(key,label)=>`<button class="tile speed ${key}" data-act="dash-page" data-page="usage" type="button">
    <span class="tile-top">${title('arrow',label)}<small id="peak-${key}"></small></span>
    <span class="rate" id="rate-${key}"></span><span class="tile-note" id="total-${key}"></span>${plot(key)}</button>`;
  if(layout!=='flclash')return alternateHome({jump,speed,title});
  return heading()+`
    <div class="dashboard enter">
      <section class="tile dash-session" id="session" data-status="offline" aria-label="启停控制">
        <div class="dash-copy"><div class="tile-top">${title('activity','代理状态')}<span class="home-status" role="status"><i class="dot"></i><span id="session-title">未连接</span></span></div>
        <div><button type="button" data-act="dash-page" data-page="nodes" id="session-node" data-verbatim></button><small id="dash-strategy" data-verbatim></small></div>
        <div class="session-bottom"><span><small>运行时间</small><b id="dash-time"></b></span><span><small>节点延迟</small><b id="dash-delay"></b></span></div></div>
        <div class="dash-toggle"><button id="power" data-act="power" type="button" disabled>${icon('power')}<span id="power-label">启动</span></button></div>
      </section>
      ${speed('up','上传')}${speed('down','下载')}
      <section class="tile dash-mode">${title('layers','代理模式')}<div class="seg" role="group" aria-label="代理模式"><button type="button" data-act="mode" data-mode="system">系统代理</button><button type="button" data-act="mode" data-mode="tun">TUN</button></div></section>
      <section class="tile dash-port">${title('link','本机代理')}<button type="button" id="local-proxy" data-act="copy-proxy" title="复制本机代理地址" hidden>${icon('copy')}<span></span></button><span id="dash-off-port"></span></section>
      <p id="session-warning" role="status" hidden></p>
      ${jump('sources','file','当前订阅','source')}
      ${jump('ip','globe','出口 IP','ip')}
      ${jump('reach','scan','连通性检测','reach')}
      <div class="tile memory">${title('chip','内存占用')}<span class="tile-value" id="dash-memory"></span><span class="tile-note" id="dash-memory-note"></span>${plot('memory')}</div>
      <section class="tile dash-list"><button type="button" data-act="dash-page" data-page="connections" class="tile-top">${title('network','当前连接')}<span class="badge" id="dash-count"></span>${icon('right')}</button><div id="dash-connections"></div></section>
      <section class="tile dash-list"><button type="button" data-act="dash-page" data-page="nodes" class="tile-top">${title('layers','节点分组')}<span class="badge" id="dash-group-count"></span>${icon('right')}</button><div id="dash-groups"></div></section>
    </div>`;
}
function paintPlot(key){
  if(!$('#plot-'+key))return 0;
  const peak=Math.max(0,...samples.map(s=>s[key])),last=samples.at(-1)?.time||0;
  const points=samples.map(s=>[(200-(last-s.time)/300).toFixed(1),(42-38*s[key]/(peak||1)).toFixed(1)]);
  if(points.length<2)points.unshift([0,points[0]?.[1]||42]);
  const path='M'+points.map(p=>p.join(',')).join(' L');
  $('#plot-'+key+' .trace').setAttribute('d',path);
  $('#plot-'+key+' .area').setAttribute('d',path+' V44 H'+points[0][0]+' Z');
  return peak;
}
function paintDashboard(){
  const put=(id,value)=>{const el=$('#'+id);if(el&&el.textContent!==value)el.textContent=value;};
  const box=(id,value,note)=>{put('dash-'+id,value);put('dash-'+id+'-note',note);};
  const {traffic:t,connections:c}=snapshot,source=snapshot.sources.find(s=>s.id===snapshot.source);
  put('dash-time',elapsedTime(snapshot.uptimeSeconds));
  put('dash-delay',nodeLatency(active()));
  $('#dash-off-port').hidden=!!snapshot.online;
  put('dash-off-port',tr('端口')+' '+snapshot.localProxyPort);
  for(const key of ['up','down']){
    if(!$('#rate-'+key))continue;
    const peak=paintPlot(key),[value,unit]=bytes(key==='up'?t.rateUp:t.rateDown).split(' ');
    $('#rate-'+key).innerHTML=value+'<small>'+unit+'/s</small>';
    put('total-'+key,tr('累计')+' '+bytes(t[key]));
    put('peak-'+key,tr('峰值')+' '+bytes(peak)+'/s');
  }
  const strategy=nodeGroups().find(g=>g.Id===snapshot.activeGroup);
  put('session-node',snapshot.runningNodeName||active()?.name||tr('导入订阅'));
  $('#session-node').dataset.page=source?'nodes':'sources';
  put('dash-strategy',[snapshot.engine||active()?.engine,strategy?strategy.Name+' · '+tr('自动选择'):null].filter(Boolean).join('  /  '));
  const q=source?.quota,quota=$('#dash-quota');
  if(quota)quota.hidden=!(q?.total>0&&q.used!=null);
  if(quota&&!quota.hidden){quota.max=q.total;quota.value=Math.min(q.used,q.total);}
  box('source',source?.name||tr('导入订阅'),q?.total&&q.used!=null?tr('已用')+' '+bytes(q.used)+' / '+bytes(q.total):tr((source?.count||0)+' 个节点'));
  const report=[...ipReports.values()].find(r=>r.ip&&!r.error);
  box('ip',report?.ip||tr('手动检测'),report?[report.country,report.city].filter(Boolean).join(' ')||report.source:tr('查看多来源报告'));
  if(layout!=='flclash'){
    if($('#home-servers'))paintHomeServers();
    return;
  }
  const results=targets().map(([,url])=>reach.get(url)).filter(Boolean);
  box('reach',results.length?results.filter(r=>r.status>=200&&r.status<400).length+' / '+results.length:tr('检测网站'),tr('已配置站点')+' · '+targets().length);
  box('memory',bytes((snapshot.appMemory||0)+(snapshot.coreMemory||0)),tr('客户端')+' '+bytes(snapshot.appMemory)+' · '+tr('内核')+' '+bytes(snapshot.coreMemory));
  paintPlot('memory');
  put('dash-count',String(c.total));
  const summary=(id,rows,empty)=>{
    const content=rows.map(([name,detail,value])=>`<div class="dash-row"><span data-verbatim>${html(name)}</span><small>${html(detail)}</small><strong>${html(value)}</strong></div>`).join('')||`<p>${tr(empty)}</p>`;
    const el=$('#'+id);if(el.innerHTML!==content)el.innerHTML=content;
  };
  summary('dash-connections',[...c.rows].sort((a,b)=>b.up+b.down-a.up-a.down).slice(0,4).map(r=>[r.host,tr(r.route),bytes(r.up+r.down)]),'暂无活动连接');
  const groups=source?[{Name:tr('默认分组'),Nodes:snapshot.nodes||[]},...nodeGroups()]:[];
  put('dash-group-count',String(groups.length));
  summary('dash-groups',groups.sort((a,b)=>Number(b.Id===snapshot.activeGroup&&!!b.Id)-Number(a.Id===snapshot.activeGroup&&!!a.Id)).slice(0,4)
    .map(g=>[g.Name,tr(g.Type==='auto'?'自动选择':'手动选择'),g.Id&&g.Id===snapshot.activeGroup?tr('使用中'):tr(g.Nodes.length+' 个节点')]),'请先在「订阅」选择一个订阅');
}
function sources(){
  const list=snapshot?.sources||[];
  const actions=`<div class="heading-actions">${button('导入文件','import-file','',false,'file')}${button('导入链接','import','',true,'plus')}</div>`;
  return heading(actions)+`<div class="import-status" role="status" hidden><i class="latency-spinner" aria-hidden="true"></i><span></span></div>
    <section class="card import-failure" role="alert" hidden><div><strong>导入 / 更新失败</strong><p class="import-failure-detail"></p><p class="import-network-help" hidden></p></div>${button('知道了','dismiss-source-error')}</section>
    <section id="import-preview" class="card import-preview" aria-labelledby="import-preview-title" hidden></section>`+(list.length?`<div class="source-grid enter">${list.map(s=>{
    const id=html(s.id),name=html(s.name);
    return `<section class="card source-card" data-source="${id}" data-verbatim-label aria-label="${name}">
      <div class="source-head">${square('archive')}<h2><button class="source-select" type="button" data-act="select-source" data-id="${id}" aria-pressed="false" aria-keyshortcuts="Shift+F10 ContextMenu" data-verbatim>${name}</button></h2>
      ${button('','source-menu',`data-id="${id}" aria-haspopup="menu" aria-expanded="false" aria-controls="source-menu" aria-label="${tr('订阅操作')} · ${name}" title="${tr('订阅操作')}" data-verbatim-label`,false,'more','source-menu-trigger')}</div>
      <div class="source-overview"><p class="source-meta">${s.count} 个节点${s.skipped?` · 跳过 ${s.skipped} 条`:''}</p>${badge(s.core?`${s.core} · ${tr(s.format)}`:s.format,'muted')}</div>
      ${sourceQuota(s)}
      ${s.refreshable?refreshStatus(s):''}
      <div class="source-state"><span data-source-current hidden>${icon('check')}当前订阅</span><span data-source-available>点击使用</span>
        ${button('查看节点','dash-page','data-page="nodes" hidden',false,'right','source-nodes')}</div></section>`;
  }).join('')}</div>`:`<section class="card enter source-welcome">${empty('还没有订阅','archive')}<p>选择上方的导入方式，或将 YAML、JSON、TXT 文件拖到这里。</p></section>`);
}
function refreshStatus(source){
  const hours=source.refreshHours;
  const next=source.nextRefresh?new Date(source.nextRefresh):null;
  const time=next?.getTime()>0?new Intl.DateTimeFormat(language,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(next):'—';
  const label=hours?(language==='en'?`Auto-update: every ${hours} h · Next: ${time}`:`自动更新：每 ${hours} 小时 · 下次 ${time}`):tr('自动更新：关闭');
  return `<p class="quota-note" data-verbatim>${html(label)}${source.autoRefreshFailed?' · '+html(tr('上次自动更新失败')):''}</p>`;
}
function sourceQuota(s){
  if(!s.quota)return s.refreshable?'<p class="quota-note">暂无套餐流量 · 可尝试更新</p>':'';
  const {total,used,remaining}=s.quota;
  const show=n=>typeof n==='number'?bytes(n):'—';
  return `<div class="source-quota">${total>0&&used!=null?`<progress max="${Number(total)}" value="${Math.min(total,used)}" aria-label="套餐流量已用比例"></progress>`:''}
    <dl>${[['总流量',total],['已用',used],['剩余',remaining]].map(([key,value])=>`<div><dt>${key}</dt><dd>${show(value)}</dd></div>`).join('')}</dl></div>`;
}
function nodeDelay(node,run){
  if(!run?.ids?.has(node?.id))return node?.delay;
  return run.nodeId&&!run.results.has(node.id)?node.delay:run.results.get(node.id);
}
function displayedDelayRun(id,batch,single){
  if(single?.nodeId===id)return single;
  return batch?.ids?.has(id)&&!batch.retested.has(id)?batch:null;
}
function delayRank(delay){
  const ms=delay?.ms??delay;
  if(typeof ms==='number')return ms;
  return delay==='failed'||delay==='missing'?Infinity:Number.MAX_SAFE_INTEGER;
}
const storedGroupViews=load('node-group-views',{});
const nodeGroupViews=storedGroupViews&&typeof storedGroupViews==='object'?storedGroupViews:{};
const nodeGroups=()=>snapshot?.nodeGroups||[];
const groupViewKey=id=>snapshot.source+':'+id;
const groupView=id=>nodeGroupViews[groupViewKey(id)]||{};
function saveGroupView(id,state){
  nodeGroupViews[groupViewKey(id)]={...groupView(id),...state};
  store('node-group-views',nodeGroupViews);
}
function nodesInGroup(id){
  const list=snapshot?.nodes||[], group=nodeGroups().find(group=>group.Id===id);
  if(!group)return list;
  const ids=new Set(group.Nodes);
  return list.filter(node=>ids.has(node.id));
}
function nodeGroupOptions(emptyLabel){
  return `<option value="">${tr(emptyLabel)}</option>`+nodeGroups().map(group=>
    `<option value="${html(group.Id)}" data-verbatim>${html(group.Name)}</option>`).join('');
}
function sorted(groupId){
  const list=[...nodesInGroup(groupId)],order=groupView(groupId).order||'delay';
  if(order==='name')list.sort((a,b)=>a.name.localeCompare(b.name,language,{numeric:true}));
  if(order==='delay'){
    const batch=activeLatency(latencyRuns.batch),single=activeLatency(latencyRuns.single);
    const rank=node=>delayRank(nodeDelay(node,displayedDelayRun(node.id,batch,single)));
    list.sort((a,b)=>rank(a)-rank(b));
  }
  return list;
}
function nodes(){
  const source=snapshot?.sources.find(s=>s.id===snapshot.source);
  if(!source)return heading()+`<section class="card enter empty-action">${empty('请先在「订阅」选择一个订阅','network')}${button('前往订阅','dash-page','data-page="sources"',true,'archive')}</section>`;
  return heading(`<div class="heading-actions"><span class="badge node-source-badge" data-verbatim>${html(source.name)}</span>${button('分组管理','node-groups')}</div>`)+
    `<div class="node-search-row"><div class="node-finder"><input type="search" class="field" id="node-find" aria-label="搜索节点" placeholder="搜索节点名称、协议或内核" autocomplete="off"><span id="find-count" role="status"></span></div>
      ${button('定位当前节点','locate-node','',false,'scan','locate-node')}
      ${button('返回首页','dash-page','data-page="home"',false,'home','node-home')}</div>
    <div id="no-nodes" class="card empty-action" hidden>${empty('没有匹配的节点','network')}${button('清除搜索','clear-search','data-field="node-find"')}</div>
    <div class="node-groups">${[{Id:'',Name:tr('默认分组')},...nodeGroups()].map(nodeGroupSection).join('')}</div>`;
}
function locateNode(){
  const target=all('#node-list .node-select',page).find(el=>el.dataset.id===snapshot.node);
  if(!target)return;
  if($('#node-find').value)resetSearch($('#node-find'));
  if($('#node-group-content').hidden)$('#node-group-heading .node-group-toggle').click();
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center',behavior:reduceMotion.matches?'instant':'smooth'});
  if(!reduceMotion.matches)target.animate([
    {boxShadow:'inset 0 0 0 2px var(--accent)'},{boxShadow:'inset 0 0 0 2px transparent'}
  ],{duration:1050,easing:'ease-in'});
}
page.addEventListener('input',event=>{
  if(event.target.id!=='node-find')return;
  const q=event.target.value.toLowerCase().trim(),matches=new Set();
  for(const section of all('[data-node-group]',page)){
    let found=0;
    for(const row of all('.node-select',section)){
      const match=row.textContent.toLowerCase().includes(q);
      row.parentElement.hidden=!match;
      if(match){found++;matches.add(row.dataset.id);}
    }
    section.hidden=!!q&&!found;
    const expanded=q?true:!groupView(section.dataset.nodeGroup).collapsed;
    $('.node-group-toggle',section).setAttribute('aria-expanded',String(expanded));
    $('.node-group-content',section).hidden=!expanded;
  }
  $('#find-count').textContent=q?tr(`${matches.size} 个节点`):'';
  $('#no-nodes').hidden=!q||matches.size>0;
  paintNodes();
});
function nodeGroupSection(group){
  const state=groupView(group.Id),order=state.order||'delay',suffix=group.Id?'-'+html(group.Id):'';
  const list=sorted(group.Id),collapsed=state.collapsed===true,name=html(group.Name);
  return `<section class="card list-card node-group-card enter" data-node-group="${html(group.Id)}" aria-labelledby="node-group-heading${suffix}">
  <div class="node-toolbar"><div class="node-group-summary"><h2 id="node-group-heading${suffix}"><button type="button" class="node-group-toggle" data-act="node-group-toggle" aria-expanded="${!collapsed}" aria-controls="node-group-content${suffix}">${icon('chevron')}<span data-verbatim>${name}</span></button></h2>
  ${group.Type==='auto'?badge(tr('自动选择')):''}<span class="source-meta node-count" id="node-count${suffix}">${tr(`${list.length} 个节点`)}</span>
  <span class="group-route" data-verbatim hidden></span></div>
  <div class="node-controls">${group.Type==='auto'?button('使用分组','node-group-auto'):''}
  <div class="group-actions"><select class="node-sort themed-select" id="sort${suffix}" data-node-order aria-label="节点排序"><option value="delay" ${order==='delay'?'selected':''}>延迟从低到高</option><option value="original" ${order==='original'?'selected':''}>订阅顺序</option><option value="name" ${order==='name'?'selected':''}>节点名称</option></select>
  <button class="button primary latency-action" type="button" data-act="delay"><span class="latency-action-icon">${icon('activity')}<i class="latency-spinner" aria-hidden="true" hidden></i></span><span class="latency-label" id="latency-label${suffix}">测延迟</span></button>
  </div></div></div>
  <div class="latency-track" hidden><progress id="latency-progress${suffix}" aria-label="节点测速进度"></progress></div><p class="latency-notice latency-error" id="latency-notice${suffix}" role="status" hidden></p>
  <div class="node-group-content" id="node-group-content${suffix}" ${collapsed?'hidden':''}>
  ${list.length?'':`<div class="node-group-empty">${empty('这个分组还没有节点','network')}</div>`}
  <div id="node-list${suffix}" class="node-list">${list.map(n=>{
    const id=html(n.id),label=html(tr('测试此节点延迟'));
    return `<div class="node-entry">
      <button type="button" class="row node-select" data-act="select-node" data-id="${id}">${square('network')}<span class="row-main"><strong data-verbatim>${html(n.name)}</strong><small>${html(n.kind.toUpperCase())} · ${html(n.engine)}${n.ready?'':' · 缺少内核'}</small></span><span class="node-radio" aria-hidden="true"></span></button>
      <button type="button" class="node-latency" data-act="delay-node" data-node-id="${id}" data-verbatim-label aria-label="${label} ${html(n.name)}" aria-describedby="latency-${id}${suffix} latency-detail-${id}${suffix}" title="${label}">${icon('activity')}<i class="latency-spinner" aria-hidden="true" hidden></i><span class="latency-value" id="latency-${id}${suffix}"></span><span class="latency-detail" id="latency-detail-${id}${suffix}" hidden></span></button>
    </div>`;
  }).join('')}</div></div></section>`;
}
const nodeGroupDialog=$('#node-group-editor');
const confirmDialog=$('#action-confirm');
function confirmAction(title,name,description,action){
  $('#confirm-title').textContent=tr(title);
  $('#confirm-name').textContent=name;
  $('#confirm-description').textContent=tr(description);
  $('[data-act=action-accept]',confirmDialog).textContent=tr(action);
  confirmDialog.returnValue='';
  confirmDialog.showModal();
  return new Promise(resolve=>confirmDialog.addEventListener('close',()=>resolve(confirmDialog.returnValue==='accept'),{once:true}));
}
let groupDraft=null,groupSaving=false;
function editNodeGroup(id=''){
  const group=nodeGroups().find(group=>group.Id===id);
  const members=new Set(group?.Nodes||[]);
  $('#node-group-name').value=group?.Name||'';
  $('#node-group-type').value=group?.Type==='auto'?'auto':'manual';
  $('#group-tolerance').value=group?.Tolerance??(group?0:30);
  $('#node-group-delete').hidden=!group;
  $('#node-group-error').hidden=true;
  $('#group-search').value='';
  $('#group-selected').setAttribute('aria-pressed','false');
  $('#node-group-members').innerHTML=(snapshot.nodes||[]).map(node=>
    `<label><input type="checkbox" value="${html(node.id)}"${members.has(node.id)?' checked':''}><span data-verbatim>${html(node.name)}<small aria-hidden="true">${html(node.kind.toUpperCase())} · ${html(node.engine)}</small></span></label>`).join('');
  refreshMembers();
  $('#node-group-members').scrollTop=0;
}
function refreshMembers(){
  const rows=all('#node-group-members label'),term=$('#group-search').value.trim().toLowerCase();
  const selectedOnly=$('#group-selected').getAttribute('aria-pressed')==='true';
  let count=0,visible=0;
  for(const row of rows){
    const checked=$('input',row).checked;
    if(checked)count++;
    row.hidden=(selectedOnly&&!checked)||!row.textContent.toLowerCase().includes(term);
    if(!row.hidden)visible++;
  }
  $('#group-count').textContent=(language==='en'?'Selected ':'已选 ')+count+' / '+rows.length;
  $('#group-empty').hidden=!!visible;
  $('#group-auto-hint').hidden=$('#node-group-type').value!=='auto';
  $('#group-threshold').hidden=$('#group-tolerance').disabled=$('#group-auto-hint').hidden;
}
$('#node-group-type').addEventListener('change',refreshMembers);
$('#group-search').addEventListener('input',refreshMembers);
$('#group-search').addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});
$('#node-group-members').addEventListener('change',refreshMembers);
$('#group-selected').addEventListener('click',e=>{
  const b=e.currentTarget;
  b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
  refreshMembers();
});
for(const id of ['group-all','group-clear'])$('#'+id).addEventListener('click',()=>{
  for(const input of all('#node-group-members label:not([hidden]) input'))input.checked=id==='group-all';
  refreshMembers();
});
function openNodeGroups(){
  groupDraft={source:snapshot.source,revision:snapshot.nodeRevision??0};
  const selector=$('#node-group-edit');
  selector.innerHTML=nodeGroupOptions('新建分组');
  selector.value='';
  editNodeGroup(selector.value);
  nodeGroupDialog.showModal();
  $('#node-group-name').focus();
}
async function saveNodeGroup(operation){
  if(groupSaving||pending||!groupDraft)return;
  const id=$('#node-group-edit').value;
  const args={...groupDraft,operation,id};
  if(operation==='save'){
    args.name=$('#node-group-name').value;
    args.type=$('#node-group-type').value;
    if(args.type==='auto')args.tolerance=$('#group-tolerance').value;
    args.nodes=all('input:checked',$('#node-group-members')).map(input=>input.value);
  }
  const error=$('#node-group-error'), controls=all('input,select,button',nodeGroupDialog);
  error.hidden=true;groupSaving=true;
  controls.forEach(control=>control.disabled=true);
  try{
    const result=await mutate('node-group',args,true,message=>{
      error.textContent=tr(message);error.hidden=false;
    });
    if(result?.traffic){nodeGroupDialog.close();$('[data-act=node-groups]')?.focus({preventScroll:true});}
  }finally{
    groupSaving=false;
    controls.forEach(control=>control.disabled=false);
    $('#group-tolerance').disabled=$('#group-threshold').hidden;
  }
}
$('#node-group-form').addEventListener('submit',event=>{event.preventDefault();void saveNodeGroup('save');});
$('#node-group-edit').addEventListener('change',event=>editNodeGroup(event.target.value));
nodeGroupDialog.addEventListener('cancel',event=>{if(groupSaving)event.preventDefault();});
function connectionOptions(list,selected){return list.map(([value,label])=>`<option value="${value}" ${selected===value?'selected':''}>${label}</option>`).join('');}
function connections(){return heading(button('分流规则','domain-rules','id="domain-rules-open" disabled'))+`
  <section class="card enter" aria-label="活动连接">
    <div class="connection-toolbar">
      <input class="field" type="search" id="connection-search" aria-label="搜索连接目标" placeholder="搜索目标" maxlength="200" value="${html(connectionQuery)}">
      <select class="field themed-select" id="connection-filter" aria-label="筛选走向">${connectionOptions([['all','所有走向'],['direct','直连'],['routed','规则代理']],connectionPrefs.filter)}</select>
      <select class="field themed-select" id="connection-sort" aria-label="连接排序">${connectionOptions([['original','内核顺序'],['host','按目标'],['up','上传最多'],['down','下载最多']],connectionPrefs.sort)}</select>
      <details class="connection-columns"><summary class="button">显示列</summary><div>${Object.entries(connectionColumns).filter(([k])=>k!=='host').map(([k,n])=>`<label><input type="checkbox" data-connection-column="${k}" ${connectionPrefs.columns.includes(k)?'checked':''}> ${n}</label>`).join('')}</div></details>
    </div>
    <div class="connection-list"><div id="connection-empty" class="empty-action">${empty('暂无活动连接')}
      ${button('清除筛选','reset-connections','hidden')}${button('前往首页','dash-page','data-page="home" hidden',false,'home')}</div>
      <table id="connection-table" hidden><thead><tr>${Object.entries(connectionColumns).map(([k,n])=>`<th scope="col" data-column="${k}">${n}</th>`).join('')}<th scope="col">操作</th></tr></thead><tbody id="connection-rows"></tbody></table>
    </div><p class="check-note" id="connection-limit" hidden>最多显示内核返回的前 200 条；筛选和排序仅作用于这些连接。</p>
  </section>`;}
function paintConnections(){
  const c=snapshot.connections, tbody=$('#connection-rows');
  $('#domain-rules-open').disabled=!!pending;
  const visible=new Set(connectionPrefs.columns), searchProcess=visible.has('process');
  const search=$('#connection-search');
  search.placeholder=tr(searchProcess?'搜索目标或进程':'搜索目标');
  search.setAttribute('aria-label',tr(searchProcess?'搜索目标或进程':'搜索连接目标'));
  const filter=connectionPrefs.filter, q=connectionQuery.trim().toLowerCase();
  const list=c.rows.filter(r=>(filter==='all'||(r.route==='直连')===(filter==='direct'))&&
    (!q||r.host.toLowerCase().includes(q)||(searchProcess&&r.process?.toLowerCase().includes(q))));
  const sort=connectionPrefs.sort;
  if(sort==='host')list.sort((a,b)=>a.host.localeCompare(b.host,'zh-CN',{numeric:true}));
  else if(sort==='up'||sort==='down')list.sort((a,b)=>b[sort]-a[sort]);
  const existing=new Map(Array.from(tbody.rows,tr=>[tr.dataset.id,tr]));
  const focused=tbody.contains(document.activeElement)?document.activeElement:null;
  for(const th of all('th[data-column]', $('#connection-table'))) th.hidden=!visible.has(th.dataset.column);
  let cursor=tbody.firstElementChild;
  for(const r of list){
    let row=existing.get(r.id);existing.delete(r.id);
    if(!row){
      row=document.createElement('tr');row.dataset.id=r.id;
      for(const k of Object.keys(connectionColumns))row.insertCell().dataset.column=k;
      const cell=row.insertCell();
      cell.innerHTML=button('断开','connection-close','',false,'','connection-close');
      const b=$('button',cell);b.dataset.id=r.id;b.setAttribute('aria-label',tr('断开')+' '+r.host);
    }
    const cells=row.cells;
    for(let i=0;i<cells.length-1;i++){
      const cell=cells[i], k=cell.dataset.column;
      const text=k==='up'||k==='down'?bytes(r[k]):k==='route'?tr(r[k]):r[k]||'—';
      cell.hidden=!visible.has(k);
      if(k==='host'){
        if(!cell.firstElementChild)cell.innerHTML='<button class="connection-info" type="button" data-act="connection-info"></button>';
        const link=cell.firstElementChild;
        if(link.textContent!==text)link.textContent=text;
        link.title=tr('连接详情');
      }else if(k==='process'&&r.process){
        let link=cell.firstElementChild;
        if(!link){
          link=document.createElement('button');
          link.type='button';link.className='process-rule-link';link.dataset.act='connection-process-rule';
          cell.replaceChildren(link);
        }
        if(link.textContent!==text){
          link.textContent=text;
          link.title=tr('按进程分流')+' '+text;
          link.setAttribute('aria-label',link.title);
        }
        link.disabled=!!pending;
      }else if(cell.textContent!==text||cell.firstElementChild)cell.textContent=text;
    }
    $('[data-act=connection-close]',row).disabled=!!pending;
    if(row===cursor)cursor=cursor.nextElementSibling;else tbody.insertBefore(row,cursor);
  }
  for(const tr of existing.values())tr.remove();
  if(focused&&document.activeElement!==focused&&focused.isConnected&&!focused.disabled)focused.focus({preventScroll:true});
  const message=c.rows.length?'没有匹配的连接':'暂无活动连接';
  $('#connection-empty p').textContent=tr(message);
  const filtered=!!q||filter!=='all';
  $('[data-act=reset-connections]').hidden=!filtered;
  $('#connection-empty [data-page=home]').hidden=filtered||snapshot.online;
  $('#connection-table').hidden=!list.length;$('#connection-empty').hidden=!!list.length;
  $('#connection-limit').hidden=c.total<=200;
}
const domainDialog=$('#domain-editor');
let domainEditing='', domainSaving=false;
function updateRuleExample(){
  const kind=$('#domain-kind').value;
  const field=$('#domain-pattern');
  field.placeholder={keyword:'baidu',regex:'(^|\\.)baidu\\.com$',exact:'www.baidu.com',ip:'192.0.2.10',process:'WeChatAppEx.exe'}[kind];
  field.maxLength=kind==='exact'?254:128;
}
function domainForm(rule,process=''){
  domainEditing=rule?.id||'';
  $('#domain-kind').value=rule?.kind||(process?'process':'keyword');
  $('#domain-pattern').value=rule?.pattern||process;
  updateRuleExample();
  $('#domain-value').value=rule?.value||'direct';
  $('#domain-reset').hidden=!rule;
  $('#domain-save').textContent=tr(rule?'保存':'添加规则');
  $('#domain-error').hidden=true;
  $('#domain-status').hidden=true;
}
function paintDomainRules(){
  const list=$('#domain-list'), rules=snapshot?.domainRoutes||[];
  $('#domain-empty').hidden=!!rules.length;
  list.hidden=!rules.length;
  list.innerHTML=rules.map((rule,i)=>`<li>
    <span class="domain-order" aria-hidden="true">${i+1}</span>
    <span class="domain-item"><code>${html(rule.pattern)}</code><small>${html(tr(routeKinds[rule.kind]))}</small></span>
    <span class="badge domain-outcome" data-outcome="${html(rule.value)}">${html(tr(routeLabels[rule.value]))}</span>
    <div class="domain-actions">${button('编辑','domain-edit',`data-index="${i}" aria-label="${html(tr('编辑')+' '+rule.pattern)}"`)}
    ${button('删除','domain-delete',`data-index="${i}" aria-label="${html(tr('删除')+' '+rule.pattern)}"`)}</div>
  </li>`).join('');
}
async function changeDomainRule(args){
  if(pending||domainSaving)return;
  const error=$('#domain-error'),status=$('#domain-status');
  const controls=all('button,input,select',domainDialog);
  pending++;domainSaving=true;error.hidden=true;status.hidden=true;
  for(const control of controls)control.disabled=true;
  paint();
  let saved=false;
  try{
    if(polling)await polling;
    takeSnapshot(await nativeCall('domain-route',args));
    saved=true;
  }catch(e){error.textContent=tr(e.message);error.hidden=false;}
  finally{
    pending--;domainSaving=false;
    for(const control of controls)control.disabled=false;
    if(saved){
      paintDomainRules();
      if(args.operation==='save'||args.id===domainEditing)domainForm();
      status.textContent=tr('分流规则已保存，新连接生效。');status.hidden=false;
      $('#domain-pattern').focus();
    }
    paint();
  }
}
function bytes(n){n=Number(n)||0;const u=['B','KB','MB','GB','TB','PB','EB'];let i=0;while(n>=1024&&i<u.length-1){i++;n/=1024;}return `${i?n.toFixed(n>=10?0:1):Math.round(n)} ${u[i]}`;}
function targets(){return [...book,...sites.map(u=>[new URL(u).hostname,u])];}
function checkToolbar(kind,label){return `<div class="check-toolbar"><div class="check-line"><i class="dot" aria-hidden="true"></i><span id="check-context"></span>
  ${button('前往首页','dash-page','data-page="home" hidden',false,'right','check-home')}</div><button type="button" class="button primary" id="check-action" data-act="${kind}"><i class="latency-spinner" aria-hidden="true" hidden></i>${icon(kind==='ip'?'scan':'activity')}<span>${tr(label)}</span></button></div>`;}
function reachable(){return heading()+`<section class="card check-panel enter" aria-label="网站连通性">
  ${checkToolbar('reach','测连通性')}
  <form id="site-form" class="site-form"><label class="sr-only" for="site-url">网站地址</label><input id="site-url" class="field" required maxlength="400" inputmode="url" autocomplete="off" spellcheck="false" placeholder="example.com"><button type="submit" class="button">${icon('plus')}添加网站</button></form>
  <div class="check-body"><table class="check-table"><thead><tr><th scope="col">站点</th><th scope="col">状态</th><th scope="col">用时</th></tr></thead><tbody>${targets().map(([n,u],i)=>`<tr data-reach-url="${html(u)}"><th scope="row"><div class="check-site"><div><strong data-verbatim>${html(n)}</strong></div>${i>=book.length?button('','site-remove',`aria-label="移除 ${html(n)}" data-index="${i-book.length}"`,false,'x','icon-only site-remove'):''}</div></th><td class="site-status">${badge('未检测','muted')}</td><td class="check-latency">—</td></tr>`).join('')}</tbody></table></div></section>`;}
function paintReachability(url){
  const run=reachRun, checking=!!run&&!run.invalidated;
  const action=$('#check-action');
  action.disabled=!snapshot?.online||!!pending||!!run;
  paintCheckBusy(action,checking);
  const label=tr(checking?'检测中…':'测连通性');
  const caption=$('span',action);
  if(caption.textContent!==label)caption.textContent=label;
  for(const row of all('[data-reach-url]',page)){
    const target=row.dataset.reachUrl;
    if(url&&url!==target)continue;
    const r=reach.get(target), waiting=checking&&run.pending.has(target);
    row.toggleAttribute('data-checking',waiting);
    const status=$('.site-status .badge',row), latency=$('.check-latency',row);
    const text=tr(r?.outcome||(waiting?'检测中…':'未检测'))+(r?.status?' · '+r.status:'');
    const elapsed=r?`${r.ms} ms`:'—';
    const css='badge '+(r?(r.status>=200&&r.status<400?'green':'warning'):'muted');
    if(status.className!==css)status.className=css;
    if(status.textContent!==text)status.textContent=text;
    if(latency.textContent!==elapsed)latency.textContent=elapsed;
  }
}
async function checkReachability(){
  if(reachRun||pending||!snapshot?.online)return;
  const urls=targets().map(([,url])=>url);
  const run={pending:new Set(urls),invalidated:false};
  reachRun=run;
  reach.clear();
  paintReachability();
  const show=(index,result)=>{
    const url=urls[index];
    if(run.invalidated||!result||!run.pending.delete(url))return;
    reach.set(url,result);
    if(route==='reach')paintReachability(url);
  };
  try{
    const results=await nativeCall('check',{urls},progress=>show(progress.index,progress.result));
    if(results===null)reach.clear();
    else results.forEach((result,index)=>show(index,result));
  }catch(error){if(!run.invalidated)toast(error.message);}
  finally{reachRun=null;if(route==='reach')paintReachability();}
}
function ipRiskRow(risk,proxycheck){
  const score=risk?.score;
  const scored=Number.isInteger(score)&&score>=0&&score<=100;
  // ZPN display bands follow the ranges in the provider's v3 risk table.
  const level=score<=25?['低风险','green']:score<=50?['中等风险','warning']:score<=75?['较高风险','warning']:['高风险','danger'];
  const scale=proxycheck?tr('分数越高，风险越高。ZPN 分档：0–25 低，26–50 中等，51–75 较高，76–100 高。'):'';
  const signals=Array.isArray(risk?.signals)?risk.signals:[];
  const value=scored?`<span class="ip-risk-score"><span>风险评分</span> <strong>${score}/100</strong></span>${proxycheck?' '+badge(tr(level[0]),level[1]):''}`:
    `<span>${html(tr(risk?.status||'未评估（无风险数据）'))}</span>`;
  return `<div class="ip-risk"><dt class="sr-only">风险</dt><dd><div title="${html(scale)}">${value}</div>${signals.length?
    `<div class="ip-risk-signals"><span>检测标记</span> ${signals.map(signal=>html(tr(signal))).join(' / ')}</div>`:''}</dd></div>`;
}
function ipReport(report){
  const lookup=report.source!==ipSources[3];
  const metrics=lookup?[['地区',[report.country,report.city].filter(Boolean).join(' ')],['ISP',report.isp],['ASN',report.asn],['机构',report.org]]:[['出口 IP 来源',report.checkedBy]];
  return `<section class="card ip-report" aria-label="${html(report.source)}"><h2 data-verbatim>${html(report.source)}</h2>
    ${report.ip?`<div class="ip-address"><span>${lookup?'出口 IP':'查询 IP'}</span><strong data-verbatim>${html(report.ip)}</strong></div>`:''}
    ${report.pending||report.error?`<p class="ip-report-status">${html(report.error||'检测中…')}</p>`:
      `<dl class="ip-metrics">${metrics.map(([key,value])=>`<div><dt>${key}</dt><dd>${value?`<span data-verbatim>${html(value)}</span>`:'未知'}</dd></div>`).join('')}
      ${report.risk||report.source===ipSources[2]||!lookup?ipRiskRow(report.risk,!lookup):''}</dl>`}</section>`;
}
function ipPage(){return heading()+`<section class="card check-panel enter" aria-label="出口 IP 检测">${checkToolbar('ip','查出口 IP')}
  <fieldset class="ip-sources" aria-describedby="ip-source-note"><legend>检测来源</legend>
    ${ipSources.map(source=>`<label><input type="checkbox" data-ip-source="${source}" ${selectedIpSources.has(source)?'checked':''}><span data-verbatim>${source}</span></label>`).join('')}
    <p id="ip-source-note">仅查询选中的服务。proxycheck.io 需要同时选一个出口 IP 来源，会收到检测到的 IP。</p>
    <p id="ip-prompt" role="status" hidden>请至少选择前三个出口 IP 来源中的一个。</p>
  </fieldset></section><div id="ip-reports" class="ip-report-grid" aria-live="polite"></div>`;}
function paintCheckBusy(action,busy){
  action.setAttribute('aria-busy',String(busy));
  $('.latency-spinner',action).hidden=!busy;
  $('.icon',action).toggleAttribute('hidden',busy);
}
function paintIpControls(){
  const action=$('#check-action');
  const missing=!ipSources.slice(0,3).some(source=>selectedIpSources.has(source));
  $('#ip-prompt').hidden=!missing||!snapshot.online;
  action.disabled=!snapshot.online||!!pending||!!ipRun||missing;
  paintCheckBusy(action,!!ipRun);
  $('span',action).textContent=tr(ipRun?'检测中…':'查出口 IP');
  $('.ip-sources').disabled=!!ipRun;
}
function paintIpReports(){
  const container=$('#ip-reports');
  if(!container)return;
  // Keep completed reports still when a different source finishes.
  const reports=ipSources.filter(source=>ipReports.has(source)).map(source=>ipReports.get(source));
  while(container.children.length>reports.length)container.lastElementChild.remove();
  reports.forEach((report,index)=>{
    const old=container.children[index];
    if(old?.report===report)return;
    const template=document.createElement('template');
    template.innerHTML=ipReport(report);
    const card=template.content.firstElementChild;
    card.report=report;
    if(language==='en')localize(card);
    if(old)old.replaceWith(card);else container.append(card);
  });
}
async function checkIp(){
  if(ipRun||!snapshot.online||!ipSources.slice(0,3).some(source=>selectedIpSources.has(source)))return;
  const run={invalidated:false};
  ipRun=run;
  const sources=ipSources.filter(source=>selectedIpSources.has(source));
  ipReports.clear();
  sources.forEach(source=>ipReports.set(source,{source,pending:true}));
  paintIpControls();paintIpReports();
  try{
    await nativeCall('ip',{sources},report=>{
      if(run.invalidated||!ipReports.has(report.source))return;
      ipReports.set(report.source,report);paintIpReports();
    });
  }catch(error){if(!run.invalidated)toast(error.message);}
  finally{
    ipRun=null;
    for(const [source,report] of ipReports)if(report.pending)ipReports.set(source,{source,error:'检测未完成。'});
    if(route==='ip'){paintIpControls();paintIpReports();}
  }
}
function settings(){
  const disabled=snapshot?.online?'disabled':'', theme=document.documentElement.dataset.theme;
  return heading(`<div class="heading-actions settings-actions">
    <input id="settings-find" class="field" type="search" autocomplete="off" aria-label="搜索设置" placeholder="搜索设置" aria-keyshortcuts="Control+F">
    ${button('快速跳转','quick-open','aria-haspopup="dialog"',false,'','compact-quick')}${button('免责声明','disclaimer-open','',false,'','disclaimer-trigger')}</div>`)+`
  <div id="no-settings" class="card empty-action" hidden>${empty('没有匹配的设置','settings')}${button('清除搜索','clear-search','data-field="settings-find"')}</div>
  <section class="card settings-card settings-grid enter" aria-label="基础设置">
    <div class="row"><div class="row-main"><strong><label for="theme">界面主题</label></strong></div><select id="theme" class="field preference-select themed-select">${connectionOptions(Object.entries(themes),theme)}</select></div>
    <div class="row"><div class="row-main"><strong><label for="close-behavior">关闭窗口时</label></strong></div><select class="field preference-select themed-select" id="close-behavior" disabled><option value="tray"${snapshot?.closeToTray!==false?' selected':''}>最小化到托盘</option><option value="exit">退出程序</option></select></div>
    <div class="row"><div class="row-main"><strong>开机启动</strong><small>登录后打开 ZPN 并申请管理员权限，不自动连接</small></div><button class="switch" type="button" data-act="autostart" role="switch" aria-label="开机启动" aria-checked="${!!snapshot?.autoStart}"></button></div>
    <div class="row"><div class="row-main"><strong><label for="preferred">通用 JSON 首选核心</label></strong><small>仅在两者都兼容时生效</small></div><select class="field preference-select themed-select" id="preferred" ${disabled}><option value="Xray"${snapshot?.preferred==='Xray'?' selected':''}>Xray</option><option value="V2Fly"${snapshot?.preferred==='V2Fly'?' selected':''}>V2Fly</option></select></div>
    <div class="row"><div class="row-main"><strong><label for="language">界面语言</label></strong></div><select class="field preference-select themed-select" id="language"><option value="zh-CN" ${language==='zh-CN'?'selected':''}>简体中文</option><option value="en" ${language==='en'?'selected':''}>English</option></select></div>
    <form class="row delay-settings" id="delay-settings">
      <label for="delay-url"><strong>延迟检测地址</strong></label><div class="delay-settings-controls">
        <input class="field" type="url" id="delay-url" maxlength="4096" autocomplete="off" spellcheck="false" placeholder="留空恢复默认" value="${html(snapshot?.delayUrl||'')}">
        <button class="button" type="submit">保存</button>
      </div>
    </form>
    <form class="row proxy-port-settings" id="proxy-port-settings">
      <div class="row-main"><label for="proxy-port"><strong>本机代理端口</strong></label>${snapshot?.online?'<small>停止代理后可修改</small>':''}</div>
      <div class="proxy-port-controls"><input class="field" id="proxy-port" type="text" inputmode="numeric" pattern="[0-9]{1,5}" maxlength="5" required value="${html(snapshot?.localProxyPort??'')}" ${disabled}>
      <button class="button" type="submit" ${disabled}>保存</button></div>
    </form>
    <form class="row proxy-port-settings" id="auto-delay-settings">
      <div class="row-main"><label for="auto-delay-minutes"><strong>自动测速间隔（分钟）</strong></label><small id="auto-delay-help">填 0 关闭自动测速</small></div>
      <div class="proxy-port-controls"><input class="field" id="auto-delay-minutes" type="text" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" required aria-describedby="auto-delay-help" value="${html(snapshot?.autoDelayMinutes??'')}">
      <button class="button" type="submit">保存</button></div>
    </form>
  </section><section class="card settings-card settings-grid enter" aria-label="维护">
    <div class="row"><div class="row-main"><strong>软件更新</strong><small>当前版本 ${html(snapshot?.appVersion||'—')}</small></div><div class="core-actions">${button('检查更新','app-check')}${button('查看新版','app-offer','hidden',true)}</div></div>
    <div class="row"><div class="row-main"><strong>运行日志</strong></div>${button('查看日志','logs-view')}</div>
    <p id="app-update-status" class="core-note" role="status" hidden></p>
    <div class="row repository-row"><div class="row-main"><strong>GitHub 仓库</strong></div>${button('在 GitHub 收藏','app-star')}</div>
  </section><section class="card core-panel enter" aria-labelledby="core-heading"><div class="core-head"><h2 id="core-heading">内置内核</h2></div>
    <div class="core-grid">${(snapshot?.cores||[]).map(c=>`<div class="row core-row">${square('chip')}<div class="row-main"><strong>${html(c.id)}</strong><small data-bundled="${!!c.version}">${html(c.version||'文件缺失，请重新安装或完整解压')}</small></div></div>`).join('')}</div>
  </section>`;
}
let usagePeriod='day',usageOffset=0,usageData=null;
const usageArgs=()=>({period:usagePeriod,offset:usageOffset});
function filterSettings(query){
  const q=query.trim().toLowerCase();
  let count=0;
  for(const section of all('.settings-grid,.core-panel',page)){
    let matches=0;
    for(const row of all('.row',section)){
      const text=[section.getAttribute('aria-label'),$('h2',section)?.textContent,row.textContent].join(' ');
      row.hidden=!text.toLowerCase().includes(q);
      if(!row.hidden)matches++;
    }
    section.hidden=!matches;count+=matches;
  }
  $('#no-settings').hidden=count>0;
}
function usagePage(){
  return heading()+`<div class="usage-tools"><div class="seg" role="group" aria-label="${tr('统计周期')}">
    ${['day','week','month'].map((k,i)=>`<button type="button" data-act="usage-period" data-period="${k}">${tr(['日','周','月'][i])}</button>`).join('')}</div>
    <div class="usage-actions">${button('暂停记录','usage-pause')}${button('清空记录','usage-clear')}</div></div>
    <section class="card usage-overview">
      <div class="usage-summary">
        <div class="usage-date"><div><h2 id="usage-caption"></h2><span id="usage-date"></span></div>
          <div class="usage-step">${button('','usage-prev',`aria-label="${tr('上一期')}"`,false,'right')}${button('本期','usage-current','hidden')}${button('','usage-next',`aria-label="${tr('下一期')}"`,false,'right')}</div>
        </div>
        <div id="usage-totals"></div>
      </div>
      <div class="usage-chart" id="usage-chart"></div>
    </section>
    <p class="usage-note" role="status" id="usage-note"></p>
    <div class="usage-ranks">${['apps','hosts','nodes'].map((key,i)=>`<section><h2>${tr(['应用','域名','节点'][i])}</h2><ol class="card" id="usage-${key}" data-verbatim></ol></section>`).join('')}</div>
    <p class="usage-foot">${tr('仅统计经过 ZPN 的流量，按本机时间加密保存最近 90 天。排行各显示前 50 项，短连接可能无法归类。')}</p>
    <dialog id="usage-confirm" aria-labelledby="usage-clear-title" aria-describedby="usage-clear-note">
      <div class="dialog-body">
        <h2 id="usage-clear-title">${icon('trash')}${tr('清空全部流量统计？')}</h2>
        <p id="usage-clear-note">${tr('所有日期的统计都会删除，订阅和连接不受影响。')}</p>
        <div class="dialog-foot">${button('取消','usage-cancel','autofocus')}${button('确认清空','usage-confirm','',false,'','danger')}</div>
      </div>
    </dialog>`;
}
function usageDate(d){
  const fmt=date=>date.toLocaleDateString(language,{month:'short',day:'numeric'});
  const date=new Date(d.start+'T12:00:00'), end=new Date(date);
  end.setDate(date.getDate()+d.bars.length-1);
  const title=d.period==='day'?date.toLocaleDateString(language,{weekday:'short',month:'short',day:'numeric'}):d.period==='week'?fmt(date)+' – '+fmt(end):date.toLocaleDateString(language,{year:'numeric',month:'long'});
  $('#usage-caption').textContent=!d.offset?tr(({day:'今天',week:'本周',month:'本月'})[d.period]):title;
  $('#usage-date').textContent=!d.offset?title:date.getFullYear()+(language==='en'?'':' 年');
}
function usageBreakdown(b){
  return [[tr('代理'),b.Proxy,'proxy'],[tr('直连'),b.Direct,'direct'],[tr('未识别'),b.Up+b.Down-b.Proxy-b.Direct,'unknown']];
}
function usageSummary(b){
  const total=b.Up+b.Down, fraction=total?b.Proxy/total*100:0;
  const pct=total?Math.round(fraction)+'%':'—';
  const slices=usageBreakdown(b);
  return `<div class="usage-volume"><div><strong>${bytes(total)}</strong>
    <div><span title="${tr('下载')}">↓ ${bytes(b.Down)}</span><span title="${tr('上传')}">↑ ${bytes(b.Up)}</span></div></div>
    <div class="usage-ring"><svg aria-hidden="true" viewBox="0 0 80 80"><circle class="unknown" cx="40" cy="40" r="36"/>
      ${slices.slice(0,2).map(([,n,k],i)=>`<circle class="${k}" cx="40" cy="40" r="36" pathLength="100" stroke-dasharray="${total?n*100/total:0} 100" stroke-dashoffset="${i?-fraction:0}"/>`).join('')}</svg>
      <b>${pct}</b>${tr('代理')}</div></div>
    <div class="usage-key">${slices.filter(([,n,k])=>n||k!=='unknown').map(([title,n,k])=>`<div><span><i class="${k}"></i>${title}</span><b>${bytes(n)}</b></div>`).join('')}</div>`;
}
function usageBars(d){
  const peak=Math.max(...d.bars.map(b=>b.Up+b.Down));
  const start=new Date(d.start+'T12:00:00');
  return `<div class="usage-plot">${d.bars.map((b,i)=>{
    const date=new Date(start);date.setDate(start.getDate()+i);
    const stamp=d.period==='day'?String(i).padStart(2,'0')+':00':date.toLocaleDateString(language,{month:'short',day:'numeric'});
    const label=d.period==='day'?(i%3?'':i):d.period==='week'?date.toLocaleDateString(language,{weekday:'short'}):(i%5?'':i+1);
    const tip=stamp+' · '+bytes(b.Up+b.Down)+'\n'+usageBreakdown(b).map(([t,n])=>t+' '+bytes(n)).join(' · ')+'\n↓ '+bytes(b.Down)+'  ↑ '+bytes(b.Up);
    let y=100;
    const bars=usageBreakdown(b).map(([,n,k])=>{
      const h=peak?100*n/peak:0;y-=h;
      return `<rect class="${k}" width="100%" height="${h}%" y="${y}%"/>`;
    }).join('');
    return `<button type="button" class="usage-col" aria-label="${html(tip)}" tabindex="${i?-1:0}"><svg width="100%" height="100%" aria-hidden="true">${bars}</svg><span>${label}</span></button>`;
  }).join('')}</div><small>${peak?bytes(peak):''}</small>${peak?'':`<p>${tr('暂无流量记录')}</p>`}`;
}
function usageRanks(key,items){
  const list=$('#usage-'+key),max=items[0]?.bytes||1;
  list.innerHTML=items.length?items.map(row=>`<li>${key==='apps'?`<b>${html(Array.from(row.name)[0].toUpperCase())}</b>`:''}
    <div><div><span title="${html(row.name)}">${html(row.name)}</span><span>${bytes(row.bytes)}</span></div>
    <progress value="${row.bytes}" max="${max}" aria-label="${html(row.name)}"></progress></div></li>`).join(''):`<li class="usage-empty">${tr('暂无数据')}</li>`;
}
function paintUsage(){
  const d=snapshot?.usage;
  if(d&&d.period===usagePeriod&&d.offset===usageOffset)usageData=d;
  const data=usageData,loading=!data||data.period!==usagePeriod||data.offset!==usageOffset;
  $('[data-act=usage-current]').hidden=!usageOffset;
  selectSegment('period',usagePeriod);
  for(const b of all('[data-act^=usage-]',page)){
    const act=b.dataset.act;
    b.disabled=act!=='usage-cancel'&&(!!pending||(act!=='usage-period'&&loading)||(act==='usage-prev'&&!data?.earlier)||(act==='usage-next'&&!usageOffset));
  }
  if(loading){$('#usage-note').textContent=tr('正在读取流量统计…');return;}
  $('[data-act=usage-pause]').textContent=tr(data.enabled?'暂停记录':'继续记录');
  const note=[!data.enabled?'记录已暂停':'',data.partial?'仅显示保留期内的数据。':'',data.error?'部分记录无法读写，请检查本机存储。':''].filter(Boolean).map(tr);
  $('#usage-note').textContent=note.join(' ');
  const chart=$('#usage-chart');
  const signature=JSON.stringify(data);
  if(chart.lastUsage===signature)return;
  chart.toggleAttribute('data-painted',chart.periodKey===data.period+':'+data.offset);
  chart.periodKey=data.period+':'+data.offset;
  chart.lastUsage=signature;
  usageDate(data);
  const sum={Up:0,Down:0,Proxy:0,Direct:0};
  for(const b of data.bars)for(const k in sum)sum[k]+=b[k];
  $('#usage-totals').innerHTML=usageSummary(sum);
  const focused=all('.usage-col',chart).indexOf(document.activeElement);
  chart.innerHTML=usageBars(data)+'<div class="usage-tip" aria-hidden="true" hidden></div>';
  if(focused>=0)all('.usage-col',chart)[focused]?.focus({preventScroll:true});
  usageRanks('apps',data.apps);usageRanks('hosts',data.hosts);
  const nodes=data.nodes.slice();
  if(sum.Direct)nodes.push({name:tr('直连'),bytes:sum.Direct});
  usageRanks('nodes',nodes.sort((a,b)=>b.bytes-a.bytes).slice(0,50));
}
async function usageAction(act,b){
  const dialog=$('#usage-confirm');
  if(act==='usage-clear'){dialog.showModal();return;}
  if(act==='usage-cancel'){dialog.close();return;}
  if(act==='usage-confirm'){dialog.close();await mutate('history-clear',usageArgs(),false);return;}
  if(act==='usage-pause'){await mutate('history-pause',{...usageArgs(),value:usageData.enabled?'on':'off'},false);return;}
  if(act==='usage-period'){usagePeriod=b.dataset.period;usageOffset=0;}
  else if(act==='usage-current')usageOffset=0;
  else usageOffset+=act==='usage-prev'?1:-1;
  paintUsage();
  await mutate('snapshot',usageArgs(),false);
}
function showBarDetail(bar){
  const chart=bar.closest('.usage-chart'), tip=$('.usage-tip',chart);
  tip.textContent=bar.getAttribute('aria-label');
  tip.hidden=false;
  const x=bar.getBoundingClientRect().left-chart.getBoundingClientRect().left+bar.offsetWidth/2;
  tip.style.left=Math.max(0,Math.min(chart.clientWidth-tip.offsetWidth,x-tip.offsetWidth/2))+'px';
}
page.addEventListener('pointerover',e=>{
  const bar=e.target.closest('.usage-col');
  if(bar)showBarDetail(bar);
});
page.addEventListener('pointerout',e=>{
  const bar=e.target.closest('.usage-col');
  if(bar&&!bar.contains(e.relatedTarget))$('.usage-tip',page).hidden=true;
});
page.addEventListener('focusin',e=>{
  const bar=e.target.closest('.usage-col');
  if(!bar)return;
  for(const item of all('.usage-col',page))item.tabIndex=item===bar?0:-1;
  showBarDetail(bar);
});
page.addEventListener('focusout',e=>{
  if(e.target.matches('.usage-col'))$('.usage-tip',page).hidden=true;
});
page.addEventListener('keydown',e=>{
  const bar=e.target.closest('.usage-col');
  if(!bar)return;
  if(e.key==='Escape'){$('.usage-tip',page).hidden=true;return;}
  const next={ArrowLeft:bar.previousElementSibling,ArrowRight:bar.nextElementSibling,Home:bar.parentElement.firstElementChild,End:bar.parentElement.lastElementChild};
  if(Object.hasOwn(next,e.key)){e.preventDefault();next[e.key]?.focus();}
});
function render(layoutChanged=false){
  const search=$('#node-find,#settings-find',page);
  const drafts=route==='settings'?all('.settings-grid input',page)
    .filter(field=>field.value!==field.defaultValue)
    .map(field=>[field.id,field.value,field===document.activeElement]):[];
  const restore=search&&search===document.activeElement;
  const query=search?.value;
  document.documentElement.classList.toggle('modern',layout==='flclash');
  clearReflection();
  const entering=layoutChanged||page.dataset.view!==route;
  page.dataset.view=route;
  const oldTitle=$('.page-head',page);
  if(oldTitle)pageSizes.unobserve(oldTitle);
  nav();
  page.innerHTML=`<div class="page-view">${({home:layout!=='classic'?dashboard:home,sources,nodes,connections,usage:usagePage,reach:reachable,ip:ipPage,settings}[route])()}</div>`;
  if(route==='home'){
    const head=$('.page-head',page);
    head.insertAdjacentHTML('beforeend',button('布局与主题','change-layout','aria-haspopup="dialog" aria-controls="layout-dialog"',false,'layers','layout-button'));
    head.parentElement.insertAdjacentHTML('beforeend',homeActions());
    head.after($('#start-guide'));
    if(layout==='classic')bindTimeline();
  }
  if(entering)page.firstElementChild.classList.add('arriving');
  pageSizes.observe($('.page-head',page),{box:'border-box'});
  if(language==='en')localize(page);
  if(route==='ip')paintIpReports();
  paint();
  for(const [id,value,focused] of drafts){
    const field=$('#'+id,page);field.value=value;
    if(focused&&!field.disabled)field.focus({preventScroll:true});
  }
  const replacement=search&&$('#'+search.id,page);
  if(replacement){
    if(query){replacement.value=query;replacement.dispatchEvent(new Event('input',{bubbles:true}));}
    if(restore)replacement.focus({preventScroll:true});
  }
}
function navigate(next){
  if(compactNavigation.matches&&checksOpen){checksOpen=false;paintNav();}
  if(next===route||!snapshot)return;
  route=next;page.classList.remove('source-drop-active');
  if(diagnosticRoute()&&!compactNavigation.matches)checksOpen=true;
  menuClose();render();$('h1',page)?.focus({preventScroll:true});$('.shell').scrollTo(0,0);
  if(next==='usage')void mutate('snapshot',usageArgs(),false);
}
function paint(){
  paintUpdate();
  if(!snapshot)return;
  const online=snapshot.online, t=snapshot.traffic;
  const starting=working==='start', switchingMode=online&&working==='proxy-mode';
  const switching=switchingMode||(online&&working==='select-node');
  const status=starting||switching?'starting':online?'online':'offline';
  const statusText=switchingMode?'正在切换代理模式…':switching?'正在切换节点…':starting?'启动中…':online?'已连接':'未连接';
  $('#traffic').dataset.status=status;if($('#traffic-state').textContent!==tr(statusText))$('#traffic-state').textContent=tr(statusText);
  for(const [id,value] of [['traffic-download',bytes(t.rateDown)+'/s'],['traffic-upload',bytes(t.rateUp)+'/s'],['traffic-down-total',bytes(t.down)],['traffic-up-total',bytes(t.up)]]) $('#'+id).textContent=value;
  if(route==='home') {
    paintHomeActions();
    if(layout!=='classic')paintDashboard();
    if($('#session').dataset.status!==status)$('#session').dataset.status=status;
    $('#session-title').textContent=tr(statusText);
    $('#power').setAttribute('aria-busy',String(starting||switching||working==='stop'));
    if(layout!=='classic'){
      const warning=$('#session-warning');
      warning.textContent=tr(snapshot.warning||(mode==='tun'&&!online?(snapshot.canTun?'TUN 会接管 Windows 路由和 DNS，仅支持原生 Mihomo 节点。':'本次启动未获管理员授权。请从托盘退出 ZPN，再打开并允许授权。'):!online&&active()&&!active().ready?'内置内核文件缺失，请重新安装或完整解压 ZPN。':''));
      warning.hidden=!warning.textContent;
    }
    const local=$('#local-proxy'), port=online&&Number.isInteger(snapshot.port)&&snapshot.port>=1&&snapshot.port<=65535?snapshot.port:null;
    local.hidden=!port;
    if(port){const address=`127.0.0.1:${port}`;$('span',local).textContent=address;local.setAttribute('aria-label',tr(`复制本机代理地址 ${address}`));}
    $('#power-label').textContent=tr(switching?'切换中…':starting?'启动中…':working==='stop'?'关闭中…':online?'关闭':'启动');$('#power').disabled=!!pending||(!online&&(!active()?.ready||(mode===`tun`&&(!snapshot.canTun||active().engine!==`Mihomo`))));
    selectSegment('mode',online?snapshot.mode:mode);
  }
  if(route==='sources'){
    const importing=!!importStage, updating=working==='refresh'||working==='replace-url';
    const status=$('.import-status',page), text=tr(importStage==='choosing'?'请选择订阅文件…':importStage==='saving'?'正在等待保存订阅…':importStage==='reading'?'正在读取并识别订阅…':updating?'正在更新订阅…':'');
    status.hidden=!text;
    if($('span',status).textContent!==text)$('span',status).textContent=text;
    const failure=$('.import-failure',page), detail=$('.import-failure-detail',failure), error=tr(sourceError);
    const networkHelp=$('.import-network-help',failure), help=tr(subscriptionNetworkHelp);
    failure.hidden=!error;if(detail.textContent!==error)detail.textContent=error;
    networkHelp.hidden=!isSubscriptionNetworkError(sourceError);
    if(networkHelp.textContent!==help)networkHelp.textContent=help;
    all('[data-act=import],[data-act=import-file]',page).forEach(b=>{b.disabled=importing||!!importPreview;b.setAttribute('aria-busy',String(importing));});
    paintImportPreview();
    const welcome=$('.source-welcome',page);
    if(welcome)welcome.hidden=importing||!!importPreview||!!error;
  }
  if(route==='sources')all('[data-source]',page).forEach(card=>{
    const selected=card.dataset.source===snapshot.source;
    card.classList.toggle('source-active',selected);
    $('.source-select',card).setAttribute('aria-pressed',String(selected));
    $('[data-source-current]',card).hidden=!selected;
    $('.source-nodes',card).hidden=!selected;
    const available=$('[data-source-available]',card);
    available.hidden=selected;
    const choice=tr(online?'切换将断开连接':'点击使用');
    if(available.textContent!==choice)available.textContent=choice;
  });
  if(route==='nodes')paintNodes();
  if(route==='settings'){
    const select=$('#close-behavior');select.disabled=!!pending;if(!pending)select.value=snapshot.closeToTray?'tray':'exit';
    $('#proxy-port').disabled=$('#proxy-port-settings button').disabled=online||!!pending;
    $('#auto-delay-minutes').disabled=$('#auto-delay-settings button').disabled=!!pending;
  }
  if(route==='connections')paintConnections();
  if(route==='usage')paintUsage();
  if($('#check-action')){
    if(route==='reach')paintReachability();
    else paintIpControls();
    $('#check-context').textContent=online?nodeCaption():tr('请先在首页启动代理');
    $('.check-home').hidden=online;
  }
}
function paintNodes(){
  const locate=$('[data-act=locate-node]',page);
  if(locate){
    const node=active();
    locate.hidden=!node;
    if(node)locate.title=tr('当前节点')+' · '+node.name;
  }
  const batch=activeLatency(latencyRuns.batch),single=activeLatency(latencyRuns.single);
  const error=currentLatency(latencyError?.run)?latencyError:null;
  const data=new Map((snapshot.nodes||[]).map(n=>[n.id,n]));
  for(const section of all('[data-node-group]',page)){
    const id=section.dataset.nodeGroup,groupBatch=batch?.groupId===id?batch:null;
    const list=$('.node-list',section),count=list.children.length,button=$('[data-act=delay]',section);
    const progress=$('progress',section),status=$('.latency-notice',section);
    const automatic=!!snapshot.autoDelayRunning&&id==='',testing=!!groupBatch||automatic;
    const disabled=!!pending||!!latencyRuns.batch||!!snapshot.autoDelayRunning||count===0;
    button.disabled=disabled;
    const auto=$('[data-act=node-group-auto]',section);
    if(auto){
      const used=snapshot.activeGroup===id, target=$('.group-route',section);
      section.classList.toggle('group-active',used);
      auto.disabled=used?!!pending:disabled;
      auto.setAttribute('aria-pressed',String(used));
      const label=tr(used?'停止自动':groupBatch?.auto?'正在选择…':'使用分组');
      if(auto.textContent!==label)auto.textContent=label;
      target.hidden=!used;
      const text=used?tr('使用中')+' · '+(data.get(snapshot.node)?.name||''):'';
      if(target.textContent!==text)target.textContent=target.title=text;
    }
    $('.latency-action-icon .icon',button).toggleAttribute('hidden',testing);
    $('.latency-spinner',button).hidden=!testing;
    button.setAttribute('aria-busy',String(testing));
    $('.latency-label',button).textContent=tr(automatic?'自动测速中':groupBatch?'测速中':'测延迟');
    list.setAttribute('aria-busy',String(testing));
    progress.parentElement.hidden=!groupBatch;
    if(groupBatch?.ids){progress.max=groupBatch.ids.size;progress.value=groupBatch.results.size;}else progress.removeAttribute('value');
    $('.node-count',section).textContent=tr(groupBatch?.ids?`已测 ${groupBatch.results.size} / ${groupBatch.ids.size}`:groupBatch?'准备测速…':`${count} 个节点`);
    const message=!batch&&!single&&!automatic&&error?.run.groupId===id?(language==='en'?'Latency test failed: '+tr(error.detail):error.text):'';
    if(status.textContent!==message)status.textContent=message;
    status.hidden=!message;
  }
  all('.node-group-content:not([hidden]) .node-select',page).forEach(row=>{
    const id=row.dataset.id, selected=id===snapshot.node;
    const switching=switchingNode?.source===snapshot.source&&switchingNode?.id===id;
    row.setAttribute('aria-busy',String(switching));
    row.setAttribute('aria-disabled',String(!!pending));
    row.classList.toggle('row-selected',selected);row.setAttribute('aria-pressed',String(selected));
    const radio=$('.node-radio',row);
    if(selected!==!!radio.firstElementChild)radio.innerHTML=selected?icon('check'):'';
    const run=displayedDelayRun(id,batch,single);
    const waiting=run?.ids?.has(id)&&!run.results.has(id);
    const delay=nodeDelay(data.get(id),run);
    const ms=delay?.ms??delay;
    const measured=typeof ms==='number', unmeasured=delay==='failed';
    const cell=row.nextElementSibling,value=$('.latency-value',cell),detail=$('.latency-detail',cell);
    cell.setAttribute('aria-disabled',String(!!pending||!!latencyRuns.single));
    cell.setAttribute('aria-busy',String(!!waiting));
    cell.dataset.state=waiting?'testing':measured?'measured':unmeasured?'unmeasured':'';
    cell.dataset.grade=measured?(ms<=150?'fast':ms<=300?'moderate':'high'):'';
    $('.latency-spinner',cell).hidden=!waiting;
    $('.icon',cell).toggleAttribute('hidden',!!waiting);
    const text=waiting?'测速中':measured?`${ms} ms`:unmeasured?'未测通':delay==='missing'?'缺少内核':'—';
    if(value.textContent!==tr(text))value.textContent=tr(text);
    const explanation=waiting?'':unmeasured?tr('测速地址未返回有效延迟。节点仍可能正常访问其他网站。'):
      delay?.fallbackHost?`${tr('通过备用测速地址测得')} ${delay.fallbackHost}`:'';
    if(detail.textContent!==explanation)detail.textContent=explanation;
    cell.title=explanation||tr('测试此节点延迟');
  });
}
function reorderNodeRows(groupId,animate=false){
  for(const section of all('[data-node-group]',page)){
    const id=section.dataset.nodeGroup;
    if(groupId!==undefined&&groupId!==id||$('.node-group-content',section).hidden)continue;
    const list=$('.node-list',section),byId=new Map(all('.node-select',list).map(row=>[row.dataset.id,row.parentElement]));
    const focused=list.contains(document.activeElement)?document.activeElement:null;
    // Animate an explicit sort only. Streaming latency samples must not move targets mid-click.
    const before=new Map();
    if(animate&&!reduceMotion.matches){
      for(const row of byId.values()){
        const rect=row.getBoundingClientRect();
        if(rect.height&&rect.bottom>0&&rect.top<innerHeight)before.set(row,rect);
      }
    }
    let cursor=list.firstElementChild;
    for(const node of sorted(id)){
      const row=byId.get(node.id);if(!row)continue;
      if(row===cursor)cursor=cursor.nextElementSibling;else list.insertBefore(row,cursor);
    }
    if(focused&&document.activeElement!==focused)focused.focus({preventScroll:true});
    const moves=[];
    for(const [row,from] of before){
      const to=row.getBoundingClientRect(),x=from.x-to.x,y=from.y-to.y;
      if((x||y)&&Math.abs(y)<innerHeight)moves.push({row,x,y});
    }
    for(const {row,x,y} of moves){
      row.animate([{translate:x+'px '+y+'px'},{translate:'none'}],{id:'node-sort',duration:255,easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
}
function delayProgress(run,progress){
  if(Array.isArray(progress.ids)&&progress.ids.length)run.ids=new Set(progress.ids);
  else if(run.ids?.has(progress.id))run.results.set(progress.id,progress.delay);
  else if(progress.autoSkipped)run.autoSkipped=true;
  else if(Object.hasOwn(progress,'autoSelected'))run.autoSelected=progress.autoSelected;
  if(route==='nodes'&&currentLatency(run)){
    paintNodes();
    reorderNodeRows();
  }
}
const currentLatency=run=>!!run&&run.source===snapshot?.source&&run.revision===(snapshot.nodeRevision??0)&&
  run.url===snapshot.delayUrl&&run.preferred===snapshot.preferred;
const activeLatency=run=>currentLatency(run)?run:null;
async function measureLatency(nodeId=null,groupId='',auto=false){
  const kind=nodeId?'single':'batch';
  if(latencyRuns[kind]||pending||!snapshot?.source||(!nodeId&&snapshot.autoDelayRunning))return;
  const earlierBatch=nodeId?activeLatency(latencyRuns.batch):null;
  const run={source:snapshot.source,revision:snapshot.nodeRevision??0,url:snapshot.delayUrl,preferred:snapshot.preferred,
    groupId,nodeId,auto,total:nodeId?1:nodesInGroup(groupId).length,ids:nodeId?new Set([nodeId]):null,results:new Map(),retested:new Set()};
  latencyRuns[kind]=run;latencyError=null;paint();
  try{
    const args={source:run.source,revision:run.revision};
    if(nodeId)args.id=nodeId;
    else if(groupId)args.group=groupId;
    if(auto)args.auto=true;
    const applied=await nativeCall('delay',args,progress=>delayProgress(run,progress));
    if(applied===true&&currentLatency(run)){
      // Only merge latency values. The request cannot overwrite more recent
      // proxy state or a new selected node.
      if(earlierBatch&&run.results.has(nodeId))earlierBatch.retested.add(nodeId);
      for(const node of snapshot.nodes)
        if(run.results.has(node.id)&&!run.retested.has(node.id))node.delay=run.results.get(node.id);
      const count=run.results.size;
      if(auto)toast(run.autoSkipped?'选择已变更，保留当前节点。':run.autoSelected?'已选择组内延迟最低的可用节点。':'组内没有测通的可用节点。');
      else if(count>0&&!nodeId)toast(count<run.total?`本轮完成 ${count} / ${run.total} 个节点测速`:`已完成 ${count} 个节点测速`);
    }
  }catch(e){
    if(currentLatency(run)){
      // If the batch is using this single probe, its result is shown on the row.
      if(!nodeId||!activeLatency(latencyRuns.batch)){
        latencyError={run,text:`测速未完成：${e.message}`,detail:e.message};
        if(route!=='nodes')toast(e.message);
      }
    }
  }finally{
    latencyRuns[kind]=null;paint();
    if(route==='nodes')reorderNodeRows();
  }
}
function paintUpdate(){
  const check=$('[data-act=app-check]'), offer=$('[data-act=app-offer]'), status=$('#app-update-status');
  if(!check)return;
  check.disabled=update.checking;check.textContent=tr(update.checking?'检查中…':'检查更新');
  offer.hidden=!update.offer;
  const text=update.text||(update.offer?`可更新至 ${update.offer.version}`:'');
  status.textContent=tr(text);status.hidden=!text;
}
function showUpdate(){
  const dialog=$('#update-dialog');
  if(!update.offer||dialog.open)return;
  if(document.querySelector('dialog[open]')){update.promptAfterEditor=true;return;}
  update.promptAfterEditor=false;
  menuClose();$('#update-error').hidden=true;
  $('#update-description').textContent=tr(`当前版本 ${snapshot?.appVersion||'—'} → 新版本 ${update.offer.version}`);
  dialog.showModal();
}
async function checkUpdate(auto=false){
  if(update.checking||!snapshot)return;
  update.checking=true;update.text='';paintUpdate();
  try{
    update.offer=await nativeCall('app-check');
    if(update.offer)showUpdate();
    else if(!auto)update.text='暂无可用更新。';
  }catch(e){update.text=e.message;}
  finally{update.checking=false;paintUpdate();}
}
async function openUpdate(button){
  if(!update.offer||button.disabled)return;
  button.disabled=true;
  try{
    await nativeCall('app-download',{version:update.offer.version});
    $('#update-dialog').close();toast('已打开下载。安装或替换前请退出 ZPN。');
  }catch(e){const el=$('#update-error');el.textContent=tr(e.message);el.hidden=false;}
  finally{button.disabled=false;}
}
let menuTrigger=null;
function menuClose(restore=false){
  $('#source-menu').hidden=true;
  if(menuTrigger){
    if(menuTrigger.hasAttribute('aria-expanded'))menuTrigger.setAttribute('aria-expanded','false');
    if(restore)menuTrigger.focus({preventScroll:true});
    menuTrigger=null;
  }
  menuId=null;
}
function menuOpen(id,x,y,trigger){
  const source=snapshot?.sources.find(v=>v.id===id);if(!source)return;
  menuClose();menuId=id;const menu=$('#source-menu');
  menuTrigger=trigger||all('.source-select').find(b=>b.dataset.id===id);
  if(menuTrigger?.hasAttribute('aria-expanded'))menuTrigger.setAttribute('aria-expanded','true');
  const item=(text,act,glyph,extra='')=>button(text,act,'role="menuitem" '+extra,false,glyph,'menu-item');
  menu.innerHTML=item('更新','refresh','refresh',source.refreshable?'':'disabled')+(source.refreshable?item('自动更新间隔','refresh-interval','activity'):'')+item('编辑名称','rename','edit')+
    (source.refreshable?item('复制订阅链接','copy-source-url','copy'):'')+item('替换订阅链接','replace-url','link')+
    (source.yaml?item('导出 YAML','source-export','file')+item('编辑节点 YAML','source-edit','edit')+item('本地覆写','source-patch','settings'):'')+item('移除','remove','trash');
  menu.hidden=false;menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
  $('.menu-item:not(:disabled)',menu)?.focus({preventScroll:true});
}
const logsDialog=$('#logs-dialog');
const disclaimerDialog=$('#disclaimer-dialog');
async function logAction(action){
  if(pending)return;
  const status=$('#logs-status'), text=$('#logs-text');
  if(action==='logs-view'){
    $('#logs-path').textContent=''; text.textContent=''; $('[data-act=logs-default]').hidden=true;
    logsDialog.showModal();
  }
  const actions=all('.log-actions button',logsDialog);
  pending++;actions.forEach(b=>b.disabled=true);logsDialog.setAttribute('aria-busy','true');
  try{
    if(action!=='logs-folder')status.textContent=tr(action==='logs-choose'?'请选择日志目录…':'正在读取日志…');
    if(polling)await polling;
    const result=await nativeCall(['logs-view','logs-refresh'].includes(action)?'logs-read':action);
    if(result){
      $('#logs-path').textContent=result.directory;
      $('[data-act=logs-default]').hidden=result.isDefault;
      status.textContent=tr(result.warning)||result.file;
      text.textContent=result.text||tr('今天暂无日志。可在「打开目录」查看历史文件。');
      text.scrollTop=text.scrollHeight;
    }else if(action==='logs-choose')status.textContent=tr('未更改日志目录。');
  }catch(e){status.textContent=tr(e.message);}
  finally{pending--;actions.forEach(b=>b.disabled=false);logsDialog.setAttribute('aria-busy','false');}
}
function edit(title,label,value,action,requireName=false){
  editor=action;
  $('#editor-title').textContent=tr(title);
  $('#editor-label').textContent=tr(label);
  const input=$('#editor-input'), name=$('#editor-name');
  input.value=value;input.setCustomValidity('');
  name.value='';name.setCustomValidity('');name.disabled=!requireName;
  $('#editor-name-field').hidden=!requireName;
  $('#editor').showModal();
  (requireName?name:input).focus();
}
$('#editor-name').addEventListener('input',e=>e.target.setCustomValidity(''));
$('#editor-input').addEventListener('input',e=>e.target.setCustomValidity(''));
const configDialog=$('#config-editor');
let configTarget=null;
async function openConfig(id,patch){
  const result=await mutate(patch?'source-override':'source-yaml',{id},false);
  if(result==null||route!=='sources')return;
  configTarget={id,patch};
  $('#config-title').textContent=tr(patch?'本地覆写':'编辑节点 YAML');
  $('#config-help').textContent=tr(patch?'JSON 支持 prefix（节点名前缀）和 exclude（按名称排除）。留空清除，不执行脚本。':'仅编辑 proxies 节点。保存为本地副本，不修改原订阅。');
  $('#config-text').value=patch?result.text||'':result;
  $('#config-text').placeholder=patch?'{"prefix":"前缀 ","exclude":["节点名"]}':'';
  $('#config-text').maxLength=patch?12000:1600000;
  $('#config-save').textContent=tr(patch?'保存':'存为副本');
  $('#config-error').hidden=true;
  configDialog.showModal();
}
async function saveConfig(){
  if(pending||!configTarget)return;
  const {id,patch}=configTarget, text=$('#config-text'), save=$('#config-save'), status=$('#config-error');
  pending++;text.readOnly=true;save.disabled=true;status.hidden=true;
  try{
    if(polling)await polling;
    takeSnapshot(await nativeCall(patch?'source-override-save':'source-yaml-save',{id,body:text.value}));
    render();configDialog.close();toast(patch?'已保存覆写':'已保存本地副本');
  }catch(e){status.textContent=tr(e.message);status.hidden=false;}
  finally{pending--;text.readOnly=false;save.disabled=false;paint();}
}
async function mutate(a,args={},visual=true,reportError=toast){
  if(pending)return;
  const sourceOperation=a==='refresh'||a==='replace-url';
  if(sourceOperation)sourceError='';
  if(a==='select-node')switchingNode={id:args.id,source:args.source};
  pending++;working=a;paint();
  const b=$(`[data-act="${a}"]`);
  if(b&&!['select-node','select-source'].includes(a))b.disabled=true;
  try {
    if(polling)await polling;
    const result=await nativeCall(a,args);
    if(a==='refresh'&&result?.traffic&&!snapshot.online)toast('订阅已更新');
    if(a==='refresh-interval'&&result?.traffic)toast('已保存自动更新间隔');
    if(result?.traffic){
      const changed=takeSnapshot(result);
      if(visual||(changed&&route==='ip')||(a==='select-source'&&(route==='nodes'||diagnosticRoute())))render();else paint();
    }
    return result;
  }catch(e){
    if(sourceOperation)sourceError=e.message;
    if(a==='proxy-mode'&&snapshot?.online){
      try{takeSnapshot(await nativeCall('snapshot'));}catch{}
    }
    reportError(e.message);
    return null;
  }finally{
    pending--;working='';switchingNode=null;
    if(b?.isConnected&&!['power','select-node','select-source'].includes(a))b.disabled=false;
    paint();
  }
}
async function importSubscription(action,args={}){
  if(importStage||importPreview||!snapshot)return;
  importStage=action==='import-file'?'choosing':'reading';
  sourceError='';paint();
  try{
    const result=await nativeCall(action,typeof args==='function'?await args():args,progress=>{
      importStage=progress.stage==='saving'?'saving':'reading';paint();
    });
    if(result?.candidates){
      importPreview=result;
      if(route!=='sources')toast('订阅解析完成，请到「订阅」页选择。');
    }
  }catch(e){sourceError=e.message;toast(e.message);}
  finally{importStage='';paint();}
}
function paintImportPreview(){
  const panel=$('#import-preview');
  panel.hidden=!importPreview;
  if(!importPreview){panel.replaceChildren();delete panel.dataset.token;return;}
  if(panel.dataset.token!==importPreview.token){
    const candidates=importPreview.candidates;
    const networkFailures=candidates.filter(candidate=>isSubscriptionNetworkError(candidate.error)).length;
    const title=networkFailures&&networkFailures===candidates.length?'订阅下载失败':'选择要导入的内核';
    panel.dataset.token=importPreview.token;
    panel.innerHTML=`<h2 id="import-preview-title">${html(tr(title))}</h2>
      ${importPreview.name?`<p class="import-preview-name">${html(tr('订阅名称'))} <strong data-verbatim>${html(importPreview.name)}</strong></p>`:''}
      ${networkFailures?`<p class="import-network-help" role="status">${html(tr(subscriptionNetworkHelp))}</p>`:''}
      <ul class="import-candidates">${candidates.map(candidate=>{
        const {core,format,count,skipped,nodes,error}=candidate;
        const countText=count?tr(`${count} 个节点${skipped?` · 跳过 ${skipped} 条`:''}`):tr('无可导入节点');
        return `<li data-available="${!!count}"><label class="import-candidate"><input type="checkbox" data-import-core="${html(core)}"
          ${importCores.has(core)?'checked':''} ${count?'':'disabled'}><span class="import-core-name"><strong>${html(core)}</strong>
          ${format?`<small>${html(tr(format))}</small>`:''}</span><span class="badge import-core-count ${count?'green':'muted'}">${html(countText)}</span></label>
          ${count?`<details><summary>${html(tr('查看节点'))}</summary><ul class="import-nodes">${nodes.map(n=>`<li><span>${html(n.name)}</span><small>${html(n.kind)}</small></li>`).join('')}</ul></details>`
            :`<details><summary>${html(tr('查看原因'))}</summary><p class="import-candidate-error">${html(tr(error||''))}</p></details>`}</li>`;
      }).join('')}</ul>
      <div class="dialog-foot">${button('取消','import-cancel')}${button('导入所选','import-commit','',true)}</div>`;
  }
  all('[data-import-core]',panel).forEach(field=>{
    field.disabled=!!importStage||!importPreview.candidates.find(candidate=>candidate.core===field.dataset.importCore)?.count;
  });
  $('[data-act=import-commit]',panel).disabled=!!importStage||!importCores.size;
  $('[data-act=import-cancel]',panel).disabled=!!importStage;
}
async function finishImport(action){
  if(!importPreview||importStage)return;
  const saving=action==='import-commit';
  if(saving&&!importCores.size)return;
  importStage=saving?'saving':'canceling';sourceError='';paint();
  try{
    await nativeCall(action,{token:importPreview.token,cores:[...importCores]});
    importPreview=null;importCores.clear();
    if(saving)toast('订阅已导入');
  }catch(e){sourceError=e.message;toast(e.message);}
  finally{importStage='';paint();}
}
const isFileDrag=e=>e.dataTransfer?.types.includes('Files');
const acceptsDrop=()=>route==='sources'&&snapshot&&!importStage&&!importPreview&&!$('dialog[open]');
document.addEventListener('dragover',e=>{
  if(!isFileDrag(e))return;
  e.preventDefault();
  const allowed=!!acceptsDrop();
  page.classList.toggle('source-drop-active',allowed);
  e.dataTransfer.dropEffect=allowed?'copy':'none';
});
document.addEventListener('dragleave',e=>{
  if(!e.relatedTarget)page.classList.remove('source-drop-active');
});
document.addEventListener('drop',e=>{
  if(!isFileDrag(e))return;
  e.preventDefault();
  page.classList.remove('source-drop-active');
  if(!acceptsDrop())return;
  const files=[...e.dataTransfer.files];
  if(files.length!==1){toast('请一次拖入一个订阅文件。');return;}
  const file=files[0];
  if(!/\.(ya?ml|json|txt)$/i.test(file.name)){toast('请拖入 YAML、JSON 或 TXT 订阅文件。');return;}
  if(file.size>1600000){toast('订阅文件过大。');return;}
  void importSubscription('import-drop',async()=>{
    let input;
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      const charset=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
      input=new TextDecoder(charset,{fatal:true}).decode(bytes);
    }catch{throw new Error('无法读取订阅文件，请检查编码或重新选择文件。');}
    const name=[...file.name.replace(/\.[^.]+$/,'').replace(/[\u0000-\u001f\u007f]/g,'')].slice(0,32).join('');
    return {input,name};
  });
});
applyLanguage();
void nativeCall('window-chrome').then(paintWindowControls).catch(()=>{});
$('#window-resize-edges').addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary||!event.target.dataset.resize)return;
  event.preventDefault();
  void nativeCall('window-resize',{edge:event.target.dataset.resize}).catch(()=>{});
});
page.addEventListener('pointerdown',event=>{
  if(windowChrome?.custom&&!windowChrome.drag&&event.button===0&&event.target.closest('.page-head')
    &&!event.target.closest('button, input, select, a')){
    void nativeCall('window-drag').catch(()=>{});
  }
});
domainDialog.addEventListener('cancel',e=>{if(domainSaving)e.preventDefault();});
for(const dialog of [quickDialog,confirmDialog,nodeGroupDialog])dialog.addEventListener('close',()=>{if(update.promptAfterEditor)showUpdate();});
domainDialog.addEventListener('close',()=>{if(update.promptAfterEditor)showUpdate();});
logsDialog.addEventListener('close',()=>{if(update.promptAfterEditor)showUpdate();});
disclaimerDialog.addEventListener('close',()=>{if(update.promptAfterEditor)showUpdate();});
$('#editor').addEventListener('close',()=>{if(update.promptAfterEditor)showUpdate();});
configDialog.addEventListener('cancel',e=>{if($('#config-save').disabled)e.preventDefault();});
configDialog.addEventListener('close',()=>{
  $('#config-text').value='';configTarget=null;
  if(update.promptAfterEditor)showUpdate();
});
document.addEventListener('contextmenu',e=>{const card=e.target.closest('[data-source]');if(card){e.preventDefault();menuOpen(card.dataset.source,e.clientX,e.clientY);}});
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.defaultPrevented)return;
  if(!$('dialog[open]')&&e.ctrlKey&&!e.altKey&&!e.shiftKey){
    if(e.key.toLowerCase()==='k'){e.preventDefault();openQuick();return;}
    if(e.key.toLowerCase()==='f'){
      const field=$('#node-find,#settings-find,#connection-search',page);
      if(field){e.preventDefault();menuClose();field.focus();field.select();return;}
    }
  }
  if(menuId&&e.target.closest('#source-menu')){
    const items=all('.menu-item:not(:disabled)',$('#source-menu')), i=items.indexOf(e.target);
    const moves={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,Home:0,End:items.length-1};
    if(Object.hasOwn(moves,e.key)){e.preventDefault();items[moves[e.key]].focus();return;}
    if(e.key==='Tab'){menuClose(true);return;}
  }
  const source=e.target.closest('.source-select');
  if(source&&(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)){
    e.preventDefault();
    const box=source.getBoundingClientRect();
    menuOpen(source.dataset.id,box.left,box.bottom);
    return;
  }
  if(e.key!=='Escape')return;
  const columns=$('.connection-columns[open]');
  if(columns&&!document.querySelector('dialog[open]')){columns.open=false;$('summary',columns).focus();return;}
  if(menuId)menuClose(true);
  else if(checksOpen&&e.target.closest('#nav-group')){checksOpen=false;paintNav();$('#checks-toggle').focus();}
});
document.addEventListener('click', async e=>{
  if(!snapshot&&!e.target.closest('#window-controls'))return;
  const bar=e.target.closest('.usage-col');
  if(bar){showBarDetail(bar);return;}
  if(compactNavigation.matches&&checksOpen&&!e.target.closest('#nav-group')){checksOpen=false;paintNav();}
  const columns=$('.connection-columns[open]');
  if(columns&&!columns.contains(e.target))columns.open=false;
  const r=e.target.closest('[data-route]');if(r){e.preventDefault();navigate(r.dataset.route);return;}
  if(e.target.closest('.brand')){e.preventDefault();navigate('home');return;}
  const b=e.target.closest('[data-act]');const id=b?.dataset.id||menuId;
  if(menuId&&b===menuTrigger&&b?.dataset.act==='source-menu'){menuClose(true);return;}
  menuClose(!!b?.closest('#source-menu'));if(!b||b.disabled)return;
  const a=b.dataset.act;
  if(a==='quick-open')return openQuick();
  if(a==='quick-close')return quickDialog.close();
  if(a==='locate-node')return locateNode();
  if(a==='clear-search')return resetSearch($('#'+b.dataset.field));
  if(a==='reset-connections'){
    connectionPrefs.filter='all';$('#connection-filter').value='all';
    store('connection-view',connectionPrefs);resetSearch($('#connection-search'));return;
  }
  if(a==='source-menu'){
    const box=b.getBoundingClientRect();menuOpen(id,box.left,box.bottom+4,b);return;
  }
  if(a==='change-layout')return showLayoutPicker();
  if(a==='layout-close')return $('#layout-dialog').close();
  if(a==='choose-theme'||a==='restore-theme'){
    chooseTheme(a==='restore-theme'?returnTheme:b.dataset.choiceTheme);
    updateThemePicker();
    if(a==='restore-theme')$('.theme-grid [aria-pressed=true]').focus({preventScroll:true});
    return;
  }
  if(a==='choose-layout'&&Object.hasOwn(layouts,b.dataset.layout)){
    $('#layout-dialog').close();
    if(legacyCandy)chooseTheme(defaultTheme);
    layout=b.dataset.layout;
    store('home-layout',layout);
    render(true);$('.shell').scrollTo(0,0);$('.layout-button')?.focus({preventScroll:true});return;
  }
  if(a==='dash-page')return navigate(b.dataset.page);
  if(a==='detail-close')return $('#connection-detail').close();
  if(a==='connection-info'){
    const row=snapshot.connections.rows.find(r=>r.id===b.closest('tr').dataset.id);
    if(!row)return;
    const fields=[['目标',row.host],['进程',row.process],['协议',row.network],['走向',tr(row.route)],['规则',row.rule],
      ['建立时间',Date.parse(row.started)?new Date(row.started).toLocaleString(language):''],['下载',bytes(row.down)],['上传',bytes(row.up)]];
    $('#connection-detail dl').innerHTML=fields.map(([key,value])=>`<dt>${tr(key)}</dt><dd>${html(value||'—')}</dd>`).join('');
    $('#connection-detail').showModal();return;
  }
  if(a.startsWith('usage-'))return usageAction(a,b);
  if(a.startsWith('window-')){
    if(a!=='window-maximize')b.blur();
    try{paintWindowControls(await nativeCall(a));}catch(error){toast(error.message);}
    return;
  }
  if(a==='checks-toggle'){checksOpen=!checksOpen;paintNav();return;}
  if(a==='power')return mutate(snapshot.online?'stop':'start',{mode},false);
  if(a==='copy-proxy'){
    const address=await mutate(a,{},false);
    if(address)toast('已复制 '+address);
    return;
  }
  if(a==='copy-source-url'){
    if(await mutate(a,{id},false)===true)toast('已复制订阅链接');
    return;
  }
  if(a==='mode'){
    const value=b.dataset.mode;
    if(!snapshot||value===(snapshot.online?snapshot.mode:mode))return;
    const result=await mutate('proxy-mode',{value},false);
    if(typeof result==='string'){mode=result;paint();}
    return;
  }
  if(a==='cancel'){$('#editor').close();return;}
  if(a==='import-commit'||a==='import-cancel')return finishImport(a);
  if(a==='import')return edit('导入订阅','订阅地址或节点链接','',(input,name)=>importSubscription('import',{input,name}),true);
  if(a==='rename')return edit('编辑订阅','订阅名称',snapshot.sources.find(x=>x.id===id)?.name||'',v=>mutate('rename',{id,name:v}));
  if(a==='replace-url')return edit('替换订阅链接','新 HTTPS 链接（旧链接不显示）','',v=>mutate(a,{id,url:v}));
  if(a==='action-cancel')return confirmDialog.close();
  if(a==='action-accept')return confirmDialog.close('accept');
  if(a==='remove'){
    const source=snapshot.sources.find(s=>s.id===id);
    if(!source||pending)return;
    const disconnect=snapshot.online&&snapshot.source===id;
    const note=disconnect?'这会断开当前连接。移除后需要重新导入。':'移除后需要重新导入才能使用。';
    if(!await confirmAction('移除此订阅及其节点？',source.name,note,'确认移除'))return;
    if(snapshot.sources.find(s=>s.id===id)?.name!==source.name||(!disconnect&&snapshot.online&&snapshot.source===id))return toast('订阅状态已变化，请重新操作。');
    if(await mutate('remove',{id}))toast('已移除订阅');
    return;
  }
  if(a==='dismiss-source-error'){sourceError='';paint();return;}
  if(a==='select-node')return mutate(a,{id,source:snapshot.source,revision:snapshot.nodeRevision},false);
  if(a==='select-source'){
    if(pending||id===snapshot.source)return;
    if(snapshot.online){
      const name=snapshot.sources.find(s=>s.id===id)?.name;
      if(!name||!await confirmAction('断开并切换订阅？',name,'切换后不会自动连接，请在首页重新启动。','断开并切换'))return;
      if(snapshot.sources.find(s=>s.id===id)?.name!==name)return toast('订阅状态已变化，请重新操作。');
    }
    return mutate(a,{id},false);
  }
  if(a==='refresh')return mutate(a,{id});
  if(a==='refresh-interval')return edit('自动更新间隔','间隔（小时，1–720；填 0 关闭）',String(snapshot.sources.find(s=>s.id===id)?.refreshHours||0),value=>mutate(a,{id,value}));
  if(a==='node-group-auto'&&snapshot.activeGroup===b.closest('[data-node-group]').dataset.nodeGroup)
    return mutate('node-group',{operation:'stop-auto',source:snapshot.source,revision:snapshot.nodeRevision??0,id:snapshot.activeGroup},false);
  if(a==='delay'||a==='delay-node'||a==='node-group-auto')
    return measureLatency(b.dataset.nodeId,b.closest('[data-node-group]').dataset.nodeGroup,a==='node-group-auto');
  if(a==='node-group-toggle'){
    const section=b.closest('[data-node-group]'),body=$('.node-group-content',section),expanded=body.hidden;
    saveGroupView(section.dataset.nodeGroup,{collapsed:!expanded});
    body.hidden=!expanded;b.setAttribute('aria-expanded',String(expanded));
    if(expanded){paintNodes();reorderNodeRows(section.dataset.nodeGroup);}
    return;
  }
  if(a==='node-groups')return openNodeGroups();
  if(a==='node-group-close'){if(!groupSaving)nodeGroupDialog.close();return;}
  if(a==='node-group-delete'){
    const group=$('#node-group-edit').selectedOptions[0];
    if(group?.value&&await confirmAction('删除这个分组？',group.textContent,'仅删除分组，订阅中的节点会保留。','确认删除'))await saveNodeGroup('delete');
    return;
  }
  if(a==='connection-close')return mutate(a,{id},false);
  if(a==='domain-rules'||a==='connection-process-rule'){
    const process=a==='connection-process-rule'?b.textContent:'';
    const rule=process&&snapshot?.domainRoutes?.find(r=>r.kind==='process'&&r.pattern.toLowerCase()===process.toLowerCase());
    paintDomainRules();domainForm(rule,process);domainDialog.showModal();return;
  }
  if(a==='domain-close'){domainDialog.close();return;}
  if(a==='domain-reset'){domainForm();$('#domain-pattern').focus();return;}
  if(a==='domain-edit'||a==='domain-delete'){
    const rule=snapshot?.domainRoutes?.[+b.dataset.index];
    if(!rule)return;
    if(a==='domain-delete')return changeDomainRule({operation:'delete',id:rule.id});
    domainForm(rule);$('#domain-pattern').focus();return;
  }
  if(a==='source-export'){if(await mutate(a,{id},false))toast('YAML 已导出');return;}
  if(a==='source-edit'||a==='source-patch')return openConfig(id,a==='source-patch');
  if(a==='config-cancel'){if(!$('#config-save').disabled)configDialog.close();return;}
  if(a==='site-remove'){const [url]=sites.splice(+b.dataset.index,1);reach.delete(url);reachRun?.pending.delete(url);store('sites',sites);render();return;}
  if(a==='reach')return checkReachability();
  if(a==='ip')return checkIp();
  if(a==='autostart')return mutate(a,{value:snapshot?.autoStart?'off':'on'});
  if(a==='import-file')return importSubscription(a);
  if(a==='logs-close'){logsDialog.close();return;}
  if(a==='disclaimer-open'){disclaimerDialog.showModal();return;}
  if(a==='disclaimer-close'){disclaimerDialog.close();return;}
  if(['logs-view','logs-refresh','logs-folder','logs-choose','logs-default'].includes(a))return logAction(a);
  if(a==='app-check')return checkUpdate();
  if(a==='app-offer')return showUpdate();
  if(a==='app-later'){$('#update-dialog').close();return;}
  if(a==='app-download')return openUpdate(b);
  if(a==='app-star'){
    try{await nativeCall(a);}catch(error){toast(error.message);}
  }
});
document.addEventListener('change',e=>{if(e.target.id==='close-behavior'){void mutate('close-behavior',{value:e.target.value},false);return;}if(e.target.id==='preferred'){void mutate('preferred',{value:e.target.value});return;}});
document.addEventListener('input',e=>{if(e.target.id==='connection-search'){connectionQuery=e.target.value;paintConnections();}});
document.addEventListener('input',e=>{if(e.target.id==='settings-find')filterSettings(e.target.value);});
document.addEventListener('change',e=>{
  if(!e.target.hasAttribute('data-node-order'))return;
  const id=e.target.closest('[data-node-group]').dataset.nodeGroup;
  saveGroupView(id,{order:e.target.value});
  reorderNodeRows(id,true);
});
document.addEventListener('change',e=>{
  const field=e.target;
  if(field.dataset.ipSource){
    if(field.checked)selectedIpSources.add(field.dataset.ipSource);else selectedIpSources.delete(field.dataset.ipSource);
    paintIpControls();return;
  }
  if(field.dataset.importCore){
    if(field.checked)importCores.add(field.dataset.importCore);else importCores.delete(field.dataset.importCore);
    paintImportPreview();return;
  }
  if(field.id==='domain-kind'){updateRuleExample();return;}
  if(field.id==='theme')return chooseTheme(field.value);
  if(field.id==='language'){
    language=field.value==='en'?'en':'zh-CN';store('language',language);
    $('#settings-find').value='';
    applyLanguage();render();$('#language').focus({preventScroll:true});return;
  }
  if(field.id==='connection-filter')connectionPrefs.filter=field.value;
  else if(field.id==='connection-sort')connectionPrefs.sort=field.value;
  else if(field.dataset.connectionColumn)connectionPrefs.columns=['host',...all('[data-connection-column]:checked').map(c=>c.dataset.connectionColumn)];
  else return;
  store('connection-view',connectionPrefs);paintConnections();
});
document.addEventListener('submit',e=>{
  if(e.target.id==='domain-form'){
    e.preventDefault();
    void changeDomainRule({operation:'save',id:domainEditing,kind:$('#domain-kind').value,pattern:$('#domain-pattern').value,value:$('#domain-value').value});
    return;
  }
  if(e.target.id==='config-form'){e.preventDefault();void saveConfig();return;}
  if(e.target.id==='proxy-port-settings'){
    e.preventDefault();
    if(pending||!snapshot||snapshot.online)return;
    const value=$('#proxy-port').value;
    if(Number(value)<1||Number(value)>65535){toast('请输入 1–65535 之间的整数端口。');return;}
    void mutate('local-proxy-port',{value},false).then(result=>{
      if(!result)return;
      const field=$('#proxy-port');
      if(field)field.defaultValue=field.value=result.localProxyPort;
      toast('已保存本机代理端口');
    });
    return;
  }
  if(e.target.id==='delay-settings'){
    e.preventDefault();
    if(pending)return;
    const field=$('#delay-url'), submit=$('button',e.target);
    field.readOnly=true;submit.disabled=true;
    void mutate('delay-url',{value:field.value},false).then(result=>{
      if(result){field.defaultValue=field.value=result.delayUrl;toast('已保存延迟检测地址');}
    }).finally(()=>{field.readOnly=false;submit.disabled=false;});
    return;
  }
  if(e.target.id==='auto-delay-settings'){
    e.preventDefault();
    if(pending||!snapshot)return;
    void mutate('auto-delay-minutes',{value:$('#auto-delay-minutes').value},false).then(result=>{
      if(!result)return;
      const field=$('#auto-delay-minutes');
      if(field)field.defaultValue=field.value=result.autoDelayMinutes;
      toast('已保存自动测速间隔');
    });
    return;
  }
  if(e.target.id==='editor-form'){
    e.preventDefault();
    const fn=editor,input=$('#editor-input').value.trim(),nameField=$('#editor-name');
    const name=nameField.disabled?undefined:nameField.value.trim();
    if(name!==undefined&&(!name||/[\u0000-\u001f\u007f-\u009f]/u.test(name))){
      nameField.setCustomValidity(tr('请输入 1–70 个字符的订阅名称。'));
      nameField.reportValidity();
      return;
    }
    if(!input){
      const field=$('#editor-input');
      field.setCustomValidity(tr('请输入内容，不能只填写空格。'));
      field.reportValidity();
      return;
    }
    $('#editor').close();fn?.(input,name);
    return;
  }
  if(e.target.id!=='site-form')return;e.preventDefault();const u=address($('#site-url').value);if(!u||targets().some(x=>x[1]===u)||sites.length>=20){toast('请输入新的有效网址（最多 20 个自定义站点）。');return;}sites.push(u);store('sites',sites);render();$('#site-url').focus();
});
async function poll(){
  if(!pending){polling=nativeCall('snapshot',route==='usage'?usageArgs():{}).then(s=>{
    const previous=snapshot,diagnosticsChanged=takeSnapshot(s);document.body.dataset.ready='yes';
    $('#quick-open').disabled=false;
    if(!previous||(route==='ip'&&diagnosticsChanged)||(route==='settings'&&previous.online!==s.online)||(route==='sources'&&previous.subscriptionRevision!==s.subscriptionRevision)||(route==='nodes'&&(previous.source!==s.source||previous.nodeRevision!==s.nodeRevision))){menuClose();render();}else{
      paint();
      if(route==='nodes'&&previous.delayRevision!==s.delayRevision)reorderNodeRows();
    }
    if(!update.started){update.started=true;void checkUpdate(true);}
  }).catch(e=>{
    if(!snapshot&&$('#startup')){
      $('#startup i').hidden=true;
      $('#startup span').textContent=tr(e.message)+' '+tr('正在自动重试…');
    }else if(snapshot)$('#stale-status').hidden=false;
    else toast(e.message);
  });await polling;polling=null;}
  setTimeout(poll,1000);
}
poll();
