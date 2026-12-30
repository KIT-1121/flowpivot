'use strict';
// Renderer-only QA. Its bridge fixture is not an engine/network test.
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {chromium} = require(process.env.FLOWPIVOT_PLAYWRIGHT || 'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.FLOWPIVOT_BROWSER});
  const out=process.env.FLOWPIVOT_SCREENSHOTS;
  try {
    const page=await browser.newPage({viewport:{width:1200,height:790}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      const state={appVersion:'0.2.0-alpha.22',localProxyPort:7897,online:false,closeToTray:true,delayUrl:'https://www.gstatic.com/generate_204',mode:'system',canTun:true,cores:['Mihomo','Xray','sing-box','V2Fly'].map(id=>({id,version:'v1',available:'v1'})),source:'a',node:'a4',preferred:'Xray',sources:[{id:'a',name:'测试订阅',format:'Mihomo',count:2,refreshable:true,yaml:true,quota:{total:107374182400,used:26843545600,remaining:80530636800}},{id:'b',name:'另一个订阅',format:'Xray',count:1,refreshable:true}],nodes:[{id:'a4',name:'甲',engine:'Mihomo',kind:'http',ready:true,delay:80},{id:'a5',name:'乙',engine:'Mihomo',kind:'socks5',ready:true,delay:30}],traffic:{up:0,down:0,rateUp:0,rateDown:0},connections:{total:0,direct:0,routed:0,rows:[]}};
      state.proxyMode=localStorage.getItem('proxy-mode-fixture')||'system';
      state.autoDelayMinutes=10;
      const saveProxyMode=value=>{state.proxyMode=value;localStorage.setItem('proxy-mode-fixture',value);};
      let reply;window.updateChecks=0;window.openDownloads=[];window.clipboard=[];window.sourceCalls=0;
      const savedDelayRequests=new Map();
      window.chrome ||= {};
      window.chrome.webview={addEventListener(k,f){if(k==='message')reply=f;},postMessage({id,action,args}){
        if(args?.period){
          const {period,offset}=args;
          const bars=Array.from({length:{day:24,month:31,week:7}[period]},(_,i)=>{
            const n=offset?0:([3,2,5,3,6,1,1,46,25,136,232,152,2,210,186][i]||0)*1048576;
            return {Up:n*.75,Down:n*.25,Proxy:n*.13,Direct:n*.82};
          });
          const rows=(names,base=340)=>offset?[]:names.map((name,i)=>({name,bytes:Math.floor(base*1048576/(i+1))}));
          state.usage={period,offset,bars,enabled:true,earlier:true,start:'2026-12-01',
            apps:rows(['Code.exe','msedge.exe','ChatGPT.exe','Example.exe','explorer.exe']),
            hosts:rows(['example.org','chatgpt.com','files.oaiusercontent.com','github.com','cdn.example.org']),
            nodes:rows(['香港 01','台湾 03','新加坡 02','日本 01'],63)};
        }
        if(action==='window-chrome'||action==='window-maximize'){
          if(action==='window-maximize')window.maximizedFixture=!window.maximizedFixture;
          queueMicrotask(()=>reply({data:{id,ok:true,body:{custom:true,drag:true,maximized:!!window.maximizedFixture}}}));return;
        }
        if(action==='window-resize'){
          window.resizeEdge=args.edge;
          queueMicrotask(()=>reply({data:{id,ok:true,body:null}}));return;
        }
        if(action==='language')window.nativeLanguage=args.value;
        if(action==='proxy-mode'){
          if(!state.online){saveProxyMode(args.value);queueMicrotask(()=>reply({data:{id,ok:true,body:args.value}}));return;}
          const finish=()=>{
            state.warning='';state.mode=args.value;saveProxyMode(args.value);state.proxyRevision=(state.proxyRevision||0)+1;
            reply({data:{id,ok:true,body:structuredClone(state)}});
          };
          if(window.holdModeSwitch){
            window.modeFixture={
              finish, fail:()=>{
                state.warning='TUN 网卡创建失败，已恢复原连接。';
                reply({data:{id,ok:false,body:state.warning}});
              }
            };
          }else queueMicrotask(finish);
          return;
        }
        if(action.startsWith('logs-')){
          const fallback=String.raw`C:\Test\FlowPivot\logs`;
          if(action==='logs-choose')window.chosenLogs=String.raw`D:\测试 <日志>`;
          if(action==='logs-default')window.chosenLogs=null;
          const folder=action==='logs-folder';if(folder)window.openedLogDir=window.chosenLogs||fallback;
          reply({data:{id,ok:true,body:folder?null:{directory:window.chosenLogs||fallback,isDefault:!window.chosenLogs,file:'FlowPivot-test.log',text:'<script>敏感字符测试</script>  应用启动',warning:''}}});
          return;
        }
        if(action==='app-check'){
          window.updateChecks++;
          const fail=window.updateCheckFails;
          setTimeout(()=>reply({data:{id,ok:!fail,body:fail?'连不上 GitHub，暂时无法检查更新。':{version:'0.2.0-alpha.23'}}}),60);
          return;
        }
        if(action==='app-download'){
          window.openDownloads.push(args.version);
          queueMicrotask(()=>reply({data:{id,ok:true,body:null}}));return;
        }
        if(action==='app-star'){
          window.starRequests=(window.starRequests||0)+1;
          queueMicrotask(()=>reply({data:{id,ok:true,body:'https://github.com/KIT-1121/flowpivot'}}));return;
        }
        if(action==='select-source'){
          window.sourceCalls++;state.source=args.id;state.node=state.nodes[0]?.id||null;
        }
        if(action==='delay-url')state.delayUrl=args.value||'https://www.gstatic.com/generate_204';
        if(action==='auto-delay-minutes')state.autoDelayMinutes=Number(args.value);
        if(action==='local-proxy-port')state.localProxyPort=Number(args.value);
        if(action==='source-export'||action==='source-yaml'||action==='source-override'){
          const body=action==='source-export'?true:action==='source-yaml'?'proxies:\n  - {name: Fixture, type: http, server: example.invalid, port: 80}\n':{text:''};
          window.lastSource={action,id:args.id};queueMicrotask(()=>reply({data:{id,ok:true,body}}));return;
        }
        if(action==='source-yaml-save'||action==='source-override-save')window.savedConfig={action,...args};
        if(action==='connection-close'){
          window.closedConnection=args.id;
          state.connections={total:1,direct:1,routed:0,rows:state.connections.rows.filter(x=>x.id!==args.id)};
        }
        if(action==='domain-route'){
          window.lastDomainRule=args;
          state.domainRoutes||=[];
          const index=state.domainRoutes.findIndex(r=>r.id===args.id);
          if(args.operation==='delete')state.domainRoutes.splice(index,1);
          else {
            const rule={id:args.id||String(Date.now()),kind:args.kind,pattern:args.pattern,value:args.value};
            if(index===-1)state.domainRoutes.push(rule);
            else state.domainRoutes[index]=rule;
            state.domainRoutes.sort((a,b)=>Number(b.kind==='process')-Number(a.kind==='process'));
          }
        }
        window.seedConnections=()=>{state.connections={total:2,direct:1,routed:1,rows:[{id:'one',target:'one.invalid',host:'one.invalid',route:'直连',rule:'IPCIDR',network:'tcp',up:2048,down:5000},{id:'two',target:'two.invalid',host:'two.invalid',process:'Weixin.exe',route:'规则代理',rule:'MATCH',network:'udp',up:65536,down:1000}]};};
        window.seedManyConnections=()=>{
          const rows=Array.from({length:90},(_,i)=>({
            id:'connection-'+i,host:`long-connection-target-${i}.example.invalid:443`,process:'Weixin.exe',
            route:'规则代理',rule:'Match',network:'tcp',up:500+i,down:1000
          }));
          state.connections={total:rows.length,direct:0,routed:rows.length,rows};
        };
        if(action==='copy-proxy'){
          const address='127.0.0.1:'+state.port;
          window.clipboard.push(address);
          queueMicrotask(()=>reply({data:{id,ok:true,body:address}}));return;
        }
        if(action==='copy-source-url'){
          window.copySource={...args};
          const fail=window.copySourceFails;
          queueMicrotask(()=>reply({data:{id,ok:!fail,body:fail?'剪贴板正忙，请稍后重试。':true}}));return;
        }
        if(action==='delay'){
          window.usedDelay={saved:state.delayUrl,args};
          const delays=new Map();
          const ids=args.id?[args.id]:args.group?state.nodeGroups.find(group=>group.Id===args.group).Nodes:['a4','a5'];
          window.measure={
            batch:()=>reply({data:{id,progress:{ids}}}),
            sample:(node,delay)=>{delays.set(node,delay);reply({data:{id,progress:{id:node,delay}}});},
            end:()=>{
              for(const node of state.nodes){
                const key=JSON.stringify([args.source,args.revision,node.id]);
                if(delays.has(node.id)&&(savedDelayRequests.get(key)||0)<id){
                  savedDelayRequests.set(key,id);
                  node.delay=delays.get(node.id);
                }
              }
              state.delayRevision=(state.delayRevision||0)+1;
              if(args.auto){
                const best=ids.filter(node=>typeof delays.get(node)==='number').sort((a,b)=>delays.get(a)-delays.get(b))[0]||null;
                if(best){state.node=best;state.activeGroup=args.group;}
                reply({data:{id,progress:{autoSelected:best}}});
              }
              reply({data:{id,ok:true,body:true}});
            },
            fail:()=>reply({data:{id,ok:false,body:'测试错误'}}),
          };
          if(args.id)window.measureSingle=window.measure;
          else window.measureBatch=window.measure;
          return;
        }
        if(action==='close-behavior')state.closeToTray=args.value==='tray';
        if(action==='node-group'&&args.operation==='stop-auto')state.activeGroup=null;
        else if(action==='node-group'){
          state.nodeGroups||=[];
          state.nodeGroups=state.nodeGroups.filter(group=>group.Id!==args.id);
          if(args.operation==='save')state.nodeGroups.push({Id:args.id||'group-1',Name:args.name,Type:args.type,Nodes:args.nodes});
        }
        if(action==='refresh-interval'){
          const source=state.sources.find(s=>s.id===args.id);
          source.refreshHours=Number(args.value);source.nextRefresh=source.refreshHours?new Date(Date.now()+source.refreshHours*3600000).toISOString():null;
        }
        const disconnect=()=>{
          state.online=false;state.port=0;
          state.subscriptionDisconnectRevision=(state.subscriptionDisconnectRevision||0)+1;
        };
        if(action==='refresh'){
          state.subscriptionRevision=(state.subscriptionRevision||0)+1;
          if(state.online&&window.changeCurrentNode)disconnect();
        }
        window.simulateAutoRefresh=(changed=false)=>{
          state.subscriptionRevision=(state.subscriptionRevision||0)+1;
          state.sources[0].quota.used=53687091200;
          if(state.online&&changed)disconnect();
        };
        window.simulateAutoDelay=running=>{
          state.autoDelayRunning=running;
          if(!running){
            state.nodes.find(node=>node.id==='a4').delay=25;
            state.delayRevision=(state.delayRevision||0)+1;
          }
        };
        if(action==='rename')state.sources.find(s=>s.id===args.id).name=args.name;
        window.emptyFixture=()=>{state.sources=[];state.source=state.node=null;state.nodes=[];};
        window.seedLongNodes=()=>{
          state.nodes=Array.from({length:63},(_,i)=>({id:'long-'+i,name:'节点 '+(i+1),engine:'Mihomo',kind:'http',ready:true,delay:i+1}));
          state.node='long-0';state.nodeRevision=(state.nodeRevision||0)+1;
        };
        if(action==='import'||action==='import-file'||action==='import-drop'){
          window.importRequest={action,args};
          const available=action==='import'?['Mihomo','Xray']:['Mihomo'];
          window.importFixture={
            reading:()=>reply({data:{id,progress:{stage:'reading'}}}),
            finish:(networkFailed=[])=>{
              const candidates=['Mihomo','Xray','sing-box','V2Fly'].map(core=>networkFailed.includes(core)
                ?{core,count:0,error:'网络：无法连接订阅服务器或当前代理。'}
                :available.includes(core)
                ?{core,count:1,skipped:0,format:core==='Mihomo'?'Clash / Mihomo YAML':'Xray / V2Fly JSON',nodes:[{name:'测试节点',kind:'http'}]}
                :{core,count:0,error:'没有此内核兼容的节点。'});
              reply({data:{id,ok:true,body:{token:'preview',name:args.name,candidates}}});
            },
            fail:(error='服务端：HTTP 403，访问被拒绝，请在服务商后台检查权限或更新订阅链接。')=>reply({data:{id,ok:false,body:error}}),
            cancel:()=>reply({data:{id,ok:true,body:null}}),
          };return;
        }
        if(action==='import-cancel'){reply({data:{id,ok:true,body:true}});return;}
        if(action==='import-commit'){
          const {action:origin,args:input}=window.importRequest;
          for(const core of args.cores){
            const source={id:'test'+state.sources.length,name:(input.name||'导入样本')+(origin==='import'&&args.cores.length===1?'':' · '+core),core,format:core,count:1,refreshable:origin==='import'};
            if(!state.sources.length){state.source=source.id;state.node='one';state.nodes=[{id:'one',name:'测试节点',engine:core,kind:'http',ready:true}];}
            state.sources.push(source);
          }
          state.subscriptionRevision=(state.subscriptionRevision||0)+1;
          reply({data:{id,ok:true,body:true}});return;
        }
        if(action==='select-node'&&state.online){
          window.finishSwitch=()=>{state.node=args.id;reply({data:{id,ok:true,body:structuredClone(state)}});};return;
        }
        if(action==='select-node'){state.node=args.id;state.activeGroup=null;}
        if(action==='start'){
          const start=()=>{state.online=true;state.uptimeSeconds=1935;state.mode=args.mode;saveProxyMode(args.mode);state.port=state.localProxyPort;};
          if(window.holdStart){
            window.startFixture={finish:()=>{start();reply({data:{id,ok:true,body:structuredClone(state)}});},fail:()=>reply({data:{id,ok:false,body:'测试启动失败'}})};
            return;
          }
          start();
        }
        if(action==='stop')state.online=false;
        if(action==='ip'){
          window.ipFixture={
            sources:args.sources,
            report:progress=>reply({data:{id,progress}}),
            finish:()=>reply({data:{id,ok:true,body:null}})
          };
          return;
        }
        if(action==='check'){
          const results=args.urls.map((_,i)=>({outcome:'已响应',status:200,ms:50+i}));
          const complete=index=>reply({data:{id,progress:{index,result:results[index]}}});
          const finish=()=>reply({data:{id,ok:true,body:results}});
          window.reachFixture={complete,finish,changeProxy:()=>{state.proxyRevision=(state.proxyRevision||0)+1;}};
          return;
        }
        queueMicrotask(()=>reply({data:{id,ok:true,body:structuredClone(state)}}));
      }};
    });
    await page.goto(pathToFileURL(path.join(process.argv[2],'web','index.html')).href);
    await page.waitForSelector('body[data-ready=yes]');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'clarity');
    const go = async k=>{
      if(['reach','ip'].includes(k)&&await page.locator('#checks-toggle').getAttribute('aria-expanded')==='false')await page.locator('#checks-toggle').click();
      await page.locator(`[data-route=${k}]`).click();
    };
    const update=page.getByRole('dialog',{name:'发现新版本'});
    await update.waitFor();
    assert.equal(await page.evaluate(()=>window.updateChecks),1);
    assert.match(await update.locator('#update-description').textContent(),/0\.2\.0-alpha\.22/);
    await update.getByRole('button',{name:'暂不更新'}).click();
    await update.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>window.openDownloads),[]);
    assert.equal(await page.locator('.route-diagram > svg').count(),1);
    assert.equal(await page.locator('[data-route=usage] span').textContent(),'统计');
    assert.equal(await page.locator('.hero-content > :not(#power)').count(),0);
    assert.equal(await page.locator('.hero-content > #power').count(),1);
    assert.equal(await page.locator('#home-duration').isHidden(),true);
    assert.ok(await page.locator('.home-route .home-status').isVisible());
    assert.match(await page.locator('[data-page=sources] .action-detail').textContent(),/2 个节点.*剩余 75 GB/);
    assert.match(await page.locator('[data-page=nodes] .action-detail').textContent(),/Mihomo.*HTTP.*80 ms/);
    assert.match(await page.locator('[data-page=reach] .action-detail').textContent(),/已配置站点 3/);
    const homeGeometry=()=>page.locator('.mode-card,.mode-card .seg,.home-actions,.trend').evaluateAll(async items=>{
      // During page entry the transform temporarily changes the segment's offset parent.
      await Promise.all(items.flatMap(e=>e.getAnimations().filter(a=>a.animationName==='surface-in').map(a=>a.finished)));
      return items.map(e=>{
        const {x,y,width,height}=e.getBoundingClientRect();
        return [x,y,width,height];
      });
    });
    const standbyGeometry=await homeGeometry();
    assert.equal(standbyGeometry.length,4);
    assert.ok(await page.locator('.trend-empty').isVisible());
    assert.ok(await page.locator('[data-minutes="10"][aria-pressed=true]').isVisible());
    await page.locator('[data-mode=tun]').click();
    await page.locator('[data-mode=tun][aria-pressed=true]').waitFor();
    assert.deepEqual(await homeGeometry(),standbyGeometry,'TUN must not move the cards below it');
    await page.locator('[data-mode=system]').click();
    await page.locator('[data-mode=system][aria-pressed=true]').waitFor();
    assert.deepEqual(await homeGeometry(),standbyGeometry);
    const historyCheck=await page.evaluate(()=>{
      const now=Date.now();
      const point=age=>({time:now-age,down:2048,up:512});
      rateHistory.push(point(601000),point(75000),point(74000),point(3000),point(2000));
      sampleDashboard(snapshot,snapshot);
      const segments=minutes=>{
        document.querySelector('[data-minutes="'+minutes+'"]').click();
        return document.querySelector('.trend-down path[stroke]').getAttribute('d').split('M').length-1;
      };
      const result=[rateHistory.length,segments(10),segments(1)];
      rateHistory.length=0;
      segments(10);
      return result;
    });
    assert.deepEqual(historyCheck,[4,2,1],'expire old rates, leave gaps and filter by time range');
    // A rapid second selection retargets the moving surface without moving the hit area.
    const transitions=await page.evaluate(()=>{
      const links=document.querySelector('#nav');
      const target=links.querySelector('[data-route=nodes]');
      const top=target.getBoundingClientRect().top;
      links.querySelector('[data-route=sources]').click();
      target.click();
      const effects=links.getAnimations({subtree:true}).map(a=>a.effect.pseudoElement);
      const arrival=document.querySelector('.page-view').getAnimations({subtree:true}).map(a=>a.animationName);
      return {stable:top===target.getBoundingClientRect().top,effects,arrival};
    });
    assert.equal(transitions.stable,true);
    assert.deepEqual(transitions.effects,['::after']);
    assert.ok(transitions.arrival.includes('surface-in'));
    assert.ok(await page.evaluate(()=>{
      const sort=document.querySelector('#sort');
      sort.value='original';sort.dispatchEvent(new Event('change',{bubbles:true}));
      const moving=document.querySelector('#node-list').getAnimations({subtree:true}).some(a=>a.effect.target.matches('.node-entry'));
      sort.value='delay';sort.dispatchEvent(new Event('change',{bubbles:true}));
      return moving;
    }));
    await page.emulateMedia({reducedMotion:'reduce'});
    await go('home');
    await page.locator('.layout-button').click();
    assert.equal(await page.evaluate(()=>document.getAnimations().some(a=>a.effect.getTiming().duration>1)),false);
    await page.keyboard.press('Escape');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.keyboard.press('Control+k');
    const quick=page.locator('#quick-search');
    await quick.fill('no-such-destination');
    await page.locator('#quick-empty').waitFor();
    await quick.fill('端口');
    await quick.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'proxy-port');
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'settings-find');
    await page.locator('#settings-find').fill('端口');
    assert.equal(await page.locator('.settings-grid .row:visible').count(),1);
    await page.locator('#settings-find').fill('no-match');
    await page.locator('#no-settings button').click();
    assert.equal(await page.locator('#settings-find').inputValue(),'');
    await page.locator('#proxy-port').fill('54321');
    await page.locator('#auto-delay-minutes').fill('16');
    await page.locator('#delay-url').fill('https://fixture.invalid/test');
    await page.locator('#language').selectOption('en');
    await page.locator('[data-act=autostart]').click();
    await page.locator('#language').selectOption('zh-CN');
    assert.equal(await page.locator('#proxy-port').inputValue(),'54321');
    assert.equal(await page.locator('#auto-delay-minutes').inputValue(),'16');
    assert.equal(await page.locator('#delay-url').inputValue(),'https://fixture.invalid/test');
    await page.locator('#quick-open').click();
    await quick.press('ArrowDown');
    await quick.press('Enter');
    await page.locator('.source-active .source-nodes').click();
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'node-find');
    await page.locator('#node-find').fill('no-match');
    await page.locator('#no-nodes button').click();
    assert.equal(await page.locator('.node-entry:visible').count(),2);
    await page.locator('#node-group-heading button').click();
    await page.locator('#node-find').fill('SOCKS');
    assert.equal(await page.locator('#node-list .node-select[aria-pressed=true]').isVisible(),false);
    await page.locator('[data-act=locate-node]').click();
    assert.equal(await page.locator('#node-find').inputValue(),'');
    assert.equal(await page.locator('#node-list .node-select[aria-pressed=true]').evaluate(el=>el===document.activeElement),true);
    await page.locator('.node-home').click();
    await page.locator('.home-actions [data-page=reach]').click();
    await page.locator('.check-home').click();
    assert.equal(await page.locator('#session').getAttribute('data-status'),'offline','navigation never starts the proxy');
    await page.locator('.layout-button').click();
    assert.equal(await page.locator('.layout-grid button').count(),7);
    assert.equal(await page.locator('.theme-grid button').count(),8);
    assert.equal(await page.locator('[data-choice-theme=clarity]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-choice-theme=paper]').click();
    await page.locator('[data-choice-theme=candy]').click();
    await page.locator('[data-act=layout-close]').click();
    await page.locator('.layout-button').click();
    assert.equal(await page.locator('.theme-grid [aria-pressed=true]').getAttribute('data-choice-theme'),'candy');
    assert.equal(await page.locator('.layout-grid [aria-pressed=true]').getAttribute('data-layout'),'classic');
    await page.locator('[data-act=restore-theme]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'paper');
    await page.locator('[data-act=layout-close]').click();
    for(const key of ['verge','hiddify','cfw','rocket','v2rayn','flclash']){
      await page.locator('[data-act=change-layout]').click();
      if(key==='verge')await page.locator('[data-choice-theme=candy]').click();
      await page.locator('[data-layout='+key+']').click();
      assert.equal(await page.locator('#power').count(),1);
      assert.equal(await page.locator('[data-mode]').count(),2);
      if(key==='v2rayn'){
        await page.locator('#home-query').fill('乙');
        assert.equal(await page.locator('#home-servers button').count(),1);
      }
    }
    assert.equal(await page.locator('html').getAttribute('data-theme'),'candy');
    assert.equal(await page.locator('.dashboard .speed-plot').count(),3);
    assert.equal(await page.locator('#dash-ip').textContent(),'手动检测');
    assert.equal(await page.evaluate(()=>!!window.ipFixture),false);
    for(const width of [380,430,760,810,1146,1280]){
      await page.setViewportSize({width,height:790});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(width<=760)assert.equal(await page.locator('#sidebar').evaluate(el=>el.getBoundingClientRect().bottom),790);
    }
    await page.setViewportSize({width:1200,height:790});
    await page.locator('[data-page=nodes]').first().click();
    await page.locator('#node-find').fill('乙');
    assert.equal(await page.locator('.node-entry:visible').count(),1);
    await page.locator('#node-find').fill('');
    assert.equal(await page.locator('.node-entry:visible').count(),2);
    await go('home');
    await page.locator('[data-act=change-layout]').click();
    await page.locator('[data-layout=classic]').click();
    await page.locator('.route-diagram').waitFor();
    await go('settings');await page.locator('#theme').selectOption('paper');
    await go('usage');
    await page.waitForSelector('.usage-col');
    assert.equal(await page.locator('.usage-col').count(),24);
    await page.locator('.usage-col').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.usage-tip').filter({hasText:'01:00'}).waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('.usage-tip').isHidden());
    assert.equal(await page.locator('.usage-ring b').textContent(),'13%');
    assert.equal(await page.locator('#usage-apps li').count(),5);
    assert.equal(await page.locator('#usage-nodes li:first-child span:first-child').textContent(),'直连');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.shell')).scrollbarWidth),'none');
    assert.ok(await page.evaluate(()=>{
      const hosts=document.getElementById('usage-hosts');
      for(let i=0;i<35;i++)hosts.append(hosts.firstElementChild.cloneNode(true));
      hosts.scrollTop=500;
      return hosts.scrollTop>0&&document.querySelector('.shell').scrollHeight<=innerHeight;
    }),'long stats ranking scrolls independently');
    for(const width of [1150,430,760,900]){
      await page.setViewportSize({width,height:800});
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.usage-overview').scrollWidth<=document.querySelector('.usage-overview').clientWidth+1),'statistics width '+width);
      if(out)await page.screenshot({path:path.join(out,'usage-'+width+'.png'),animations:'disabled'});
    }
    for(const [unit,n] of [['week',7],['month',31],['day',24]]){
      await page.locator('[data-period='+unit+']').click();
      await page.waitForFunction(n=>document.querySelectorAll('.usage-col').length===n,n);
    }
    await page.locator('[data-act=usage-prev]').click();
    await page.waitForSelector('.usage-chart p');
    await page.locator('[data-act=usage-next]').click();
    await page.waitForSelector('#usage-apps b');
    await page.locator('[data-act=usage-prev]').click();
    await page.locator('[data-act=usage-current]').click();
    await page.waitForSelector('#usage-apps b');
    assert.ok(await page.locator('[data-act=usage-current]').isHidden());
    await page.locator('[data-act=usage-clear]').click();
    assert.ok(await page.locator('#usage-confirm').evaluate(el=>{
      const body=el.querySelector('.dialog-body');
      return document.activeElement.dataset.act==='usage-cancel'&&parseFloat(getComputedStyle(body).paddingLeft)>=18;
    }));
    await page.locator('[data-act=usage-cancel]').click();
    await page.setViewportSize({width:1200,height:790});
    await go('connections');
    assert.equal(await page.locator('.connection-metrics').count(),0);
    assert.ok(await page.locator('#connection-search').isVisible());
    await page.locator('#connection-filter').selectOption('direct');
    await page.locator('#connection-search').fill('missing.invalid');
    await page.locator('[data-act=reset-connections]').click();
    assert.equal(await page.locator('#connection-filter').inputValue(),'all');
    assert.equal(await page.locator('#connection-search').inputValue(),'');
    assert.ok(await page.evaluate(()=>{
      const links=[...document.querySelectorAll('.nav-stage .nav-link')].filter(el=>el.getBoundingClientRect().height&&getComputedStyle(el).visibility==='visible');
      return links.every((link,i)=>!i||link.getBoundingClientRect().top===links[i-1].getBoundingClientRect().bottom);
    }),'desktop menu has no dead space between items');
    await go('home');
    await page.setViewportSize({width:1146,height:756});
    await go('reach');
    // Sample the recording-size viewport during the page transition as well as at rest.
    const heights=await page.evaluate(async()=>{
      document.querySelector('[data-route=settings]').click();
      const frames=[];
      do {
        frames.push(document.querySelector('.shell').scrollHeight);
        await new Promise(requestAnimationFrame);
      } while(document.querySelector('.page-view').getAnimations({subtree:true}).some(a=>a.playState==='running'));
      frames.push(document.querySelector('.shell').scrollHeight);
      return frames;
    });
    assert.ok(heights.every(h=>h<=756),`settings scrolls at recording size: ${Math.max(...heights)}px`);
    const corePositions=await page.locator('.core-row').evaluateAll(rows=>rows.map(row=>({x:row.offsetLeft,y:row.offsetTop})));
    assert.equal(corePositions.length,4);
    assert.ok(corePositions.every((position,i)=>position.y===corePositions[0].y&&(!i||position.x>corePositions[i-1].x)),'desktop core versions fit on one row');
    assert.equal(await page.locator('.core-panel button').count(),0);
    assert.equal(await page.locator('.core-row [data-bundled=true]').count(),4);
    assert.equal(await page.evaluate(()=>window.starRequests),undefined);
    await page.getByRole('button',{name:'在 GitHub 收藏',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.starRequests),1);
    await page.getByRole('button',{name:'查看日志'}).click();
    const logs=page.getByRole('dialog',{name:'运行日志'});
    await logs.getByText('FlowPivot-test.log').waitFor();
    assert.ok((await logs.locator('#logs-text').textContent()).includes('<script>'));
    assert.equal(await logs.locator('#logs-text script').count(),0);
    assert.equal(await logs.getByRole('button',{name:'恢复默认'}).count(),0);
    await logs.getByRole('button',{name:'更换目录'}).click();
    await logs.getByText(String.raw`D:\测试 <日志>`).waitFor();
    await logs.getByRole('button',{name:'打开目录'}).click();
    assert.equal(await page.evaluate(()=>window.openedLogDir),String.raw`D:\测试 <日志>`);
    await logs.getByRole('button',{name:'恢复默认'}).click();
    await logs.getByText(String.raw`C:\Test\FlowPivot\logs`).waitFor();
    if(out)await page.screenshot({path:path.join(out,'logs-settings.png'),animations:'disabled'});
    await page.keyboard.press('Escape');await logs.waitFor({state:'hidden'});
    const closeBehavior=page.getByLabel('关闭窗口时');
    assert.equal(await closeBehavior.inputValue(),'tray');
    await closeBehavior.selectOption('exit');
    await closeBehavior.selectOption('tray');
    await go('home');await go('settings');
    assert.equal(await closeBehavior.inputValue(),'tray');
    await closeBehavior.selectOption('exit');
    await go('home');await go('settings');
    assert.equal(await closeBehavior.inputValue(),'exit');
    await page.getByRole('button',{name:'查看新版'}).click();
    await update.getByRole('button',{name:'更新',exact:true}).click();
    await update.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>window.openDownloads),['0.2.0-alpha.23']);
    await page.evaluate(()=>{window.updateCheckFails=true;});
    await page.getByRole('button',{name:'检查更新'}).click();
    await page.getByText('连不上 GitHub，暂时无法检查更新。').waitFor();
    assert.equal(await update.isHidden(),true);
    await go('home');
    assert.equal(await page.locator('[data-route=home]').evaluate(el=>getComputedStyle(el).display),'flex');
    assert.equal(await page.locator('[data-route=home] use').getAttribute('href'),'#icon-home');
    assert.equal(await page.locator('.route-diagram > svg').count(),1);
    for(const selector of ['.page-head','.route-diagram','#traffic','.traffic-table tbody']){
      assert.equal(await page.locator(selector).evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
    }
    const trafficViewport=page.viewportSize();
    for(const width of [1200,790,430,396,360,320]){
      await page.setViewportSize({width,height:trafficViewport.height});
      const samples=await page.evaluate(()=>{
        const shell=document.querySelector('.shell'), property='--sidebar-width';
        const panel=document.querySelector('#traffic'), state=document.querySelector('#traffic-state');
        const savedWidth=shell.style.getPropertyValue(property);
        const cells=[...panel.querySelectorAll('tbody td,th')];
        const saved=cells.map(cell=>cell.textContent), savedStatus=state.textContent;
        const lang=document.documentElement.lang;
        const rect=cell=>{
          const range=document.createRange();
          range.selectNodeContents(cell);
          return range.getBoundingClientRect();
        };
        shell.style.setProperty(property,document.querySelector('#sidebar-divider').getAttribute('aria-valuemin')+'px');
        try{
          const results=[];
          for(const language of ['zh-CN','en']){
            document.documentElement.lang=language;
            const english=language==='en';
            state.textContent=english?'Switching proxy mode…':'正在切换代理模式…';
            const labels=english?['↓ Down','↑ Up','Speed','Traffic']:['↓ 下载','↑ 上传','网速','流量'];
            panel.querySelectorAll('th').forEach((cell,i)=>cell.textContent=labels[i]);
            for(const speeds of [['0 B/s','0 B/s'],['284 KB/s','662 KB/s'],['1.4 KB/s','430 KB/s'],['1023 MB/s','1023 GB/s']]){
              const values=[...speeds,'1023 MB','1023 GB'];
              panel.querySelectorAll('tbody td').forEach((cell,i)=>cell.textContent=values[i]);
              const frame=panel.getBoundingClientRect();
              const rows=[...panel.querySelectorAll('tbody tr')];
              for(const row of rows){
                const [label,down,up]=[...row.cells].map(rect);
                results.push({language,speeds,
                  singleLine:Math.abs(down.top-up.top)<1&&down.height<20&&up.height<20,
                  fits:down.left>=row.cells[1].getBoundingClientRect().left&&up.left>=row.cells[2].getBoundingClientRect().left,
                  inside:cells.concat(state).every(cell=>{
                    const box=rect(cell);
                    return box.left>=frame.left+13&&box.right<=frame.right-13&&box.top>=frame.top+6&&box.bottom<=frame.bottom-6;
                  }),
                  labelGap:down.left-label.right,gap:up.left-down.right
                });
              }
            }
          }
          return results;
        }finally{
          shell.style.setProperty(property,savedWidth);
          document.documentElement.lang=lang;
          state.textContent=savedStatus;
          cells.forEach((cell,index)=>{cell.textContent=saved[index];});
        }
      });
      const errors=samples.filter(s=>!s.singleLine||!s.fits||!s.inside||s.labelGap<6||s.gap<7);
      assert.equal(errors.length,0,`traffic at ${width}px: ${JSON.stringify(errors.slice(0,2))}`);
    }
    for(const width of [430,320]){
      await page.setViewportSize({width,height:550});
      await page.waitForFunction(()=>{
        const panel=document.querySelector('#traffic').getBoundingClientRect();
        return document.querySelector('.shell').getBoundingClientRect().bottom<=panel.top-9&&panel.bottom<=innerHeight-9;
      });
    }
    await page.setViewportSize(trafficViewport);
    assert.equal(await page.locator('.brand img').evaluate(e=>e.complete&&e.naturalWidth>0),true);
    assert.equal(await page.locator('.orbit-brand').getAttribute('href'),'brand.svg');
    assert.equal(await page.locator('.orbit-flow').first().evaluate(e=>getComputedStyle(e).animationName),'none');
    const staticNav=async selected=>{
      const nav=await page.evaluate(()=>{
        const s=document.querySelector('.side'), active=[...document.querySelectorAll('#nav [aria-current=page]')].filter(e=>!e.closest('[inert]'));
        const style=getComputedStyle(s), bounds=s.getBoundingClientRect();
        const current=active[0]&&getComputedStyle(active[0]);
        return {current:active[0]?.dataset.route||active[0]?.id,count:active.length,glass:document.querySelectorAll('#nav-glass,.nav-glass-layer').length,animations:document.querySelector('#nav').getAnimations({subtree:true}).length,
          left:bounds.left,top:bounds.top,corner:style.borderRadius,border:style.borderLeftWidth,blur:style.backdropFilter,shadow:style.boxShadow,
          fill:current?.backgroundColor,background:style.backgroundColor};
      });
      assert.equal(nav.current,selected);
      assert.equal(nav.count,1);
      assert.equal(nav.glass,0);
      assert.equal(nav.animations,0);
      assert.equal(nav.left,0);assert.equal(nav.top,0);
      assert.equal(nav.corner,'0px');assert.equal(nav.border,'0px');assert.equal(nav.blur,'none');assert.equal(nav.shadow,'none');
      assert.notEqual(nav.fill,nav.background);
    };
    await staticNav('home');
    const navElement=await page.locator('.nav-stage').elementHandle();
    await page.locator('[data-route=sources]').evaluate(el=>el.click());
    await staticNav('sources');
    assert.ok(await navElement.evaluate(e=>e===document.querySelector('.nav-stage')));
    await go('ip');await staticNav('ip');
    assert.equal(await page.locator('#checks-subnav .sub-link use').count(),2);
    assert.equal(await page.locator('.subnav-inner').evaluate(el=>getComputedStyle(el).borderLeftWidth),'0px');
    await page.locator('#checks-toggle').click();await staticNav('checks-toggle');
    await go('home');await staticNav('home');
    await go('settings');await page.locator('#theme').selectOption('light');await go('home');
    await page.mouse.move(500,240);
    await page.waitForFunction(()=>document.querySelector('#pointer-glow').dataset.on==='yes'&&document.querySelector('#pointer-glow').style.getPropertyValue('--glow-x')==='500px');
    assert.equal(await page.locator('#pointer-glow').evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    await page.mouse.move(100,200);
    await page.waitForFunction(()=>!document.querySelector('#pointer-glow').dataset.on);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    await go('sources');await staticNav('sources');
    await page.mouse.move(500,240);assert.equal(await page.locator('#pointer-glow').isHidden(),true);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await go('settings');await page.locator('#theme').selectOption('glass');await go('home');
    await page.mouse.move(520,242);
    const backdrop=await page.evaluate(()=>{
      const body=getComputedStyle(document.body);
      const title=getComputedStyle(document.querySelector('#page .page-head'));
      const controls=getComputedStyle(document.querySelector('#window-controls'));
      const glow=document.querySelector('#pointer-glow');
      return [body.backgroundImage,body.backgroundColor,title.backgroundColor,controls.backgroundColor,
        getComputedStyle(glow).display,glow.dataset.on||''];
    });
    assert.deepEqual(backdrop,['none','rgb(240, 243, 248)','rgb(240, 243, 248)','rgb(240, 243, 248)','none',''],
      'the glass theme uses matching solid page, title and window-control backgrounds even when the pointer moves');
    if(out)await page.screenshot({path:path.join(out,'glass-solid-home.png'),animations:'disabled'});
    await go('sources');const cardFoot=await page.locator('.source-state').first().boundingBox();
    assert.ok(cardFoot);await page.mouse.click(cardFoot.x+cardFoot.width/2,cardFoot.y+cardFoot.height/2,{button:'right'});
    await page.getByRole('menuitem',{name:'复制订阅链接'}).click();
    await page.locator('#toast.show').filter({hasText:'已复制订阅链接'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.copySource),{id:'a'});
    const more=page.locator('[data-source=b] .source-menu-trigger');
    await more.click();
    assert.equal(await more.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.act),'remove');
    await page.keyboard.press('Enter');
    await page.locator('#action-confirm[open]').waitFor();
    assert.equal(await page.locator('#confirm-name').textContent(),'另一个订阅');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.act),'action-cancel');
    await page.keyboard.press('Escape');
    assert.equal(await more.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator('[data-source=a] .source-select').getAttribute('aria-pressed'),'true');
    const sourceButton=page.locator('[data-source=a] .source-select');
    await sourceButton.click({button:'right'});
    await page.evaluate(()=>{window.copySourceFails=true;});
    await page.getByRole('menuitem',{name:'复制订阅链接'}).click();
    await page.locator('#toast.show').filter({hasText:'剪贴板正忙，请稍后重试。'}).waitFor();
    await sourceButton.press('Shift+F10');
    await page.getByRole('menuitem',{name:'替换订阅链接'}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#source-menu').isHidden(),true);
    assert.equal(await sourceButton.evaluate(button=>document.activeElement===button),true);
    const original=p=>p.evaluate(()=>{
      const box=e=>JSON.stringify(e.getBoundingClientRect());
      window.oldSourceGrid=document.querySelector('.source-grid');
      window.oldCards=[...document.querySelectorAll('.source-card')];
      window.oldCardBoxes=window.oldCards.map(box);
      window.oldHeader=document.querySelector('.page-head');
      window.oldScroll=document.querySelector('.shell').scrollTop;
    });
    await page.locator('.source-grid').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    await original(page);
    const cardB=page.locator('[data-source=b] .source-state');
    await cardB.click({force:true});
    await page.locator('[data-source=b].source-active .source-select[aria-pressed=true]').waitFor();
    assert.equal(await page.evaluate(()=>window.oldSourceGrid===document.querySelector('.source-grid')&&window.oldHeader===document.querySelector('.page-head')&&window.oldCards.every((el,i)=>el===document.querySelectorAll('.source-card')[i]&&JSON.stringify(el.getBoundingClientRect())===window.oldCardBoxes[i])&&window.oldScroll===document.querySelector('.shell').scrollTop),true);
    await cardB.click({force:true});assert.equal(await page.evaluate(()=>window.sourceCalls),1);
    await page.locator('[data-source=a] .source-state').click({force:true});
    await page.locator('[data-source=a].source-active').waitFor();
    assert.match(await page.locator('[data-source=a] .source-quota').textContent(),/总流量100(?:\.0)? GB.*已用25(?:\.0)? GB.*剩余75(?:\.0)? GB/s);
    await page.getByText('暂无套餐流量 · 可尝试更新',{exact:true}).waitFor();
    if(out){
      if(await page.locator('#checks-toggle').getAttribute('aria-expanded')==='false')await page.locator('#checks-toggle').click();
      await page.locator('[data-source=a].source-active').waitFor();
      await page.mouse.move(800,600);
      await page.locator('#toast').evaluate(e=>e.classList.remove('show','visible'));
      await page.screenshot({path:path.join(out,'subscriptions.png'),animations:'disabled'});
    }
    const sourceAction=async action=>{await sourceButton.click({button:'right'});await page.locator('#source-menu [data-act="'+action+'"]').click();};
    await sourceAction('refresh-interval');
    assert.equal(await page.locator('#editor-input').inputValue(),'0');
    await page.locator('#editor-input').fill('12');
    await page.locator('#editor-form button[type=submit]').click();
    await page.getByText('已保存自动更新间隔',{exact:true}).waitFor();
    await page.getByText(/自动更新：每 12 小时/).waitFor();
    await page.evaluate(()=>window.simulateAutoRefresh());
    await page.locator('[data-source=a] .source-quota').getByText('50 GB',{exact:true}).first().waitFor();
    await sourceAction('source-export');
    await page.getByText('YAML 已导出',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.lastSource),{action:'source-export',id:'a'});
    await sourceAction('source-edit');
    await page.locator('#config-editor[open]').waitFor();
    assert.match(await page.locator('#config-text').inputValue(),/^proxies:/);
    await page.locator('#config-save').click();
    await page.locator('#config-editor[open]').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.savedConfig.action),'source-yaml-save');
    await sourceAction('source-patch');
    await page.locator('#config-text').fill('{"exclude":["Fixture"]}');
    await page.locator('#config-save').click();
    await page.locator('#config-editor[open]').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.savedConfig.action),'source-override-save');
    await go('settings');
    await page.locator('#delay-url').fill('http://example.invalid/');
    await page.locator('#delay-settings button').click();
    await page.getByText('已保存延迟检测地址',{exact:true}).waitFor();
    const autoDelayField=page.locator('#auto-delay-minutes'),autoDelaySave=page.locator('#auto-delay-settings button');
    assert.equal(await autoDelayField.inputValue(),'10');
    await autoDelayField.fill('15');await autoDelaySave.click();
    await page.waitForFunction(()=>snapshot.autoDelayMinutes===15);
    await autoDelayField.fill('0');await autoDelaySave.click();
    await page.waitForFunction(()=>snapshot.autoDelayMinutes===0);
    const portField=page.locator('#proxy-port'), portSave=page.locator('#proxy-port-settings button');
    const settingHeights=await page.locator('#proxy-port, #proxy-port-settings button, #delay-url, #delay-settings button, #theme')
      .evaluateAll(controls=>controls.map(control=>control.offsetHeight));
    assert.deepEqual(settingHeights,[40,40,40,40,40],'port fields match the other settings controls');
    const emptyCellUsesPageBackground=selector=>page.locator(selector).evaluate(grid=>getComputedStyle(grid).backgroundColor==='rgba(0, 0, 0, 0)');
    assert.equal(await emptyCellUsesPageBackground('.settings-grid:has(#proxy-port-settings)'),true);
    assert.equal(await portField.inputValue(),'7897');
    await portField.fill('65536');await portSave.click();
    await page.getByText('请输入 1–65535 之间的整数端口。',{exact:true}).waitFor();
    await portField.fill('51234');await portSave.click();
    await page.getByText('已保存本机代理端口',{exact:true}).waitFor();
    await go('nodes');
    await page.locator('[data-id=a5]').evaluate(e=>e.dataset.identity='original');
    await page.locator('[data-id=a5]').click();
    await page.waitForSelector('[data-id=a5][aria-pressed=true]');
    assert.equal(await page.locator('[data-id=a5]').getAttribute('data-identity'),'original');
    assert.equal(await page.locator('#sort').inputValue(),'delay','the default order is increasing latency');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a5');
    await page.locator('#sort').selectOption('original');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a4');
    await page.locator('#sort').selectOption('delay');
    await page.evaluate(()=>window.simulateAutoDelay(true));
    const automaticDelay=page.getByRole('button',{name:'自动测速中',exact:true});
    await automaticDelay.waitFor();
    assert.equal(await automaticDelay.isDisabled(),true);
    assert.equal(await page.locator('[data-node-id=a4]').getAttribute('aria-disabled'),'false');
    await page.evaluate(()=>window.simulateAutoDelay(false));
    await page.getByRole('button',{name:'测延迟',exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('#node-list .node-select')?.dataset.id==='a4');
    assert.equal(await page.locator('[data-node-id=a4] .latency-value').textContent(),'25 ms');
    assert.equal(await page.locator('[data-id=a5]').getAttribute('aria-pressed'),'true');
    const checkSourceBadge=async expected=>{
      const badge=page.locator('.page-head .node-source-badge');
      assert.equal(await badge.textContent(),expected);
      return badge.evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        const box=el.getBoundingClientRect();
        const header=el.closest('.page-head').getBoundingClientRect();
        const heading=el.closest('.page-head').querySelector('h1').getBoundingClientRect();
        const rects=[...range.getClientRects()];
        return {
          lines:rects.length,
          fits:heading.right<=box.left&&box.right<=header.right+.5&&
            rects.every(r=>r.left>=box.left-.5&&r.right<=box.right+.5&&r.top>=box.top-.5&&r.bottom<=box.bottom+.5)
        };
      });
    };
    assert.deepEqual(await checkSourceBadge('测试订阅'),{lines:1,fits:true});
    const longName='完整订阅名称 · '+('长名称Fixture0123456789'.repeat(3));
    await go('sources');
    await sourceAction('rename');
    await page.locator('#editor-input').fill('   ');
    await page.locator('#editor-input').press('Enter');
    assert.equal(await page.locator('#editor-input').evaluate(el=>el.validity.customError),true);
    await page.locator('#editor-input').fill(longName);
    await page.locator('#editor button[type=submit]').click();
    await page.getByRole('button',{name:longName,exact:true}).waitFor();
    await go('nodes');
    const size=page.viewportSize();
    for(const width of [430,1146]){
      await page.setViewportSize({width,height:756});
      const badge=await checkSourceBadge(longName);
      assert.ok(badge.fits&&badge.lines>0,`subscription name was clipped at ${width}px`);
      if(width===430)assert.ok(badge.lines>1,'long subscription name should wrap on narrow windows');
    }
    await page.setViewportSize(size);
    const startDelay=async()=>{
      await page.getByRole('button',{name:'测延迟',exact:true}).click();
      await page.getByText('准备测速…',{exact:true}).waitFor();
      await page.waitForFunction(()=>!!window.measure);
      assert.deepEqual(await page.evaluate(()=>window.usedDelay),{saved:'http://example.invalid/',args:{source:'a',revision:0}});
      assert.equal(await page.locator('#editor').isHidden(),true);
    };
    await startDelay();
    await page.waitForFunction(()=>!!window.measure);
    await page.evaluate(()=>window.measure.batch());
    await page.getByText('已测 0 / 2',{exact:true}).waitFor();
    assert.equal(await page.locator('#node-list .latency-spinner:visible').count(),2);
    assert.equal(await page.locator('#sort').isEnabled(),true);
    await page.locator('[data-id=a5]').focus();
    await page.evaluate(()=>window.measure.sample('a5',{ms:241,fallbackHost:'www.gstatic.com'}));
    await page.getByText('已测 1 / 2',{exact:true}).waitFor();
    assert.equal(await page.locator('#latency-progress').evaluate(p=>p.value),1);
    assert.equal(await page.locator('[data-node-id=a5] .latency-value').textContent(),'241 ms');
    assert.match(await page.locator('[data-node-id=a5]').getAttribute('title'),/备用测速地址.*www\.gstatic\.com/);
    assert.equal(await page.locator('[data-node-id=a5]').getAttribute('data-grade'),'moderate');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a5');
    assert.equal(await page.evaluate(()=>document.activeElement?.dataset.id),'a5');
    await page.locator('#sort').selectOption('original');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a4');
    await page.locator('#sort').selectOption('delay');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a5');
    await go('home');
    await page.locator('#power').click();await page.locator('#session[data-status=online]').waitFor();
    await go('sources');
    const beforeSwitch=await page.evaluate(()=>window.sourceCalls);
    await page.locator('.source-card:not(.source-active) .source-select').first().click();
    await page.locator('#action-confirm[open]').getByText('断开并切换订阅？').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>window.sourceCalls),beforeSwitch);
    await go('home');
    assert.equal(await page.locator('#session').getAttribute('data-status'),'online');
    await page.locator('#power').click();await page.locator('#session[data-status=offline]').waitFor();
    await go('sources');
    assert.equal(await page.locator('.source-drop-hint').count(),0);
    await go('nodes');
    await page.getByText('已测 1 / 2',{exact:true}).waitFor();
    await page.evaluate(()=>window.measure.sample('a4',19));
    await page.getByText('已测 2 / 2',{exact:true}).waitFor();
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a4');
    assert.equal(await page.locator('[data-node-id=a4]').getAttribute('data-grade'),'fast');
    await page.evaluate(()=>{window.measure.end();window.measure=null;});
    const doneToast=page.locator('#toast.show').getByText('已完成 2 个节点测速',{exact:true});
    await doneToast.waitFor();
    assert.equal(await page.locator('#latency-notice').isHidden(),true);
    assert.equal(await page.locator('#latency-progress').isHidden(),true);
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a4');
    assert.equal(await page.locator('[data-node-id=a5] .latency-value').textContent(),'241 ms');
    await go('home');await page.locator('#session[data-status=offline]').waitFor();await go('nodes');
    await doneToast.waitFor({state:'hidden',timeout:5000});
    assert.equal(await page.locator('#latency-notice').isHidden(),true);
    const originalSelection=await page.locator('#node-list .node-select[aria-pressed=true]').getAttribute('data-id');
    const singleTest=page.locator('[data-node-id=a5]');
    await singleTest.click();
    assert.deepEqual(await page.evaluate(()=>window.usedDelay.args),{id:'a5',source:'a',revision:0});
    await page.evaluate(()=>window.measure.batch());
    assert.equal(await page.locator('#node-list .latency-spinner:visible').count(),1);
    assert.equal(await singleTest.getAttribute('aria-busy'),'true');
    assert.equal(await page.locator('#latency-progress').isHidden(),true);
    await page.evaluate(()=>{window.measure.sample('a5',12);window.measure.end();});
    await singleTest.getByText('12 ms',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-node-id=a4] .latency-value').textContent(),'19 ms');
    assert.equal(await page.locator('#node-list .node-select[aria-pressed=true]').getAttribute('data-id'),originalSelection);
    await startDelay();
    await page.evaluate(()=>{window.measureBatch.batch();window.measureBatch.sample('a5',99);});
    await singleTest.getByText('99 ms',{exact:true}).waitFor();
    await singleTest.click();
    assert.equal(await singleTest.getAttribute('aria-busy'),'true');
    await page.evaluate(()=>{window.measureSingle.sample('a5',17);window.measureSingle.end();});
    await singleTest.getByText('17 ms',{exact:true}).waitFor();
    await page.evaluate(()=>{window.measureBatch.sample('a4',22);window.measureBatch.end();});
    await page.getByRole('button',{name:'测延迟',exact:true}).waitFor();
    assert.equal(await singleTest.locator('.latency-value').textContent(),'17 ms','the earlier batch does not overwrite the newer single test');
    assert.equal(await page.locator('[data-node-id=a4] .latency-value').textContent(),'22 ms');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a5');
    await singleTest.click();
    assert.equal(await singleTest.getAttribute('aria-busy'),'true');
    assert.equal(await page.getByRole('button',{name:'测延迟',exact:true}).isEnabled(),true);
    await startDelay();
    await page.evaluate(()=>{window.measure.batch();window.measure.sample('a4',21);});
    await page.getByText('已测 1 / 2',{exact:true}).waitFor();
    assert.equal(await singleTest.getAttribute('aria-busy'),'true');
    await page.evaluate(()=>{window.measureSingle.sample('a5',13);window.measureSingle.end();});
    await page.getByText('已测 1 / 2',{exact:true}).waitFor();
    await page.evaluate(()=>{window.measure.sample('a5',13);window.measure.end();});
    await singleTest.getByText('13 ms',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-node-id=a4] .latency-value').textContent(),'21 ms');
    assert.equal(await page.locator('#node-list .node-select[aria-pressed=true]').getAttribute('data-id'),originalSelection);
    const groupEditor=page.locator('#node-group-editor');
    const manageGroups=page.getByRole('button',{name:'分组管理'});
    const defaultGroup=page.getByRole('region',{name:'默认分组'});
    await defaultGroup.getByRole('button',{name:'默认分组'}).click();
    await defaultGroup.locator('.node-group-content').waitFor({state:'hidden'});
    await defaultGroup.getByRole('button',{name:'默认分组'}).click();
    await defaultGroup.locator('.node-group-content').waitFor();
    assert.equal(await manageGroups.evaluate(el=>el.closest('.page-head')!==null),true);
    await manageGroups.click();
    assert.equal(await groupEditor.locator('#node-group-edit option').count(),1);
    await groupEditor.getByLabel('分组名称').fill('常用');
    await groupEditor.locator('#node-group-type').selectOption('auto');
    assert.equal(await groupEditor.locator('#group-tolerance').inputValue(),'30');
    await groupEditor.locator('#node-group-type').selectOption('manual');
    await groupEditor.getByRole('checkbox',{name:'乙'}).check();
    await groupEditor.getByRole('button',{name:'保存分组'}).click();
    await groupEditor.waitFor({state:'hidden'});
    const favorites=page.getByRole('region',{name:'常用'});
    assert.deepEqual(await favorites.locator('.node-select').evaluateAll(rows=>rows.map(row=>row.dataset.id)),['a5']);
    assert.equal(await defaultGroup.locator('.node-select').count(),2);
    await favorites.getByRole('combobox',{name:'节点排序'}).selectOption('name');
    assert.equal(await defaultGroup.getByRole('combobox',{name:'节点排序'}).inputValue(),'delay');
    await favorites.getByRole('button',{name:'常用'}).click();
    await favorites.locator('.node-group-content').waitFor({state:'hidden'});
    await manageGroups.click();
    await groupEditor.locator('#node-group-edit').selectOption({label:'常用'});
    await groupEditor.locator('#node-group-delete').click();
    await page.locator('#action-confirm[open]').getByText('删除这个分组？').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await groupEditor.isVisible(),true);
    assert.equal(await groupEditor.getByRole('checkbox',{name:'乙'}).isChecked(),true);
    await groupEditor.getByLabel('分组名称').fill('日常');
    await groupEditor.getByLabel('分组类型').selectOption('auto');
    assert.equal(await groupEditor.locator('#group-tolerance').inputValue(),'0');
    await groupEditor.locator('#group-search').fill('乙');
    assert.equal(await groupEditor.getByRole('checkbox').count(),1);
    await groupEditor.locator('#group-clear').click();
    assert.equal(await groupEditor.locator('#group-count').innerText(),'已选 0 / 2');
    await groupEditor.locator('#group-all').click();
    await groupEditor.locator('#group-search').fill('');
    await groupEditor.locator('#group-selected').click();
    assert.equal(await groupEditor.getByRole('checkbox').count(),1);
    await groupEditor.locator('#group-selected').click();
    if(out)await page.screenshot({path:path.join(out,'group-editor.png'),animations:'disabled'});
    await groupEditor.getByRole('button',{name:'保存分组'}).click();
    await groupEditor.waitFor({state:'hidden'});
    const automatic=page.getByRole('region',{name:'日常'});
    assert.equal(await automatic.locator('.node-group-content').isHidden(),true);
    assert.equal(await automatic.getByRole('combobox',{name:'节点排序'}).inputValue(),'name');
    for(const sel of ['.node-sort','.latency-action']){
      const x=async group=>(await group.locator(sel).boundingBox()).x;
      assert.equal(await x(automatic),await x(defaultGroup));
    }
    await automatic.getByRole('button',{name:'使用分组'}).click();
    assert.equal(await page.evaluate(()=>window.usedDelay.args.group),'group-1');
    assert.equal(await page.evaluate(()=>window.usedDelay.args.auto),true);
    await page.evaluate(()=>{window.measure.batch();window.measure.sample('a5',11);window.measure.end();});
    await page.locator('#toast').getByText('已选择组内延迟最低的可用节点。',{exact:true}).waitFor();
    await defaultGroup.locator('[data-id=a5][aria-pressed=true]').waitFor();
    await automatic.getByText('使用中 · 乙').waitFor();
    await automatic.getByRole('button',{name:'停止自动'}).click();
    await automatic.getByRole('button',{name:'使用分组'}).waitFor();
    await defaultGroup.locator('[data-id=a5][aria-pressed=true]').waitFor();
    await manageGroups.click();
    await groupEditor.locator('#node-group-edit').selectOption({label:'日常'});
    assert.equal(await groupEditor.getByLabel('分组类型').inputValue(),'auto');
    await groupEditor.getByRole('button',{name:'删除分组'}).click();
    assert.equal(await page.locator('#confirm-name').textContent(),'日常');
    await page.locator('#action-confirm').getByRole('button',{name:'确认删除'}).click();
    await groupEditor.waitFor({state:'hidden'});
    assert.equal(await automatic.count(),0);
    assert.equal(await page.locator('#node-list .node-select').count(),2);
    await startDelay();
    await page.waitForFunction(()=>!!window.measure);
    await page.evaluate(()=>{window.measure.batch();window.measure.sample('a5','failed');});
    assert.equal(await page.locator('[data-node-id=a5]').getAttribute('data-state'),'unmeasured');
    assert.equal(await page.locator('[data-node-id=a5] .latency-value').textContent(),'未测通');
    assert.match(await page.locator('[data-node-id=a5]').getAttribute('title'),/仍可能正常访问其他网站/);
    assert.equal(await page.locator('#node-list .node-select').last().getAttribute('data-id'),'a5');
    await page.evaluate(()=>window.measure.fail());
    await page.getByText('测速未完成：测试错误',{exact:true}).waitFor();
    assert.equal(await page.locator('#latency-progress').isHidden(),true);
    assert.equal(await page.getByRole('button',{name:'测延迟',exact:true}).isEnabled(),true);
    await go('home');assert.equal(await page.locator('#local-proxy').isHidden(),true);
    await page.locator('#power').click();await page.waitForFunction(()=>document.querySelector('#power').textContent==='关闭');
    const port=page.getByRole('button',{name:'复制本机代理地址 127.0.0.1:51234'});
    await port.click();
    await page.getByText('已复制 127.0.0.1:51234',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.clipboard),['127.0.0.1:51234']);
    await go('settings');
    assert.equal(await portField.inputValue(),'51234');
    assert.equal(await portField.isDisabled(),true);
    assert.equal(await portSave.isDisabled(),true);
    await go('home');
    await page.locator('#power').click();await port.waitFor({state:'hidden'});
    await page.locator('#power').click();await port.waitFor();
    await page.evaluate(()=>window.seedConnections());
    await go('connections');
    await page.locator('#connection-rows tr').last().waitFor();
    const checkToolbarRow=async()=>{
      const toolbar=page.locator('.connection-toolbar');
      const centers=await toolbar.evaluate(el=>[...el.children].map(node=>{
        const box=node.getBoundingClientRect();return box.top+box.height/2;
      }));
      assert.equal(centers.length,4);
      assert.ok(Math.max(...centers)-Math.min(...centers)<1,'all four closed toolbar controls fit in one row');
    };
    await page.setViewportSize({width:1146,height:756});
    await checkToolbarRow();
    assert.equal(await page.locator('#connection-rows [data-column=route] button, #route-editor, .target-rules').count(),0);
    const readOnlyRoute=page.locator('#connection-rows tr[data-id=two] [data-column=route]');
    assert.equal(await readOnlyRoute.textContent(),'规则代理');
    await readOnlyRoute.click();
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.getByRole('button',{name:'分流规则',exact:true}).click();
    const domain=page.locator('#domain-editor');
    await domain.getByText('暂无分流规则').waitFor();
    await domain.locator('#domain-pattern').fill('baidu');
    await domain.getByRole('button',{name:'添加规则'}).click();
    await domain.locator('#domain-list .domain-outcome').filter({hasText:'直连'}).waitFor();
    assert.equal(await domain.locator('#domain-example').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.lastDomainRule),{operation:'save',id:'',kind:'keyword',pattern:'baidu',value:'direct'});
    await domain.getByRole('button',{name:'编辑 baidu'}).click();
    assert.equal(await domain.locator('#domain-pattern').inputValue(),'baidu');
    await domain.locator('#domain-kind').selectOption('regex');
    const expression="(^|\\.)baidu\\.com$";
    await domain.locator('#domain-pattern').fill(expression);
    await domain.locator('#domain-value').selectOption('proxy');
    await domain.getByRole('button',{name:'保存',exact:true}).click();
    await domain.locator('#domain-list').getByText(expression,{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.lastDomainRule.value),'proxy');
    await domain.getByRole('button',{name:'删除 '+expression,exact:true}).click();
    await domain.getByText('暂无分流规则').waitFor();
    await domain.locator('#domain-kind').selectOption('ip');
    assert.equal(await domain.locator('#domain-pattern').getAttribute('placeholder'),'192.0.2.10');
    await domain.locator('#domain-pattern').fill('192.0.2.10');
    await domain.getByRole('button',{name:'添加规则'}).click();
    await domain.locator('.domain-item small').filter({hasText:'IP 地址'}).waitFor();
    assert.equal(await domain.locator('.domain-outcome').textContent(),'直连');
    assert.deepEqual(await page.evaluate(()=>window.lastDomainRule),{operation:'save',id:'',kind:'ip',pattern:'192.0.2.10',value:'direct'});
    await domain.getByRole('button',{name:'完成',exact:true}).click();
    await page.evaluate(()=>window.seedConnections());
    await page.locator('#connection-rows tr[data-id=one]').waitFor();
    await page.locator('#connection-sort').selectOption('up');
    assert.equal(await page.locator('#connection-rows tr').first().getAttribute('data-id'),'two');
    await page.locator('.connection-columns summary').click();
    const processOption=page.locator('[data-connection-column=process]');
    const processColumn=page.locator('th[data-column=process]');
    assert.equal(await processOption.isChecked(),false);
    assert.equal(await processColumn.isVisible(),false);
    await processOption.check();
    assert.equal(await processColumn.isVisible(),true);
    await page.locator('[data-connection-column=up]').check();
    assert.equal(await page.locator('th[data-column=up]').isVisible(),true);
    assert.equal(await page.locator('[data-id=one] td[data-column=process]').textContent(),'—');
    const connectionSearch=page.locator('#connection-search');
    await connectionSearch.fill('WEIXIN');
    assert.equal(await page.locator('#connection-rows tr').count(),1);
    assert.equal(await page.locator('[data-id=two] td[data-column=process]').textContent(),'Weixin.exe');
    const processRule=page.getByRole('button',{name:'按进程分流 Weixin.exe'});
    await processRule.click();
    assert.equal(await domain.locator('#domain-kind').inputValue(),'process');
    assert.equal(await domain.locator('#domain-pattern').inputValue(),'Weixin.exe');
    assert.equal(await domain.locator('#domain-value').inputValue(),'direct');
    await domain.getByRole('button',{name:'添加规则'}).click();
    await domain.locator('#domain-list li').first().getByText('Weixin.exe',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.lastDomainRule),{operation:'save',id:'',kind:'process',pattern:'Weixin.exe',value:'direct'});
    await domain.getByRole('button',{name:'完成',exact:true}).click();
    await processRule.click();
    assert.equal(await domain.getByRole('button',{name:'保存',exact:true}).isVisible(),true);
    await domain.getByRole('button',{name:'完成',exact:true}).click();
    await connectionSearch.clear();
    await page.locator('#connection-filter').selectOption('direct');
    assert.equal(await page.locator('#connection-rows tr').count(),1);
    await go('nodes');await go('connections');
    assert.equal(await page.locator('#connection-filter').inputValue(),'direct');
    assert.equal(await processColumn.isVisible(),true);
    assert.equal(await page.locator('th[data-column=up]').isVisible(),true);
    await page.locator('#connection-filter').selectOption('all');
    await page.locator('.connection-columns summary').click();
    await processOption.uncheck();
    assert.equal(await processColumn.isVisible(),false);
    await page.locator('#connection-search').fill('two.invalid');
    await page.getByRole('button',{name:'断开 two.invalid'}).click();
    await page.getByText('没有匹配的连接',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.closedConnection),'two');
    await page.locator('#connection-search').clear();
    await go('reach');await page.locator('#site-url').fill('test-site.invalid');await page.getByRole('button',{name:'添加网站'}).click();
    const siteRows=page.locator('.check-table tbody tr');
    const startReach=page.getByRole('button',{name:'测连通性'});
    assert.equal(await page.locator('.check-panel .check-note').count(),0);
    await startReach.click();
    await page.waitForFunction(()=>!!window.reachFixture);
    await siteRows.first().getByText('检测中…',{exact:true}).waitFor();
    await page.locator('#site-url').fill('typed-but-not-submitted.invalid');
    await page.evaluate(()=>window.reachFixture.complete(1));
    await siteRows.nth(1).getByText('已响应 · 200',{exact:true}).waitFor();
    assert.equal(await siteRows.first().locator('.site-status').textContent(),'检测中…');
    assert.equal(await siteRows.nth(1).locator('.check-latency').textContent(),'51 ms');
    assert.equal(await page.locator('#site-url').inputValue(),'typed-but-not-submitted.invalid');
    assert.equal(await page.locator('#site-url').evaluate(el=>el===document.activeElement),true);
    await go('home');
    assert.equal(await page.locator('#power').isEnabled(),true);
    await page.evaluate(()=>window.reachFixture.complete(2));
    await go('reach');
    await siteRows.nth(2).getByText('已响应 · 200',{exact:true}).waitFor();
    await page.locator('#site-url').fill('added-mid-test.invalid');
    await page.getByRole('button',{name:'添加网站'}).click();
    assert.equal(await siteRows.last().locator('.site-status').textContent(),'未检测');
    await page.getByRole('button',{name:'移除 test-site.invalid',exact:true}).click();
    await page.evaluate(()=>{window.reachFixture.complete(3);window.reachFixture.finish();});
    await siteRows.first().getByText('已响应 · 200',{exact:true}).waitFor();
    assert.equal(await siteRows.last().locator('.site-status').textContent(),'未检测');
    await page.waitForFunction(()=>!document.querySelector('#check-action').disabled);
    await startReach.click();
    await siteRows.first().getByText('检测中…',{exact:true}).waitFor();
    await page.evaluate(()=>window.reachFixture.changeProxy());
    await siteRows.first().getByText('未检测',{exact:true}).waitFor();
    await page.evaluate(()=>{window.reachFixture.complete(0);window.reachFixture.finish();});
    await page.waitForFunction(()=>!document.querySelector('#check-action').disabled);
    assert.equal(await siteRows.first().locator('.site-status').textContent(),'未检测');
    await go('ip');
    const ipAction=page.locator('#check-action');
    assert.equal(await ipAction.isEnabled(),false);
    assert.equal(await page.evaluate(()=>!!window.ipFixture),false);
    await page.locator('[data-ip-source="proxycheck.io"]').check();
    assert.equal(await ipAction.isEnabled(),false);
    await page.locator('[data-ip-source="ipwho.is"]').check();
    await page.locator('[data-ip-source="api.ipquery.io"]').check();
    await ipAction.click();
    await page.waitForFunction(()=>!!window.ipFixture);
    assert.deepEqual(await page.evaluate(()=>window.ipFixture.sources),['ipwho.is','api.ipquery.io','proxycheck.io']);
    await page.evaluate(()=>window.ipFixture.report({source:'ipwho.is',ip:'2001:db8:1234:5678:9abc:def0:1234:5678',asn:'AS64496',city:'Test City'}));
    await page.locator('.ip-report[aria-label="ipwho.is"]').getByText('AS64496',{exact:true}).waitFor();
    await page.locator('.ip-report[aria-label="proxycheck.io"]').getByText('检测中…',{exact:true}).waitFor();
    const completed=await page.locator('.ip-report[aria-label="ipwho.is"]').elementHandle();
    await page.evaluate(()=>window.ipFixture.report({source:'api.ipquery.io',ip:'192.0.2.1'}));
    assert.ok(await completed.evaluate(card=>card.isConnected),'a later result must not replay earlier cards');
    await go('home');
    assert.equal(await page.locator('#power').isEnabled(),true);
    await page.evaluate(()=>{
      window.ipFixture.report({source:'api.ipquery.io',error:'请求过于频繁，请稍后再试。'});
      window.ipFixture.report({source:'proxycheck.io',ip:'2001:db8:1234:5678:9abc:def0:1234:5678',checkedBy:'ipwho.is',risk:{score:33,signals:['托管网络']}});
      window.ipFixture.finish();
    });
    await go('ip');
    await page.locator('.ip-report[aria-label="api.ipquery.io"]').getByText('请求过于频繁，请稍后再试。',{exact:true}).waitFor();
    await page.locator('.ip-report[aria-label="proxycheck.io"]').getByText('33/100',{exact:true}).waitFor();
    assert.equal(await page.locator('.ip-report').count(),3);
    for(const width of [430,600,850,1150,1280]){
      await page.setViewportSize({width,height:800});
      for(const route of ['home','sources','nodes','connections','reach','ip','settings']){
        await go(route);
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth || document.querySelector('main').scrollWidth>document.querySelector('main').clientWidth+1);
        assert.equal(overflow,false,`${route} overflows at ${width}px`);
        if(route==='settings'){
          const layout=await page.locator('#preferred').evaluate(select=>{
            const label=select.labels[0], title=label.closest('.row-main').getBoundingClientRect();
            return {width:title.width,select:select.getBoundingClientRect().width,height:label.getBoundingClientRect().height};
          });
          assert.ok(layout.width>=105 && layout.select<=172 && layout.height<=44,`preferred label squeezed at ${width}px: ${JSON.stringify(layout)}`);
          assert.equal(await page.locator('.core-row').count(),4);
        }
      }
    }
    await page.locator('#theme').selectOption('dark');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    await page.locator('#theme').selectOption('light');
    await page.setViewportSize({width:430,height:540});
    const narrowScroll=await page.evaluate(()=>{
      const doc=document.querySelector('.shell');
      const heights=[...document.querySelectorAll('.core-row')].map(el=>el.offsetTop);
      document.querySelector('.shell').scrollTo(0,doc.scrollHeight);
      return {heights,scrolled:doc.scrollTop,content:doc.scrollHeight};
    });
    assert.ok(narrowScroll.content>540 && narrowScroll.scrolled>0,'short window must still scroll');
    assert.ok(narrowScroll.heights.every((h,i,all)=>i===0||h>all[i-1]),'narrow settings must stack cores');
    await page.evaluate(()=>document.querySelector('.shell').scrollTo(0,0));
    await page.locator('#theme').selectOption('glass');
    // Exercise the entire animation, not just the final document geometry.
    for(const [width,height] of [[1146,756],[430,760]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      for(const source of ['ip','reach']){
        for(const target of ['settings','home','sources','nodes','connections']){
          await go(source);
          await page.waitForFunction(()=>!document.querySelector('#nav').getAnimations({subtree:true}).some(a=>a.playState==='running'));
          const result=await page.evaluate(async target=>{
            const nav=document.querySelector('#nav'), doc=document.querySelector('.shell');
            const frames=[];
            const sample=()=>({doc:doc.scrollHeight-doc.clientHeight,docX:doc.scrollWidth-doc.clientWidth,nav:nav.scrollHeight-nav.clientHeight,navX:nav.scrollWidth-nav.clientWidth});
            document.querySelector(`[data-route="${target}"]`).click();
            for(let i=0;i<90;i++){
              frames.push(sample());
              const moving=[...nav.getAnimations({subtree:true}),...document.querySelector('main').getAnimations({subtree:true})].some(a=>a.playState==='running'&&a.effect.getTiming().iterations!==Infinity);
              if(!moving&&i>1)break;
              await new Promise(requestAnimationFrame);
            }
            return {frames,final:sample(),expanded:document.querySelector('#checks-toggle').getAttribute('aria-expanded')};
          },target);
          const location=`${width}x${height} ${source} -> ${target}`;
          assert.ok(result.frames.every(f=>f.doc<=result.final.doc+1 && f.docX<=1 && f.navX<=1 && (width<761||f.nav<=result.final.nav+1)),`transient overflow ${location}: ${JSON.stringify(result)}`);
          assert.equal(result.expanded,String(width>760),`submenu state after changing pages: ${location}`);
        }
      }
    }
    assert.equal(await page.locator('#checks-toggle').getAttribute('aria-expanded'),'false');
    await page.locator('#checks-toggle').click();
    assert.equal(await page.locator('#checks-toggle').getAttribute('aria-expanded'),'true');
    await page.locator('#checks-toggle').click();
    assert.equal(await page.locator('#checks-toggle').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#nav [title], #nav a[href]').count(),0);
    await go('settings');
    await page.setViewportSize({width:1146,height:756});
    assert.equal(await page.locator('#theme').inputValue(),'glass');
    for(const theme of ['clarity','light','dark','mist','paper','ink','glass']){
      await page.locator('#theme').selectOption(theme);
      const palette=await page.evaluate(()=>{
        const get=s=>getComputedStyle(document.querySelector(s));
        return {sidebar:get('.side').backgroundColor,nav:get('.nav-link[aria-current=page]').backgroundImage,glow:get('#pointer-glow').display,body:get('body').backgroundImage};
      });
      assert.equal(palette.sidebar,{
        clarity:'rgb(235, 237, 242)',light:'rgb(234, 240, 240)',dark:'rgb(16, 25, 27)',mist:'rgb(220, 229, 235)',paper:'rgb(229, 220, 205)',ink:'rgb(27, 36, 49)',glass:'rgb(229, 233, 240)'
      }[theme]);
      assert.equal(palette.nav,'none');
      await staticNav('settings');
      const contrast=await page.evaluate(()=>{
        function lum(color){
          const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
          return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
        }
        function ratio(a,b){let x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
        const side=getComputedStyle(document.querySelector('.side')), selected=getComputedStyle(document.querySelector('.nav-link[aria-current=page]')), inactive=getComputedStyle(document.querySelector('[data-route=home]'));
        const primary=getComputedStyle(document.documentElement);
        const mainText=primary.getPropertyValue('--text').trim(), muted=primary.getPropertyValue('--muted').trim(), surface=primary.getPropertyValue('--surface').trim();
        const normalize=hex=>'rgb('+hex.slice(1).match(/../g).map(c=>parseInt(c,16)).join(', ')+')';
        const safeHex=v=>/^#[0-9a-f]{6}$/i.test(v);
        return [ratio(selected.color,document.documentElement.dataset.theme==='clarity'?getComputedStyle(document.querySelector('.nav-link[aria-current=page]'),'::after').backgroundColor:selected.backgroundColor),ratio(inactive.color,side.backgroundColor),
          ...([mainText,muted,surface].every(safeHex)?[ratio(normalize(mainText),normalize(surface)),ratio(normalize(muted),normalize(surface))]:[])];
      });
      assert.ok(contrast.every(x=>x>=4.5),theme+' nav contrast '+contrast);
      if(['glass','mist','paper','ink'].includes(theme)){
        assert.equal(palette.nav,'none');assert.equal(palette.glow,'none');assert.equal(palette.body,'none');
      }
      const dropdown=page.locator('#close-behavior');
      assert.equal(await dropdown.evaluate(e=>getComputedStyle(e).appearance),'base-select');
      await dropdown.focus();await dropdown.press('Space');
      await page.locator('#close-behavior:open').waitFor();
      const picker=await dropdown.evaluate(e=>getComputedStyle(e,'::picker(select)').backgroundColor);
      assert.equal(picker,{clarity:'rgb(255, 255, 255)',glass:'rgb(250, 251, 254)',dark:'rgb(25, 36, 39)',light:'rgb(255, 255, 255)',mist:'rgb(242, 245, 247)',paper:'rgb(247, 242, 232)',ink:'rgb(32, 41, 54)'}[theme]);
      if(out&&theme==='glass')await page.screenshot({path:path.join(out,'dropdown.png'),animations:'disabled'});
      await dropdown.press('Escape');
      await page.locator('#close-behavior:not(:open)').waitFor();
      if(out&&theme!=='glass'){
        await page.evaluate(()=>document.activeElement?.blur());
        await page.screenshot({path:path.join(out,'theme-'+theme+'.png'),animations:'disabled'});
      }
      await page.setViewportSize({width:430,height:760});
      assert.equal(await page.evaluate(()=>document.querySelector('.shell').scrollWidth>innerWidth),false,`settings overflows at 430px in ${theme} theme`);
      await page.setViewportSize({width:1146,height:756});
      await go('nodes');
      const selectedNode=page.locator('#node-list .node-select[aria-pressed=true]');
      const otherNode=page.locator('#node-list .node-select[aria-pressed=false]').first();
      const background=node=>node.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor);
      await page.mouse.move(5,5);
      const selectedFill=await background(selectedNode);
      const baseFill=await background(otherNode);
      assert.notEqual(baseFill,selectedFill,`${theme} selected node uses its own fill`);
      await otherNode.hover();
      assert.equal(await background(otherNode),baseFill,`${theme} hover keeps the unselected fill`);
      assert.equal(await otherNode.evaluate(el=>getComputedStyle(el.parentElement).outlineWidth),'1px');
      await selectedNode.hover();
      assert.equal(await background(selectedNode),selectedFill,`${theme} hover keeps the selected fill`);
      await go('settings');
    }
    const disclaimer=page.locator('#disclaimer-dialog');
    const disclaimerButton=page.getByRole('button',{name:'免责声明',exact:true});
    const disclaimerHeading=disclaimer.getByRole('heading',{name:'免责声明',exact:true});
    const videoMenu=page.locator('[data-act=video-open]');
    assert.equal(await videoMenu.count(),0);
    await disclaimerButton.click();
    await disclaimer.getByText(/不提供代理节点或订阅服务/).waitFor();
    for(let i=0;i<6;i++)await disclaimerHeading.click();
    assert.equal(await disclaimer.isVisible(),true,'clicking the heading does not close the disclaimer');
    assert.equal(await videoMenu.count(),0,'the old gesture does not create a video menu');
    await disclaimer.getByRole('button',{name:'完成',exact:true}).click();
    await disclaimer.waitFor({state:'hidden'});
    assert.equal(await disclaimerButton.evaluate(b=>b===document.activeElement),true);
    const beforeNarrow=page.viewportSize();
    await page.setViewportSize({width:430,height:760});
    const navFits=await page.locator('.nav-stage').evaluate(nav=>{
      const links=[...nav.children].filter(item=>!item.hidden).map(item=>item.getBoundingClientRect());
      return links.length===7&&links.every((link,i)=>link.top===links[0].top&&link.right<=innerWidth&&(!i||link.left>=links[i-1].right));
    });
    assert.equal(navFits,true,'all seven menu entries fit in a single compact row');
    await page.setViewportSize(beforeNarrow);
    if(out){
      await page.setViewportSize({width:1150,height:760});
      await page.screenshot({path:path.join(out,'settings.png'),animations:'disabled'});
      await go('home');
      await page.mouse.move(900,385);
      await page.screenshot({path:path.join(out,'home.png'),animations:'disabled'});
      await go('nodes');await startDelay();await page.waitForFunction(()=>!!window.measure);
      await page.evaluate(()=>{window.measure.batch();window.measure.sample('a4',19);});
      await page.screenshot({path:path.join(out,'latency.png'),animations:'disabled'});
      await page.evaluate(()=>window.measure.end());
      await page.setViewportSize({width:430,height:760});await go('settings');
      await page.screenshot({path:path.join(out,'settings-narrow.png'),animations:'disabled'});
    }
    await page.locator('#theme').selectOption('mist');
    await page.evaluate(()=>localStorage.setItem('video-download-visible','true'));
    await page.reload();
    await page.waitForSelector('body[data-ready=yes]');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'mist');
    assert.equal(await videoMenu.count(),0,'an enabled preference from an earlier version has no effect');
    assert.deepEqual(errors,[]);
    await update.waitFor();
    await update.getByRole('button',{name:'暂不更新'}).click();
    await go('sources');
    await page.locator('[data-source=a] .source-select').click();
    await go('nodes');
    const nodes=page.locator('#node-list .node-select');
    await nodes.first().click();
    await page.locator('#node-list .node-select[aria-pressed=true]').waitFor();
    await go('home');
    assert.deepEqual(await page.locator('[data-mode]').evaluateAll(buttons=>buttons.map(button=>button.dataset.mode)),['system','tun']);
    await page.locator('[data-mode=tun]').click();
    await page.locator('[data-mode=tun][aria-pressed=true]').waitFor();
    assert.equal(await page.locator('#power').isEnabled(),true);
    await page.reload();
    await page.waitForSelector('body[data-ready=yes]');
    await page.locator('[data-mode=tun][aria-pressed=true]').waitFor();
    assert.equal(await page.locator('#session[data-status=offline]').count(),1);
    await update.waitFor();
    await update.getByRole('button',{name:'暂不更新'}).click();
    await page.locator('[data-mode=system]').click();
    await page.locator('[data-mode=system][aria-pressed=true]').waitFor();
    await page.setViewportSize({width:1150,height:760});
    await go('settings');await page.locator('#theme').selectOption('glass');await go('home');
    const link=page.locator('.route-diagram');
    const power=page.locator('#power');
    const trafficTable=page.locator('.traffic-table');
    const offlineTable=await trafficTable.boundingBox();
    const stateStyle=(selector)=>page.locator(selector).evaluate(e=>{
      const dot=getComputedStyle(e.querySelector('.dot')), badge=getComputedStyle(e);
      return {width:dot.width,light:dot.backgroundColor,halo:dot.boxShadow,fill:badge.backgroundColor,color:badge.color};
    });
    const offlineStyle=await stateStyle('.traffic-state');
    assert.equal(offlineStyle.fill,'rgba(0, 0, 0, 0)');
    const animations=()=>link.evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName));
    if(out)await page.screenshot({path:path.join(out,'orbit-standby.png'),animations:'disabled'});
    await page.evaluate(()=>{window.holdStart=true;});
    await power.click();await page.locator('#session[data-status=starting]').waitFor();
    assert.equal((await stateStyle('.traffic-state')).light,'rgb(178, 107, 17)');
    assert.equal(await power.getAttribute('aria-busy'),'true');
    assert.equal(await power.isDisabled(),true);
    assert.ok(await page.locator('.launch-stream').evaluate(el=>el.getAnimations({subtree:true}).some(a=>a.animationName==='launch-flow')));
    assert.ok((await animations()).includes('orbit-wave'));
    assert.ok((await animations()).includes('orbit-packet'));
    if(out){
      await link.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>{a.pause();a.currentTime=260;}));
      await page.screenshot({path:path.join(out,'orbit-starting.png')});
    }
    await page.waitForFunction(()=>!!window.startFixture);
    await page.evaluate(()=>window.startFixture.fail());
    await page.locator('#session[data-status=offline]').waitFor();
    await page.locator('#toast.show').filter({hasText:'测试启动失败'}).waitFor();
    assert.equal((await animations()).includes('orbit-packet'),false);
    assert.equal(await power.getAttribute('aria-busy'),'false');
    await page.evaluate(()=>{window.startFixture=null;});
    await power.click();await page.waitForFunction(()=>!!window.startFixture);
    await page.evaluate(()=>window.startFixture.finish());
    await page.locator('#session[data-status=online]').waitFor();
    assert.equal(await page.locator('#traffic-state').textContent(),'已连接');
    const onlineStyle=await stateStyle('.traffic-state');
    assert.equal(onlineStyle.width,'10px');
    assert.equal(onlineStyle.light,'rgb(0, 137, 79)');
    assert.equal(onlineStyle.fill,'rgb(217, 249, 232)');
    assert.notEqual(onlineStyle.halo,'none');
    assert.deepEqual(await stateStyle('.home-status'),onlineStyle);
    assert.equal(await page.locator('#home-duration').textContent(),'00:32:15');
    assert.deepEqual(await trafficTable.boundingBox(),offlineTable);
    assert.ok((await animations()).includes('orbit-lock'));
    assert.equal(await power.getAttribute('aria-busy'),'false');
    await page.locator('#local-proxy:not([hidden])').waitFor();
    if(out){
      await page.locator('#toast').evaluate(e=>e.classList.remove('show','visible'));
      await link.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.animationName!=='orbit-lock'&&a.animationName!=='orbit-wave').forEach(a=>{a.pause();a.currentTime=630;}));
      await page.waitForTimeout(760);
      await page.screenshot({path:path.join(out,'orbit-connected.png')});
    }
    assert.ok(await page.locator('.trend-plot input').isEnabled());
    await page.locator('[data-minutes="1"]').click();
    assert.match(await page.locator('.trend-ticks span').first().textContent(),/^\d\d:\d\d:\d\d$/);
    await page.locator('.trend-plot input').press('End');
    assert.match(await page.locator('.trend-cursor output').textContent(),/↓ .*\/s.*↑ .*\/s/);
    await page.locator('[data-minutes="10"]').click();
    const onlineGeometry=await homeGeometry();
    const systemMode=page.locator('[data-mode=system]'),tunMode=page.locator('[data-mode=tun]');
    assert.equal(await tunMode.isEnabled(),true);
    await page.evaluate(()=>{window.holdModeSwitch=true;});
    await tunMode.click();
    await page.getByText('正在切换代理模式…',{exact:true}).first().waitFor();
    assert.equal(await systemMode.getAttribute('aria-pressed'),'true');
    assert.equal(await tunMode.isDisabled(),true);
    assert.equal(await power.isDisabled(),true);
    await page.waitForFunction(()=>!!window.modeFixture);
    assert.deepEqual(await homeGeometry(),onlineGeometry);
    await page.evaluate(()=>window.modeFixture.fail());
    await page.locator('#toast.show').filter({hasText:'已恢复原连接'}).waitFor();
    assert.equal(await systemMode.getAttribute('aria-pressed'),'true');
    assert.equal(await power.isEnabled(),true);
    assert.match(await page.locator('.mode-card').innerText(),/TUN 网卡创建失败，已恢复原连接/);
    assert.deepEqual(await homeGeometry(),onlineGeometry,'the actual rollback warning must not move the mode card or timeline');
    const portBeforeSwitch=await page.locator('#local-proxy span').textContent();
    await page.evaluate(()=>{window.modeFixture=null;});
    await tunMode.click();
    await page.waitForFunction(()=>!!window.modeFixture);
    await page.evaluate(()=>window.modeFixture.finish());
    await page.locator('[data-mode=tun][aria-pressed=true]').waitFor();
    assert.deepEqual(await homeGeometry(),onlineGeometry);
    assert.doesNotMatch(await page.locator('.mode-card').innerText(),/已恢复原连接/);
    assert.equal(await page.locator('#local-proxy span').textContent(),portBeforeSwitch);
    await page.evaluate(()=>{window.holdModeSwitch=false;});
    await systemMode.click();
    await page.locator('[data-mode=system][aria-pressed=true]').waitFor();
    assert.equal(await page.locator('#session').getAttribute('data-status'),'online');

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    assert.ok((await animations()).every(name=>!name||name==='none'));
    assert.ok(await link.locator('.orbit-flow').first().evaluate(e=>Number(getComputedStyle(e).opacity)>=.8));
    await page.setViewportSize({width:430,height:760});
    await page.locator('#local-proxy').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>{
      const panel=document.querySelector('.route-diagram'),control=panel.querySelector('#local-proxy');
      const b=panel.getBoundingClientRect(),r=control.getBoundingClientRect();
      return r.width>0&&r.height>0&&r.left>=b.left&&r.right<=b.right&&r.top>=b.top&&r.bottom<=b.bottom;
    },null,{timeout:2500});
    if(out)await page.screenshot({path:path.join(out,'orbit-mobile.png'),animations:'disabled'});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.setViewportSize({width:1150,height:760});
    const disconnectNotice=page.locator('#subscription-disconnect');
    await go('sources');await sourceAction('refresh');
    await page.waitForFunction(()=>!document.querySelector('[data-act=import]').disabled);
    assert.equal(await page.getByText('订阅已更新',{exact:true}).isVisible(),false);
    assert.equal(await disconnectNotice.isHidden(),true);
    await go('home');
    assert.equal(await page.locator('#traffic-state').textContent(),'已连接');
    assert.equal(await page.getByText(/重新连接或手动选择节点后应用/).count(),0);
    await go('nodes');
    await page.locator('#node-list .node-select[aria-pressed=false]').first().click();
    await page.getByText('正在切换节点…',{exact:true}).waitFor();
    await page.waitForFunction(()=>!!window.finishSwitch);
    const switchingNode=page.locator('#node-list .node-select[aria-busy=true]');
    const switchingId=await switchingNode.getAttribute('data-id');
    assert.equal(await switchingNode.getAttribute('aria-pressed'),'false');
    await page.evaluate(()=>window.finishSwitch());
    await page.locator(`#node-list .node-select[data-id="${switchingId}"][aria-pressed=true][aria-busy=false]`).waitFor();
    await go('home');
    await page.locator('#session-title').filter({hasText:'已连接'}).waitFor();
    await page.evaluate(()=>{window.changeCurrentNode=true;});
    await go('sources');await sourceAction('refresh');
    await disconnectNotice.waitFor({state:'visible'});
    const shown=Date.now();
    assert.equal(await disconnectNotice.getAttribute('role'),'alert');
    assert.equal(await disconnectNotice.evaluate(el=>getComputedStyle(el).position),'fixed');
    assert.match(await disconnectNotice.textContent(),/代理已断开/);
    await go('nodes');
    assert.equal(await page.locator('#node-list').getByText(/代理已断开|重新连接或手动选择节点后应用/).count(),0);
    await disconnectNotice.waitFor({state:'hidden',timeout:4200});
    assert.ok(Date.now()-shown>=2600,'disconnect notice stays visible for about three seconds');
    await page.waitForTimeout(1400);
    assert.equal(await disconnectNotice.isHidden(),true);
    await go('home');
    await page.locator('#session-title').filter({hasText:'未连接'}).waitFor();
    await page.evaluate(()=>{window.holdStart=false;window.changeCurrentNode=false;});
    await page.locator('#power').click();
    await page.locator('#session[data-status=online]').waitFor();
    await page.evaluate(()=>window.simulateAutoRefresh(true));
    await disconnectNotice.waitFor({state:'visible'});
    await page.locator('#session-title').filter({hasText:'未连接'}).waitFor();
    await disconnectNotice.waitFor({state:'hidden',timeout:4200});
    const beginSlowImport=async(name='自定义订阅')=>{
      await go('sources');
      await page.evaluate(()=>{window.importFixture=null;});
      await page.locator('[data-act=import]').click();
      const nameField=page.locator('#editor-name');
      const submit=page.locator('#editor button[type=submit]');
      assert.equal(await nameField.inputValue(),'');
      await page.locator('#editor-input').fill('https://example.invalid/sample');
      await submit.click();
      assert.equal(await page.locator('#editor').isVisible(),true,'A name is required before fetching');
      assert.equal(await page.evaluate(()=>window.importFixture),null);
      await nameField.fill('   ');
      await submit.click();
      assert.equal(await page.locator('#editor').isVisible(),true,'Whitespace-only names are rejected');
      await nameField.fill('  '+name+'  ');
      await submit.click();
      await page.waitForFunction(()=>!!window.importFixture);
      assert.equal(await page.evaluate(()=>window.importRequest.args.name),name);
      await page.locator('.import-status').filter({hasText:'正在读取并识别订阅'}).waitFor();
    };
    await beginSlowImport();
    assert.equal(await page.locator('[data-act=import-file]').isDisabled(),true);
    await go('home');
    assert.equal(await power.isEnabled(),true);
    await power.click();await page.locator('#session[data-status=online]').waitFor();
    await power.click();await page.locator('#session[data-status=offline]').waitFor();
    await go('nodes');
    const nextNode=page.locator('#node-list .node-select[aria-pressed=false]').first();
    const chosenId=await nextNode.getAttribute('data-id');
    await nextNode.click();
    const chosen=page.locator(`#node-list .node-select[data-id="${chosenId}"][aria-pressed=true]`);
    await chosen.waitFor();
    await page.evaluate(()=>{window.measure=null;});
    await page.getByRole('button',{name:'测延迟',exact:true}).click();
    await page.getByText('准备测速…',{exact:true}).waitFor();
    await page.waitForFunction(()=>!!window.measure);
    await page.evaluate(()=>{window.measure.batch();window.measure.sample('a4',42);window.measure.end();});
    await page.locator('[data-act=delay]:enabled').waitFor();
    await go('sources');
    assert.equal(await page.locator('.import-status').isVisible(),true);
    await page.evaluate(()=>window.importFixture.finish());
    const preview=page.locator('#import-preview');
    await preview.waitFor();
    assert.equal(await preview.locator('.import-network-help').count(),0);
    assert.equal(await preview.getByRole('checkbox').count(),4);
    await preview.getByText('自定义订阅',{exact:true}).waitFor();
    assert.equal(await preview.evaluate(panel=>parseFloat(getComputedStyle(panel).paddingLeft)>=14),true);
    const unavailable=preview.locator('li[data-available=false]').first();
    await unavailable.getByText('查看原因',{exact:true}).click();
    await unavailable.getByText('没有此内核兼容的节点。',{exact:true}).waitFor();
    assert.equal(await preview.locator('[data-import-core=V2Fly]').isDisabled(),true);
    assert.equal(await preview.getByRole('button',{name:'导入所选'}).isDisabled(),true);
    assert.equal(await page.locator('[data-source=test2]').count(),0,'Preview does not save');
    await preview.getByText('查看节点',{exact:true}).first().click();
    await preview.getByText('测试节点',{exact:true}).first().waitFor();
    await preview.locator('[data-import-core=Mihomo]').check();
    await go('home');await go('sources');
    assert.equal(await preview.locator('[data-import-core=Mihomo]').isChecked(),true);
    await preview.locator('[data-import-core=Xray]').check();
    await preview.getByRole('button',{name:'导入所选'}).click();
    await page.locator('[data-source=test2]').getByText('自定义订阅 · Mihomo',{exact:true}).waitFor();
    await page.locator('[data-source=test3]').getByText('自定义订阅 · Xray',{exact:true}).waitFor();
    await beginSlowImport();
    await page.evaluate(()=>window.importFixture.finish());
    await preview.getByRole('button',{name:'取消'}).click();
    await preview.waitFor({state:'hidden'});
    assert.equal(await page.locator('[data-source=test4]').count(),0,'Cancel does not save');
    await beginSlowImport('单内核名称');
    await page.evaluate(()=>window.importFixture.finish());
    await preview.locator('[data-import-core=Mihomo]').check();
    await preview.getByRole('button',{name:'导入所选'}).click();
    await page.locator('[data-source=test4]').getByText('单内核名称',{exact:true}).waitFor();
    await go('nodes');
    await chosen.waitFor();
    await page.evaluate(()=>window.emptyFixture());
    await page.waitForTimeout(1200);
    await go('home');
    await page.locator('#start-guide [data-page=sources]').click();
    await page.locator('.source-welcome').waitFor();
    await page.evaluate(()=>{window.importFixture=null;window.importRequest=null;});
    const simulateDrop=(name,body)=>page.evaluate(({name,body})=>{
      const dt=new DataTransfer();
      dt.items.add(new File([body],name));
      const el=document.querySelector('#page');
      const over=new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true});el.dispatchEvent(over);
      const highlighted=el.classList.contains('source-drop-active');
      const drop=new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});el.dispatchEvent(drop);
      return {highlighted,prevented:drop.defaultPrevented};
    },{name,body});
    const yaml='proxies:\n  - {name: Dropped, type: http, server: example.invalid, port: 8080}';
    assert.deepEqual(await simulateDrop('invalid.exe',''),{highlighted:true,prevented:true});
    await page.locator('#toast.show').filter({hasText:'请拖入 YAML、JSON 或 TXT 订阅文件'}).waitFor();
    assert.equal(await page.evaluate(()=>window.importRequest),null);
    assert.deepEqual(await simulateDrop('拖入测试.YAML',yaml),{highlighted:true,prevented:true});
    assert.equal(await page.locator('#page').evaluate(el=>el.classList.contains('source-drop-active')),false);
    await page.locator('.import-status').filter({hasText:'正在读取并识别订阅'}).waitFor();
    assert.equal(await page.locator('[data-act=import-file]').isDisabled(),true);
    await page.waitForFunction(()=>!!window.importFixture);
    assert.deepEqual(await page.evaluate(()=>window.importRequest),{action:'import-drop',args:{input:yaml,name:'拖入测试'}});
    await page.evaluate(()=>window.importFixture.finish());
    await preview.locator('[data-import-core=Mihomo]').check();
    await preview.getByRole('button',{name:'导入所选'}).click();
    await page.locator('[data-source=test0].source-active').waitFor();
    await page.locator('[data-source=test0] .source-select').click({button:'right'});
    assert.equal(await page.getByRole('menuitem',{name:'复制订阅链接'}).count(),0,'a file import has no URL action');
    await page.keyboard.press('Escape');
    await go('nodes');
    await page.getByText('测试节点',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-id=one]').getAttribute('aria-pressed'),'true');
    await go('sources');
    await page.evaluate(()=>{window.importFixture=null;});
    await page.locator('[data-act=import-file]').click();
    await page.locator('.import-status').filter({hasText:'请选择订阅文件'}).waitFor();
    await page.waitForFunction(()=>!!window.importFixture);
    await page.evaluate(()=>window.importFixture.cancel());
    await page.locator('.import-status').waitFor({state:'hidden'});
    await page.evaluate(()=>{window.importFixture=null;});
    await page.locator('[data-act=import-file]').click();
    await page.waitForFunction(()=>!!window.importFixture);
    await page.evaluate(()=>window.importFixture.reading());
    await page.locator('.import-status').filter({hasText:'正在读取并识别订阅'}).waitFor();
    await page.evaluate(()=>window.importFixture.fail());
    await page.locator('.import-status').waitFor({state:'hidden'});
    const importFailure=page.locator('.import-failure');
    await importFailure.filter({hasText:'HTTP 403'}).waitFor();
    assert.equal(await importFailure.locator('.import-network-help').isVisible(),false);
    await beginSlowImport('网络失败测试');
    await page.evaluate(()=>window.importFixture.finish(['Mihomo','Xray','sing-box','V2Fly']));
    await preview.getByRole('heading',{name:'订阅下载失败'}).waitFor();
    await preview.locator('.import-network-help').filter({hasText:'请先断开其他 VPN'}).waitFor();
    await preview.getByText('查看原因',{exact:true}).first().click();
    await preview.getByText('网络：无法连接订阅服务器或当前代理。',{exact:true}).first().waitFor();
    assert.equal(await preview.getByRole('button',{name:'导入所选'}).isDisabled(),true);
    await preview.getByRole('button',{name:'取消'}).click();
    await preview.waitFor({state:'hidden'});
    await beginSlowImport('部分下载失败测试');
    await page.evaluate(()=>window.importFixture.finish(['Xray']));
    await preview.getByRole('heading',{name:'选择要导入的内核'}).waitFor();
    await preview.locator('.import-network-help').waitFor();
    assert.equal(await preview.locator('[data-import-core=Mihomo]').isEnabled(),true);
    await preview.getByRole('button',{name:'取消'}).click();
    await preview.waitFor({state:'hidden'});
    await beginSlowImport('超时提示测试');
    await page.evaluate(()=>window.importFixture.fail('网络：下载订阅超时。'));
    await importFailure.filter({hasText:'下载订阅超时'}).waitFor();
    await importFailure.locator('.import-network-help').filter({hasText:'请先断开其他 VPN'}).waitFor();
    await go('settings');
    await page.locator('#language').selectOption('en');
    assert.equal(await page.locator('label[for=proxy-port]').textContent(),'Local proxy port');
    assert.equal(await page.title(),'ZPN');
    assert.equal(await page.locator('.brand strong').textContent(),'ZPN');
    assert.equal(await page.locator('[data-route=sources] span').textContent(),'Subscriptions');
    assert.equal(await page.evaluate(()=>window.nativeLanguage),'en');
    await page.keyboard.press('Control+k');
    await quick.fill('port');
    await page.locator('#quick-results [aria-selected=true]').getByText('Local proxy port',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await quick.isVisible(),false);
    assert.deepEqual(await page.locator('#theme option').allTextContents(),['Clarity','Glass','Cloud Candy','Light','Dark','Mist Blue','Warm Paper','Ink Blue']);
    await page.getByRole('button',{name:'Disclaimer',exact:true}).click();
    const englishDisclaimer=page.getByRole('dialog',{name:'Disclaimer'});
    await englishDisclaimer.getByText(/does not provide proxy servers or subscriptions/).waitFor();
    await page.keyboard.press('Escape');
    await englishDisclaimer.waitFor({state:'hidden'});
    await page.setViewportSize({width:1146,height:756});
    assert.equal(await page.evaluate(()=>document.querySelector('.shell').scrollHeight-document.querySelector('.shell').clientHeight),0,'English settings should fit the desktop window');
    await go('connections');
    await checkToolbarRow();
    await page.getByRole('button',{name:'Routing rules',exact:true}).click();
    await domain.getByText('Match type',{exact:true}).waitFor();
    assert.deepEqual(await domain.locator('#domain-kind option').allTextContents(),['Domain keyword','Domain regex','Exact domain','IP address','Process name']);
    await domain.locator('#domain-kind').selectOption('regex');
    assert.equal(await domain.locator('#domain-pattern').getAttribute('placeholder'),expression);
    await domain.getByRole('button',{name:'Done',exact:true}).click();
    await go('sources');
    await importFailure.filter({hasText:'subscription download timed out'}).waitFor();
    await importFailure.locator('.import-network-help').filter({hasText:'Other VPNs or proxies'}).waitFor();
    await page.getByRole('button',{name:'Dismiss'}).click();
    await page.locator('.import-failure').waitFor({state:'hidden'});
    await page.reload();await page.waitForSelector('body[data-ready=yes]');
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    await page.getByRole('button',{name:'Not now'}).click();
    await go('nodes');
    assert.equal(await page.locator('#sort').inputValue(),'delay');
    assert.equal(await page.locator('#node-list .node-select').first().getAttribute('data-id'),'a5');
    await go('settings');
    await page.locator('#language').selectOption('zh-CN');
    assert.equal(await page.title(),'ZPN');
    assert.equal(await page.locator('.brand strong').textContent(),'ZPN');
    assert.equal(await page.evaluate(()=>window.nativeLanguage),'zh-CN');
    await go('sources');
    assert.equal(await page.locator('[data-act=import]').isEnabled(),true);
    for(const width of [900,1200]){
      await page.setViewportSize({width,height:790});
      const item=page.locator('.nav-stage .nav-link[aria-current=page]');
      await page.waitForFunction(()=>{
        const sidebar=document.querySelector('#sidebar').getBoundingClientRect();
        const item=document.querySelector('.nav-stage .nav-link[aria-current=page]').getBoundingClientRect();
        return Math.abs(item.x-sidebar.x)<1&&Math.abs(item.width-sidebar.width)<1;
      });
      const style=await item.evaluate(el=>({
        radius:getComputedStyle(el).borderRadius,
        inset:el.querySelector('.icon').getBoundingClientRect().left-el.getBoundingClientRect().left
      }));
      assert.equal(style.radius,'24px / 15px','menu preserves full hit area around its rounded inset');
      assert.ok(style.inset>=20,'menu content keeps its inset');
    }
    await page.setViewportSize({width:1200,height:790});
    await go('connections');
    await page.evaluate(()=>window.seedManyConnections());
    await page.waitForFunction(()=>document.querySelectorAll('#connection-rows tr').length===90);
    const divider=page.getByRole('separator',{name:'调整侧栏宽度'});
    const dividerBox=await divider.boundingBox();
    const boundaryX=dividerBox.x+dividerBox.width/2;
    const boundaryY=dividerBox.y+80;
    const originalWidth=await page.locator('#sidebar').evaluate(el=>el.offsetWidth);
    await page.mouse.move(boundaryX,boundaryY);
    assert.deepEqual(await divider.evaluate(el=>{
      const line=getComputedStyle(el,'::after');
      return {line:line.width,opacity:line.opacity,cursor:getComputedStyle(el).cursor,target:el.offsetWidth};
    }),{line:'1px',opacity:'0.6',cursor:'col-resize',target:10});
    await divider.evaluate(el=>el.addEventListener('pointerdown',e=>{el.dataset.testPointer=e.pointerId;},{once:true}));
    await page.mouse.down();
    const burst=await divider.evaluate(async el=>{
      const x=el.getBoundingClientRect().left+el.offsetWidth/2;
      const before=Number(el.getAttribute('aria-valuenow'));
      const shell=el.closest('.shell');
      let changes=0;
      const observer=new MutationObserver(records=>{changes+=records.length;});
      observer.observe(shell,{attributes:true,attributeFilter:['style']});
      for(let delta=1;delta<=64;delta++){
        el.dispatchEvent(new PointerEvent('pointermove',{pointerId:Number(el.dataset.testPointer),clientX:x+delta}));
      }
      const beforeFrame=Number(el.getAttribute('aria-valuenow'));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      observer.disconnect();
      return {before,beforeFrame,after:Number(el.getAttribute('aria-valuenow')),changes};
    });
    assert.deepEqual(burst,{before:originalWidth,beforeFrame:originalWidth,after:originalWidth+64,changes:1});
    await page.mouse.move(boundaryX+120,boundaryY,{steps:6});
    await page.mouse.up();
    assert.equal(+await divider.getAttribute('aria-valuenow'),originalWidth+120);
    assert.equal(await page.locator('.work').evaluate(el=>el.offsetLeft),originalWidth+120);
    await divider.press('ArrowLeft');
    assert.equal(+await divider.getAttribute('aria-valuenow'),originalWidth+104);
    await page.reload();await page.waitForSelector('body[data-ready=yes]');
    await page.getByRole('button',{name:'暂不更新'}).click();
    assert.equal(+await divider.getAttribute('aria-valuenow'),originalWidth+104);
    await page.setViewportSize({width:680,height:740});
    assert.equal(await divider.isHidden(),true);
    await page.setViewportSize({width:790,height:740});
    await divider.press('End');
    assert.equal(+await divider.getAttribute('aria-valuenow'),await page.evaluate(()=>Math.floor(document.documentElement.clientWidth*.32)));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),790);
    await page.setViewportSize({width:1162,height:796});
    await go('home');
    await divider.press('Home');
    const handle=await divider.boundingBox();
    const dragX=handle.x+handle.width/2, dragY=handle.y+260;
    const homeFit=()=>page.evaluate(()=>{
      const hero=document.querySelector('.hero');
      return {
        columns:getComputedStyle(hero).gridTemplateColumns.split(' ').length,
        height:hero.offsetHeight,
        diagram:hero.querySelector('.route-diagram > svg').getBoundingClientRect().width,
        navigation:document.querySelector('#sidebar').offsetWidth
      };
    });
    const layouts=[await homeFit()];
    await page.mouse.move(dragX,dragY);await page.mouse.down();
    for(const delta of [55,110,190,400]){
      await page.mouse.move(dragX+delta,dragY);
      await page.evaluate(()=>new Promise(requestAnimationFrame));
      layouts.push(await homeFit());
    }
    await page.mouse.up();
    assert.equal(layouts.at(-1).navigation,360,'navigation is bounded across the recorded drag');
    assert.ok(layouts.every(layout=>layout.columns===2&&layout.diagram>=310),'home controls and diagram stay side by side at the recorded widths');
    assert.ok(Math.max(...layouts.map(layout=>layout.height))-Math.min(...layouts.map(layout=>layout.height))<65,'home panel height changes gradually while dragging');
    await page.setViewportSize({width:430,height:740});
    assert.equal((await homeFit()).columns,1,'the home layout stacks at narrow window sizes');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),430);
    const checksToggle=page.locator('#checks-toggle'), sidebar=page.locator('#sidebar');
    const closedHeight=(await sidebar.boundingBox()).height;
    const titleTop=(await page.locator('.page-head').boundingBox()).y;
    assert.equal(await checksToggle.getAttribute('aria-expanded'),'false');
    await checksToggle.click();
    const submenu=page.locator('#checks-subnav');
    await submenu.waitFor({state:'visible'});
    assert.equal((await sidebar.boundingBox()).height,closedHeight);
    assert.equal((await page.locator('.page-head').boundingBox()).y,titleTop);
    const submenuBox=await submenu.boundingBox();
    assert.ok(submenuBox.x>=0&&submenuBox.x+submenuBox.width<=430&&submenuBox.y>=closedHeight-2);
    await submenu.locator('[data-route=ip]').click();
    assert.equal(await checksToggle.getAttribute('aria-expanded'),'false');
    assert.equal(await checksToggle.getAttribute('aria-current'),'page');
    await go('home');
    await checksToggle.click();
    await page.locator('h1').click();
    assert.equal(await checksToggle.getAttribute('aria-expanded'),'false');
    await page.waitForFunction(()=>document.querySelector('.mode-card .seg').getBoundingClientRect().bottom<=document.querySelector('#traffic').getBoundingClientRect().top);
    await page.setViewportSize({width:1150,height:755});
    const chromeControls=page.getByRole('group',{name:'窗口操作'});
    const checkCaption=async(maximized=false)=>{
      const bounds=await chromeControls.locator('button').evaluateAll(buttons=>buttons.map(button=>{
        const {top,right,width,height}=button.getBoundingClientRect();
        return [top,innerWidth-right,width,height];
      }));
      assert.deepEqual(bounds,maximized?[[0,96,42,42],[0,54,42,42],[0,0,54,42]]:[[8,96,42,34],[8,54,42,34],[8,12,42,34]]);
    };
    await checkCaption();
    for(const button of await chromeControls.locator('button').all()){
      assert.equal(await button.getAttribute('title'),await button.getAttribute('aria-label'));
      await button.hover();
      await page.waitForFunction(el=>getComputedStyle(el,'::before').boxShadow!=='none',await button.elementHandle());
    }
    const edges=page.locator('#window-resize-edges');
    const corner=await edges.locator('[data-resize=se]').boundingBox();
    await page.mouse.click(corner.x+corner.width/2,corner.y+corner.height/2);
    assert.equal(await page.evaluate(()=>window.resizeEdge),'se');
    await chromeControls.getByRole('button',{name:'最大化'}).click();
    await edges.waitFor({state:'hidden'});
    await checkCaption(true);
    assert.equal(await page.evaluate(()=>document.elementFromPoint(innerWidth-1,0).closest('button')?.dataset.act),'window-close');
    await chromeControls.getByRole('button',{name:'还原窗口'}).click();
    await chromeControls.getByRole('button',{name:'最大化'}).waitFor();
    assert.equal(await edges.locator('[data-resize=se]').isVisible(),true);
    const positions=[];
    for(const name of ['home','sources','nodes','connections','reach','ip','settings']){
      await go(name);
      const {x,y,height}=await page.locator('#page .page-head h1').boundingBox();
      positions.push([x,y,height]);
    }
    assert.ok(positions.every(position=>position.every((value,i)=>Math.abs(value-positions[0][i])<1)));
    await go('nodes');
    await page.evaluate(()=>window.seedLongNodes());
    await page.locator('#node-list [data-id=long-62]').waitFor({state:'attached'});
    const nodeHeading=page.locator('#page .page-head');
    assert.equal(await nodeHeading.evaluate(el=>getComputedStyle(el).position),'sticky');
    await checkCaption();
    const firstY=(await nodeHeading.boundingBox()).y;
    assert.ok(firstY<3,'The node heading starts at the top of the content.');
    assert.ok((await nodeHeading.boundingBox()).height<70,'The node heading uses compact vertical spacing.');
    const [firstNode,secondNode,thirdNode]=await page.locator('#node-list .node-entry').evaluateAll(nodes=>nodes.slice(0,3).map(node=>({x:node.offsetLeft,y:node.offsetTop})));
    assert.ok(firstNode.y===secondNode.y&&secondNode.x>firstNode.x&&thirdNode.y>firstNode.y);
    assert.equal(await emptyCellUsesPageBackground('#node-list'),true);
    assert.equal(await emptyCellUsesPageBackground('.node-group-card'),true);
    await page.mouse.move(830,510);
    await page.mouse.wheel(0,600);
    await page.waitForFunction(()=>document.querySelector('.shell').scrollTop>400);
    assert.ok(Math.abs((await nodeHeading.boundingBox()).y-firstY)<2,'The node heading stays fixed while the list scrolls.');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.shell'),'::-webkit-scrollbar').width),'8px');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.shell'),'::-webkit-scrollbar-button').display),'none');
    await page.locator('#node-list [data-id=long-62]').focus();
    await page.waitForFunction(()=>document.querySelector('[data-id=long-62]').getBoundingClientRect().bottom<=innerHeight);
    await page.setViewportSize({width:680,height:740});
    await page.waitForFunction(()=>Math.abs(document.querySelector('#page .page-head').getBoundingClientRect().top-document.querySelector('#sidebar').getBoundingClientRect().bottom)<2);
    await checkCaption();
    assert.equal(await page.locator('#node-list').evaluate(grid=>getComputedStyle(grid,'::after').content),'none');
    await page.setViewportSize({width:1150,height:760});
    // Old Glass profiles open in Clarity. Explicitly reselecting Glass survives restart.
    const restartWithTheme=async expected=>{
      await page.reload();
      await page.waitForSelector('body[data-ready=yes]');
      await page.locator('[data-act=app-later]').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),expected);
    };
    await page.evaluate(()=>{
      localStorage.setItem('theme',JSON.stringify('glass'));
      localStorage.removeItem('luminous-glass');
    });
    await restartWithTheme('clarity');
    assert.equal(await page.locator('#aurora').isHidden(),true);
    await page.locator('.layout-button').click();
    assert.equal(await page.locator('[data-choice-theme=clarity] small').textContent(),'默认');
    await page.locator('[data-choice-theme=glass]').click();
    await page.locator('[data-act=layout-close]').click();
    await restartWithTheme('glass');
    const hero=page.locator('#session');
    // Locator.hover can scroll the hero after pointermove. Scrolling deliberately
    // clears the reflection, so move the mouse within the already visible panel.
    await hero.evaluate(el=>Promise.all(el.getAnimations().filter(a=>a.animationName==='surface-in').map(a=>a.finished)));
    const heroBox=await hero.boundingBox();
    await page.mouse.move(heroBox.x+heroBox.width/2,heroBox.y+heroBox.height/2);
    await page.waitForFunction(()=>document.querySelector('.hero').style.getPropertyValue('--shine-x'));
    assert.equal(await hero.evaluate(el=>getComputedStyle(el,'::after').pointerEvents),'none');
    assert.equal(await page.locator('#aurora').evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>!document.querySelector('.hero').style.getPropertyValue('--shine-x'));
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
    await page.waitForFunction(()=>matchMedia('(prefers-reduced-transparency: reduce)').matches);
    await page.locator('#aurora').waitFor({state:'hidden'});
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#session')).backdropFilter==='none');
    assert.equal(await hero.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
    await cdp.detach();
    assert.deepEqual(errors,[]);
    console.log('PASS: Clarity default, saved Glass, motion and transparency preferences, window controls, start/stop while latency tests run, live progress across pages, no persistent drop hint, YAML drop, background import, and existing renderer regressions.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
