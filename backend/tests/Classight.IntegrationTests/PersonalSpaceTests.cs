using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class PersonalSpaceTests
{
    private const string Mine = "/api/v1/me/space";
    private const string Username = "spaceowner";
    private const string Password = "IntegrationSpace123!";

    [Fact]
    public async Task Personal_space_modes_are_owned_private_by_default_and_published_explicitly()
    {
        await using var app = new ApiFactory();
        using var admin = app.Client(); using var owner = app.Client(); using var visitor = app.Client();
        await SignIn(admin, "admin", "IntegrationAdmin123!");
        var id = await CreateOwner(admin);
        await SignIn(owner, Username, Password);
        var path = $"/api/v1/spaces/{id}";
        var initial = await Read(await owner.GetAsync(Mine));
        Assert.Equal(id, initial.GetProperty("userId").GetGuid());
        Assert.Equal(0, initial.GetProperty("version").GetInt64());
        Assert.False(initial.GetProperty("isPublic").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await visitor.PutAsJsonAsync(Mine, new { })).StatusCode);

        var poster = await Read(await owner.PutAsJsonAsync(Mine, new { version = 0, mode = "template", template = "poster", title = "我的海报", intro = "介绍", isPublic = true }));
        Assert.Equal("poster", poster.GetProperty("template").GetString());
        Assert.Equal("我的海报", (await Read(await visitor.GetAsync(path))).GetProperty("title").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await owner.PutAsJsonAsync(Mine, new { version = 0, mode = "template", template = "notebook" })).StatusCode);

        const string html = "<h1>My page</h1>";
        await Read(await owner.PutAsJsonAsync(Mine, new { version = 1, mode = "html", template = "poster", html, isPublic = true }));
        var published = await visitor.GetAsync(path);
        Assert.Equal("application/json", published.Content.Headers.ContentType?.MediaType);
        Assert.Equal(html, (await Read(published)).GetProperty("html").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutAsJsonAsync(Mine, new { version = 2, mode = "link", template = "poster", destination = "javascript:alert(1)" })).StatusCode);
        var link = await Read(await owner.PutAsJsonAsync(Mine, new { version = 2, mode = "link", template = "poster", destination = "https://example.com/page", isPublic = true }));
        Assert.Equal("https://example.com/page", link.GetProperty("destination").GetString());
        Assert.Equal(JsonValueKind.Null, link.GetProperty("html").ValueKind);

        await Read(await admin.PostAsJsonAsync($"/api/v1/admin/users/{id}/disable", new { }));
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/v1/admin/users/{id}")).StatusCode);
        var newId = await CreateOwner(admin);
        Assert.NotEqual(id, newId);
        Assert.Equal(HttpStatusCode.NotFound, (await visitor.GetAsync(path)).StatusCode);
        await SignIn(owner, Username, Password);
        var fresh = await Read(await owner.GetAsync(Mine));
        Assert.Equal(newId, fresh.GetProperty("userId").GetGuid());
        Assert.False(fresh.GetProperty("isPublic").GetBoolean());
    }

    [Fact]
    public async Task Directory_lists_only_published_spaces_for_signed_in_members()
    {
        await using var app = new ApiFactory();
        using var admin = app.Client();
        using var owner = app.Client();
        using var guest = app.Client();
        await SignIn(admin, "admin", "IntegrationAdmin123!");
        var id = await CreateOwner(admin);
        await SignIn(owner, Username, Password);

        Assert.Empty((await Read(await owner.GetAsync("/api/v1/spaces"))).EnumerateArray());
        await Kit.Problem(await guest.GetAsync("/api/v1/spaces"), HttpStatusCode.Unauthorized, "auth.token_invalid");

        await Read(await owner.PutAsJsonAsync(Mine, new { version = 0, mode = "template", template = "poster", title = "公开空间", intro = "看看我的主页", isPublic = true }));
        var listed = Assert.Single((await Read(await owner.GetAsync("/api/v1/spaces"))).EnumerateArray());
        Assert.Equal(id, listed.GetProperty("userId").GetGuid());
        Assert.Equal("公开空间", listed.GetProperty("title").GetString());
        Assert.Equal("poster", listed.GetProperty("template").GetString());
        Assert.False(listed.TryGetProperty("html", out _));

        await Read(await owner.PutAsJsonAsync(Mine, new { version = 1, mode = "template", template = "poster", title = "公开空间", intro = "看看我的主页", isPublic = false }));
        Assert.Empty((await Read(await owner.GetAsync("/api/v1/spaces"))).EnumerateArray());
    }

    private static async Task<Guid> CreateOwner(HttpClient admin) => (await Read(await admin.PostAsJsonAsync("/api/v1/admin/users", new { username = Username, password = Password, displayName = "Space Owner" }))).GetProperty("id").GetGuid();

    private static async Task SignIn(HttpClient client, string account, string password)
    {
        client.DefaultRequestHeaders.Authorization = null;
        var login = await Read(await client.PostAsJsonAsync("/api/v1/auth/login", new { account, password }));
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.GetProperty("accessToken").GetString());
    }

    private static async Task<JsonElement> Read(HttpResponseMessage response)
    {
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {body.RootElement}");
        return body.RootElement.Clone();
    }
}
