using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// A Win32 region has only binary coverage. Paint the antialiased contour and
// shadow across that boundary, leaving the WebView and its hit testing intact.
internal sealed class WindowFrame : NativeWindow, IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    private struct Blend { public byte operation,flags,opacity,alpha; }
    [DllImport("user32.dll",SetLastError=true)]
    private static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr screen,ref Point position,ref Size size,
        IntPtr source,ref Point origin,uint key,ref Blend blend,uint flags);
    [DllImport("user32.dll",SetLastError=true)]
    private static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int width,int height,uint flags);
    [DllImport("gdi32.dll",SetLastError=true)] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);

    private Size lastSize;
    private int lastDpi;
    private bool lastDark,lastActive;
    internal WindowFrame(IntPtr owner){
        CreateHandle(new CreateParams{
            Parent=owner, Style=unchecked((int)0x80000000), // WS_POPUP
            ExStyle=0x80000|0x20|0x80|0x08000000 // layered, transparent, tool window, no activate
        });
    }
    internal static GraphicsPath Outline(RectangleF rect,float radius){
        var path=new GraphicsPath();
        float d=Math.Min(2*radius,Math.Min(rect.Width,rect.Height));
        path.AddArc(rect.Left,rect.Top,d,d,180,90);
        path.AddArc(rect.Right-d,rect.Top,d,d,270,90);
        path.AddArc(rect.Right-d,rect.Bottom-d,d,d,0,90);
        path.AddArc(rect.Left,rect.Bottom-d,d,d,90,90);
        path.CloseFigure();
        return path;
    }
    private static void Paint(Graphics g,Rectangle bounds,int dpi,bool dark,bool active){
        float scale=dpi/96f,radius=14*scale;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        g.PixelOffsetMode=PixelOffsetMode.Half;
        // Concentric strokes keep the centre transparent. Drop the shadow
        // slightly below the window and fade it out towards its perimeter.
        for(int i=16;i>0;i--){
            float distance=i*scale;
            var rect=RectangleF.Inflate(bounds,distance,distance);
            rect.Y+=distance*.28f;
            int alpha=(int)((active?33:19)*Math.Exp(-i*.18));
            using(var path=Outline(rect,radius+distance))
            using(var pen=new Pen(Color.FromArgb(alpha,15,26,45),2.2f*scale))
                g.DrawPath(pen,path);
        }
        Color edge=dark?(active?Color.FromArgb(100,114,133):Color.FromArgb(75,89,104)):
            (active?Color.FromArgb(162,174,193):Color.FromArgb(182,192,205));
        using(var path=Outline(bounds,radius))
        using(var pen=new Pen(edge,Math.Max(1.65f,1.45f*scale)))g.DrawPath(pen,path);
    }
    internal void Sync(Rectangle bounds,int dpi,bool dark,bool active){
        int pad=(int)Math.Ceiling(22*dpi/96.0);
        var pos=new Point(bounds.X-pad,bounds.Y-pad);
        var size=new Size(bounds.Width+pad*2,bounds.Height+pad*2);
        // Moving an existing frame requires no bitmap allocation or repaint.
        if(lastSize!=size||lastDpi!=dpi||lastDark!=dark||lastActive!=active){
            using(var bitmap=new Bitmap(size.Width,size.Height,PixelFormat.Format32bppPArgb)){
                using(var g=Graphics.FromImage(bitmap))Paint(g,new Rectangle(pad,pad,bounds.Width,bounds.Height),dpi,dark,active);
                var dc=CreateCompatibleDC(IntPtr.Zero);
                if(dc==IntPtr.Zero)throw new Win32Exception();
                try{
                    var handle=bitmap.GetHbitmap(Color.FromArgb(0));
                    var old=SelectObject(dc,handle);
                    try{
                        if(old==IntPtr.Zero)throw new Win32Exception();
                        var blend=new Blend{opacity=255,alpha=1};
                        var origin=Point.Empty;
                        if(!UpdateLayeredWindow(Handle,IntPtr.Zero,ref pos,ref size,dc,ref origin,0,ref blend,2))
                            throw new Win32Exception();
                    }finally{if(old!=IntPtr.Zero)SelectObject(dc,old);DeleteObject(handle);}
                }finally{DeleteDC(dc);}
            }
            lastSize=size;lastDpi=dpi;lastDark=dark;lastActive=active;
        }
        const uint noSize=1,noZOrder=4,noActivate=16,show=64;
        if(!SetWindowPos(Handle,IntPtr.Zero,pos.X,pos.Y,0,0,noSize|noZOrder|noActivate|show))
            throw new Win32Exception();
    }
    public void Dispose(){if(Handle!=IntPtr.Zero)DestroyHandle();}
}
