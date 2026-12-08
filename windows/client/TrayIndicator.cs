using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed partial class ClientWindow {
    [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr icon);
    private static readonly string[] TrayModes={"system","tun"};
    private ToolStripMenuItem trayOpen,trayPower,trayModeMenu,traySubscriptions,trayNodes,trayQuit;
    private ToolStripMenuItem[] trayModeItems;
    private string trayMode="system";

    private void EnsureTray(){
        if(tray!=null)return;
        trayOpen=new ToolStripMenuItem("",null,(o,e)=>RestoreWindow());
        trayPower=new ToolStripMenuItem("",null,async (o,e)=>await RunTrayAction(trayConnected?"stop":"start","mode",trayMode));
        trayModeMenu=new ToolStripMenuItem();
        traySubscriptions=new ToolStripMenuItem();
        trayNodes=new ToolStripMenuItem();
        trayQuit=new ToolStripMenuItem("",null,(o,e)=>ExitApplication());
        trayModeItems=new ToolStripMenuItem[TrayModes.Length];
        for(int i=0;i<TrayModes.Length;i++){
            string value=TrayModes[i];
            trayModeItems[i]=new ToolStripMenuItem("",null,async (o,e)=>await RunTrayAction("proxy-mode","value",value));
        }
        trayModeMenu.DropDownItems.AddRange(trayModeItems);
        traySubscriptions.DropDownOpening+=(o,e)=>FillTrayChoices(traySubscriptions,false);
        trayNodes.DropDownOpening+=(o,e)=>FillTrayChoices(trayNodes,true);
        traySubscriptions.DropDownItems.Add(new ToolStripMenuItem());
        trayNodes.DropDownItems.Add(new ToolStripMenuItem());
        trayMenu=new ContextMenuStrip();
        trayMenu.Items.AddRange(new ToolStripItem[]{trayOpen,new ToolStripSeparator(),trayPower,trayModeMenu, traySubscriptions,trayNodes,new ToolStripSeparator(),trayQuit});
        trayMenu.Opening+=(o,e)=>PrepareTrayMenu();
        tray=new NotifyIcon{Icon=Icon,Text=CaptionName,ContextMenuStrip=trayMenu};
        tray.MouseDoubleClick+=(o,e)=>{if(e.Button==MouseButtons.Left)RestoreWindow();};
        UpdateTrayLabels();
    }

    private void UpdateTrayLabels(){
        trayOpen.Text=(englishCaption?"Open ":"打开 ")+CaptionName;
        trayQuit.Text=englishCaption?"Quit":"退出";
        trayPower.Text=trayConnected?(englishCaption?"Stop proxy":"关闭代理"):(englishCaption?"Start proxy":"启动代理");
        trayModeMenu.Text=englishCaption?"Proxy mode":"代理模式";
        traySubscriptions.Text=englishCaption?"Subscriptions":"订阅";
        trayNodes.Text=englishCaption?"Nodes":"节点";
        var names=englishCaption?new[]{"System proxy","TUN"}:new[]{"系统代理","TUN"};
        for(int i=0;i<names.Length;i++){
            trayModeItems[i].Text=names[i];
            trayModeItems[i].Checked=trayMode==TrayModes[i];
        }
    }

    private void PrepareTrayMenu(){
        bool ready=!busy&&CanFinishBackgroundTask&&service!=null;
        if(ready)SyncTrayConnection();
        UpdateTrayLabels();
        trayPower.Enabled=ready;
        trayModeMenu.Enabled=ready;
        traySubscriptions.Enabled=ready;
        trayNodes.Enabled=ready;
    }

    private void FillTrayChoices(ToolStripMenuItem menu,bool nodes){
        while(menu.DropDownItems.Count>0){
            var old=menu.DropDownItems[0];
            menu.DropDownItems.RemoveAt(0);
            old.Dispose();
        }
        if(busy||!CanFinishBackgroundTask||service==null)return;
        foreach(var choice in service.TrayChoices(nodes)){
            var entry=new ToolStripMenuItem(choice.Item2.Replace("&","&&"),null,
                async (o,e)=>await RunTrayAction(nodes?"select-node":"select-source","id",choice.Item1)){Checked=choice.Item3};
            menu.DropDownItems.Add(entry);
        }
        if(menu.DropDownItems.Count==0)
            menu.DropDownItems.Add(new ToolStripMenuItem(englishCaption?"No entries":"暂无可选项"){Enabled=false});
    }

    private void UpdateTrayMode(string value){
        trayMode=value;
        if(tray!=null)UpdateTrayLabels();
        Post(new {proxyMode=value});
    }


    private async Task RunTrayAction(string action,string key,string value){
        if(busy||!CanFinishBackgroundTask||service==null)return;
        busy=true;
        try{
            await Task.Run(()=>service.Run(action,new Dictionary<string,object>{{key,value}}));
        }catch(Exception error){
            if(CanFinishBackgroundTask)
                tray.ShowBalloonTip(5000,CaptionName,error is InvalidOperationException?error.Message:
                    (englishCaption?"The tray action could not be completed.":"托盘操作未完成。"),ToolTipIcon.Warning);
        }finally{
            busy=false;
            SyncTrayConnection();
            if(closing)BeginInvoke((Action)Close);
        }
    }

    private Icon CreateConnectedTrayIcon(){
        using(var bitmap=new Bitmap(32,32,System.Drawing.Imaging.PixelFormat.Format32bppArgb)){
            using(var image=new Icon(Icon,32,32))
            using(var g=Graphics.FromImage(bitmap))
            using(var status=new SolidBrush(Color.FromArgb(0,144,82)))
            using(var check=new Pen(Color.White,1.8f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
                g.SmoothingMode=SmoothingMode.AntiAlias;
                g.DrawIcon(image,new Rectangle(0,0,32,32));
                g.FillEllipse(Brushes.White,15,15,17,17);
                g.FillEllipse(status,17,17,13,13);
                g.DrawLines(check,new[]{new PointF(20,23),new PointF(22.4f,25.4f),new PointF(27,21)});
            }
            IntPtr handle=bitmap.GetHicon();
            try {using(var temporary=Icon.FromHandle(handle))return (Icon)temporary.Clone();}
            finally {DestroyIcon(handle);}
        }
    }

    private async Task TestTrayIndicator(CoreWebView2 core){
        const int getIcon=0x007f, bigIcon=1;
        var inactiveHandle=SendMessage(Handle,getIcon,new IntPtr(bigIcon),IntPtr.Zero);
        if(inactiveHandle==IntPtr.Zero)throw new InvalidOperationException("The window has no original taskbar icon.");
        int port;
        var probe=new TcpListener(IPAddress.Loopback,0);
        probe.Start();
        try{port=((IPEndPoint)probe.LocalEndpoint).Port;}finally{probe.Stop();}
        await core.ExecuteScriptAsync("window.trayTest=null;void nativeCall('local-proxy-port',{value:'"+port+"'}).then(()=>window.trayTest=true,()=>window.trayTest=false);");
        for(int i=0;i<60&&await core.ExecuteScriptAsync("window.trayTest===null")=="true";i++)await Task.Delay(100);
        if(await core.ExecuteScriptAsync("window.trayTest===true")!="true")throw new InvalidOperationException("Could not set an isolated proxy port.");
        HideToTray();
        PrepareTrayMenu();
        FillTrayChoices(traySubscriptions,false);
        FillTrayChoices(trayNodes,true);
        if(tray.ContextMenuStrip!=trayMenu||traySubscriptions.DropDownItems.Count!=2||
            !((ToolStripMenuItem)traySubscriptions.DropDownItems[0]).Checked||!((ToolStripMenuItem)trayNodes.DropDownItems[0]).Checked)
            throw new InvalidOperationException("Tray choices did not show the current subscription and node.");
        traySubscriptions.DropDownItems[1].PerformClick();
        for(int i=0;i<50&&busy;i++)await Task.Delay(100);
        FillTrayChoices(traySubscriptions,false);
        if(!((ToolStripMenuItem)traySubscriptions.DropDownItems[1]).Checked)throw new InvalidOperationException("Tray did not switch subscriptions.");
        if(trayModeItems.Length!=2)throw new InvalidOperationException("Tray should offer only System proxy and TUN.");
        trayModeItems[1].PerformClick();
        for(int i=0;i<40&&busy;i++)await Task.Delay(50);
        if(trayMode!="tun"||!trayModeItems[1].Checked)throw new InvalidOperationException("Tray did not select TUN.");
        using(var reloaded=new ClientService(root,false,changeSystemProxy:false))
            if(reloaded.PreferredProxyMode!="tun"||reloaded.IsConnected)throw new InvalidOperationException("TUN tray preference was not restored while offline.");
        trayModeItems[0].PerformClick();
        for(int i=0;i<40&&busy;i++)await Task.Delay(50);
        if(trayMode!="system"||!trayModeItems[0].Checked)throw new InvalidOperationException("Tray did not select System proxy.");
        trayPower.PerformClick();
        for(int i=0;i<90&&busy;i++)await Task.Delay(100);
        if(!trayConnected||!tray.Visible||
            tray.Icon!=connectedTrayIcon||tray.Text!=CaptionName+" · 已连接")
            throw new InvalidOperationException("A real local connection did not show the connected tray icon.");
        if(Icon!=connectedTrayIcon||SendMessage(Handle,getIcon,new IntPtr(bigIcon),IntPtr.Zero)==inactiveHandle)
            throw new InvalidOperationException("Connecting did not update the taskbar icon.");
        using(var bitmap=tray.Icon.ToBitmap()){
            var p=bitmap.GetPixel(23,19);
            if(p.G<=p.R||p.G<=p.B)throw new InvalidOperationException("Tray badge is not green.");
        }
        HideToTray();RestoreWindow();
        if(!tray.Visible||tray.Icon!=connectedTrayIcon||Icon!=connectedTrayIcon)
            throw new InvalidOperationException("Restoring the window lost the connected icons.");
        PrepareTrayMenu();
        if(!trayModeMenu.Enabled)throw new InvalidOperationException("The tray mode should be available while connected.");
        trayPower.PerformClick();
        for(int i=0;i<60&&busy;i++)await Task.Delay(100);
        if(trayConnected||tray.Icon!=Icon||tray.Visible||Icon!=disconnectedIcon||
            SendMessage(Handle,getIcon,new IntPtr(bigIcon),IntPtr.Zero)!=inactiveHandle)
            throw new InvalidOperationException("Stopping the proxy did not restore the original icons.");
    }
}
