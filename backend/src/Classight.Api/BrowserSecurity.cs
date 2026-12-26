using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace Classight.Api;

internal static class BrowserSecurity
{
    internal static void UseBrowserSecurity(this WebApplication app)
    {
        if (app.Configuration.GetValue<bool>("Security:TrustLoopbackProxy"))
        {
            var proxy = new ForwardedHeadersOptions
            {
                ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
                ForwardLimit = 1
            };
            proxy.KnownIPNetworks.Clear();
            proxy.KnownProxies.Clear();
            proxy.KnownProxies.Add(IPAddress.Loopback);
            proxy.KnownProxies.Add(IPAddress.IPv6Loopback);
            app.UseForwardedHeaders(proxy);
        }
        if (!app.Environment.IsDevelopment()) app.UseHsts();

        app.Use(async (http, next) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            http.Response.OnStarting(() =>
            {
                var headers = http.Response.Headers;
                headers.XContentTypeOptions = "nosniff";
                headers.TryAdd("Referrer-Policy", "strict-origin");
                if (!http.Request.Path.StartsWithSegments("/api") &&
                    http.Response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true)
                {
                    headers.Append("Content-Security-Policy", "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
                    headers.TryAdd("X-Frame-Options", "SAMEORIGIN");
                    headers.TryAdd("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
                }
                return Task.CompletedTask;
            });
            await next(http);
        });
    }
}
