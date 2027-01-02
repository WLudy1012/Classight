using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class RegistrationApplicationTests
{
    private const string Applications = "/api/v1/auth/registration-applications";
    private const string AdminApplications = "/api/v1/admin/registration-applications";

    private static async Task UseApplyMode(HttpClient admin)
    {
        var security = await Kit.Json(await admin.GetAsync("/api/v1/admin/settings/security"));
        await Kit.Json(await admin.PutAsJsonAsync("/api/v1/admin/settings/security",
            new { version = security.GetProperty("version").GetInt64(), registrationMode = "apply" }));
    }

    private static async Task<JsonElement> Submit(HttpClient client, string username, string password = "ApplyPass12345!")
    {
        return await Kit.Json(await client.PostAsJsonAsync(Applications, new
        {
            username, displayName = username, realName = "申请同学", email = username + "@example.test", password,
        }));
    }

    [Fact]
    public async Task Application_must_be_approved_before_the_account_can_sign_in()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        using var admin = app.As(await Kit.Login(client, "admin", "IntegrationAdmin123!"));
        await UseApplyMode(admin);

        var created = await Submit(client, "apply_student");
        var id = created.GetProperty("id").GetGuid();
        Assert.Equal("pending", created.GetProperty("status").GetString());

        // Pending applications do not create an account or grant a session.
        await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "apply_student", password = "ApplyPass12345!" }),
            HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        var pending = await Kit.Json(await client.GetAsync($"{Applications}/{id}"));
        Assert.Equal("pending", pending.GetProperty("status").GetString());

        // The same username/email cannot pile up another pending application.
        await Kit.Problem(await client.PostAsJsonAsync(Applications, new
        {
            username = "apply_student", displayName = "重复", realName = "重复", email = "apply_student@example.test", password = "AnotherPass12345!",
        }), HttpStatusCode.Conflict, "registration.pending_exists");

        // Anonymous visitors and ordinary members cannot read the review queue.
        await Kit.Problem(await client.GetAsync(AdminApplications), HttpStatusCode.Unauthorized, "auth.token_invalid");
        var (regular, _) = await Kit.Member(app, admin, "apply_reader");
        await Kit.Problem(await regular.GetAsync(AdminApplications), HttpStatusCode.Forbidden, "permission.denied");

        // Admin queue exposes no password hash and is filterable.
        var queue = await Kit.Json(await admin.GetAsync($"{AdminApplications}?status=pending&q=apply_student"));
        var item = Assert.Single(queue.GetProperty("items").EnumerateArray());
        Assert.Equal(id, item.GetProperty("id").GetGuid());
        Assert.Equal("apply_student", item.GetProperty("displayName").GetString());
        Assert.False(item.TryGetProperty("passwordHash", out _));

        // Stale review versions are rejected.
        await Kit.Problem(await admin.PostAsJsonAsync($"{AdminApplications}/{id}/approve", new { version = 1L + 99 }),
            HttpStatusCode.Conflict, "resource.version_mismatch");
        var approved = await Kit.Json(await admin.PostAsJsonAsync($"{AdminApplications}/{id}/approve", new { version = 1L }));
        Assert.Equal("approved", approved.GetProperty("application").GetProperty("status").GetString());
        Assert.Equal("apply_student", approved.GetProperty("user").GetProperty("username").GetString());
        Assert.Equal("申请同学", approved.GetProperty("user").GetProperty("realName").GetString());
        Assert.Contains("同学", approved.GetProperty("user").GetProperty("roles").EnumerateArray().Select(x => x.GetString()!));
        await Kit.Problem(await admin.PostAsJsonAsync($"{AdminApplications}/{id}/approve", new { version = 3L }),
            HttpStatusCode.Conflict, "registration.already_reviewed");

        // Once approved, the applicant's chosen password signs in with the 同学 role.
        var login = await Kit.Json(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "apply_student", password = "ApplyPass12345!" }));
        Assert.Equal("apply_student", login.GetProperty("user").GetProperty("username").GetString());
        Assert.Contains("同学", login.GetProperty("user").GetProperty("roles").EnumerateArray().Select(x => x.GetString()!));

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        foreach (var action in new[] { "registration.submitted", "registration.approved" })
            Assert.True(await db.AuditLogs.AnyAsync(x => x.Action == action && x.ResourceId == id.ToString()), action);
        Assert.True(await db.AuditLogs.AnyAsync(x => x.Action == "user.created" && x.ResourceId == login.GetProperty("user").GetProperty("id").GetString()));
    }

    [Fact]
    public async Task Rejected_applications_explain_why_and_allow_a_new_request()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        using var admin = app.As(await Kit.Login(client, "admin", "IntegrationAdmin123!"));
        await UseApplyMode(admin);

        var first = await Submit(client, "apply_rejected");
        var firstId = first.GetProperty("id").GetGuid();
        var rejected = await Kit.Json(await admin.PostAsJsonAsync($"{AdminApplications}/{firstId}/reject",
            new { version = 1L, note = "请补充真实姓名" }));
        Assert.Equal("rejected", rejected.GetProperty("application").GetProperty("status").GetString());
        var status = await Kit.Json(await client.GetAsync($"{Applications}/{firstId}"));
        Assert.Equal("rejected", status.GetProperty("status").GetString());
        Assert.Equal("请补充真实姓名", status.GetProperty("reviewNote").GetString());
        await Kit.Problem(await admin.PostAsJsonAsync($"{AdminApplications}/{firstId}/approve", new { version = 2L }),
            HttpStatusCode.Conflict, "registration.already_reviewed");

        // A rejected application keeps no account; the same name can apply again.
        await Kit.Problem(await client.PostAsJsonAsync("/api/v1/auth/login", new { account = "apply_rejected", password = "ApplyPass12345!" }),
            HttpStatusCode.Unauthorized, "auth.invalid_credentials");
        var second = await Submit(client, "apply_rejected");
        Assert.NotEqual(firstId, second.GetProperty("id").GetGuid());
        Assert.Equal("pending", second.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Application_validation_and_mode_guards_are_enforced()
    {
        await using var app = new ApiFactory();
        using var client = app.Client();
        using var admin = app.As(await Kit.Login(client, "admin", "IntegrationAdmin123!"));

        // Default mode is invite, so applications are not accepted until apply mode is explicitly enabled.
        await Kit.Problem(await client.PostAsJsonAsync(Applications, new
        {
            username = "apply_closed", displayName = "Closed", realName = "Closed", password = "ApplyPass12345!",
        }), HttpStatusCode.Forbidden, "registration.closed");
        await UseApplyMode(admin);

        await Kit.Problem(await client.PostAsJsonAsync(Applications, new
        {
            username = "x", displayName = "Too short", realName = "Too short", password = "ApplyPass12345!",
        }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await client.PostAsJsonAsync(Applications, new
        {
            username = "apply_weak", displayName = "Weak", realName = "Weak", password = "short",
        }), HttpStatusCode.UnprocessableEntity, "password.too_weak");
        await Kit.Problem(await client.PostAsJsonAsync(Applications, new
        {
            username = "admin", displayName = "Taken", realName = "Taken", password = "ApplyPass12345!",
        }), HttpStatusCode.Conflict, "user.already_exists");

        // If an administrator creates the username while the application is pending, approval stays safe.
        var pending = await Submit(client, "apply_race");
        var pendingId = pending.GetProperty("id").GetGuid();
        await Kit.Json(await admin.PostAsJsonAsync("/api/v1/admin/users", new
        {
            username = "apply_race", displayName = "手动创建", password = "ManualPass12345!", roles = new[] { "同学" },
        }));
        await Kit.Problem(await admin.PostAsJsonAsync($"{AdminApplications}/{pendingId}/approve", new { version = 1L }),
            HttpStatusCode.Conflict, "user.already_exists");
        var stillPending = await Kit.Json(await admin.GetAsync($"{AdminApplications}?status=pending&q=apply_race"));
        Assert.Equal("pending", Assert.Single(stillPending.GetProperty("items").EnumerateArray()).GetProperty("status").GetString());
    }
}
