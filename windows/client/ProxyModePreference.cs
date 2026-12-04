using System;
using System.IO;
using System.Security.Cryptography;

internal static class ProxyModePreference {
    private static string PathIn(string root){return Path.Combine(root,"proxy-mode.dat");}

    internal static string Read(string root){
        try{return LocalData.Read(PathIn(root))=="tun"?"tun":"system";}
        catch(Exception error){
            if(!(error is IOException||error is UnauthorizedAccessException||error is CryptographicException||error is ArgumentException))throw;
            return "system";
        }
    }
    internal static void Write(string root,string mode){
        LocalData.Write(PathIn(root),mode);
    }
    internal static void PreserveRunningTun(string root){
        string path=PathIn(root);
        if(!Directory.Exists(root)||File.Exists(path))return;
        string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            File.WriteAllBytes(temp,LocalData.Encrypt("tun"));
            try{File.Move(temp,path);}
            catch(IOException){if(!File.Exists(path))throw;}
        }finally{File.Delete(temp);}
    }
}
