using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Classight.Api;

/// <summary>
/// Anonymous hosting for the native clients (Android APK and desktop ZIP).
/// Files live outside the web root in <c>data/downloads</c> (or <c>Downloads:Directory</c>); only plain file
/// names with a supported package extension are accepted, so there is no path traversal surface.
/// </summary>
public static class DownloadEndpoints
{
    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".apk"] = "application/vnd.android.package-archive",
        [".msi"] = "application/x-msi",
        [".zip"] = "application/zip", // legacy portable desktop build; kept for existing links
    };

    public static void Map(IEndpointRouteBuilder endpoints)
    {
        // /downloads/... is the public, shareable URL; /api/v1/downloads/... is the API-style alias.
        // MapGet alone does not match HEAD in ASP.NET Core minimal APIs, so map both verbs explicitly
        // (curl -I, download managers and browsers probe with HEAD).
        var methods = new[] { "GET", "HEAD" };
        endpoints.MapMethods("/downloads/{name}", methods, Download).AllowAnonymous().WithTags("Downloads");
        endpoints.MapMethods("/api/v1/downloads/{name}", methods, Download).AllowAnonymous().WithTags("Downloads");
    }

    private static IResult Download(string name, HttpContext http, IHostEnvironment env, IConfiguration config)
    {
        if (string.IsNullOrWhiteSpace(name) || name != Path.GetFileName(name) || name.StartsWith('.'))
            throw ApiException.NotFound();
        var extension = Path.GetExtension(name);
        if (!ContentTypes.TryGetValue(extension, out var contentType)) throw ApiException.NotFound();

        var directory = config["Downloads:Directory"];
        if (string.IsNullOrWhiteSpace(directory))
        {
            // Keep downloads next to the configured media storage (production: data/downloads next to data/media).
            var storage = config["Storage:LocalPath"];
            directory = !string.IsNullOrWhiteSpace(storage)
                ? Path.Combine(Path.GetDirectoryName(Path.GetFullPath(storage))!, "downloads")
                : Path.Combine(env.ContentRootPath, "data", "downloads");
        }
        directory = Path.GetFullPath(directory);
        var path = Path.GetFullPath(Path.Combine(directory, name));
        if (!path.StartsWith(directory + Path.DirectorySeparatorChar, StringComparison.Ordinal) || !File.Exists(path))
            throw ApiException.NotFound();

        http.Response.Headers.CacheControl = "public, max-age=604800, immutable";
        http.Response.Headers["X-Content-Type-Options"] = "nosniff";
        var info = new FileInfo(path);
        return Results.Stream(
            new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024, FileOptions.Asynchronous | FileOptions.SequentialScan),
            contentType,
            fileDownloadName: name,
            lastModified: new DateTimeOffset(info.LastWriteTimeUtc, TimeSpan.Zero),
            enableRangeProcessing: true);
    }
}
