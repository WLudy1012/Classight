using System.Net;
using System.Net.Http.Json;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class PersonalTokenTests
{
    private const string Tokens = "/api/v1/me/tokens";
    private const string Profile = "/api/v1/me/profile";
    private const string Blog = "/api/v1/plugins/blog/api/posts";

    [Fact]
    public async Task Scoped_tokens_are_shown_once_and_rotation_and_revocation_take_effect()
    {
        await using var app = new ApiFactory();
        using var owner = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var scopes = (await Kit.Json(await owner.GetAsync(Tokens))).GetProperty("scopeRequirements");
        Assert.Contains("blog.read", scopes.GetProperty("blog.write").EnumerateArray().Select(x => x.GetString()));
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(Tokens, new { name = "missing read", scopes = new[] { "blog.write" } })).StatusCode);
        var created = await Kit.Json(await owner.PostAsJsonAsync(Tokens, new { name = "reader", scopes = new[] { "profile.read", "blog.read" } }));
        var id = created.GetProperty("token").GetProperty("id").GetGuid();
        var secret = created.GetProperty("secret").GetString()!;
        var (memberClient, _) = await Kit.Member(app, owner, "token-member");
        using var member = memberClient;
        Assert.Empty((await Kit.Json(await member.GetAsync(Tokens))).GetProperty("tokens").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await member.GetAsync($"{Tokens}/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await member.PostAsync($"{Tokens}/{id}/rotate", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await member.DeleteAsync($"{Tokens}/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostAsJsonAsync(Tokens, new { name = "expired", scopes = new[] { "profile.read" }, expiresAt = DateTimeOffset.UtcNow.AddDays(-1) })).StatusCode);
        using var delegated = app.As(secret);
        Assert.Equal(HttpStatusCode.OK, (await delegated.GetAsync(Profile)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await delegated.GetAsync(Blog)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await delegated.PostAsJsonAsync(Blog, new { title = "draft", body = "draft" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await delegated.GetAsync(Tokens)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await delegated.GetAsync("/api/v1/admin/users")).StatusCode);
        Assert.DoesNotContain(secret, await owner.GetStringAsync(Tokens));
        Assert.DoesNotContain(secret, await owner.GetStringAsync($"{Tokens}/{id}"));
        var rotated = await Kit.Json(await owner.PostAsync($"{Tokens}/{id}/rotate", null));
        using var replacement = app.As(rotated.GetProperty("secret").GetString()!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await delegated.GetAsync(Profile)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await replacement.GetAsync(Profile)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"{Tokens}/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await replacement.GetAsync(Profile)).StatusCode);
    }

    [Fact]
    public async Task Token_permissions_follow_the_live_account()
    {
        await using var app = new ApiFactory();
        using var owner = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var created = await Kit.Json(await owner.PostAsJsonAsync(Tokens, new { name = "publisher", scopes = new[] { "blog.read", "blog.write" } }));
        using var delegated = app.As(created.GetProperty("secret").GetString()!);
        var post = new { title = "Draft", body = "A draft", published = false };
        Assert.Equal(HttpStatusCode.Created, (await delegated.PostAsJsonAsync(Blog, post)).StatusCode);
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var role = await db.Roles.SingleAsync(x => x.Name == "SuperAdmin");
        role.Permissions = role.Permissions.Where(p => p != "blog.write").ToArray();
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await delegated.PostAsJsonAsync(Blog, post)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(Tokens, new { name = "writer", scopes = new[] { "blog.read", "blog.write" } })).StatusCode);
        var user = await db.Users.SingleAsync(x => x.Username == "admin");
        user.Disabled = true;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Unauthorized, (await delegated.GetAsync(Blog)).StatusCode);
    }
}
