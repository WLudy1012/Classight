using System.Net;
using System.Net.Http.Headers;
using Classight.SharedKernel;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class DownloadTests
{
    [Fact]
    public async Task Native_client_downloads_are_anonymous_range_capable_and_reject_unsupported_names()
    {
        await using var app = new ApiFactory();
        var directory = Path.Combine(app.Root, "downloads");
        Directory.CreateDirectory(directory);
        var tag = Guid.NewGuid().ToString("N")[..8];
        var apkName = $"Classight-{tag}.apk";
        var msiName = $"Classight-{tag}-x64.msi";
        var apkBytes = new byte[4096];
        for (var i = 0; i < apkBytes.Length; i++) apkBytes[i] = (byte)(i % 251);
        var msiBytes = new byte[2048];
        for (var i = 0; i < msiBytes.Length; i++) msiBytes[i] = (byte)(255 - (i % 253));
        await File.WriteAllBytesAsync(Path.Combine(directory, apkName), apkBytes);
        await File.WriteAllBytesAsync(Path.Combine(directory, msiName), msiBytes);
        using var client = app.Client(); // anonymous: no Authorization header

        var apk = await client.GetAsync($"/downloads/{apkName}");
        Assert.Equal(HttpStatusCode.OK, apk.StatusCode);
        Assert.Equal("application/vnd.android.package-archive", apk.Content.Headers.ContentType?.MediaType);
        Assert.Equal("attachment", apk.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal(apkName, apk.Content.Headers.ContentDisposition?.FileName?.Trim('"'));
        Assert.Equal(apkBytes, await apk.Content.ReadAsByteArrayAsync());
        Assert.Contains("immutable", apk.Headers.CacheControl?.ToString());
        Assert.True(apk.Headers.TryGetValues("X-Content-Type-Options", out var nosniff) && nosniff.Contains("nosniff"));

        // API-style alias for the same file; content type comes from the extension (MSI installer).
        var msi = await client.GetAsync($"/api/v1/downloads/{msiName}");
        Assert.Equal(HttpStatusCode.OK, msi.StatusCode);
        Assert.Equal("application/x-msi", msi.Content.Headers.ContentType?.MediaType);
        Assert.Equal(msiBytes, await msi.Content.ReadAsByteArrayAsync());

        // Range requests (resume support) are served as 206 partial content.
        using var rangeRequest = new HttpRequestMessage(HttpMethod.Get, $"/downloads/{apkName}");
        rangeRequest.Headers.Range = new RangeHeaderValue(10, 19);
        var partial = await client.SendAsync(rangeRequest);
        Assert.Equal(HttpStatusCode.PartialContent, partial.StatusCode);
        Assert.Equal(apkBytes[10..20], await partial.Content.ReadAsByteArrayAsync());
        Assert.Equal(10, partial.Content.Headers.ContentRange?.From);
        Assert.Equal(19, partial.Content.Headers.ContentRange?.To);

        // HEAD (used by curl -I / download managers) works without a body.
        using var headRequest = new HttpRequestMessage(HttpMethod.Head, $"/downloads/{msiName}");
        var head = await client.SendAsync(headRequest);
        Assert.Equal(HttpStatusCode.OK, head.StatusCode);
        Assert.Equal(msiBytes.Length, head.Content.Headers.ContentLength);

        // Unknown file, wrong extension and missing file are JSON 404s.
        await Kit.Problem(await client.GetAsync("/downloads/Classight-nope.apk"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await client.GetAsync($"/downloads/{tag}.exe"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await client.GetAsync($"/downloads/{tag}.msi"), HttpStatusCode.NotFound, "resource.not_found");

        try { File.Delete(Path.Combine(directory, apkName)); File.Delete(Path.Combine(directory, msiName)); } catch { /* best effort */ }
    }
}
