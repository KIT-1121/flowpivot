using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;

// Sample the main core only. The aggregate counters include connections that
// closed between snapshots; never assign that remainder to a guessed route.
internal sealed class TrafficHistory {
    private const int Retention=90;
    internal sealed class Bucket {
        public long Up {get;set;}
        public long Down {get;set;}
        public long Proxy {get;set;}
        public long Direct {get;set;}
        internal void Add(Bucket b){Up+=b.Up;Down+=b.Down;Proxy+=b.Proxy;Direct+=b.Direct;}
    }
    internal sealed class Day {
        public Bucket[] Hours {get;set;}
        public Dictionary<string,long> Apps {get;set;}
        public Dictionary<string,long> Hosts {get;set;}
        public Dictionary<string,long> Nodes {get;set;}
        public Day(){
            Hours=Enumerable.Range(0,24).Select(i=>new Bucket()).ToArray();
            Apps=new Dictionary<string,long>();Hosts=new Dictionary<string,long>();Nodes=new Dictionary<string,long>();
        }
    }
    private struct Counts {
        internal long Up,Down;
        internal Counts(long up,long down){Up=up;Down=down;}
    }
    private readonly string directory;
    private readonly Dictionary<DateTime,Day> cache=new Dictionary<DateTime,Day>();
    private readonly HashSet<DateTime> dirty=new HashSet<DateTime>();
    private readonly HashSet<DateTime> unreadable=new HashSet<DateTime>();
    private Dictionary<string,Counts> previous=new Dictionary<string,Counts>();
    private Counts last;
    private DateTime lastPrune,lastWrite;
    private bool ioError;
    private static string Key(DateTime d){return d.ToString("yyyyMMdd",CultureInfo.InvariantCulture);}
    private string FileName(DateTime day){return Path.Combine(directory,Key(day)+".dat");}
    internal TrafficHistory(string root,DateTime now){
        directory=Path.Combine(root,"traffic-history");
        Prune(now.Date,false);
    }
    private static bool StorageError(Exception e){
        return DiagnosticsLog.IsFileError(e)||e is CryptographicException||e is InvalidOperationException||e is ArgumentException||e is FormatException;
    }
    private Day Read(DateTime date){
        Day day;
        if(cache.TryGetValue(date,out day))return day;
        string path=FileName(date);
        if(File.Exists(path)){
            try{
                day=LocalData.Json.Deserialize<Day>(LocalData.Read(path));
                if(day==null||day.Hours==null||day.Hours.Length!=24||day.Hours.Any(h=>h==null)||day.Hosts==null||day.Nodes==null||day.Apps==null)
                    throw new InvalidOperationException();
            }catch(Exception e){
                if(!StorageError(e))throw;
                unreadable.Add(date);day=null;
            }
        }
        return cache[date]=day??new Day();
    }
    private void Prune(DateTime today,bool clear){
        if(!clear&&lastPrune==today)return;
        DateTime first=today.AddDays(1-Retention);
        try{
            if(Directory.Exists(directory)){
                foreach(string path in Directory.GetFiles(directory,"*.dat*")){
                    string name=Path.GetFileName(path);
                    DateTime date;
                    if((name.Length==12||name.Length==16)&&(name.EndsWith(".dat")||name.EndsWith(".dat.tmp"))&&
                        DateTime.TryParseExact(name.Substring(0,8),"yyyyMMdd",CultureInfo.InvariantCulture,DateTimeStyles.None,out date)&&(clear||date<first))
                        File.Delete(path);
                }
            }
            lastPrune=today;
        }catch(Exception e){
            if(!StorageError(e))throw;
            ioError=true;
            if(clear)throw new InvalidOperationException("部分历史记录无法清除，请重试。");
        }
        foreach(var date in cache.Keys.Where(d=>clear||d<first).ToArray()){
            cache.Remove(date);unreadable.Remove(date);dirty.Remove(date);
        }
        if(clear)ioError=false;
    }
    internal void Clear(DateTime now){Prune(now.Date,true);}
    internal void Flush(){
        if(dirty.Count==0)return;
        try{
            Directory.CreateDirectory(directory);
            foreach(var date in dirty.ToArray()){
                if(unreadable.Contains(date))continue;
                LocalData.Write(FileName(date),LocalData.Json.Serialize(cache[date]));
                dirty.Remove(date);
            }
        }catch(Exception e){if(!StorageError(e))throw;ioError=true;}
    }
    internal void ResetSession(){last=new Counts();previous.Clear();Flush();}
    private static void Credit(Dictionary<string,long> rank,string name,long bytes,int limit){
        if(string.IsNullOrEmpty(name)||name.Length>255||name=="__type")return;
        long old;
        if(!rank.TryGetValue(name,out old)&&rank.Count>=limit){
            // Leave room for late high-volume entries without unbounded growth.
            foreach(var item in rank.OrderBy(pair=>pair.Value).Take(limit/4).ToArray())rank.Remove(item.Key);
        }
        rank[name]=old+bytes;
    }
    internal void Record(IDictionary<string,object> stats,ParsedSource source,DateTime now,bool enabled){
        Prune(now.Date,false);
        long up=LocalData.Number(stats,"uploadTotal"),down=LocalData.Number(stats,"downloadTotal");
        long du=up>=last.Up?up-last.Up:up,dd=down>=last.Down?down-last.Down:down;
        last=new Counts(up,down);
        var next=new Dictionary<string,Counts>();
        Day day=null;Bucket bucket=null;
        if(enabled&&(du>0||dd>0)){
            day=Read(now.Date);bucket=day.Hours[now.Hour];
            bucket.Up+=du;bucket.Down+=dd;
            dirty.Add(now.Date);
        }
        foreach(var row in LocalData.Rows(stats,"connections")){
            string id=LocalData.Text(row,"id");
            if(id.Length==0||next.ContainsKey(id))continue;
            var value=new Counts(LocalData.Number(row,"upload"),LocalData.Number(row,"download"));
            next[id]=value;
            if(day==null||du+dd==0)continue;
            Counts before;previous.TryGetValue(id,out before);
            long a=Math.Min(du,Math.Max(0,value.Up-before.Up)),b=Math.Min(dd,Math.Max(0,value.Down-before.Down));
            long n=a+b;if(n==0)continue;
            du-=a;dd-=b;
            var meta=LocalData.Obj(row,"metadata");
            string process=LocalData.Text(meta,"process").Replace('\\','/').Split('/').Last();
            string host=LocalData.Text(meta,"host").TrimEnd('.').ToLowerInvariant();
            Credit(day.Apps,process,n,256);
            if(host.IndexOfAny(new[]{'/','@','?',':','#'})<0)Credit(day.Hosts,host,n,1024);
            object raw;
            var chain=row.TryGetValue("chains",out raw)?raw as object[]:null;
            if(chain==null)continue;
            if(chain.Contains("DIRECT")){bucket.Direct+=n;continue;}
            var node=source.Nodes.FirstOrDefault(x=>chain.Contains(x.Id));
            if(node!=null){bucket.Proxy+=n;Credit(day.Nodes,node.Name,n,256);}
        }
        previous=next;
        if(dirty.Count>0&&(now-lastWrite).Duration().TotalSeconds>=30){lastWrite=now;Flush();}
    }
    private static object[] Rank(IEnumerable<Dictionary<string,long>> ranks){
        return ranks.SelectMany(r=>r).GroupBy(p=>p.Key,StringComparer.OrdinalIgnoreCase)
            .Select(g=>new{name=g.Key,bytes=g.Sum(p=>p.Value)}).OrderByDescending(x=>x.bytes).ThenBy(x=>x.name).Take(50).Cast<object>().ToArray();
    }
    internal object Report(string period,int offset,DateTime now,bool enabled){
        DateTime today=now.Date,first=today.AddDays(1-Retention);
        Prune(today,false);
        offset=Math.Max(0,Math.Min(Retention-1,offset));
        bool hourly=period=="day",weekly=period=="week";
        DateTime start=hourly?today.AddDays(-offset):weekly?today.AddDays(-((int)today.DayOfWeek+6)%7-7*offset):new DateTime(today.Year,today.Month,1).AddMonths(-offset);
        int count=hourly?1:weekly?7:DateTime.DaysInMonth(start.Year,start.Month);
        var days=Enumerable.Range(0,count).Select(i=>start.AddDays(i)).Select(date=>date<first||date>today?new Day():Read(date)).ToArray();
        var bars=hourly?days[0].Hours:days.Select(day=>{var sum=new Bucket();foreach(var h in day.Hours)sum.Add(h);return sum;}).ToArray();
        return new{period,offset,start=start.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),enabled,
            earlier=start>first,partial=start<first,error=ioError||unreadable.Count>0,bars,
            apps=Rank(days.Select(d=>d.Apps)),hosts=Rank(days.Select(d=>d.Hosts)),nodes=Rank(days.Select(d=>d.Nodes))};
    }
}
