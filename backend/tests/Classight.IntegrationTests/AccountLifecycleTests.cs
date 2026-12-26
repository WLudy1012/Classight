using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class AccountLifecycleTests
{
    [Fact]
    public async Task Expired_lockout_starts_a_new_window_and_parallel_sign_ins_share_account_state()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(x => x.Username == "admin");
        user.Email = "admin@class.example";
        user.NormalizedEmail = user.Email.ToUpperInvariant();
        user.LockedUntil = DateTimeOffset.UtcNow.AddMinutes(-1);
        user.FailedAttempts = 5;
        await db.SaveChangesAsync();

        var attempt = await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "admin", password = "mistyped" });
        await Kit.Problem(attempt, HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        await db.Entry(user).ReloadAsync();
        Assert.Null(user.LockedUntil);
        Assert.Equal(1, user.FailedAttempts);

        await Task.WhenAll(Kit.Login(client, user.Username, "IntegrationAdmin123!"), Kit.Login(client, user.Email!, "IntegrationAdmin123!"));
        await db.Entry(user).ReloadAsync();
        Assert.Equal(0, user.FailedAttempts);
        Assert.Equal(2, await db.Sessions.CountAsync(x => x.UserId == user.Id && !x.Revoked));
    }

    [Fact]
    public async Task Generated_passwords_follow_policy_and_each_reset_replaces_the_previous_password()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        using var admin = app.As(await Kit.Login(client, "admin", "IntegrationAdmin123!"));
        var security = await Kit.Json(await admin.GetAsync("/api/v1/admin/settings/security"));
        await Kit.Json(await admin.PutAsJsonAsync("/api/v1/admin/settings/security", new { version = Version(security), minPasswordLength = 64 }));
        async Task<JsonElement> Create(string username) => await Kit.Json(await admin.PostAsJsonAsync("/api/v1/admin/users", new { username, displayName = username, roles = new[] { "Member" } }));
        var first = await Create("generated-one");
        var other = await Create("generated-two");
        var resetPath = $"/api/v1/admin/users/{first.GetProperty("id").GetGuid()}/reset-password";
        var reset = await Kit.Json(await admin.PostAsJsonAsync(resetPath, new { version = Version(first) }));
        await Kit.Problem(await admin.PostAsJsonAsync(resetPath, new { version = Version(first) }), HttpStatusCode.Conflict, "resource.version_mismatch");
        var latest = await Kit.Json(await admin.PostAsJsonAsync(resetPath, new { version = Version(reset.GetProperty("user")) }));
        var passwords = new[] { first, other, reset, latest }.Select(x => x.GetProperty("temporaryPassword").GetString()!).ToArray();
        Assert.Equal(4, passwords.Distinct().Count());
        Assert.All(passwords, password => Assert.Equal(64, password.Length));
        foreach (var password in new[] { passwords[0], passwords[2] })
            await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "generated-one", password }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        await Kit.Login(client, "generated-one", passwords[3]);
    }

    [Fact]
    public async Task Account_owns_its_class_profile_and_directory_edits_respect_versions_and_permissions()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        using var admin = app.As(await Kit.Login(client, "admin", "IntegrationAdmin123!"));
        var account = await Kit.Json(await admin.PostAsJsonAsync("/api/v1/admin/users", new
        {
            username = "class-profile", displayName = "Student", roles = new[] { "Member" }, bio = "private",
            roster = new { title = "Historian", intro = "directory text", joinedOn = "2026-09-01", listed = true }
        }));
        var roster = account.GetProperty("roster");
        var publicPath = $"/api/v1/class/members/{roster.GetProperty("id").GetGuid()}";
        var published = await Kit.Json(await client.GetAsync(publicPath));
        Assert.Equal("directory text", published.GetProperty("intro").GetString());
        Assert.False(published.TryGetProperty("bio", out _));
        using var self = app.As(await Kit.Login(client, "class-profile", account.GetProperty("temporaryPassword").GetString()!));
        // New accounts must set a main password before other APIs unlock.
        Assert.Equal(HttpStatusCode.NoContent, (await self.PostAsJsonAsync("/api/v1/auth/password/change", new { newPassword = "ClassProfilePass12345!" })).StatusCode);
        var profile = await Kit.Json(await self.GetAsync("/api/v1/me/profile"));
        Assert.Equal("Historian", profile.GetProperty("roster").GetProperty("title").GetString());
        await Kit.Problem(await self.PatchAsJsonAsync("/api/v1/me/profile", new { version = Version(profile), roster = new { version = Version(roster), listed = false } }), HttpStatusCode.Forbidden, "permission.denied");
        var updated = await Kit.Json(await self.PatchAsJsonAsync("/api/v1/me/profile", new { displayName = "Renamed", bio = "", version = Version(profile), roster = new { version = Version(roster), intro = "new intro" } }));
        Assert.Equal("", updated.GetProperty("bio").GetString());
        var path = $"/api/v1/admin/users/{account.GetProperty("id").GetGuid()}";
        await Kit.Problem(await admin.PatchAsJsonAsync(path, new { displayName = "Stale", version = Version(updated), roster = new { version = Version(roster), listed = false } }), HttpStatusCode.Conflict, "resource.version_mismatch");
        published = await Kit.Json(await client.GetAsync(publicPath));
        Assert.Equal("Renamed", published.GetProperty("displayName").GetString());
        Assert.Equal("new intro", published.GetProperty("intro").GetString());
        await Kit.Json(await admin.PatchAsJsonAsync(path, new { version = Version(updated), roster = new { version = Version(updated.GetProperty("roster")), listed = false, joinedOn = "" } }));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(publicPath)).StatusCode);
        await Kit.Json(await admin.DeleteAsync(path));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(path)).StatusCode);
        var replacement = await Kit.Json(await admin.PostAsJsonAsync("/api/v1/admin/users", new { username = "class-profile", displayName = "New owner", roles = new[] { "Member" } }));
        Assert.NotEqual(account.GetProperty("id").GetGuid(), replacement.GetProperty("id").GetGuid());
        Assert.False(replacement.GetProperty("roster").GetProperty("listed").GetBoolean());
        Assert.Equal("", replacement.GetProperty("bio").GetString());
    }

    private static long Version(JsonElement record) => record.GetProperty("version").GetInt64();
}
