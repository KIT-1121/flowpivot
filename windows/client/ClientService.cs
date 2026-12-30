using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Principal;
using Microsoft.Win32;
using System.Threading;
using System.Threading.Tasks;

internal sealed class ClientModel
{
    public List<SourceRecord> Sources { get; set; }
    public string Source { get; set; }
    public string Node { get; set; }
    public string Preferred { get; set; }
    public string LogDirectory { get; set; }
    public bool CloseToTray { get; set; }
    public bool PauseTrafficHistory { get; set; }
    public string DelayUrl { get; set; }
    public int AutoDelayMinutes { get; set; }
    public int LocalProxyPort { get; set; }
    public Dictionary<string,string> TargetRoutes { get; set; } // Read legacy profiles; no longer used to route.
    public List<DomainRoute> DomainRoutes { get; set; }
    public ClientModel(){CloseToTray=true;LocalProxyPort=ClientService.DefaultLocalProxyPort;AutoDelayMinutes=ClientService.DefaultAutoDelayMinutes;}

}
internal sealed class ClientService : IDisposable
{
    internal const string DefaultDelayUrl="http://cp.cloudflare.com/";
    internal const int DefaultAutoDelayMinutes=10;
    private const int MaxAutoDelayMinutes=1440;
    private static readonly Uri FallbackDelayTarget=new Uri("https://www.gstatic.com/generate_204");
    internal const int DefaultLocalProxyPort=7897;
    private const int MaxRefreshHours=720;
    private readonly string root, cores;
    private readonly SubscriptionStore store;
    private readonly TrafficHistory history;
    private readonly WindowsProxy system;
    private readonly ClientModel model;
    private readonly DiagnosticsLog log;
    private readonly Dictionary<string,ParsedSource> parsed=new Dictionary<string,ParsedSource>();
    private readonly Dictionary<string,Dictionary<string,DelayReading>> delays=new Dictionary<string,Dictionary<string,DelayReading>>();
    private SingleDelayProbe singleDelay;
    private MihomoSession session;
    private ParsedSource runningSource;
    private ProxyNode runningNode;
    private int subscriptionRevision;
    private int subscriptionDisconnectRevision;
    private int delayRevision, proxyRevision;
    private long delaySequence;
    private readonly Func<DateTime> utcNow;
    private DateTime nextAutoDelayUtc;
    private long selectionRevision;
    private readonly Func<string,IWebProxy,string,SubscriptionResult> download;
    private readonly Subscription.ProfileRequest downloadProfile;
    private bool ownsSystem;
    private readonly bool allowStartup, changeSystemProxy;
    private string activeMode,activeEngine;
    private long priorUp,priorDown,rateUp,rateDown,totalUp,totalDown,baseUp,baseDown;
    private readonly Stopwatch rates=Stopwatch.StartNew();
    private readonly Stopwatch uptime=new Stopwatch();
    private string warning="";
    static ClientService(){ ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12; }
    internal ClientService(string dir,bool recover=true,string bundledRoot=null,Func<DateTime> clock=null,Func<string,IWebProxy,string,SubscriptionResult> downloader=null,bool resetStore=false,Subscription.ProfileRequest profileDownloader=null,bool changeSystemProxy=true) {
        utcNow=clock??(()=>DateTime.UtcNow);download=downloader??Subscription.Download;
        downloadProfile=profileDownloader??Subscription.DownloadProfile;
        allowStartup=recover;this.changeSystemProxy=changeSystemProxy;root=dir;cores=bundledRoot??Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"cores");Directory.CreateDirectory(dir);store=new SubscriptionStore(dir);system=new WindowsProxy(dir);
        if(recover)try {system.Recover();}catch(Exception){warning="上次系统代理未能自动恢复。请检查 Windows 系统代理设置。";}
        bool reset=resetStore&&store.PreserveAndReset(), restored;
        model=store.Load(parsed,recover,out restored);
        history=new TrafficHistory(dir,utcNow().ToLocalTime());
        PreferredProxyMode=ProxyModePreference.Read(root);
        if(model.LocalProxyPort<1||model.LocalProxyPort>65535)model.LocalProxyPort=DefaultLocalProxyPort;
        if(model.AutoDelayMinutes<0||model.AutoDelayMinutes>MaxAutoDelayMinutes)model.AutoDelayMinutes=DefaultAutoDelayMinutes;
        nextAutoDelayUtc=utcNow().AddMinutes(model.AutoDelayMinutes);
        model.DomainRoutes=TargetRouting.LoadDomainRoutes(model.DomainRoutes,model.TargetRoutes);
        model.TargetRoutes=null;
        log=new DiagnosticsLog(dir,model.LogDirectory);
        foreach(var source in model.Sources){
            if(source.Url==null||source.RefreshHours<1||source.RefreshHours>MaxRefreshHours)source.RefreshHours=0;
            if(source.NextRefreshUtcTicks<0||source.NextRefreshUtcTicks>DateTime.MaxValue.Ticks)source.NextRefreshUtcTicks=0;
        }
        var selected=model.Sources.FirstOrDefault(s=>s.Id==model.Source);
        if(selected!=null){
            var data=parsed[selected.Id];
            // Older profiles only stored the active subscription's selection.
            model.Node=selected.LastNode=FindNode(data,model.Node)!=null?model.Node:RememberedNode(selected,data);
        }
        log.Write("应用启动 · "+AppUpdate.Version);
        if(warning.Length>0)log.Write("未能自动恢复系统代理",new InvalidOperationException());
        if(restored||reset){
            var message=reset?SubscriptionStore.Reset:SubscriptionStore.Restored;
            log.Write(message);
            warning=warning.Length==0?message:warning+" "+message;
        }
    }
    internal bool CloseToTray { get {return model.CloseToTray;} }
    internal bool IsConnected { get {return session!=null&&session.Alive;} }
    internal bool AutoDelayRunning { get; set; }
    internal bool TakeAutoDelayTurn(){
        var now=utcNow();
        if(model.AutoDelayMinutes==0||now<nextAutoDelayUtc||model.Source==null||CorePath("Mihomo").Length==0)return false;
        nextAutoDelayUtc=now.AddMinutes(model.AutoDelayMinutes);
        return true;
    }
    internal string ActiveMode { get {return activeMode;} }
    internal string PreferredProxyMode { get; private set; }
    internal Tuple<string,string,bool>[] TrayChoices(bool nodes){
        if(!nodes)return model.Sources.Select(source=>Tuple.Create(source.Id,source.Name,source.Id==model.Source)).ToArray();
        ParsedSource current;
        return model.Source!=null&&parsed.TryGetValue(model.Source,out current)
            ?current.Nodes.Select(node=>Tuple.Create(node.Id,node.Name,node.Id==model.Node)).ToArray()
            :new Tuple<string,string,bool>[0];
    }
    internal string LocalProxyAddress(){
        if(session==null||!session.Alive)throw new InvalidOperationException("请先启动代理。");
        return "127.0.0.1:"+session.Port;
    }
    internal string SubscriptionUrl(string id){
        string url=Source(id).Url;
        if(string.IsNullOrEmpty(url))throw new InvalidOperationException("此订阅没有可复制的链接。");
        return url;
    }
    private void Save() {store.Write(model);}
    private SourceRecord Source(string id) {var s=model.Sources.Find(x=>x.Id==id);if(s==null)throw new InvalidOperationException("找不到该订阅。");return s;}
    private ParsedSource Active() {ParsedSource s;if(model.Source==null||!parsed.TryGetValue(model.Source,out s))throw new InvalidOperationException("请先选择订阅。");return s;}
    private string Selectable() {var active=Active(); if(!active.Nodes.Any(x=>x.Id==model.Node))throw new InvalidOperationException("请先选择节点。");return model.Node;}
    internal string LogDirectory {get{return log.DirectoryPath;}}
    internal object ChangeLogDirectory(string chosen){
        string previous=model.LogDirectory;
        model.LogDirectory=log.CheckDestination(chosen);
        try{Save();}catch{model.LogDirectory=previous;throw;}
        log.CustomDirectory=model.LogDirectory;
        log.Write(chosen==null?"已恢复默认日志目录":"已更换日志目录");
        return log.Read();
    }
    internal void RecordFileImportError(Exception error){log.Write("读取订阅文件失败",error);}
    internal object Run(string action,IDictionary<string,object> args,Action<object> progress=null) {
        string label;
        LogActions.TryGetValue(action,out label);
        try{
            var result=RunAction(action,args,progress);
            if(label!=null)log.Write(label+"完成"+(action=="start"?" · "+activeEngine+" / "+activeMode:""));
            return result;
        }catch(Exception e){if(label!=null)log.Write(label+"失败",e);throw;}
    }
    private static readonly Dictionary<string,string> LogActions=new Dictionary<string,string>{
        {"import","导入订阅"},{"refresh","更新订阅"},{"replace-url","替换订阅链接"},{"select-source","切换订阅"},
        {"select-node","选择节点"},{"remove","移除订阅"},{"start","启动代理"},{"stop","停止代理"},{"switch-mode","切换代理模式"},{"proxy-mode","切换代理模式"},
        {"delay","节点测速"},{"ip","IP 检测"},{"domain-route","修改分流规则"},{"local-proxy-port","设置本机代理端口"},{"refresh-interval","设置订阅自动更新"}
    };
    private object RunAction(string action,IDictionary<string,object> args,Action<object> progress) {
        if(action=="logs-read")return log.Read();
        if(session!=null && !session.Alive) {
            log.Write("内核意外退出",new InvalidOperationException());Stop();warning="内核意外退出，已停止代理。";
        }
        switch(action) {
            case "snapshot":return Snapshot(args);
            case "history-pause":
            case "history-clear":{
                if(session!=null)SampleHistory();
                if(action=="history-clear")history.Clear(utcNow().ToLocalTime());
                else{
                    var old=model.PauseTrafficHistory;
                    model.PauseTrafficHistory=LocalData.Text(args,"value")=="on";
                    try{Save();}catch{model.PauseTrafficHistory=old;throw;}
                    history.Flush();
                }
                return Snapshot(args);
            }
            case "import":Import(args);break;
            case "select-source": SelectSource(Source(LocalData.Text(args,"id")));break;
            case "select-node":
                if(args.ContainsKey("revision")&&(LocalData.Text(args,"source")!=model.Source||LocalData.Number(args,"revision")!=Source(model.Source).NodeRevision))
                    throw new InvalidOperationException("节点列表已更新，请重新选择。");
                SelectNode(LocalData.Text(args,"id"));break;
            case "node-group": ChangeNodeGroup(args);break;
            case "rename": Source(LocalData.Text(args,"id")).Name=Name(LocalData.Text(args,"name"));Save();break;
            case "remove": {var s=Source(LocalData.Text(args,"id"));if(s.Id==model.Source){Stop();model.Source=null;model.Node=null;}model.Sources.Remove(s);parsed.Remove(s.Id);delays.Remove(s.Id);Save();break;}
            case "refresh": Update(Source(LocalData.Text(args,"id")),null);break;
            case "refresh-interval": SetRefreshInterval(Source(LocalData.Text(args,"id")),LocalData.Text(args,"value"));break;
            case "replace-url": Update(Source(LocalData.Text(args,"id")),LocalData.Text(args,"url"));break;
            case "source-yaml": return Subscription.ExportYaml(parsed[Source(LocalData.Text(args,"id")).Id]);
            case "source-yaml-save": SaveYamlCopy(Source(LocalData.Text(args,"id")),LocalData.Text(args,"body"));break;
            case "source-override": return new {text=Source(LocalData.Text(args,"id")).Override??""};
            case "source-override-save": SaveOverride(Source(LocalData.Text(args,"id")),LocalData.Text(args,"body"));break;
            case "delay-url": {
                string previous=model.DelayUrl,text=LocalData.Text(args,"value").Trim();
                model.DelayUrl=text.Length==0?null:Subscription.HttpUri(text,false).AbsoluteUri;
                try{Save();}catch{model.DelayUrl=previous;throw;}
                break;
            }
            case "auto-delay-minutes": {
                int minutes;
                if(!int.TryParse(LocalData.Text(args,"value").Trim(),NumberStyles.None,CultureInfo.InvariantCulture,out minutes)||minutes<0||minutes>MaxAutoDelayMinutes)
                    throw new InvalidOperationException("请输入 0–1440 之间的整数分钟。");
                int previous=model.AutoDelayMinutes;
                model.AutoDelayMinutes=minutes;
                try{Save();}catch{model.AutoDelayMinutes=previous;throw;}
                nextAutoDelayUtc=utcNow().AddMinutes(minutes);
                break;
            }
            case "local-proxy-port": {
                if(session!=null)throw new InvalidOperationException("请先停止代理，再修改本机代理端口。");
                int port;
                if(!int.TryParse(LocalData.Text(args,"value").Trim(),NumberStyles.None,CultureInfo.InvariantCulture,out port)||port<1||port>65535)
                    throw new InvalidOperationException("请输入 1–65535 之间的整数端口。");
                int previous=model.LocalProxyPort;
                model.LocalProxyPort=port;
                try{Save();}catch{model.LocalProxyPort=previous;throw;}
                break;
            }
            case "connection-close":
                if(session==null)throw new InvalidOperationException("代理已关闭。");
                try{session.CloseConnection(LocalData.Text(args,"id"));}catch(WebException){throw new InvalidOperationException("暂时无法读取当前连接。");}
                break;
            case "domain-route": ChangeDomainRoute(args);break;
            case "preferred": {var requested=LocalData.Text(args,"value");if(requested!="Xray"&&requested!="V2Fly")throw new InvalidOperationException("不支持该选项。");model.Preferred=requested;Save();break;}
            case "close-behavior": {
                string value=LocalData.Text(args,"value");
                if(value!="exit"&&value!="tray")throw new InvalidOperationException("不支持此关闭行为。");
                bool previous=model.CloseToTray;model.CloseToTray=value=="tray";
                try{Save();}catch{model.CloseToTray=previous;throw;}
                break;
            }
            case "autostart": Startup(LocalData.Text(args,"value")=="on");break;
            case "start": Start(LocalData.Text(args,"mode"));break;
            case "stop": Stop();break;
            case "proxy-mode": {
                var mode=LocalData.Text(args,"value");
                if(session==null){SaveProxyMode(mode);return PreferredProxyMode;}
                SwitchMode(mode);break;
            }
            case "switch-mode": SwitchMode(LocalData.Text(args,"value"));break;
            case "delay": PrepareDelay(progress,args).GetAwaiter().GetResult()();return Snapshot();
            default:throw new InvalidOperationException("不支持此操作。");
        }
        return Snapshot();
    }
    private static string Name(string value) {value=value.Trim();if(value.Length==0 || value.Length>70 || value.Any(char.IsControl))throw new InvalidOperationException("请输入 1–70 个字符的订阅名称。");return value;}
    private static ProxyNode FindNode(ParsedSource data,string id){return data.Nodes.FirstOrDefault(n=>n.Id==id);}
    private void ChangeNodeGroup(IDictionary<string,object> args){
        var data=Active();var source=Source(model.Source);
        if(LocalData.Text(args,"source")!=source.Id||!args.ContainsKey("revision")||LocalData.Number(args,"revision")!=source.NodeRevision)
            throw new InvalidOperationException("节点列表已更新，请重新编辑分组。");
        var previous=source.NodeGroups;
        var groups=previous==null?new List<NodeGroup>():new List<NodeGroup>(previous);
        string id=LocalData.Text(args,"id");
        int index=groups.FindIndex(group=>group.Id==id);
        if(id.Length>0&&index<0)throw new InvalidOperationException("找不到该分组。");
        switch(LocalData.Text(args,"operation")){
            case "stop-auto":
                if(id==source.ActiveGroup)SelectNode(model.Node);
                return;
            case "delete":
                if(index<0)throw new InvalidOperationException("找不到该分组。");
                groups.RemoveAt(index);
                break;
            case "save":
                if(index<0&&groups.Count>=30)throw new InvalidOperationException("每个订阅最多创建 30 个分组。");
                string name=Name(LocalData.Text(args,"name"));
                if(name=="默认分组"||name.Equals("Default group",StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("默认分组名称已保留。");
                if(groups.Any(group=>group.Id!=id&&string.Equals(group.Name,name,StringComparison.OrdinalIgnoreCase)))
                    throw new InvalidOperationException("已有同名分组。");
                string type=LocalData.Text(args,"type");
                if(type=="")type="manual";
                if(type!="manual"&&type!="auto")throw new InvalidOperationException("不支持此分组类型。");
                object raw;var members=args.TryGetValue("nodes",out raw)?raw as object[]:null;
                if(members==null||members.Length>data.Nodes.Count||members.Any(member=>FindNode(data,member as string)==null))
                    throw new InvalidOperationException("节点列表已更新，请重新编辑分组。");
                int tolerance=0;
                if(type=="auto"&&args.ContainsKey("tolerance")&&(!int.TryParse(LocalData.Text(args,"tolerance"),out tolerance)||tolerance<0||tolerance>5000))
                    throw new InvalidOperationException("切换阈值应为 0–5000 毫秒。");
                var updated=new NodeGroup{Id=index<0?Guid.NewGuid().ToString("N"):id,Name=name,Type=type,Nodes=members.Cast<string>().Distinct().ToArray(),Tolerance=tolerance};
                if(index<0)groups.Add(updated);else groups[index]=updated;
                break;
            default:throw new InvalidOperationException("不支持此操作。");
        }
        var previousActive=source.ActiveGroup;
        SetGroups(source,groups);
        try{Save();}catch{source.NodeGroups=previous;source.ActiveGroup=previousActive;throw;}
    }
    private static void SetGroups(SourceRecord source,List<NodeGroup> groups){
        source.NodeGroups=groups;
        if(groups==null||!groups.Any(g=>g.Id==source.ActiveGroup&&g.Type=="auto"&&g.Nodes.Contains(source.LastNode)))
            source.ActiveGroup=null;
    }
    private static List<NodeGroup> RebaseNodeGroups(List<NodeGroup> groups,ParsedSource before,ParsedSource after){
        if(groups==null||groups.Count==0)return groups;
        var memberIds=new HashSet<string>(groups.SelectMany(group=>group.Nodes));
        var mapped=new Dictionary<string,string>();
        var remaining=new List<ProxyNode>(after.Nodes);
        var oldNodes=before.Nodes.Where(node=>memberIds.Contains(node.Id)).ToArray();
        foreach(var node in oldNodes){
            var match=remaining.FirstOrDefault(candidate=>candidate.Name==node.Name&&Subscription.SameNodeConfig(node,candidate));
            if(match==null)continue;
            mapped.Add(node.Id,match.Id);remaining.Remove(match);
        }
        foreach(var node in oldNodes.Where(node=>!mapped.ContainsKey(node.Id))){
            var matches=remaining.Where(candidate=>Subscription.SameNodeConfig(node,candidate)).Take(2).ToArray();
            if(matches.Length!=1&&before.Nodes.Count(candidate=>candidate.Name==node.Name&&candidate.Kind==node.Kind)==1)
                matches=remaining.Where(candidate=>candidate.Name==node.Name&&candidate.Kind==node.Kind).Take(2).ToArray();
            if(matches.Length!=1)continue;
            mapped.Add(node.Id,matches[0].Id);remaining.Remove(matches[0]);
        }
        return groups.Select(group=>new NodeGroup{Id=group.Id,Name=group.Name,Type=group.Type,Tolerance=group.Tolerance,Nodes=group.Nodes.Where(mapped.ContainsKey).Select(id=>mapped[id]).ToArray()}).ToList();
    }
    private string RememberedNode(SourceRecord source,ParsedSource data){
        var node=FindNode(data,source.LastNode);
        return node==null?DefaultNode(data):node.Id;
    }
    private void SelectSource(SourceRecord source){
        if(source.Id==model.Source)return;
        selectionRevision++;
        Stop();
        string previousSource=model.Source,previousNode=model.Node,remembered=source.LastNode;
        model.Source=source.Id;model.Node=source.LastNode=RememberedNode(source,parsed[source.Id]);
        try{Save();}catch{model.Source=previousSource;model.Node=previousNode;source.LastNode=remembered;throw;}
    }
    internal Task<SubscriptionPreview> PrepareImport(Func<IDictionary<string,object>> read,bool requireName=false){
        if(model.Sources.Count>=20)throw new InvalidOperationException("最多保存 20 个订阅。");
        var proxy=SessionOrSystemProxy();
        return Task.Run(async ()=>{
            var args=read();
            string input=LocalData.Text(args,"input").Trim(),name=LocalData.Text(args,"name").Trim();
            if(requireName||name.Length>0)name=Name(name);
            var url=ImportUrl(input,args);
            var cores=CoreAsset.Catalog.Select(asset=>asset.Id).ToArray();
            var responses=url==null
                ?new[]{new SubscriptionChoice{Result=new SubscriptionResult{Body=input,Data=Subscription.Parse(input)}}}
                :await Task.WhenAll(cores.Select(core=>Task.Run(()=>ProbeSubscription(url,proxy,core))));
            return new SubscriptionPreview{Url=url,Name=name,KeepSingleName=requireName,Choices=cores.Select(core=>Subscription.ChooseCore(core,responses)).ToArray()};
        });
    }
    private SubscriptionChoice ProbeSubscription(string url,IWebProxy proxy,string profile){
        try{return new SubscriptionChoice{Profile=profile,Result=downloadProfile(url,proxy,profile)};}
        catch(InvalidOperationException e){return new SubscriptionChoice{Profile=profile,Error=e.Message};}
    }
    private static string ImportUrl(string input,IDictionary<string,object> args){
        if(!input.StartsWith("https://",StringComparison.OrdinalIgnoreCase)||input.Any(char.IsWhiteSpace)||LocalData.Text(args,"origin")=="file")return null;
        Subscription.HttpUri(input,true);
        return input;
    }
    private void Import(IDictionary<string,object> args){
        string input=LocalData.Text(args,"input").Trim(), name=LocalData.Text(args,"name").Trim();
        var url=ImportUrl(input,args);
        var fetched=url==null?new SubscriptionResult{Body=input,Data=Subscription.Parse(input)}:download(url,SessionOrSystemProxy(),null);
        CommitImport(new[]{new SubscriptionChoice{Result=fetched}},url,name);
    }
    internal void CommitPreview(SubscriptionPreview preview,object[] selected){
        if(selected==null||selected.Length==0)throw new InvalidOperationException("请至少选择一个可导入的内核。");
        var choices=preview.Choices.Where(choice=>choice.Result!=null&&selected.Contains(choice.Core)).ToArray();
        if(choices.Length!=selected.Length)throw new InvalidOperationException("请选择预览中可导入的内核。");
        CommitImport(choices,preview.Url,preview.Name,preview.KeepSingleName);
    }
    private void CommitImport(SubscriptionChoice[] choices,string url,string name,bool keepSingleName=false){
        if(model.Sources.Count+choices.Length>20)throw new InvalidOperationException("最多保存 20 个订阅。");
        var baseName=name.Length==0?"订阅 "+(model.Sources.Count+1):Name(name);
        var additions=choices.Select(choice=>{
            var result=choice.Result;
            var suffix=choice.Core!=null&&(!keepSingleName||choices.Length>1)?" · "+choice.Core:"";
            int end=Math.Min(baseName.Length,70-suffix.Length);
            if(end>0&&char.IsHighSurrogate(baseName[end-1]))end--;
            return new SourceRecord{Body=result.Body,Url=url,Quota=result.Quota,Name=baseName.Substring(0,end)+suffix,
                Id=Guid.NewGuid().ToString("N"),ImportCore=choice.Core,RequestProfile=choice.Profile,ImportFormat=choice.Core==null?null:result.Data.Format};
        }).ToArray();
        var previousSource=model.Source;var previousNode=model.Node;
        if(model.Sources.Count==0){model.Source=additions[0].Id;model.Node=additions[0].LastNode=DefaultNode(choices[0].Result.Data);}
        model.Sources.AddRange(additions);
        for(int i=0;i<additions.Length;i++)parsed.Add(additions[i].Id,choices[i].Result.Data);
        try{Save();}catch{
            foreach(var source in additions){model.Sources.Remove(source);parsed.Remove(source.Id);}
            model.Source=previousSource;model.Node=previousNode;throw;
        }
        subscriptionRevision++;
    }
    internal void RecordImportResult(Exception failure=null){log.Write(failure==null?"导入订阅完成":"导入订阅失败",failure);}
    private void Update(SourceRecord source,string newUrl) {
        string url=newUrl??source.Url;
        if(string.IsNullOrEmpty(url))throw new InvalidOperationException("请输入新的 HTTPS 订阅链接。");
        ApplyUpdate(source,url,FetchSubscription(url,SessionOrSystemProxy(),source.Override,source.ImportCore,source.ImportFormat,source.RequestProfile));
    }
    private SubscriptionResult FetchSubscription(string url,IWebProxy proxy,string patch,string core,string format,string profile){
        if(string.IsNullOrEmpty(core))return download(url,proxy,patch);
        // A file import has no request profile until the user supplies a link.
        var result=downloadProfile(url,proxy,profile??core);
        result.Data=Subscription.ImportedData(result.Data,core,format,patch);
        return result;
    }
    private long NextRefresh(int hours){return hours==0?0:utcNow().AddHours(hours).Ticks;}
    private void SetRefreshInterval(SourceRecord source,string value) {
        if(source.Url==null)throw new InvalidOperationException("只有网络订阅支持自动更新。");
        int hours;
        if(!int.TryParse(value.Trim(),NumberStyles.None,CultureInfo.InvariantCulture,out hours)||hours<0||hours>MaxRefreshHours)
            throw new InvalidOperationException("请输入 0–720 之间的整数小时，0 表示关闭。");
        int previous=source.RefreshHours;long previousDue=source.NextRefreshUtcTicks;
        source.RefreshHours=hours;source.NextRefreshUtcTicks=NextRefresh(hours);
        try{Save();}catch{source.RefreshHours=previous;source.NextRefreshUtcTicks=previousDue;throw;}
        source.RefreshRevision++;source.AutoRefreshFailed=false;subscriptionRevision++;
    }
    // Start on the serialized UI dispatcher. Fetch without holding it, then commit back on it.
    internal Task<Action> FetchDueSubscription() {
        long now=utcNow().Ticks;
        var source=model.Sources.Where(s=>s.Url!=null&&s.RefreshHours>0&&s.NextRefreshUtcTicks<=now)
            .OrderBy(s=>s.NextRefreshUtcTicks).FirstOrDefault();
        if(source==null)return null;
        var url=source.Url;var patch=source.Override;var revision=source.RefreshRevision;var proxy=SessionOrSystemProxy();
        var core=source.ImportCore;var format=source.ImportFormat;var profile=source.RequestProfile;
        return Task.Run<Action>(()=>{
            SubscriptionResult result=null;Exception failure=null;
            try{result=FetchSubscription(url,proxy,patch,core,format,profile);}catch(Exception e){failure=e;}
            return ()=>{
                if(!model.Sources.Contains(source)||source.RefreshRevision!=revision)return;
                if(failure==null)try{ApplyUpdate(source,url,result);}catch(Exception e){failure=e;}
                if(failure==null){log.Write("订阅自动更新完成");return;}
                source.NextRefreshUtcTicks=NextRefresh(source.RefreshHours);
                source.AutoRefreshFailed=true;subscriptionRevision++;
                log.Write("订阅自动更新失败",failure);
                try{Save();}catch(Exception e){log.Write("未能保存下次订阅更新时间",e);}
            };
        });
    }
    private void ApplyUpdate(SourceRecord source,string url,SubscriptionResult fetched) {
        string body=fetched.Body;var data=fetched.Data;
        bool nodesChanged=source.Body!=body;
        bool activeRefresh=nodesChanged&&source.Id==model.Source;
        var liveNode=activeRefresh&&session!=null?runningNode:null;
        ProxyNode equivalent=null;
        string previousBody=source.Body,previousUrl=source.Url,previousNode=model.Node,remembered=source.LastNode;var previousQuota=source.Quota;
        long previousDue=source.NextRefreshUtcTicks;var previousGroups=source.NodeGroups;
        if(nodesChanged&&(activeRefresh||remembered!=null)){
            // FP IDs are positional. Check the endpoint configuration, not the list order or display name.
            var selected=FindNode(parsed[source.Id],activeRefresh?model.Node:remembered);
            var previous=liveNode??selected;
            if(previous!=null)equivalent=data.Nodes.FirstOrDefault(n=>n.Name==(selected??previous).Name&&Subscription.SameNodeConfig(n,previous))
                ??data.Nodes.FirstOrDefault(n=>Subscription.SameNodeConfig(n,previous));
            var named=selected??previous;
            var match=equivalent??(named==null?null:data.Nodes.FirstOrDefault(n=>n.Name==named.Name&&n.Kind==named.Kind));
            source.LastNode=match==null?DefaultNode(data):match.Id;
            if(activeRefresh)model.Node=source.LastNode;
        }
        var previousActive=source.ActiveGroup;
        if(nodesChanged)SetGroups(source,RebaseNodeGroups(previousGroups,parsed[source.Id],data));
        source.Body=body;source.Url=url;source.Quota=fetched.Quota;source.NextRefreshUtcTicks=NextRefresh(source.RefreshHours);
        try{Save();}catch{source.Body=previousBody;source.Url=previousUrl;source.Quota=previousQuota;source.NextRefreshUtcTicks=previousDue;source.LastNode=remembered;source.NodeGroups=previousGroups;source.ActiveGroup=previousActive;model.Node=previousNode;throw;}
        if(nodesChanged){
            parsed[source.Id]=data;delays.Remove(source.Id);source.NodeRevision++;
        }
        source.RefreshRevision++;source.AutoRefreshFailed=false;subscriptionRevision++;
        if(liveNode==null)return;
        if(equivalent==null){
            // Commit first: failed downloads or writes must not disconnect a working session.
            try{Stop();warning="";}
            catch(Exception e){warning="未能自动恢复系统代理。请检查 Windows 系统代理设置。";log.Write("订阅更新后停止代理时发生错误",e);}
            subscriptionDisconnectRevision++;
            log.Write("当前节点已变更或移除，已停止代理");
        }else if(liveNode.Id==equivalent.Id&&runningSource.Nodes.Count==data.Nodes.Count&&
            runningSource.Nodes.Zip(data.Nodes,(a,b)=>a.Id==b.Id&&Subscription.SameNodeConfig(a,b)).All(equal=>equal)){
            // All IDs still refer to the same configs, so the live selector can safely use the new list.
            runningSource=data;runningNode=equivalent;
        }
    }
    private void SaveYamlCopy(SourceRecord source,string body){
        if(model.Sources.Count>=20)throw new InvalidOperationException("最多保存 20 个订阅。");
        if(parsed[source.Id].Nodes[0].Data==null)throw new InvalidOperationException("原生 JSON 订阅不支持 YAML 编辑。");
        var data=Subscription.ParseEditedYaml(body);
        const string suffix="（本地副本）";
        int end=Math.Min(source.Name.Length,70-suffix.Length);
        if(end>0&&char.IsHighSurrogate(source.Name[end-1]))end--;
        var copy=new SourceRecord{Id=Guid.NewGuid().ToString("N"),Name=source.Name.Substring(0,end)+suffix,Body=body};
        model.Sources.Add(copy);parsed.Add(copy.Id,data);
        try{Save();}catch{model.Sources.Remove(copy);parsed.Remove(copy.Id);throw;}
    }
    private void SaveOverride(SourceRecord source,string body){
        if(source.Id==model.Source&&session!=null)throw new InvalidOperationException("请先关闭当前代理，再修改正在使用的订阅。");
        var data=Subscription.WithOverride(source.Body,body,source.ImportCore,source.ImportFormat);
        var previous=source.Override;var node=model.Node;var remembered=source.LastNode;var previousGroups=source.NodeGroups;
        source.Override=string.IsNullOrWhiteSpace(body)?null:body;
        bool active=source.Id==model.Source;
        if(active||remembered!=null){
            var selected=FindNode(parsed[source.Id],active?node:remembered);
            var match=selected==null?null:data.Nodes.FirstOrDefault(n=>n.Name==selected.Name&&Subscription.SameNodeConfig(n,selected))
                ??data.Nodes.FirstOrDefault(n=>Subscription.SameNodeConfig(n,selected))
                ??data.Nodes.FirstOrDefault(n=>n.Name==selected.Name&&n.Kind==selected.Kind);
            source.LastNode=match==null?DefaultNode(data):match.Id;
            if(active)model.Node=source.LastNode;
        }
        var previousActive=source.ActiveGroup;
        SetGroups(source,RebaseNodeGroups(previousGroups,parsed[source.Id],data));
        try{Save();}catch{source.Override=previous;source.LastNode=remembered;source.NodeGroups=previousGroups;source.ActiveGroup=previousActive;model.Node=node;throw;}
        parsed[source.Id]=data;delays.Remove(source.Id);source.RefreshRevision++;source.NodeRevision++;
    }
    private string CorePath(string id) {
        var asset=CoreAsset.Pick(id);
        var folder=Path.Combine(cores,id);
        var path=Path.Combine(folder,asset.Exe);
        return File.Exists(path)&&(id!="sing-box"||File.Exists(Path.Combine(folder,"libcronet.dll")))?path:"";
    }
    private string Engine(ProxyNode node) {
        if(node.Engine==null)return "Mihomo";
        if(node.V2Compatible&&((model.Preferred=="V2Fly"&&CorePath("V2Fly").Length>0)||CorePath("Xray").Length==0&&CorePath("V2Fly").Length>0))return "V2Fly";
        return node.Engine;
    }
    private string DefaultNode(ParsedSource source) {
        return (source.Nodes.FirstOrDefault(x=>CorePath("Mihomo").Length>0&&CorePath(Engine(x)).Length>0)??source.Nodes[0]).Id;
    }
    private IWebProxy SessionOrSystemProxy(){return session==null?WebRequest.GetSystemWebProxy():session.Proxy;}
    private const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    private static string LaunchCommand(){return "\""+System.Reflection.Assembly.GetEntryAssembly().Location+"\"";}
    private bool StartupEnabled(){
        if(!allowStartup)return false;
        try{using(var k=Registry.CurrentUser.OpenSubKey(RunKey))return k!=null&&string.Equals(k.GetValue("FlowPivot") as string,LaunchCommand(),StringComparison.OrdinalIgnoreCase);}catch(Exception){return false;}
    }
    private void Startup(bool value){
        if(!allowStartup)throw new InvalidOperationException("测试模式不能修改开机启动。");
        using(var k=Registry.CurrentUser.CreateSubKey(RunKey)){
            if(value)k.SetValue("FlowPivot",LaunchCommand(),RegistryValueKind.String);
            else if(string.Equals(k.GetValue("FlowPivot") as string,LaunchCommand(),StringComparison.OrdinalIgnoreCase))k.DeleteValue("FlowPivot",false);
        }
    }
    internal static bool Elevated(){
        using(var user=WindowsIdentity.GetCurrent())return new WindowsPrincipal(user).IsInRole(WindowsBuiltInRole.Administrator);
    }
    private static void ValidateMode(string mode){
        if(mode!="system"&&mode!="tun")throw new InvalidOperationException("不支持该代理模式。");
    }
    private void SaveProxyMode(string mode){
        ValidateMode(mode);
        if(mode==PreferredProxyMode)return;
        try{ProxyModePreference.Write(root,mode);}
        catch(Exception error){
            if(!DiagnosticsLog.IsFileError(error)&&!(error is System.Security.Cryptography.CryptographicException))throw;
            throw new InvalidOperationException("无法保存代理模式。请检查本地配置读写权限。",error);
        }
        PreferredProxyMode=mode;
    }
    private void EnableSystemProxy(string mode){
        if(mode!="system"||!changeSystemProxy)return;
        system.Enable("127.0.0.1:"+session.Port);
        ownsSystem=true;
    }
    private void RestoreSystemProxy(){
        if(!ownsSystem)return;
        system.Recover();
        ownsSystem=false;
    }
    private void Start(string mode) {
        ValidateMode(mode);
        if(session!=null)throw new InvalidOperationException("代理已启动。");
        var picked=Selectable();var data=Active();
        var engine=ValidateEngine(data.Nodes.Single(n=>n.Id==picked),mode);
        OpenSession(data,picked,engine,mode);
        try {
            EnableSystemProxy(mode);
            SaveProxyMode(mode);
            baseUp=baseDown=priorUp=priorDown=rateUp=rateDown=totalUp=totalDown=0;rates.Restart();uptime.Restart();warning="";
        } catch {Stop();throw;}
    }
    private void SwitchMode(string mode) {
        ValidateMode(mode);
        if(session==null)throw new InvalidOperationException("代理已关闭。");
        if(mode==activeMode)return;

        var source=runningSource;var node=runningNode;
        string previousMode=activeMode, previousEngine=activeEngine;
        var engine=ValidateEngine(node,mode);
        if(mode=="tun")MihomoSession.CheckTunAvailable();

        // Keep the current core running if Windows will not release its proxy settings.
        RestoreSystemProxy();
        bool systemEnableAttempted=false;
        try {
            CloseSession();
            if(previousMode=="tun")MihomoSession.WaitForTunRelease();
            OpenSession(source,node.Id,engine,mode);
            systemEnableAttempted=mode=="system"&&changeSystemProxy;
            EnableSystemProxy(mode);
            SaveProxyMode(mode);
            warning="";
        }catch(Exception error){
            var tunError=error as TunStartupException;
            try {
                CloseSession();
                if(mode=="tun")MihomoSession.WaitForTunRelease();
                if(systemEnableAttempted)system.Recover();
                OpenSession(source,node.Id,previousEngine,previousMode);
                EnableSystemProxy(previousMode);
            }catch(Exception restoreError){
                log.Write("恢复原代理模式失败",restoreError);
                try{Stop();}catch(Exception cleanupError){log.Write("切换代理模式后清理失败",cleanupError);}
                warning=tunError==null?"代理模式切换失败，未能恢复原连接。":tunError.Rollback(false);
                throw new InvalidOperationException(warning,error);
            }
            warning=tunError==null?"代理模式切换失败，已恢复原连接。":tunError.Rollback(true);
            throw new InvalidOperationException(warning,error);
        }
    }
    private string ValidateEngine(ProxyNode node,string mode){
        var engine=Engine(node);
        if(CorePath("Mihomo").Length==0||CorePath(engine).Length==0)throw new InvalidOperationException("内置核心缺失，请重新安装或完整解压 ZPN。");
        if(mode=="tun"&&!Elevated())throw new InvalidOperationException("本次启动未获管理员授权。请从托盘退出 ZPN，再打开并允许授权。");
        if(mode=="tun"&&engine!="Mihomo")throw new InvalidOperationException("TUN 仅支持原生 Mihomo 节点。");
        if(mode=="tun"&&!MihomoSession.IsPinned(CorePath("Mihomo")))throw new InvalidOperationException("TUN 仅允许使用客户端固定校验版 Mihomo。请重新安装或完整解压 ZPN。");
        return engine;
    }
    private void OpenSession(ParsedSource data,string id,string engine,string mode){
        Func<MihomoSession> open=()=>new MihomoSession(CorePath("Mihomo"),root,data,id,engine,CorePath(engine),mode=="tun",model.LocalProxyPort,model.DomainRoutes);
        session=mode=="tun"?TunStartup.Open(open,()=>MihomoSession.PrepareTunRetry(model.LocalProxyPort),log):open();
        runningSource=data;runningNode=data.Nodes.Single(n=>n.Id==id);
        activeMode=mode;activeEngine=engine;
        Interlocked.Increment(ref proxyRevision);
    }
    private void ChangeDomainRoute(IDictionary<string,object> args){
        string id=LocalData.Text(args,"id"), operation=LocalData.Text(args,"operation");
        var next=new List<DomainRoute>(model.DomainRoutes);
        int index=id.Length==0?-1:next.FindIndex(r=>r.Id==id);
        if(id.Length!=0&&index<0)throw new InvalidOperationException("找不到此分流规则。");
        if(operation=="delete"&&index>=0)next.RemoveAt(index);
        else if(operation=="save"){
            string kind=LocalData.Text(args,"kind"), pattern=LocalData.Text(args,"pattern").Trim(), value=LocalData.Text(args,"value");
            if(!TargetRouting.ValidRoute(value))throw new InvalidOperationException("不支持此走向。");
            if(!TargetRouting.NormalizeRule(ref kind,ref pattern))throw new InvalidOperationException(kind=="process"
                ?"请输入连接页显示的进程名称，例如 WeChatAppEx.exe。"
                :"无效或不支持的匹配内容。请输入域名、基础正则或不带端口的 IP。");
            string match=TargetRouting.MatchKey(kind,pattern);
            if(next.Any(r=>r.Id!=id&&TargetRouting.MatchKey(r.Kind,r.Pattern)==match))throw new InvalidOperationException("已有相同的分流规则，请编辑原规则。");
            if(kind=="regex"&&next.Count(r=>r.Id!=id&&r.Kind=="regex")>=TargetRouting.RegexLimit)
                throw new InvalidOperationException("最多保存 32 条正则规则。");
            var rule=new DomainRoute{Id=index<0?Guid.NewGuid().ToString("N"):id,Kind=kind,Pattern=pattern,Value=value};
            if(index<0){
                if(next.Count>=TargetRouting.Limit)throw new InvalidOperationException("最多保存 160 条分流规则。");
                next.Add(rule);
            }else next[index]=rule;
        }else throw new InvalidOperationException("不支持此操作。");
        SaveRoutes(TargetRouting.LoadDomainRoutes(next));
    }
    private void SaveRoutes(List<DomainRoute> domains){
        var previousDomains=model.DomainRoutes;
        try{
            if(session!=null){
                Interlocked.Increment(ref proxyRevision);
                session.ApplyRoutes(domains);
            }
            model.DomainRoutes=domains;Save();
        }catch(Exception){
            model.DomainRoutes=previousDomains;
            if(session!=null){
                try{session.ApplyRoutes(previousDomains);}
                catch(Exception){
                    Stop();
                    warning="修改走向失败，代理已停止。";
                    throw new InvalidOperationException(warning);
                }
            }
            throw new InvalidOperationException("未能保存走向，原规则未更改。");
        }
    }
    private void SelectNode(string id,string groupId=null){
        var source=Source(model.Source);
        var previous=source.ActiveGroup;
        selectionRevision++;
        source.ActiveGroup=groupId;
        try{ApplySelection(id,previous!=groupId);}
        catch{source.ActiveGroup=previous;throw;}
    }
    private void ApplySelection(string id,bool groupChanged){
        var data=Active();var next=data.Nodes.Find(n=>n.Id==id);
        if(next==null)throw new InvalidOperationException("找不到该节点。");
        var source=Source(model.Source);var remembered=source.LastNode;
        var previous=model.Node;
        if(id==previous&&(session==null||Subscription.SameNodeConfig(next,runningNode))){
            if(groupChanged)Save();
            return;
        }
        if(session==null){model.Node=source.LastNode=id;try{Save();}catch{model.Node=previous;source.LastNode=remembered;throw;}return;}
        var mode=activeMode;var previousEngine=activeEngine;var oldSource=runningSource;var oldNode=runningNode;
        var engine=ValidateEngine(next,mode);
        bool live=oldSource==data&&session.CanSelect&&next.Native==null;
        try{
            if(live){
                Interlocked.Increment(ref proxyRevision);
                session.Select(id);runningNode=next;
            }
            else{CloseSession();OpenSession(data,id,engine,mode);}
            model.Node=source.LastNode=id;Save();warning="";
        }catch(Exception cause){
            log.Write("切换节点未完成，正在恢复原连接",cause);
            model.Node=previous;source.LastNode=remembered;
            try{
                if(live&&session!=null&&session.Alive){session.Select(oldNode.Id);runningNode=oldNode;}
                else{CloseSession();OpenSession(oldSource,oldNode.Id,previousEngine,mode);}
            }catch(Exception){
                Stop();warning="节点切换失败，未能恢复原连接。";
                throw new InvalidOperationException(warning);
            }
            throw new InvalidOperationException("节点切换失败，已保留原连接。",cause);
        }
    }
    private void Track(IDictionary<string,object> stats){
        history.Record(stats,runningSource,utcNow().ToLocalTime(),!model.PauseTrafficHistory);
    }
    internal void RecordHistoryError(Exception e){log.Write("采集流量统计失败",e);}
    internal void SampleHistory(){
        if(session!=null&&session.Alive)Track(session.Get("/connections",1000));
    }
    private void CloseSession(){
        if(session!=null){
            Interlocked.Increment(ref proxyRevision);
            try{if(session.Alive){var stats=session.Get("/connections",1000);Track(stats);totalUp=baseUp+LocalData.Number(stats,"uploadTotal");totalDown=baseDown+LocalData.Number(stats,"downloadTotal");}}catch(WebException){}catch(IOException){}
            finally{
                var old=session;session=null;old.Dispose();
                // A different process may have taken the port. Do not disturb it
                // or skip cleanup. The next start still reserves the exact port.
                try{old.WaitForPortRelease();}
                catch(System.Net.Sockets.SocketException e){log.Write("停止后本机代理端口仍不可用",e);}
            }
        }
        runningSource=null;runningNode=null;history.ResetSession();
        priorUp=baseUp=totalUp;priorDown=baseDown=totalDown;rateUp=rateDown=0;rates.Restart();
    }
    private void Stop() {
        try {RestoreSystemProxy();}
        finally {CloseSession();}
    }
    private string SelectableName(ParsedSource nodes){
        var selected=nodes==null?null:nodes.Nodes.FirstOrDefault(n=>n.Id==model.Node);
        return selected==null?runningNode.Name:selected.Name;
    }
    private object Snapshot(IDictionary<string,object> request=null) {
        long up=totalUp,down=totalDown;
        var rows=new List<object>();var direct=0;var routed=0;
        if(session!=null)try {
            var connections=session.Get("/connections");
            Track(connections);
            totalUp=up=baseUp+LocalData.Number(connections,"uploadTotal");totalDown=down=baseDown+LocalData.Number(connections,"downloadTotal");
            var elapsed=rates.Elapsed.TotalSeconds;
            if(elapsed>=0.5){rateUp=(long)(Math.Max(0,up-priorUp)/elapsed);rateDown=(long)(Math.Max(0,down-priorDown)/elapsed);priorUp=up;priorDown=down;rates.Restart();}
            foreach(var connection in LocalData.Rows(connections,"connections")) {
                var meta=LocalData.Obj(connection,"metadata");var host=LocalData.Text(meta,"host");
                if(host.Length==0)host=LocalData.Text(meta,"destinationIP");
                string destinationPort=LocalData.Text(meta,"destinationPort");
                if(destinationPort.Length>0)host=(host.Contains(":")?"["+host+"]":host)+":"+destinationPort;
                object value;var chain=connection.TryGetValue("chains",out value)?value as object[]:null;
                bool isDirect=chain!=null && chain.Contains("DIRECT");if(isDirect)direct++;else routed++;
                Guid connectionId;
                var id=LocalData.Text(connection,"id");
                if(rows.Count<200&&Guid.TryParseExact(id,"D",out connectionId))
                {
                    rows.Add(new{id,host,route=isDirect?"直连":"规则代理",rule=LocalData.Text(connection,"rule"),
                        network=LocalData.Text(meta,"network"),process=LocalData.Text(meta,"process"),started=LocalData.Text(connection,"start"),
                        up=LocalData.Number(connection,"upload"),down=LocalData.Number(connection,"download")});
                }
            }
        }catch(WebException){warning="暂时无法读取内核连接统计。";}
        string period=LocalData.Text(request,"period");
        object usage=period=="day"||period=="week"||period=="month"
            ?history.Report(period,(int)LocalData.Number(request,"offset"),utcNow().ToLocalTime(),!model.PauseTrafficHistory):null;
        ParsedSource nodes=null; if(model.Source!=null)parsed.TryGetValue(model.Source,out nodes);
        Dictionary<string,DelayReading> nodeDelays=null;if(model.Source!=null)delays.TryGetValue(model.Source,out nodeDelays);
        return new { appVersion=AppUpdate.Version, online=session!=null, system=ownsSystem, canTun=Elevated(), mode=activeMode, proxyMode=PreferredProxyMode, engine=session==null?null:activeEngine, port=session==null?0:session.Port, localProxyPort=model.LocalProxyPort, warning, autoStart=StartupEnabled(), closeToTray=CloseToTray, delayUrl=model.DelayUrl??DefaultDelayUrl, preferred=model.Preferred??"Xray",
            uptimeSeconds=session==null?0:(long)uptime.Elapsed.TotalSeconds,appMemory=Environment.WorkingSet,coreMemory=session==null?0:session.WorkingBytes,
            runningNodeName=runningNode==null?null:SelectableName(nodes), subscriptionDisconnectRevision, subscriptionRevision,
            nodeRevision=nodes==null?0:Source(model.Source).NodeRevision,delayRevision,proxyRevision,
            autoDelayMinutes=model.AutoDelayMinutes,autoDelayRunning=AutoDelayRunning,
            nodeGroups=nodes==null?null:Source(model.Source).NodeGroups,
            activeGroup=nodes==null?null:Source(model.Source).ActiveGroup,
            cores=CoreAsset.Catalog.Select(c=>new{id=c.Id,version=CorePath(c.Id).Length>0?c.Version:""}).ToArray(), sources=model.Sources.Select(x=>new{ id=x.Id,name=x.Name,core=x.ImportCore,format=parsed[x.Id].Format,count=parsed[x.Id].Nodes.Count,skipped=parsed[x.Id].Skipped,refreshable=!string.IsNullOrEmpty(x.Url),refreshHours=x.RefreshHours,nextRefresh=x.RefreshHours>0?new DateTime(x.NextRefreshUtcTicks,DateTimeKind.Utc).ToString("o",CultureInfo.InvariantCulture):null,autoRefreshFailed=x.AutoRefreshFailed,yaml=parsed[x.Id].Nodes[0].Data!=null,quota=x.Quota==null?null:new{total=x.Quota.Total,used=x.Quota.Used,remaining=x.Quota.Remaining} }).ToArray(),
            source=model.Source,node=model.Node,nodes=nodes==null?null:nodes.Nodes.Select(x=>new{id=x.Id,name=x.Name,kind=x.Kind,engine=Engine(x),ready=CorePath("Mihomo").Length>0&&CorePath(Engine(x)).Length>0,delay=nodeDelays!=null && nodeDelays.ContainsKey(x.Id)?nodeDelays[x.Id].Value:null}).ToArray(),
            usage,traffic=new{up,down,rateUp,rateDown}, connections=new{direct,routed,total=direct+routed,rows},
            domainRoutes=model.DomainRoutes.Select(r=>new{id=r.Id,kind=r.Kind,pattern=r.Pattern,value=r.Value}).ToArray() };
    }
    private sealed class DelayReading {
        internal readonly long Sequence;
        internal readonly object Value;
        internal DelayReading(long sequence,object value){Sequence=sequence;Value=value;}
    }
    private sealed class SingleDelayProbe {
        internal readonly ParsedSource Data;
        internal readonly Uri Target;
        internal readonly string Preferred, NodeId;
        internal readonly Task<IDictionary<string,object>> Results;

        internal SingleDelayProbe(ParsedSource data,Uri target,string preferred,string nodeId,Task<IDictionary<string,object>> results){
            Data=data;Target=target;Preferred=preferred;NodeId=nodeId;Results=results;
        }
    }
    internal Task<Func<bool>> PrepareDelay(Action<object> progress,IDictionary<string,object> args=null) {
        var data=Active();var source=Source(model.Source);int revision=source.NodeRevision;
        bool single=args!=null&&args.ContainsKey("id");
        if(args!=null&&(single||args.ContainsKey("source")||args.ContainsKey("group"))&&
            (LocalData.Text(args,"source")!=source.Id||!args.ContainsKey("revision")||LocalData.Number(args,"revision")!=revision))
            throw new InvalidOperationException("节点列表已更新，请重新测速。");
        var node=single?FindNode(data,LocalData.Text(args,"id")):null;
        if(single&&node==null)throw new InvalidOperationException("找不到该节点。");
        string groupId=LocalData.Text(args,"group");
        var group=groupId.Length==0||source.NodeGroups==null?null:source.NodeGroups.Find(g=>g.Id==groupId);
        if(groupId.Length>0&&(group==null||single))throw new InvalidOperationException("找不到该分组。");
        bool auto=args!=null&&args.ContainsKey("auto")&&object.Equals(args["auto"],true);
        if(auto&&(group==null||group.Type!="auto"))throw new InvalidOperationException("不支持此分组类型。");
        // Only a full round or a test of the active group may update its route.
        var strategy=auto?group:single||source.ActiveGroup==null||source.NodeGroups==null?null:
            source.NodeGroups.Find(g=>g.Id==source.ActiveGroup&&g.Type=="auto"&&(group==null||group==g));
        var initialSelection=selectionRevision;
        var members=group==null?null:new HashSet<string>(group.Nodes);
        string url=model.DelayUrl??DefaultDelayUrl, preferred=model.Preferred;
        var target=Subscription.HttpUri(url,false);
        bool native=data.Nodes[0].Native!=null;
        var batch=single?new[]{node}:data.Nodes.Where(n=>members==null||members.Contains(n.Id)).ToArray();
        if(batch.Length==0)throw new InvalidOperationException("这个分组还没有节点。");
        var paths=native?batch.ToDictionary(n=>n.Id,n=>{string engine=Engine(n);return Tuple.Create(engine,CorePath(engine));}):null;
        string mihomo=CorePath("Mihomo");
        var active=singleDelay;
        var shared=!single&&active!=null&&active.Data==data&&active.Target.Equals(target)&&active.Preferred==preferred&&
            !active.Results.IsFaulted&&batch.Any(n=>n.Id==active.NodeId)?active:null;
        // Reserve a probe slot even when a single test starts after the batch.
        int reserved=single?0:1;
        long sequence=++delaySequence;
        string selected=model.Node;
        int connectionRevision=proxyRevision;
        var measurement=Task.Run(()=>MeasureDelay(mihomo,root,data,batch,paths,target,progress,shared,reserved));
        var own=single?new SingleDelayProbe(data,target,preferred,node.Id,measurement):null;
        if(own!=null)singleDelay=own;
        return CompleteDelay(measurement,result=>{
            if(own!=null&&singleDelay==own)singleDelay=null;
            // UI/service dispatcher: reject old positional IDs or a changed measurement setup.
            if(!model.Sources.Contains(source)||source.NodeRevision!=revision||url!=(model.DelayUrl??DefaultDelayUrl)||preferred!=model.Preferred)
                return false;
            Dictionary<string,DelayReading> saved;
            if(!delays.TryGetValue(source.Id,out saved))delays[source.Id]=saved=new Dictionary<string,DelayReading>();
            foreach(var item in result){
                DelayReading previous;
                if(!saved.TryGetValue(item.Key,out previous)||previous.Sequence<sequence)
                    saved[item.Key]=new DelayReading(sequence,item.Value);
            }
            delayRevision++;
            if(strategy!=null){
                if(model.Source!=source.Id||model.Node!=selected||connectionRevision!=proxyRevision||
                    selectionRevision!=initialSelection||!source.NodeGroups.Contains(strategy)){
                    if(progress!=null)progress(new {autoSkipped=true});
                }else{
                    bool tun=(session==null?PreferredProxyMode:activeMode)=="tun";
                    var allowed=new HashSet<string>(strategy.Nodes);
                    var candidates=batch.Where(n=>allowed.Contains(n.Id)&&(!tun||Engine(n)=="Mihomo")&&CorePath(Engine(n)).Length>0)
                        .Select(n=>new {Node=n,Ms=MeasuredDelay(result[n.Id])})
                        .Where(n=>n.Ms>0).ToList();
                    var best=candidates.OrderBy(n=>n.Ms).ThenByDescending(n=>n.Node.Id==selected).FirstOrDefault();
                    var current=candidates.Find(n=>n.Node.Id==selected);
                    if(best!=null&&current!=null&&source.ActiveGroup==strategy.Id&&KeepGroupNode(current.Ms,best.Ms,strategy.Tolerance))
                        best=current;
                    if(best!=null)SelectNode(best.Node.Id,strategy.Id);
                    if(progress!=null)progress(new {autoSelected=best==null?null:best.Node.Id});
                }
            }
            return true;
        });
    }
    private sealed class FallbackDelay {
        public long ms {get;set;}
        public string fallbackHost {get;set;}
    }
    private static long MeasuredDelay(object result){
        if(result is long)return (long)result;
        var alternate=result as FallbackDelay;
        return alternate==null?0:alternate.ms;
    }
    internal static bool KeepGroupNode(long current,long best,int tolerance){
        return current>0 && current-best<tolerance;
    }
    private static async Task<Func<bool>> CompleteDelay(Task<IDictionary<string,object>> measurement,Func<IDictionary<string,object>,bool> apply){
        var result=await measurement.ConfigureAwait(false);
        return ()=>apply(result);
    }
    private static async Task<IDictionary<string,object>> MeasureDelay(string mihomo,string root,ParsedSource data,ProxyNode[] batch,
        Dictionary<string,Tuple<string,string>> paths,Uri target,Action<object> progress,SingleDelayProbe shared,int reserved) {
        if(progress!=null)progress(new {ids=batch.Select(n=>n.Id).ToArray()});
        if(shared==null)return MeasureBatch(mihomo,root,data,batch,paths,target,progress,reserved);

        // The pending single probe contributes one result to the batch while other nodes are measured.
        var remaining=batch.Where(n=>n.Id!=shared.NodeId).ToArray();
        var others=Task.Run(()=>MeasureBatch(mihomo,root,data,remaining,paths,target,progress,reserved));
        object delay;
        try{delay=(await shared.Results.ConfigureAwait(false))[shared.NodeId];}
        catch(Exception){delay="failed";}
        if(progress!=null)progress(new {id=shared.NodeId,delay});
        var result=await others.ConfigureAwait(false);
        result.Add(shared.NodeId,delay);
        return result;
    }
    internal void RecordDelayResult(Exception failure=null){log.Write(failure==null?"节点测速完成":"节点测速失败",failure);}
    internal static object ProbeLatency(Uri target,Func<Uri,int,bool,long> probe){
        bool useFallback=target.AbsoluteUri==DefaultDelayUrl;
        var clock=Stopwatch.StartNew();
        try{
            var measured=probe(target,useFallback?6000:MihomoSession.DelayTimeout,useFallback);
            if(measured>0)return measured;
        }catch(WebException){}
        if(!useFallback)return "failed";

        // The default endpoints share one timeout budget per node.
        int remaining=MihomoSession.DelayTimeout-(int)clock.ElapsedMilliseconds;
        if(remaining<=0)return "failed";
        try{
            var measured=probe(FallbackDelayTarget,remaining,true);
            if(measured>0)return new FallbackDelay{ms=measured,fallbackHost=FallbackDelayTarget.Host};
        }catch(WebException){}
        return "failed";
    }
    private static IDictionary<string,object> MeasureBatch(string mihomo,string root,ParsedSource data,ProxyNode[] batch,
        Dictionary<string,Tuple<string,string>> paths,Uri target,Action<object> progress,int reserved) {
        var result=new System.Collections.Concurrent.ConcurrentDictionary<string,object>();
        if(batch.Length==0)return result;
        Action<string,object> finish=(id,delay)=>{
            result[id]=delay;
            if(progress!=null)progress(new {id,delay});
        };
        if(paths!=null){
            // Each native node needs an isolated upstream process.
            Parallel.ForEach(batch,new ParallelOptions{MaxDegreeOfParallelism=4-reserved},n=>{
                var core=paths[n.Id];object delay="failed";
                if(core.Item2.Length==0||mihomo.Length==0){finish(n.Id,"missing");return;}
                try{
                    using(var probe=new MihomoSession(mihomo,root,data,n.Id,core.Item1,core.Item2,latencyProbe:true))
                        delay=ProbeLatency(target,(url,timeout,expected)=>probe.Delay(n.Id,url,timeout,expected));
                }catch(Exception e){if(!(e is WebException||e is InvalidOperationException||e is IOException))throw;}
                finish(n.Id,delay);
            });
        } else {
            // An isolated ephemeral listener never shares the main connection,
            // its fixed port, system proxy, or TUN.
            using(var probe=new MihomoSession(mihomo,root,data,batch[0].Id,latencyProbe:true)){
                Parallel.ForEach(batch,new ParallelOptions{MaxDegreeOfParallelism=MihomoSession.DelayParallelism-reserved},n=>
                    finish(n.Id,ProbeLatency(target,(url,timeout,expected)=>probe.Delay(n.Id,url,timeout,expected))));
            }
        }
        return result;
    }
    internal Task<object[]> PrepareCheck(IDictionary<string,object> args,Action<object> progress) {
        if(session==null||!session.Alive)throw new InvalidOperationException("请先启动代理。");
        object raw;var list=args.TryGetValue("urls",out raw)?raw as object[]:null;
        if(list==null || list.Length<1 || list.Length>23)throw new InvalidOperationException("检测站点数量有误。");
        var targets=list.Select(x=>Subscription.HttpUri(x as string,false)).ToArray();
        var proxy=session.Proxy;
        int revision=proxyRevision;
        return Task.Run(()=>{
            try {
                var results=new object[targets.Length];
                Parallel.For(0,targets.Length,new ParallelOptions{MaxDegreeOfParallelism=5},(i,batch)=>{
                    if(revision!=Volatile.Read(ref proxyRevision)){batch.Stop();return;}
                    var clock=Stopwatch.StartNew();
                    int status;string outcome;
                    try {
                        Subscription.Request(targets[i],proxy,0,out status,false,6500);
                        // A 502/503/504 can also be generated by the proxy, not the target.
                        outcome=status>=500?"服务器或代理错误":status>=400?"访问受限":status>=200?"已响应":"未知响应";
                    }catch(WebException e){
                        status=0;
                        outcome=e.Status==WebExceptionStatus.Timeout||
                            e.Status==WebExceptionStatus.RequestCanceled&&clock.ElapsedMilliseconds>=6500?"超时":"请求失败";
                    }
                    if(revision!=Volatile.Read(ref proxyRevision))return;
                    var result=new{status,ms=clock.ElapsedMilliseconds,outcome};
                    results[i]=result;
                    if(progress!=null)progress(new{index=i,result});
                });
                if(revision!=Volatile.Read(ref proxyRevision))return null;
                log.Write("连通性检测完成");
                return results;
            }catch(Exception error){log.Write("连通性检测失败",error);throw;}
        });
    }
    internal Task PrepareIpReports(IDictionary<string,object> args,Action<object> progress){
        if(session==null||!session.Alive)throw new InvalidOperationException("请先启动代理。");
        var selected=IpDiagnostics.Selection(args);
        var proxy=session.Proxy;
        int revision=proxyRevision;
        return IpDiagnostics.Run(selected, url=>{
            int status;
            var body=Subscription.Request(url,proxy,60000,out status,false,6500);
            return IpDiagnostics.ReadResponse(status,body);
        },()=>revision==Volatile.Read(ref proxyRevision),progress);
    }
    internal sealed class IpRisk {
        public int? score {get;set;}
        public string[] signals {get;set;}
        public string status {get;set;}
    }
    internal static IpRisk DecodeRisk(IDictionary<string,object> row){
        var flags=LocalData.Obj(row,"detections");
        var risk=new IpRisk{signals=new string[0],status="未评估（无风险数据）"};
        if(flags==null)return risk;
        var signals=new List<string>();
        string[] keys={"proxy","vpn","tor","hosting"}, labels={"代理","VPN","Tor","托管网络"};
        for(int i=0;i<keys.Length;i++){
            object signal;
            if(flags.TryGetValue(keys[i],out signal)&&signal is bool&&(bool)signal)signals.Add(labels[i]);
        }
        risk.signals=signals.ToArray();
        object raw;int score;
        if(flags.TryGetValue("risk",out raw)&&int.TryParse(Convert.ToString(raw,CultureInfo.InvariantCulture),NumberStyles.Integer,CultureInfo.InvariantCulture,out score)&&score>=0&&score<=100){
            risk.score=score;
            risk.status=null;
        }
        return risk;
    }
    public void Dispose(){try{Stop();log.Write("应用退出");}catch(Exception e){log.Write("退出时停止代理失败",e);throw;}}
}
