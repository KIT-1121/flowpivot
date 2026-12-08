using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.CSharp.RuntimeBinder;

internal static class VideoDownloaderLaunch {
    internal static void Open(){
        var directory=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"video-downloader");
        var program=Path.Combine(directory,"VideoDownloader.exe");
        if(!File.Exists(program))throw new InvalidOperationException("视频下载组件缺失，请重新安装或完整解压 ZPN。");
        try{
            if(!ClientService.Elevated()){
                using(Process.Start(new ProcessStartInfo(program){WorkingDirectory=directory,UseShellExecute=true})){}
                return;
            }
            OpenFromDesktop(program,directory);
        }catch(Exception error){
            if(!(error is COMException||error is RuntimeBinderException||error is Win32Exception||error is InvalidOperationException))throw;
            throw new InvalidOperationException("无法打开视频下载工具。请确认 Windows 桌面资源管理器正在运行。",error);
        }
    }

    private static void OpenFromDesktop(string program,string directory){
        // Use the desktop Explorer shell so the downloader runs with the desktop user's permissions.
        const int desktopWindow=8, requireDispatch=1, showNormal=1;
        var shellWindows=new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39");
        dynamic windows=Activator.CreateInstance(Type.GetTypeFromCLSID(shellWindows,true));
        object location=0, root=null;
        int handle;
        dynamic desktop=windows.FindWindowSW(ref location,ref root,desktopWindow,out handle,requireDispatch);
        if(desktop==null)throw new InvalidOperationException("Windows desktop shell is unavailable.");
        desktop.Document.Application.ShellExecute(program,"",directory,"open",showNormal);
    }
}
