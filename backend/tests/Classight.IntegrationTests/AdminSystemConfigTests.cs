using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class AdminSystemConfigTests
{
    private const string Config = "/api/v1/admin/system/config";

    [Fact]
    public async Task Only_superadmins_can_read_or_change_low_level_configuration()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var teacher = await Kit.Member(app, admin, "config_teacher", "老师");
        await Kit.Problem(await teacher.Client.GetAsync(Config), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await teacher.Client.PostAsJsonAsync(Config + "/database/test", new { provider = "Sqlite", connectionString = "Data Source=" + Path.Combine(app.Root, "other.db") }), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await teacher.Client.PostAsJsonAsync(Config + "/jwt/rotate", new { }), HttpStatusCode.Forbidden, "permission.denied");

        var view = await Kit.Json(await admin.GetAsync(Config));
        Assert.Equal("Sqlite", view.GetProperty("database").GetProperty("provider").GetString());
        Assert.True(view.GetProperty("database").GetProperty("allowSqlite").GetBoolean());
        Assert.True(view.GetProperty("database").GetProperty("connected").GetBoolean());
        Assert.Equal("classight", view.GetProperty("jwt").GetProperty("issuer").GetString());
        // The test host signs with the development default key, which the view must flag.
        Assert.True(view.GetProperty("jwt").GetProperty("usingDefaultKey").GetBoolean());
        Assert.False(string.IsNullOrWhiteSpace(view.GetProperty("configPath").GetString()));
        Assert.Equal("Testing", view.GetProperty("environment").GetString());
    }

    [Fact]
    public async Task Database_test_and_safe_apply_reject_empty_targets_and_keep_the_current_connection()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var view = await Kit.Json(await admin.GetAsync(Config));
        var connection = view.GetProperty("database").GetProperty("connectionString").GetString()!;

        var test = await Kit.Json(await admin.PostAsJsonAsync(Config + "/database/test", new { provider = "Sqlite", connectionString = connection }));
        Assert.True(test.GetProperty("ok").GetBoolean());
        Assert.False(string.IsNullOrWhiteSpace(test.GetProperty("message").GetString()));

        // A brand-new SQLite database connects but has no current SuperAdmin: switching must be refused.
        var empty = Path.Combine(app.Root, "empty-target.db");
        await Kit.Problem(await admin.PostAsJsonAsync(Config + "/database", new { provider = "Sqlite", connectionString = "Data Source=" + empty, autoMigrate = true }), HttpStatusCode.UnprocessableEntity, "system.database_not_ready");
        var unchanged = await Kit.Json(await admin.GetAsync(Config));
        Assert.Equal(connection, unchanged.GetProperty("database").GetProperty("connectionString").GetString());
        // The admin can still sign in and use the API after the refused switch.
        using var client = app.Client();
        await Kit.Login(client, "admin", "IntegrationAdmin123!");
        await Kit.Json(await admin.GetAsync(Config));

        // Re-applying the already initialized database (e.g. after changing auto-migrate) succeeds and stays live.
        var applied = await Kit.Json(await admin.PostAsJsonAsync(Config + "/database", new { provider = "Sqlite", connectionString = connection, autoMigrate = true }));
        Assert.Equal("Sqlite", applied.GetProperty("database").GetProperty("provider").GetString());
        Assert.True(applied.GetProperty("database").GetProperty("connected").GetBoolean());
        await Kit.Json(await admin.GetAsync("/api/v1/admin/system/status"));

        // Unsupported providers and empty connection strings are rejected early.
        await Kit.Problem(await admin.PostAsJsonAsync(Config + "/database", new { provider = "Oracle", connectionString = "x" }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await admin.PostAsJsonAsync(Config + "/database", new { provider = "Sqlite", connectionString = "" }), HttpStatusCode.BadRequest, "validation.failed");
    }

    [Fact]
    public async Task Options_are_persisted_and_the_jwt_signing_key_can_be_rotated()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var saved = await Kit.Json(await admin.PutAsJsonAsync(Config + "/options", new { jwtIssuer = "classight-test", jwtAudience = "classight-web-test", mongoEnabled = false, mongoConnectionString = "", mongoDatabase = "", redisEnabled = false, redisConnectionString = "" }));
        Assert.True(saved.GetProperty("restartRequired").GetBoolean());
        var view = await Kit.Json(await admin.GetAsync(Config));
        Assert.Equal("classight-test", view.GetProperty("jwt").GetProperty("issuer").GetString());
        Assert.Equal("classight-web-test", view.GetProperty("jwt").GetProperty("audience").GetString());
        var configPath = view.GetProperty("configPath").GetString()!;
        Assert.True(File.Exists(configPath));
        var local = JsonDocument.Parse(await File.ReadAllTextAsync(configPath)).RootElement;
        Assert.Equal("classight-test", local.GetProperty("Jwt").GetProperty("Issuer").GetString());
        Assert.Equal("classight-web-test", local.GetProperty("Jwt").GetProperty("Audience").GetString());

        // Enabling MongoDB without any connection string is rejected.
        await Kit.Problem(await admin.PutAsJsonAsync(Config + "/options", new { jwtIssuer = "classight-test", jwtAudience = "classight-web-test", mongoEnabled = true, mongoConnectionString = "", mongoDatabase = "", redisEnabled = false, redisConnectionString = "" }), HttpStatusCode.BadRequest, "validation.failed");

        var rotated = await Kit.Json(await admin.PostAsJsonAsync(Config + "/jwt/rotate", new { }));
        Assert.True(rotated.GetProperty("rotated").GetBoolean());
        // Access tokens signed with the previous key are rejected; signing in again uses the new key.
        await Kit.Problem(await admin.GetAsync("/api/v1/auth/me"), HttpStatusCode.Unauthorized, "auth.token_invalid");
        using var fresh = app.Client();
        var token = await Kit.Login(fresh, "admin", "IntegrationAdmin123!");
        using var again = app.As(token);
        var me = await Kit.Json(await again.GetAsync("/api/v1/auth/me"));
        Assert.Equal("admin", me.GetProperty("username").GetString());
    }
}
