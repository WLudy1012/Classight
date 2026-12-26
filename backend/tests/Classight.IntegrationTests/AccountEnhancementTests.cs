using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class AccountEnhancementTests
{
    private const string Users = "/api/v1/admin/users";

    [Fact]
    public async Task Reset_password_issues_a_two_hour_single_use_secondary_password_and_keeps_the_main_password()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var member = await Kit.Member(app, admin, "temp_target");
        using var client = app.Client();

        var before = DateTimeOffset.UtcNow;
        var reset = await Kit.Json(await admin.PostAsJsonAsync($"{Users}/{member.Id}/reset-password", new { }));
        var temporary = reset.GetProperty("temporaryPassword").GetString()!;
        var expires = reset.GetProperty("temporaryPasswordExpiresAt").GetDateTimeOffset();
        Assert.InRange(expires, before.AddMinutes(119), before.AddMinutes(121));

        // The main password still works after a temporary password was issued.
        await Kit.Login(client, "temp_target", "MemberPass12345!");

        // The temporary password works exactly once.
        var first = await Kit.Json(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "temp_target", password = temporary }));
        Assert.Equal(member.Id, first.GetProperty("user").GetProperty("id").GetGuid());
        await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "temp_target", password = temporary }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        await Kit.Login(client, "temp_target", "MemberPass12345!");

        // A temporary password past its deadline is rejected.
        var second = await Kit.Json(await admin.PostAsJsonAsync($"{Users}/{member.Id}/reset-password", new { }));
        var expired = second.GetProperty("temporaryPassword").GetString()!;
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var user = await db.Users.SingleAsync(x => x.Id == member.Id);
            user.TemporaryPasswordExpiresAt = DateTimeOffset.UtcNow.AddMinutes(-1);
            await db.SaveChangesAsync();
        }
        await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "temp_target", password = expired }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        await Kit.Login(client, "temp_target", "MemberPass12345!");
    }

    [Fact]
    public async Task A_new_account_without_a_password_signs_in_with_the_temporary_password_and_sets_a_main_password()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var created = await Kit.Json(await admin.PostAsJsonAsync(Users, new { username = "temp_new", displayName = "新同学", roles = new[] { "同学" } }));
        var temporary = created.GetProperty("temporaryPassword").GetString()!;
        Assert.True(created.GetProperty("passwordChangeRequired").GetBoolean());
        Assert.True(created.TryGetProperty("temporaryPasswordExpiresAt", out _));

        using var client = app.Client();
        var login = await Kit.Json(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "temp_new", password = temporary }));
        Assert.True(login.GetProperty("user").GetProperty("passwordChangeRequired").GetBoolean());
        var token = login.GetProperty("accessToken").GetString()!;
        client.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);

        // Until a main password is set the API is locked to auth + shell endpoints, not just the UI hint.
        await Kit.Problem(await client.GetAsync("/api/v1/me/profile"), HttpStatusCode.Forbidden, "auth.password_change_required");
        await Kit.Problem(await client.GetAsync("/api/v1/spaces"), HttpStatusCode.Forbidden, "auth.password_change_required");
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/auth/sessions")).StatusCode);

        // First main password change needs only the session, because there is no known main password yet.
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/v1/auth/password/change", new { newPassword = "NewMainPass12345!" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/me/profile")).StatusCode);
        await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/password/change", new { currentPassword = "wrong", newPassword = "AnotherPass12345!" }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");

        var me = await Kit.Json(await client.GetAsync("/api/v1/auth/me"));
        Assert.False(me.GetProperty("passwordChangeRequired").GetBoolean());
        await Kit.Login(app.Client(), "temp_new", "NewMainPass12345!");
        await Kit.Problem(await app.Client().PostAsJsonAsync("/api/v1/auth/login", new { account = "temp_new", password = temporary }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");
    }

    [Fact]
    public async Task Super_admin_accounts_cannot_be_deleted_disabled_or_demoted_by_anyone()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var owner = await Kit.Json(await admin.PostAsJsonAsync(Users, new { username = "second_owner", displayName = "Second Owner", password = "OwnerPass12345!", roles = new[] { "SuperAdmin" } }));
        var ownerId = owner.GetProperty("id").GetGuid();
        var ownerVersion = owner.GetProperty("version").GetInt64();
        var roles = await Kit.Json(await admin.GetAsync("/api/v1/admin/roles"));
        var memberRole = roles.EnumerateArray().Single(x => x.GetProperty("name").GetString() == "同学");

        await Kit.Problem(await admin.DeleteAsync($"{Users}/{ownerId}"), HttpStatusCode.Conflict, "resource.conflict");
        await Kit.Problem(await admin.PostAsJsonAsync($"{Users}/{ownerId}/disable", new { version = ownerVersion }), HttpStatusCode.Conflict, "resource.conflict");
        await Kit.Problem(await admin.PutAsJsonAsync($"{Users}/{ownerId}/roles", new { roleIds = new[] { memberRole.GetProperty("id").GetGuid() }, version = ownerVersion }), HttpStatusCode.Conflict, "resource.conflict");

        var still = await Kit.Json(await admin.GetAsync($"{Users}/{ownerId}"));
        Assert.Equal("active", still.GetProperty("status").GetString());
        Assert.Contains("SuperAdmin", still.GetProperty("roles").EnumerateArray().Select(x => x.GetString()));

        // Generating a temporary password for another SuperAdmin is still allowed and leaves the account usable.
        var reset = await Kit.Json(await admin.PostAsJsonAsync($"{Users}/{ownerId}/reset-password", new { }));
        Assert.False(string.IsNullOrWhiteSpace(reset.GetProperty("temporaryPassword").GetString()));
        await Kit.Login(app.Client(), "second_owner", "OwnerPass12345!");
    }

    [Fact]
    public async Task Real_name_is_stored_searched_and_editable_by_the_owner()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var created = await Kit.Json(await admin.PostAsJsonAsync(Users, new { username = "realname_user", displayName = "昵称", realName = "张伟", password = "MemberPass12345!", roles = new[] { "同学" } }));
        var id = created.GetProperty("id").GetGuid();
        Assert.Equal("张伟", created.GetProperty("realName").GetString());

        var found = await Kit.Json(await admin.GetAsync($"{Users}?q=张伟"));
        Assert.Equal(id, Assert.Single(found.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());

        var updated = await Kit.Json(await admin.PatchAsJsonAsync($"{Users}/{id}", new { realName = "张伟明", version = created.GetProperty("version").GetInt64() }));
        Assert.Equal("张伟明", updated.GetProperty("realName").GetString());

        using var client = app.As(await Kit.Login(app.Client(), "realname_user", "MemberPass12345!"));
        var me = await Kit.Json(await client.GetAsync("/api/v1/auth/me"));
        Assert.Equal("张伟明", me.GetProperty("realName").GetString());
        var changed = await Kit.Json(await client.PatchAsJsonAsync("/api/v1/me/profile", new { realName = "张伟", version = me.GetProperty("version").GetInt64() }));
        Assert.Equal("张伟", changed.GetProperty("realName").GetString());
    }

    [Fact]
    public async Task Personal_spaces_are_addressed_by_account_name()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var owner = await Kit.Member(app, admin, "space_name_owner");
        using var visitor = app.Client();

        await Kit.Json(await owner.Client.PutAsJsonAsync("/api/v1/me/space", new { version = 0, mode = "template", template = "poster", title = "我的主页", intro = "欢迎", isPublic = true }));
        var byName = await Kit.Json(await visitor.GetAsync("/api/v1/spaces/space_name_owner"));
        Assert.Equal(owner.Id, byName.GetProperty("userId").GetGuid());
        Assert.Equal("space_name_owner", byName.GetProperty("username").GetString());
        Assert.Equal("我的主页", byName.GetProperty("title").GetString());
        // Case-insensitive account names and the legacy GUID link both keep working.
        Assert.Equal("我的主页", (await Kit.Json(await visitor.GetAsync("/api/v1/spaces/SPACE_NAME_OWNER"))).GetProperty("title").GetString());
        Assert.Equal("我的主页", (await Kit.Json(await visitor.GetAsync($"/api/v1/spaces/{owner.Id}"))).GetProperty("title").GetString());

        using var signedIn = app.As(await Kit.Login(app.Client(), "space_name_owner", "MemberPass12345!"));
        await Kit.Json(await owner.Client.PutAsJsonAsync("/api/v1/me/space", new { version = 1, mode = "template", template = "poster", title = "私密主页", isPublic = false }));
        await Kit.Problem(await visitor.GetAsync("/api/v1/spaces/space_name_owner"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await visitor.GetAsync($"/api/v1/spaces/{owner.Id}"), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Equal("私密主页", (await Kit.Json(await signedIn.GetAsync("/api/v1/spaces/space_name_owner"))).GetProperty("title").GetString());

        await Kit.Json(await owner.Client.PutAsJsonAsync("/api/v1/me/space", new { version = 2, mode = "template", template = "poster", title = "公开主页", isPublic = true }));
        var directory = await Kit.Json(await signedIn.GetAsync("/api/v1/spaces"));
        var entry = Assert.Single(directory.EnumerateArray());
        Assert.Equal("space_name_owner", entry.GetProperty("username").GetString());
    }

    [Fact]
    public async Task Users_can_change_their_username_and_it_remains_a_unique_login_identifier()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var (client, id) = await Kit.Member(app, admin, "rename_me");
        using var _ = client;
        var (other, otherId) = await Kit.Member(app, admin, "taken_name");
        using var otherClient = other;

        // The public space URL follows the account name, so it changes together with the username.
        await Kit.Json(await client.PutAsJsonAsync("/api/v1/me/space", new { version = 0, mode = "template", template = "poster", title = "改名主页", intro = "", isPublic = true }));

        var profile = await Kit.Json(await client.GetAsync("/api/v1/me/profile"));
        var version = profile.GetProperty("version").GetInt64();
        Assert.Equal("rename_me", profile.GetProperty("username").GetString());

        // Same format rules as registration: 3–64 ASCII letters/digits/underscore/dot/hyphen.
        await Kit.Problem(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "x", version }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "bad name!", version }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "  ", version }), HttpStatusCode.BadRequest, "validation.failed");

        // Case-insensitive uniqueness against an active account.
        await Kit.Problem(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "TAKEN_NAME", version }), HttpStatusCode.Conflict, "user.already_exists");

        // Deleting an account releases its login identifier (username released, normalized key replaced), so the
        // freed name becomes available to another account again.
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/v1/admin/users/{otherId}")).StatusCode);
        var reused = await Kit.Json(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "taken_name", version }));
        Assert.Equal("taken_name", reused.GetProperty("username").GetString());

        var changed = await Kit.Json(await client.PatchAsJsonAsync("/api/v1/me/profile", new { username = "renamed_user", version = reused.GetProperty("version").GetInt64() }));
        Assert.Equal("renamed_user", changed.GetProperty("username").GetString());
        Assert.True(changed.GetProperty("version").GetInt64() > reused.GetProperty("version").GetInt64());

        // The old login name stops working immediately; the new one works case-insensitively.
        await Kit.Problem(await app.Client().PostAsJsonAsync("/api/v1/auth/login", new { account = "rename_me", password = "MemberPass12345!" }), HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        using var relogin = app.As(await Kit.Login(app.Client(), "RENAMED_USER", "MemberPass12345!"));
        var me = await Kit.Json(await relogin.GetAsync("/api/v1/auth/me"));
        Assert.Equal("renamed_user", me.GetProperty("username").GetString());

        // Spaces resolve the new name; the old name is gone.
        var byNew = await Kit.Json(await relogin.GetAsync("/api/v1/spaces/renamed_user"));
        Assert.Equal("改名主页", byNew.GetProperty("title").GetString());
        Assert.Equal(id, byNew.GetProperty("userId").GetGuid());
        await Kit.Problem(await relogin.GetAsync("/api/v1/spaces/rename_me"), HttpStatusCode.NotFound, "resource.not_found");

        // A case-only change is allowed for the owner and does not trip the uniqueness check.
        var p2 = await Kit.Json(await relogin.GetAsync("/api/v1/me/profile"));
        var caseChanged = await Kit.Json(await relogin.PatchAsJsonAsync("/api/v1/me/profile", new { username = "Renamed_User", version = p2.GetProperty("version").GetInt64() }));
        Assert.Equal("Renamed_User", caseChanged.GetProperty("username").GetString());
        await Kit.Login(app.Client(), "renamed_user", "MemberPass12345!");

        // The admin view reflects the new identifier.
        var adminView = await Kit.Json(await admin.GetAsync($"/api/v1/admin/users/{id}"));
        Assert.Equal("Renamed_User", adminView.GetProperty("username").GetString());
    }
}
