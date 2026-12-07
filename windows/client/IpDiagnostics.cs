using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;

internal static class IpDiagnostics {
    private const string ReputationSource="proxycheck.io";
    private static readonly Dictionary<string,Uri> Lookup=new Dictionary<string,Uri>(StringComparer.Ordinal){
        {"ipwho.is",new Uri("https://ipwho.is/")},
        {"api.ip.sb",new Uri("https://api.ip.sb/geoip")},
        {"api.ipquery.io",new Uri("https://api.ipquery.io/?format=json")}
    };

    internal sealed class Report {
        public string source {get;set;}
        public string ip {get;set;}
        public string country {get;set;}
        public string city {get;set;}
        public string isp {get;set;}
        public string asn {get;set;}
        public string org {get;set;}
        public string error {get;set;}
        public string checkedBy {get;set;}
        public ClientService.IpRisk risk {get;set;}
    }

    internal static string[] Selection(IDictionary<string,object> args){
        object raw;
        var sources=args.TryGetValue("sources",out raw)?raw as object[]:null;
        if(sources==null||sources.Length<1||sources.Length>4||
            sources.Any(item=>!(item is string)||(!Lookup.ContainsKey((string)item)&&(string)item!=ReputationSource))||
            !sources.Cast<string>().Any(Lookup.ContainsKey))throw new InvalidOperationException("请选择至少一个出口 IP 来源。");
        return sources.Cast<string>().Distinct(StringComparer.Ordinal).ToArray();
    }

    internal static IDictionary<string,object> ReadResponse(int status,string body){
        if(status==429)throw new InvalidOperationException("请求过于频繁，请稍后再试。");
        return status==200?LocalData.Parse(body):null;
    }

    internal static async Task Run(string[] selected,Func<Uri,IDictionary<string,object>> request,Func<bool> current,Action<object> progress){
        var pending=selected.Where(Lookup.ContainsKey).Select(source=>Task.Run(()=>
            current()?ReadLookup(source,request):new Report{source=source})).ToList();
        bool reputation=selected.Contains(ReputationSource);
        while(pending.Count>0){
            var task=await Task.WhenAny(pending).ConfigureAwait(false);
            pending.Remove(task);
            var report=await task.ConfigureAwait(false);
            if(!current())continue;
            progress(report);
            if(reputation&&report.ip!=null){
                reputation=false;
                pending.Add(Task.Run(()=>current()?ReadReputation(report,request):new Report{source=ReputationSource}));
            }
        }
        if(reputation&&current())progress(new Report{source=ReputationSource,error="未取得出口 IP，无法查询。"});
    }

    private static Report Fetch(Report report,Uri url,Func<Uri,IDictionary<string,object>> request,Action<IDictionary<string,object>> decode){
        try{
            var data=request(url);
            if(data==null)report.error="数据源没有返回有效结果。";
            else decode(data);
        }catch(Exception e){
            if(!(e is WebException||e is ArgumentException||e is IOException||e is InvalidOperationException))throw;
            report.error=e.Message=="请求过于频繁，请稍后再试。"?e.Message:"无法通过当前代理查询此来源。";
        }
        return report;
    }

    private static string Asn(IDictionary<string,object> data){
        var asn=LocalData.Text(data,"asn");
        if(asn.StartsWith("AS",StringComparison.OrdinalIgnoreCase))asn=asn.Substring(2);
        long number;
        if(!long.TryParse(asn,NumberStyles.None,CultureInfo.InvariantCulture,out number))number=LocalData.Number(data,"asn");
        return number>0?"AS"+number.ToString(CultureInfo.InvariantCulture):null;
    }

    private static Report ReadLookup(string source,Func<Uri,IDictionary<string,object>> request){
        var report=new Report{source=source};
        return Fetch(report,Lookup[source],request,data=>{
            IPAddress address;
            if(!IPAddress.TryParse(LocalData.Text(data,"ip"),out address)){
                report.error="数据源没有返回有效结果。";
                return;
            }
            report.ip=address.ToString();
            var location=source=="api.ipquery.io"?LocalData.Obj(data,"location"):data;
            var network=source=="ipwho.is"?LocalData.Obj(data,"connection"):source=="api.ipquery.io"?LocalData.Obj(data,"isp"):data;
            report.country=LocalData.Text(location,"country");
            report.city=LocalData.Text(location,"city");
            report.isp=LocalData.Text(network,"isp");
            report.asn=Asn(network);
            report.org=LocalData.Text(network,source=="api.ip.sb"?"organization":"org");
            var risk=LocalData.Obj(data,"risk");
            if(source=="api.ipquery.io"&&risk!=null){
                var detections=new Dictionary<string,object>();
                foreach(var flag in new[]{"proxy","vpn","tor"})if(risk.ContainsKey("is_"+flag))detections[flag]=risk["is_"+flag];
                if(risk.ContainsKey("is_datacenter"))detections["hosting"]=risk["is_datacenter"];
                if(risk.ContainsKey("risk_score"))detections["risk"]=risk["risk_score"];
                report.risk=ClientService.DecodeRisk(new Dictionary<string,object>{{"detections",detections}});
            }
        });
    }

    private static Report ReadReputation(Report lookup,Func<Uri,IDictionary<string,object>> request){
        var report=new Report{source=ReputationSource,ip=lookup.ip,checkedBy=lookup.source};
        var address=IPAddress.Parse(lookup.ip);
        var url=new Uri("https://proxycheck.io/v3/"+Uri.EscapeDataString(lookup.ip)+"?tag=0");
        return Fetch(report,url,request,data=>{
            foreach(var field in data){
                IPAddress other;
                if(!IPAddress.TryParse(field.Key,out other)||!address.Equals(other))continue;
                report.risk=ClientService.DecodeRisk(field.Value as IDictionary<string,object>);
                return;
            }
            report.error="数据源没有返回有效结果。";
        });
    }
}
