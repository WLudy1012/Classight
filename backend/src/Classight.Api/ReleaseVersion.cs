using System.Reflection;

namespace Classight.Api;

internal static class ReleaseVersion
{
    public static string Current { get; } = typeof(Program).Assembly
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";
}
