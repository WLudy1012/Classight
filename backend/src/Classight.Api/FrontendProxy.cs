using System.Net;
using Yarp.ReverseProxy.Forwarder;

namespace Classight.Api;

public sealed class FrontendProxy : IDisposable
{
    private const string LoopHeader = "X-Classight-Proxy-Hop";
    private readonly string marker = Guid.NewGuid().ToString("N");
    private readonly HttpMessageInvoker client = new(new SocketsHttpHandler
    {
        UseProxy = false,
        AllowAutoRedirect = false,
        AutomaticDecompression = DecompressionMethods.None,
        UseCookies = false,
        EnableMultipleHttp2Connections = true,
        ConnectTimeout = TimeSpan.FromSeconds(15)
    });
    private readonly ForwarderRequestConfig requestConfig = new() { ActivityTimeout = TimeSpan.FromSeconds(100) };
    private readonly IHttpForwarder forwarder;
    private readonly HttpTransformer transformer;
    private readonly string? address;
    private readonly string? adminAddress;

    public FrontendProxy(IConfiguration configuration, IHttpForwarder forwarder)
    {
        this.forwarder = forwarder;
        address = ReadOrigin(configuration, "FrontendProxy:Address");
        adminAddress = ReadOrigin(configuration, "FrontendProxy:AdminAddress");
        transformer = new FrontendTransformer(marker);
    }

    private static string? ReadOrigin(IConfiguration configuration, string key)
    {
        var configured = configuration[key]?.Trim();
        if (string.IsNullOrEmpty(configured)) return null;
        if (!Uri.TryCreate(configured, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
            !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Query) ||
            !string.IsNullOrEmpty(uri.Fragment) || uri.AbsolutePath != "/")
            throw new InvalidOperationException($"{key} must be an HTTP(S) origin without credentials, path, query or fragment.");
        return uri.GetLeftPart(UriPartial.Authority) + "/";
    }

    public bool Enabled => address is not null || adminAddress is not null;
    public string? Destination(PathString path) => path.StartsWithSegments("/admin") ? adminAddress ?? address : address;

    public async Task Forward(HttpContext context)
    {
        if (context.Request.Headers[LoopHeader] == marker)
        {
            context.Response.StatusCode = StatusCodes.Status508LoopDetected;
            return;
        }
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
        {
            context.Response.StatusCode = StatusCodes.Status405MethodNotAllowed;
            context.Response.Headers.Allow = "GET, HEAD";
            return;
        }
        await forwarder.SendAsync(context, Destination(context.Request.Path)!, client, requestConfig, transformer);
    }

    public void Dispose() => client.Dispose();

    private sealed class FrontendTransformer(string marker) : HttpTransformer
    {
        public override async ValueTask TransformRequestAsync(HttpContext context, HttpRequestMessage request, string destinationPrefix, CancellationToken cancellationToken)
        {
            await base.TransformRequestAsync(context, request, destinationPrefix, cancellationToken);
            request.Headers.Host = null;
            request.Headers.Remove("Authorization");
            request.Headers.Remove("Cookie");
            request.Headers.Remove(LoopHeader);
            request.Headers.TryAddWithoutValidation(LoopHeader, marker);
        }

        public override async ValueTask<bool> TransformResponseAsync(HttpContext context, HttpResponseMessage? response, CancellationToken cancellationToken)
        {
            var result = await base.TransformResponseAsync(context, response, cancellationToken);
            context.Response.Headers.Remove("Set-Cookie");
            return result;
        }
    }
}
