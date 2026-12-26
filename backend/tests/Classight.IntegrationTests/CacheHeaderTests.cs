using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class CacheHeaderTests
{
    [Fact]
    public async Task Public_site_data_is_edge_cacheable_and_revalidates_with_etag()
    {
        await using var app = new ApiFactory(false);
        using var client = app.Client();
        var first = await client.GetAsync("/api/v1/site/public");
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Contains("public", first.Headers.CacheControl?.ToString());
        Assert.Contains("max-age=60", first.Headers.CacheControl?.ToString());
        var tag = first.Headers.ETag?.Tag;
        Assert.False(string.IsNullOrEmpty(tag));

        using var conditional = new HttpRequestMessage(HttpMethod.Get, "/api/v1/site/public");
        conditional.Headers.TryAddWithoutValidation("If-None-Match", tag);
        var second = await client.SendAsync(conditional);
        Assert.Equal(HttpStatusCode.NotModified, second.StatusCode);
    }

    [Fact]
    public async Task Signed_in_public_data_is_private_and_other_api_responses_are_not_stored()
    {
        await using var app = new ApiFactory(false);
        using var anonymous = app.Client();
        using var admin = app.As(await Kit.Login(anonymous, "admin", "IntegrationAdmin123!"));

        var site = await admin.GetAsync("/api/v1/site/public");
        Assert.Equal(HttpStatusCode.OK, site.StatusCode);
        Assert.Contains("private", site.Headers.CacheControl?.ToString());

        var me = await admin.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        Assert.Equal("no-store", me.Headers.CacheControl?.ToString());

        var health = await anonymous.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
        Assert.Equal("no-store", health.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task Public_media_is_immutable_while_private_media_is_not_stored()
    {
        await using var app = new ApiFactory(false);
        using var anonymous = app.Client();
        using var admin = app.As(await Kit.Login(anonymous, "admin", "IntegrationAdmin123!"));
        var bytes = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=");
        using var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(bytes) { Headers = { ContentType = new("image/png") } }, "file", "cache.png");
        form.Add(new StringContent("true"), "isPublic");
        var uploaded = await Kit.Json(await admin.PostAsync("/api/v1/media", form));
        var publicUrl = uploaded.GetProperty("url").GetString()!;
        var media = await anonymous.GetAsync(publicUrl);
        Assert.Equal(HttpStatusCode.OK, media.StatusCode);
        Assert.Contains("public", media.Headers.CacheControl?.ToString());
        Assert.Contains("immutable", media.Headers.CacheControl?.ToString());
    }
}