using System;
using System.Diagnostics;

// Only these fixed descriptions may reach the UI and diagnostics log. Core output
// can include subscription data, so never retain the line or attach it to an exception.
internal sealed class TunStartupException : InvalidOperationException {
    internal enum Stage { Create, Timeout, Address, Denied, Network, Exited, Controller, Port, Release }
    internal readonly Stage Failure;
    internal TunStartupException(Stage failure):base(Describe(failure)+"。"){Failure=failure;}
    internal bool Retryable {get{return Failure==Stage.Create||Failure==Stage.Timeout||Failure==Stage.Address;}}
    internal string Rollback(bool restored){
        return Describe(Failure)+(restored?"，已恢复原连接。":"，未能恢复原连接。");
    }
    private static string Describe(Stage stage){
        switch(stage){
            case Stage.Create:return "TUN 网卡创建失败";
            case Stage.Timeout:return "TUN 网卡就绪超时";
            case Stage.Address:return "TUN 网卡地址未就绪";
            case Stage.Denied:return "TUN 网卡访问被拒绝";
            case Stage.Network:return "TUN 网络配置失败";
            case Stage.Exited:return "TUN 内核提前退出";
            case Stage.Controller:return "TUN 控制接口启动超时";
            case Stage.Port:return "TUN 代理端口未就绪";
            case Stage.Release:return "TUN 网卡未释放";
            default:throw new ArgumentOutOfRangeException("stage");
        }
    }
}

internal static class TunStartup {
    internal static TunStartupException Classify(string line){
        if(string.IsNullOrEmpty(line))return null;
        const string marker="Start TUN listening error:";
        int index=line.IndexOf(marker,StringComparison.Ordinal);
        if(index<0)return null;
        if(line.IndexOf("access is denied",index,StringComparison.OrdinalIgnoreCase)>=0||
           line.IndexOf("permission denied",index,StringComparison.OrdinalIgnoreCase)>=0||
           line.IndexOf("拒绝访问",index,StringComparison.Ordinal)>=0)
            return new TunStartupException(TunStartupException.Stage.Denied);
        if(line.IndexOf("create adapter",index,StringComparison.OrdinalIgnoreCase)>=0||
           line.IndexOf("WintunCreateAdapter",index,StringComparison.OrdinalIgnoreCase)>=0)
            return new TunStartupException(TunStartupException.Stage.Create);
        if(line.IndexOf("timed out",index,StringComparison.OrdinalIgnoreCase)>=0||
           line.IndexOf("timeout",index,StringComparison.OrdinalIgnoreCase)>=0||
           line.IndexOf("超时",index,StringComparison.Ordinal)>=0)
            return new TunStartupException(TunStartupException.Stage.Timeout);
        return new TunStartupException(TunStartupException.Stage.Network);
    }

    // Wintun may be provisioned after the controller starts. Give the whole
    // sequence one bounded budget, including the Windows device creation wait.
    internal static void WaitUntilReady(Func<bool> alive,Func<bool> controller,Func<bool> port,
        Func<bool> adapter,Func<bool> hasDevice,Func<TunStartupException> failure,Func<long> milliseconds,Action pause){
        bool apiReady=false,portReady=false;
        while(milliseconds()<16000){
            var error=failure();
            if(error!=null)throw error;
            if(!alive())throw failure()??new TunStartupException(TunStartupException.Stage.Exited);
            if(!apiReady)apiReady=controller();
            if(apiReady&&!portReady)portReady=port();
            if(portReady&&adapter()){
                error=failure();
                if(error!=null)throw error;
                if(alive())return;
                throw new TunStartupException(TunStartupException.Stage.Exited);
            }
            pause();
        }
        throw failure()??new TunStartupException(!apiReady?TunStartupException.Stage.Controller:
            !portReady?TunStartupException.Stage.Port:hasDevice()?TunStartupException.Stage.Address:TunStartupException.Stage.Timeout);
    }

    // A failed constructor has already disposed the core and its job. Never run
    // the next attempt until the old interface and its listener have been released.
    internal static T Open<T>(Func<T> open,Action beforeRetry,DiagnosticsLog log){
        var elapsed=Stopwatch.StartNew();
        for(int attempt=1;;attempt++){
            try{
                T result=open();
                if(attempt>1)log.Write("TUN 重试成功");
                return result;
            }catch(TunStartupException error){
                bool retry=attempt==1&&error.Retryable;
                log.Write("TUN 第 "+attempt+" 次启动 · "+elapsed.ElapsedMilliseconds+" ms · "+error.Message+
                    (retry?" 等待释放后重试一次。":""),error);
                if(!retry)throw;
                try{beforeRetry();}
                catch(TunStartupException cleanup){
                    log.Write("TUN 取消重试 · "+cleanup.Message,cleanup);
                    throw;
                }
                elapsed.Restart();
            }
        }
    }
}
