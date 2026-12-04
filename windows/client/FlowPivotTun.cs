using System;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;

internal static class FlowPivotTun {
    internal const string Name="FlowPivot-TUN", Address="198.18.0.1";
    private static readonly IPAddress Ip=IPAddress.Parse(Address);

    internal static bool IsAdapter(NetworkInterface adapter){
        return string.Equals(adapter.Name,Name,StringComparison.OrdinalIgnoreCase);
    }
    internal static bool UsesAddress(NetworkInterface adapter){
        return adapter.OperationalStatus==OperationalStatus.Up&&
            adapter.GetIPProperties().UnicastAddresses.Any(address=>address.Address.Equals(Ip));
    }
    internal static bool IsUp(){
        return NetworkInterface.GetAllNetworkInterfaces().Any(adapter=>IsAdapter(adapter)&&UsesAddress(adapter));
    }
}
