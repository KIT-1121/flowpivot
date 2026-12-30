using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed partial class ClientWindow {
    private bool windowChromeReady, webDragRegions;
    private string captionTheme;
    private bool englishCaption;
    private const string CaptionName=Branding.Name;
    private void SetLanguage(string language){
        englishCaption=language=="en";
        if(tray!=null){tray.Text=TrayCaption;UpdateTrayLabels();}
    }
    private static bool SystemCaption { get { return !Application.RenderWithVisualStyles||SystemInformation.HighContrast; } }
    protected override CreateParams CreateParams {
        get {
            var styles=base.CreateParams;
            // Keep the resizable Win32 frame, system menu and window state styles.
            if(!SystemCaption)styles.Style&=~0x00C00000; // WS_CAPTION
            return styles;
        }
    }
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hwnd,int message,IntPtr wParam,IntPtr lParam);
    [StructLayout(LayoutKind.Sequential)] private struct WindowRect {public int Left,Top,Right,Bottom;}
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd,out WindowRect rect);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int width,int height,uint flags);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref uint value,int size);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out uint value,int size);
    private int ResizeEdge {get{return Math.Max(9,(9*DeviceDpi+48)/96);}}
    protected override void OnHandleCreated(EventArgs e){
        base.OnHandleCreated(e);
        if(!SystemCaption){
            const int renderingPolicy=2, borderColor=34;
            const uint noSize=0x1, noMove=0x2, noZOrder=0x4, noActivate=0x10, frameChanged=0x20;
            uint disabled=1, noBorder=0xfffffffe;
            DwmSetWindowAttribute(Handle,renderingPolicy,ref disabled,sizeof(uint));
            DwmSetWindowAttribute(Handle,borderColor,ref noBorder,sizeof(uint));
            SetWindowPos(Handle,IntPtr.Zero,0,0,0,0,noSize|noMove|noZOrder|noActivate|frameChanged);
            UpdateWindowCorners();
        }
    }
    private WindowFrame frameLayer;
    private bool frameActive,frameUnavailable;
    private void RemoveFrame(){
        if(frameLayer==null)return;
        frameLayer.Dispose();frameLayer=null;
    }
    protected override void OnHandleDestroyed(EventArgs e){
        RemoveFrame();
        base.OnHandleDestroyed(e);
    }
    protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);SyncFrame();}
    protected override void OnLocationChanged(EventArgs e){base.OnLocationChanged(e);SyncFrame();}
    protected override void OnActivated(EventArgs e){base.OnActivated(e);frameActive=true;SyncFrame();}
    protected override void OnDeactivate(EventArgs e){base.OnDeactivate(e);frameActive=false;SyncFrame();}
    private void SyncFrame(){
        if(!IsHandleCreated||!Visible||Region==null||SystemCaption||WindowState!=FormWindowState.Normal||
            IsZoomed(Handle)||Disposing||frameUnavailable){
            RemoveFrame();return;
        }
        try{
            if(frameLayer==null)frameLayer=new WindowFrame(Handle);
            frameLayer.Sync(Bounds,DeviceDpi,captionTheme=="dark"||captionTheme=="ink",frameActive);
        }catch(System.ComponentModel.Win32Exception e){
            RemoveFrame();frameUnavailable=true;
            new DiagnosticsLog(root,null).Write("无法显示窗口轮廓",e);
        }
    }
    protected override void OnSizeChanged(EventArgs e){
        base.OnSizeChanged(e);
        if(IsHandleCreated)UpdateWindowCorners();
    }
    private void UpdateWindowCorners(){
        if(SystemCaption||WindowState!=FormWindowState.Normal||IsZoomed(Handle)){
            if(Region!=null)Region=null;
            RemoveFrame();return;
        }
        if(Width<2||Height<2)return;
        using(var path=WindowFrame.Outline(new RectangleF(0,0,Width,Height),14*DeviceDpi/96f))
            Region=new Region(path);
        SyncFrame();
    }
    protected override void WndProc(ref Message m){
        const int ncCalcSize=0x0083, ncHitTest=0x0084, ncPaint=0x0085, ncActivate=0x0086, htClient=1;
        if(!SystemCaption&&m.Msg==ncPaint){m.Result=IntPtr.Zero;return;}
        if(!SystemCaption&&m.Msg==ncActivate)m.LParam=new IntPtr(-1); // Update activation without repainting a frame.
        if(!SystemCaption&&m.Msg==ncCalcSize&&m.LParam!=IntPtr.Zero){
            // The themed client paints the whole frame. Keep maximized content
            // inside the work area, since the Win32 bounds can extend past it.
            if(IsZoomed(m.HWnd)){
                var bounds=ReadWindowRect(m.LParam);
                var proposed=Rectangle.FromLTRB(bounds.Left,bounds.Top,bounds.Right,bounds.Bottom);
                var work=Screen.FromRectangle(proposed).WorkingArea;
                bounds.Left=Math.Max(bounds.Left,work.Left);
                bounds.Top=Math.Max(bounds.Top,work.Top);
                bounds.Right=Math.Min(bounds.Right,work.Right);
                bounds.Bottom=Math.Min(bounds.Bottom,work.Bottom);
                Marshal.StructureToPtr(bounds,m.LParam,false);
            }
            m.Result=IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
        if(!SystemCaption&&m.Msg==ncHitTest&&m.Result.ToInt32()==htClient&&!IsZoomed(m.HWnd)){
            WindowRect r;
            var packed=m.LParam.ToInt64();
            int x=unchecked((short)packed), y=unchecked((short)(packed>>16));
            if(GetWindowRect(m.HWnd,out r))m.Result=new IntPtr(ResizeHit(r,x,y));
        }
    }
    private static WindowRect ReadWindowRect(IntPtr pointer){return (WindowRect)Marshal.PtrToStructure(pointer,typeof(WindowRect));}
    private int ResizeHit(WindowRect r,int x,int y){
        int edge=ResizeEdge;
        bool left=x<r.Left+edge,right=x>=r.Right-edge;
        if(y<r.Top+edge)return left?13:right?14:12;
        if(y>=r.Bottom-edge)return left?16:right?17:15;
        return left?10:right?11:1;
    }
    private object WindowChromeState(){
        return new {custom=!SystemCaption,maximized=WindowState==FormWindowState.Maximized,drag=webDragRegions};
    }
    private void SetupWindowChrome(CoreWebView2 core){
        if(SystemCaption)return;
        try{
            core.Settings.IsNonClientRegionSupportEnabled=true;
            webDragRegions=true;
        }catch(NotImplementedException){}catch(COMException){}
        Resize+=(o,e)=>{if(windowChromeReady&&CanFinishBackgroundTask)Post(new {windowChrome=WindowChromeState()});};
    }
    private bool HandleWindowChrome(int id,string action,string edge){
        if(action=="window-chrome"){
            windowChromeReady=true;Reply(id,true,WindowChromeState());return true;
        }
        if(SystemCaption)return false;
        switch(action){
            case "window-minimize":
                Reply(id,true,null);
                WindowState=FormWindowState.Minimized;return true;
            case "window-maximize":
                WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;
                Reply(id,true,WindowChromeState());return true;
            case "window-close":
                Reply(id,true,null);
                Close();return true;
            case "window-resize":
                Reply(id,true,null);
                int hit=Array.IndexOf(new[]{"w","e","n","nw","ne","s","sw","se"},edge);
                if(hit>=0&&WindowState==FormWindowState.Normal){
                    // Windowed WebView2 can receive a pointer at the edge before the form does.
                    BeginInvoke((Action)(()=>{if(WindowState==FormWindowState.Normal)BeginNonClientDrag(hit+10);}));
                }
                return true;
            case "window-drag":
                Reply(id,true,null);
                if(!webDragRegions)BeginNonClientDrag(2);
                return true;
            default:return false;
        }
    }
    private void BeginNonClientDrag(int hit){
        if(!CanFinishBackgroundTask||(Control.MouseButtons&MouseButtons.Left)==0)return;
        var point=Cursor.Position;
        ReleaseCapture();
        SendMessage(Handle,0x00A1,new IntPtr(hit),new IntPtr((point.X&0xffff)|((point.Y&0xffff)<<16)));
    }
    private void ApplyCaptionTheme(string theme){
        Color bg;
        switch(theme){
            case "clarity": bg=Color.FromArgb(245,245,247);break;
            case "glass": bg=Color.FromArgb(240,243,248);break;
            case "candy": bg=Color.FromArgb(255,250,244);break;
            case "light": bg=Color.FromArgb(243,245,245);break;
            case "dark": bg=Color.FromArgb(17,26,28);break;
            case "mist": bg=Color.FromArgb(231,237,241);break;
            case "paper": bg=Color.FromArgb(238,232,221);break;
            case "ink": bg=Color.FromArgb(23,29,39);break;
            default: throw new InvalidOperationException("不支持该主题。");
        }
        captionTheme=theme;
        if(!SystemInformation.HighContrast){BackColor=bg;view.DefaultBackgroundColor=bg;Invalidate();SyncFrame();}
    }
    private async Task TestCaption(CoreWebView2 core){
        if(captionTheme!="clarity"||await core.ExecuteScriptAsync("document.documentElement.dataset.theme")!="\"clarity\"")
            throw new InvalidOperationException("Fresh profiles should default to clarity.");
        await core.ExecuteScriptAsync("document.querySelector('[data-route=settings]').click();");
        foreach(var option in new[]{"en","zh-CN"}){
            bool expectedEnglish=option=="en";
            await core.ExecuteScriptAsync("(()=>{const s=document.querySelector('#language');s.value='"+option+"';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
            for(int i=0;i<30&&englishCaption!=expectedEnglish;i++)await Task.Delay(100);
            if(englishCaption!=expectedEnglish||Text!=CaptionName||
                await core.ExecuteScriptAsync("document.title")!=LocalData.Json.Serialize(CaptionName))
                throw new InvalidOperationException("The app name or interface language did not match.");
            string disclaimer=option=="en"?"Disclaimer":"免责声明";
            const string disclaimerTest=@"(() => {
                const trigger=document.querySelector('[data-act=disclaimer-open]');
                const dialog=document.querySelector('#disclaimer-dialog');
                trigger.click();
                const title=dialog.open&&dialog.querySelector('h2').textContent;
                dialog.querySelector('[data-act=disclaimer-close]').click();
                return !dialog.open&&document.activeElement===trigger?title:null;
            })()";
            if(await core.ExecuteScriptAsync("document.querySelector('[data-act=disclaimer-open]').focus();"+disclaimerTest)!=LocalData.Json.Serialize(disclaimer))
                throw new InvalidOperationException("Localized disclaimer did not open, close, or restore focus.");
        }
        if(SystemCaption)return;
        var bounds=RectangleToScreen(ClientRectangle);
        WindowRect frame;
        if(view.Bounds!=ClientRectangle||!GetWindowRect(Handle,out frame)||bounds.Top!=frame.Top||bounds.Left!=frame.Left||bounds.Right!=frame.Right||bounds.Bottom!=frame.Bottom)
            throw new InvalidOperationException("An unthemed native band remains around the client.");
        uint rendering;
        if(DwmGetWindowAttribute(Handle,1,out rendering,sizeof(uint))>=0&&rendering!=0)
            throw new InvalidOperationException("DWM is still drawing a non-client frame.");
        TestRoundedCorners();
        int midX=bounds.Left+bounds.Width/2,midY=bounds.Top+bounds.Height/2;
        TestResizeHit(midX,bounds.Top+1,12);
        TestResizeHit(midX,bounds.Bottom-1,15);
        TestResizeHit(bounds.Left+1,midY,10);
        TestResizeHit(bounds.Right-1,midY,11);
        TestResizeHit(bounds.Right-1,bounds.Bottom-1,17);
        if(await core.ExecuteScriptAsync("!document.querySelector('#window-controls').hidden && document.querySelectorAll('#window-controls button').length===3")!="true")
            throw new InvalidOperationException("In-page window controls did not load.");
        await core.ExecuteScriptAsync("document.querySelector('[data-act=window-maximize]').click();");
        await AwaitWindowState(FormWindowState.Maximized);
        if(frameLayer!=null||Region!=null||RectangleToScreen(ClientRectangle)!=Screen.FromHandle(Handle).WorkingArea||view.Bounds!=ClientRectangle)
            throw new InvalidOperationException("Maximized client does not fit the monitor work area.");
        if(await core.ExecuteScriptAsync("document.elementFromPoint(innerWidth-1,0)?.closest('button')?.dataset.act==='window-close'")!="true")
            throw new InvalidOperationException("The maximized close button does not reach the top-right corner.");
        await core.ExecuteScriptAsync("document.querySelector('[data-act=window-maximize]').click();");
        await AwaitWindowState(FormWindowState.Normal);
        TestRoundedCorners();
        await core.ExecuteScriptAsync("document.querySelector('[data-act=window-minimize]').click();");
        await AwaitWindowState(FormWindowState.Minimized);
        if(frameLayer!=null)throw new InvalidOperationException("Minimized window left a frame behind.");
        WindowState=FormWindowState.Normal;
        await Task.Delay(100);
    }
    private void TestRoundedCorners(){
        WindowRect edge;
        if(frameLayer==null||!IsWindowVisible(frameLayer.Handle)||!GetWindowRect(frameLayer.Handle,out edge)||
            edge.Left>=Left||edge.Top>=Top||edge.Right<=Right||edge.Bottom<=Bottom||
            Left-edge.Left!=edge.Right-Right||Top-edge.Top!=edge.Bottom-Bottom)
            throw new InvalidOperationException("The window outline does not surround the client.");
        if(Region==null||Region.IsVisible(0,0)||Region.IsVisible(Width-1,0)||
            Region.IsVisible(0,Height-1)||Region.IsVisible(Width-1,Height-1)||
            !Region.IsVisible(Width/2,1)||!Region.IsVisible(Width-2,Height/2))
            throw new InvalidOperationException("Normal window corner clipping or edge geometry failed.");
    }
    private async Task AwaitWindowState(FormWindowState expected){
        for(int i=0;i<30&&WindowState!=expected;i++)await Task.Delay(100);
        if(WindowState!=expected)throw new InvalidOperationException("Window did not enter the expected state: "+expected);
    }
    private void TestResizeHit(int x,int y,int expected){
        var packed=new IntPtr((x&0xffff)|((y&0xffff)<<16));
        if(SendMessage(Handle,0x0084,IntPtr.Zero,packed).ToInt32()!=expected)
            throw new InvalidOperationException("A window edge no longer supports resizing.");
    }
}
