using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Net.Http.Headers;

namespace Classight.Api;

public sealed class EmbeddedFrontend
{
    private readonly Dictionary<string, byte[]> files = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> tags = new(StringComparer.Ordinal);
    private readonly FileExtensionContentTypeProvider types = new();

    public EmbeddedFrontend()
    {
        using var stream = typeof(EmbeddedFrontend).Assembly.GetManifestResourceStream("Classight.Frontend.zip");
        if (stream is null) return;
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
        foreach (var entry in archive.Entries.Where(entry => !string.IsNullOrEmpty(entry.Name)))
        {
            using var source = entry.Open();
            using var target = new MemoryStream();
            source.CopyTo(target);
            var path = "/" + entry.FullName;
            var content = target.ToArray();
            files.Add(path, content);
            tags.Add(path, "\"" + Convert.ToHexString(SHA256.HashData(content)) + "\"");
        }
    }

    public bool Available => files.ContainsKey("/index.html");

    public async Task<bool> Serve(HttpContext http, string path)
    {
        if ((!HttpMethods.IsGet(http.Request.Method) && !HttpMethods.IsHead(http.Request.Method)) || !files.TryGetValue(path, out var content)) return false;
        var tag = tags[path];
        http.Response.ContentType = types.TryGetContentType(path, out var type) ? type : "application/octet-stream";
        http.Response.Headers.CacheControl = path.StartsWith("/assets/", StringComparison.Ordinal) || path.StartsWith("/admin/assets/", StringComparison.Ordinal)
            ? "public, max-age=31536000, immutable" : "no-cache";
        http.Response.Headers.ETag = tag;
        if (http.Request.Headers.IfNoneMatch.ToString().Split(',').Any(value => value.Trim() == tag || value.Trim() == "*"))
        {
            http.Response.StatusCode = StatusCodes.Status304NotModified;
            http.Response.ContentLength = null;
            return true;
        }
        http.Response.ContentLength = content.Length;
        if (!HttpMethods.IsHead(http.Request.Method)) await http.Response.Body.WriteAsync(content, http.RequestAborted);
        return true;
    }
}
