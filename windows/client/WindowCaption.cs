using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed partial class ClientWindow {
    private bool windowChromeReady, webDragRegions;
    private string captionTheme;
    private Color resizeSidebarColor;
    private bool englishCaption;
    private string CaptionName {get{return englishCaption?"FlowPivot":"流枢";}}
    private void SetLanguage(string language){
        englishCaption=language=="en";
        Text=CaptionName;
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
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref uint value,int size);
    private int ResizeEdge {get{return Math.Max(9,(9*DeviceDpi+48)/96);}}
    private void UpdateResizeBands(){
        // Windowed WebView2 receives pointer input over its own child HWNDs.
        // Reserve the side and bottom hit areas on the top-level window.
        int edge=SystemCaption||WindowState!=FormWindowState.Normal?0:ResizeEdge;
        var bands=new Padding(edge,0,edge,edge);
        if(Padding!=bands)Padding=bands;
        if(edge>0)Invalidate(new Rectangle(0,0,edge,ClientSize.Height));
    }
    protected override void OnResize(EventArgs e){UpdateResizeBands();base.OnResize(e);}
    protected override void OnDpiChanged(DpiChangedEventArgs e){base.OnDpiChanged(e);UpdateResizeBands();}
    protected override void OnPaintBackground(PaintEventArgs e){
        base.OnPaintBackground(e);
        if(Padding.Left==0||view==null||view.Width*96<=760*DeviceDpi||resizeSidebarColor.IsEmpty)return;
        using(var brush=new SolidBrush(resizeSidebarColor))
            e.Graphics.FillRectangle(brush,0,0,Padding.Left,ClientSize.Height-Padding.Bottom);
    }
    protected override void OnHandleCreated(EventArgs e){
        base.OnHandleCreated(e);
        UpdateResizeBands();
        if(!SystemCaption){
            const int borderColor=34;
            uint noBorder=0xfffffffe;
            if(DwmSetWindowAttribute(Handle,borderColor,ref noBorder,sizeof(uint))<0){
                // Older Windows builds do not provide the border-color attribute.
                const int renderingPolicy=2;
                uint disabled=1;
                DwmSetWindowAttribute(Handle,renderingPolicy,ref disabled,sizeof(uint));
            }
        }
    }
    protected override void WndProc(ref Message m){
        const int ncCalcSize=0x0083, ncHitTest=0x0084, htClient=1;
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
    private bool HandleWindowChrome(int id,string action){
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
            case "window-drag":
                Reply(id,true,null);
                if(!webDragRegions&&(Control.MouseButtons&MouseButtons.Left)!=0){
                    var point=Cursor.Position;
                    ReleaseCapture();
                    SendMessage(Handle,0x00A1,new IntPtr(2),new IntPtr((point.X&0xffff)|((point.Y&0xffff)<<16)));
                }
                return true;
            default:return false;
        }
    }
    private void ApplyCaptionTheme(string theme){
        Color bg,side;
        switch(theme){
            case "glass": bg=Color.FromArgb(243,245,248);side=Color.FromArgb(229,233,240);break;
            case "light": bg=Color.FromArgb(243,245,245);side=Color.FromArgb(234,240,240);break;
            case "dark": bg=Color.FromArgb(17,26,28);side=Color.FromArgb(16,25,27);break;
            case "mist": bg=Color.FromArgb(231,237,241);side=Color.FromArgb(220,229,235);break;
            case "paper": bg=Color.FromArgb(238,232,221);side=Color.FromArgb(229,220,205);break;
            case "ink": bg=Color.FromArgb(23,29,39);side=Color.FromArgb(27,36,49);break;
            default: throw new InvalidOperationException("不支持该主题。");
        }
        captionTheme=theme;
        if(!SystemInformation.HighContrast){resizeSidebarColor=side;BackColor=bg;view.DefaultBackgroundColor=bg;Invalidate();}
    }
    private async Task TestCaption(CoreWebView2 core){
        if(captionTheme!="paper"||await core.ExecuteScriptAsync("document.documentElement.dataset.theme")!="\"paper\"")
            throw new InvalidOperationException("Fresh profiles should default to paper.");
        await core.ExecuteScriptAsync("document.querySelector('[data-route=settings]').click();");
        foreach(var option in new[]{"en","zh-CN"}){
            string expected=option=="en"?"FlowPivot":"流枢";
            await core.ExecuteScriptAsync("(()=>{const s=document.querySelector('#language');s.value='"+option+"';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
            for(int i=0;i<30&&Text!=expected;i++)await Task.Delay(100);
            if(Text!=expected||CaptionName!=expected||await core.ExecuteScriptAsync("document.title")!=LocalData.Json.Serialize(expected))
                throw new InvalidOperationException("Single-language caption or page title did not update.");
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
        if(view.Dock!=DockStyle.Fill||view.Top!=0||!GetWindowRect(Handle,out frame)||bounds.Top!=frame.Top||bounds.Left!=frame.Left||bounds.Right!=frame.Right||bounds.Bottom!=frame.Bottom)
            throw new InvalidOperationException("An unthemed native band remains around the client.");
        if(view.Left!=ResizeEdge||view.Right!=ClientSize.Width-ResizeEdge||view.Bottom!=ClientSize.Height-ResizeEdge)
            throw new InvalidOperationException("WebView overlaps the window's native resize bands.");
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
        if(RectangleToScreen(ClientRectangle)!=Screen.FromHandle(Handle).WorkingArea||view.Bounds!=ClientRectangle)
            throw new InvalidOperationException("Maximized client does not fit the monitor work area.");
        await core.ExecuteScriptAsync("document.querySelector('[data-act=window-maximize]').click();");
        await AwaitWindowState(FormWindowState.Normal);
        await core.ExecuteScriptAsync("document.querySelector('[data-act=window-minimize]').click();");
        await AwaitWindowState(FormWindowState.Minimized);
        WindowState=FormWindowState.Normal;
        await Task.Delay(100);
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
