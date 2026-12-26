using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class PermissionGroupTests
{
    private const string Roles = "/api/v1/admin/roles";
    private const string Assignable = "/api/v1/admin/assignable-roles";

    private static async Task<JsonElement> Create(HttpClient client, string name, params string[] permissions) =>
        await Kit.Json(await client.PostAsJsonAsync(Roles, new { name, permissions }));

    [Fact]
    public async Task Delegated_manager_can_only_edit_delete_or_assign_groups_within_their_permissions()
    {
        await using var app = new ApiFactory(false);
        using var root = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        await Create(root, "Delegated", "roles.manage", "users.manage");
        var restricted = await Create(root, "Operations", "system.read");
        var (delegated, _) = await Kit.Member(app, root, "delegated", "Delegated");
        using var actor = delegated;
        var visible = await Kit.Json(await actor.GetAsync(Assignable));
        var names = visible.EnumerateArray().Select(r => r.GetProperty("name").GetString()).ToArray();
        Assert.Contains("Delegated", names);
        Assert.DoesNotContain("Operations", names);
        Assert.DoesNotContain("SuperAdmin", names);
        var restrictedUrl = $"{Roles}/{restricted.GetProperty("id").GetGuid()}";
        var reduced = new { name = "Operations", permissions = Array.Empty<string>() };
        Assert.Equal(HttpStatusCode.Forbidden, (await actor.PutAsJsonAsync(restrictedUrl, reduced)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await actor.DeleteAsync(restrictedUrl)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await actor.PostAsJsonAsync(Roles, new { name = "Unauthorized", permissions = new[] { "system.read" } })).StatusCode);

        var allowed = await Create(actor, "Editors", "users.manage");
        var allowedUrl = $"{Roles}/{allowed.GetProperty("id").GetGuid()}";
        var change = new { name = "Editors", permissions = Array.Empty<string>(), version = allowed.GetProperty("version").GetInt64() };
        await Kit.Json(await actor.PutAsJsonAsync(allowedUrl, change));
        Assert.Equal(HttpStatusCode.Conflict, (await actor.PutAsJsonAsync(allowedUrl, change)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await actor.DeleteAsync(allowedUrl)).StatusCode);
    }

    [Fact]
    public async Task Invite_manager_can_select_available_groups_without_full_role_management()
    {
        await using var app = new ApiFactory(false);
        using var root = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        await Create(root, "Inviters", "invites.manage");
        await Create(root, "Visitors");
        var (client, _) = await Kit.Member(app, root, "inviter", "Inviters");
        using var inviter = client;
        var available = await Kit.Json(await inviter.GetAsync(Assignable));
        Assert.Contains(available.EnumerateArray(), role => role.GetProperty("name").GetString() == "Visitors");
        Assert.DoesNotContain(available.EnumerateArray(), role => role.GetProperty("name").GetString() == "老师");
        Assert.Equal(HttpStatusCode.Forbidden, (await inviter.GetAsync(Roles)).StatusCode);
        await Kit.Json(await inviter.PostAsJsonAsync("/api/v1/admin/invites", new { role = "Visitors", maxUses = 1 }));
        Assert.Equal(HttpStatusCode.Forbidden, (await inviter.PostAsJsonAsync("/api/v1/admin/invites", new { role = "老师", maxUses = 1 })).StatusCode);
    }

    [Fact]
    public async Task Invite_listing_and_deletion_only_cover_roles_the_manager_can_grant()
    {
        await using var app = new ApiFactory(false);
        using var root = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        await Create(root, "Sysops", "system.manage");
        var (teacher, _) = await Kit.Member(app, root, "invite_teacher", "老师");
        using var actor = teacher;
        var studentInvite = await Kit.Json(await root.PostAsJsonAsync("/api/v1/admin/invites", new { role = "同学", maxUses = 1 }));
        var sysopsInvite = await Kit.Json(await root.PostAsJsonAsync("/api/v1/admin/invites", new { role = "Sysops", maxUses = 1 }));
        var rootInvite = await Kit.Json(await root.PostAsJsonAsync("/api/v1/admin/invites", new { role = "SuperAdmin", maxUses = 1 }));

        var response = await actor.GetAsync("/api/v1/admin/invites?pageSize=100");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync();
        var list = JsonDocument.Parse(raw).RootElement;
        var roles = list.GetProperty("items").EnumerateArray().Select(x => x.GetProperty("role").GetString()).ToArray();
        Assert.Contains("同学", roles);
        Assert.DoesNotContain("Sysops", roles);
        Assert.DoesNotContain("SuperAdmin", roles);
        Assert.DoesNotContain(sysopsInvite.GetProperty("code").GetString()!, raw);
        Assert.DoesNotContain(rootInvite.GetProperty("code").GetString()!, raw);

        var sysopsId = sysopsInvite.GetProperty("id").GetGuid();
        var rootInviteId = rootInvite.GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.Forbidden, (await actor.DeleteAsync($"/api/v1/admin/invites/{sysopsId}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await actor.DeleteAsync($"/api/v1/admin/invites/{rootInviteId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await actor.DeleteAsync($"/api/v1/admin/invites/{studentInvite.GetProperty("id").GetGuid()}")).StatusCode);

        // SuperAdmin still sees both restricted invites; the attempt above did not remove them.
        var all = await Kit.Json(await root.GetAsync("/api/v1/admin/invites?pageSize=100"));
        Assert.Contains(all.GetProperty("items").EnumerateArray(), x => x.GetProperty("id").GetGuid() == sysopsId);
        Assert.Contains(all.GetProperty("items").EnumerateArray(), x => x.GetProperty("id").GetGuid() == rootInviteId);
    }
}
