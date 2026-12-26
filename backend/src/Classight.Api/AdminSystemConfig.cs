using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Classight.Api.Setup;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace Classight.Api;

public sealed record AdminDatabaseView(string Provider, string ConnectionString, bool AutoMigrate, bool AllowSqlite, bool Connected);
public sealed record AdminJwtView(string Issuer, string Audience, bool UsingDefaultKey);
public sealed record AdminMongoView(bool Enabled, string ConnectionString, string Database);
public sealed record AdminRedisView(bool Enabled, string ConnectionString);
public sealed record AdminSystemConfigView(AdminDatabaseView Database, AdminJwtView Jwt, AdminMongoView Mongo, AdminRedisView Redis,
    string Environment, string ContentRoot, string ConfigPath, bool ConfigExists, string Version, bool RestartRequired = false);
public sealed record AdminDatabaseTestRequest(string? Provider, string? ConnectionString);
public sealed record AdminDatabaseApplyRequest(string? Provider, string? ConnectionString, bool? AutoMigrate);
public sealed record AdminOptionsRequest(string? JwtIssuer, string? JwtAudience, bool MongoEnabled, string? MongoConnectionString, string? MongoDatabase, bool RedisEnabled, string? RedisConnectionString);

/// <summary>
/// Low-level configuration for operators: inspect and switch the live database, rotate the JWT signing key,
/// and persist JWT / MongoDB / Redis options to the local configuration file. Everything is admin-only
/// (<c>system.manage</c>) and uses the same active connection + local config file as the first-run wizard.
/// </summary>
public sealed class AdminSystemConfigService(IServiceProvider services, DatabaseConfig database, SetupService setup, IJwtKeyProvider jwtKeys,
    IConfiguration config, IHostEnvironment environment, ICurrentUser current, IClock clock, IEventBus events, ICacheService cache, ILogger<AdminSystemConfigService> logger)
{
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };

    private JsonObject ReadLocal()
    {
        try
        {
            var path = setup.LocalConfigPath;
            return File.Exists(path) ? JsonNode.Parse(File.ReadAllText(path))?.AsObject() ?? new JsonObject() : new JsonObject();
        }
        catch (Exception ex) when (ex is IOException or JsonException or InvalidOperationException)
        {
            logger.LogWarning(ex, "Could not read the local configuration file");
            return new JsonObject();
        }
    }

    private void WriteLocal(Action<JsonObject> change)
    {
        var path = setup.LocalConfigPath;
        var root = ReadLocal();
        change(root);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
        File.WriteAllText(path, root.ToJsonString(Indented));
    }

    private static string? LocalString(JsonObject root, params string[] path)
    {
        JsonNode? node = root;
        foreach (var part in path) { if (node is not JsonObject obj) return null; node = obj[part]; }
        return node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;
    }

    private static bool? LocalBool(JsonObject root, params string[] path)
    {
        JsonNode? node = root;
        foreach (var part in path) { if (node is not JsonObject obj) return null; node = obj[part]; }
        return node is JsonValue value && value.TryGetValue<bool>(out var flag) ? flag : null;
    }

    public async Task<AdminSystemConfigView> View(CancellationToken ct)
    {
        var snapshot = database.Snapshot();
        var local = ReadLocal();
        var status = await setup.GetStatus(ct);
        var dbProvider = snapshot.Provider ?? "PostgreSql";
        var databaseView = new AdminDatabaseView(dbProvider, snapshot.Connection ?? "", snapshot.AutoMigrate, database.AllowSqlite, status.Database.Connected);
        var jwt = new AdminJwtView(
            LocalString(local, "Jwt", "Issuer") ?? config["Jwt:Issuer"] ?? "classight",
            LocalString(local, "Jwt", "Audience") ?? config["Jwt:Audience"] ?? "classight-web",
            jwtKeys.IsDefault);
        var mongo = new AdminMongoView(
            LocalBool(local, "Mongo", "Enabled") ?? config.GetValue<bool>("Mongo:Enabled"),
            LocalString(local, "ConnectionStrings", "Mongo") ?? config.GetConnectionString("Mongo") ?? "",
            LocalString(local, "Mongo", "Database") ?? config["Mongo:Database"] ?? "");
        var redis = new AdminRedisView(
            LocalBool(local, "Redis", "Enabled") ?? config.GetValue<bool>("Redis:Enabled"),
            LocalString(local, "ConnectionStrings", "Redis") ?? config.GetConnectionString("Redis") ?? "");
        return new AdminSystemConfigView(databaseView, jwt, mongo, redis,
            environment.EnvironmentName, environment.ContentRootPath, setup.LocalConfigPath, File.Exists(setup.LocalConfigPath),
            config["System:Version"] ?? ReleaseVersion.Current);
    }

    public async Task<object> TestDatabase(AdminDatabaseTestRequest input, CancellationToken ct)
    {
        var provider = SetupService.Normalize(input.Provider, database.AllowSqlite);
        var (message, version) = await setup.TestConnection(provider, input.ConnectionString ?? "", ct);
        return new { ok = true, message, serverVersion = version };
    }

    public async Task<AdminSystemConfigView> ApplyDatabase(AdminDatabaseApplyRequest input, CancellationToken ct)
    {
        var provider = SetupService.Normalize(input.Provider, database.AllowSqlite);
        var connectionString = Input.Required(input.ConnectionString, "connectionString", 2000);
        await setup.TestConnection(provider, connectionString, ct);
        var me = current.Id ?? throw ApiException.Forbidden();
        var autoMigrate = input.AutoMigrate ?? true;

        // Refuse to switch to an empty or unrelated database: otherwise the operator (and everyone else)
        // would be locked out because their accounts live in the old database.
        var options = new DbContextOptionsBuilder<AppDbContext>();
        DatabaseConfig.Apply(options, provider, connectionString, database.AllowSqlite);
        var hasAdmin = false;
        var hasSession = true;
        try
        {
            await using var probe = new AppDbContext(options.Options);
            hasAdmin = await probe.Users.AsNoTracking().AnyAsync(u => u.Id == me && !u.Deleted && !u.Disabled
                && u.UserRoles.Any(r => r.Role.Name == "SuperAdmin" && !r.Role.Deleted), ct);
            if (hasAdmin && current.SessionId is { } sessionId)
                hasSession = await probe.Sessions.AsNoTracking().AnyAsync(s => s.Id == sessionId && s.UserId == me && !s.Revoked && s.ExpiresAt > clock.UtcNow, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogInformation("Target database probe failed: {Type}", ex.GetType().Name);
            throw new ApiException(422, "system.database_not_ready", "目标数据库尚未初始化或表结构不兼容；请先在该库完成初始化并包含当前管理员账号");
        }
        if (!hasAdmin) throw new ApiException(422, "system.database_not_ready", "目标数据库中没有当前管理员账号（需为同一账号 ID 且拥有 SuperAdmin 角色）。为避免失去管理入口，后台只允许切换到已包含该账号的 Classight 数据库");
        // Checking only the account is not enough: the current access token and refresh cookie are tied to a
        // session row. If the target database has no matching session the operator is signed out immediately.
        if (!hasSession) throw new ApiException(422, "system.database_not_ready", "目标数据库中没有当前登录会话（同一会话 ID）。切换后现有登录与刷新令牌会立即失效；请先迁移完整会话数据，或确认能在目标库用管理员密码重新登录后再切换");

        var previous = database.Snapshot();
        database.Set(provider, connectionString, autoMigrate);
        try { await DatabaseBootstrap.Initialize(services, config, environment, ct); }
        catch (Exception ex)
        {
            database.Set(previous.Provider, previous.Connection, previous.AutoMigrate);
            logger.LogError(ex, "Switching the database from admin settings failed");
            throw new ApiException(422, "system.database_apply_failed", "已连接目标数据库，但初始化或迁移失败，配置已回滚到原数据库");
        }

        WriteLocal(root =>
        {
            var db = root["Database"] as JsonObject ?? new JsonObject(); db["Provider"] = provider; db["AutoMigrate"] = autoMigrate; root["Database"] = db;
            var cs = root["ConnectionStrings"] as JsonObject ?? new JsonObject(); cs["Main"] = connectionString; root["ConnectionStrings"] = cs;
        });
        await cache.Clear(ct);
        // The audit entry must describe this switch in the database that is now active. Publishing on the
        // request's original scope would write it to the database we just left.
        await using (var scope = services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<IEventBus>().Publish(new("system.database_changed", "System", "database", new { provider = previous.Provider }, new { provider, autoMigrate }), ct);
        return await View(ct);
    }

    public async Task<object> RotateJwtKey(CancellationToken ct)
    {
        _ = current.Id ?? throw ApiException.Forbidden();
        var key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
        jwtKeys.Replace(key);
        WriteLocal(root =>
        {
            var jwt = root["Jwt"] as JsonObject ?? new JsonObject(); jwt["Key"] = key; root["Jwt"] = jwt;
        });
        await events.Publish(new("system.jwt_key_rotated", "System", "jwt", null, null), ct);
        return new { rotated = true };
    }

    public async Task<AdminSystemConfigView> SaveOptions(AdminOptionsRequest input, CancellationToken ct)
    {
        _ = current.Id ?? throw ApiException.Forbidden();
        var issuer = Input.Optional(input.JwtIssuer, "jwtIssuer", 200) ?? "";
        var audience = Input.Optional(input.JwtAudience, "jwtAudience", 200) ?? "";
        var mongoDatabase = Input.Optional(input.MongoDatabase, "mongoDatabase", 100) ?? "";
        var mongoConnection = Input.Optional(input.MongoConnectionString, "mongoConnectionString", 2000) ?? "";
        var redisConnection = Input.Optional(input.RedisConnectionString, "redisConnectionString", 2000) ?? "";
        var local = ReadLocal();
        var existingMongo = LocalString(local, "ConnectionStrings", "Mongo") ?? config.GetConnectionString("Mongo") ?? "";
        var existingMongoDb = LocalString(local, "Mongo", "Database") ?? config["Mongo:Database"] ?? "";
        var existingRedis = LocalString(local, "ConnectionStrings", "Redis") ?? config.GetConnectionString("Redis") ?? "";
        if (issuer.Length == 0) throw ApiException.Validation("jwtIssuer", "JWT Issuer 不能为空");
        if (audience.Length == 0) throw ApiException.Validation("jwtAudience", "JWT Audience 不能为空");
        if (input.MongoEnabled && mongoConnection.Length == 0 && existingMongo.Length == 0) throw ApiException.Validation("mongoConnectionString", "启用 MongoDB 需要连接字符串");
        if (input.MongoEnabled && mongoDatabase.Length == 0 && existingMongoDb.Length == 0) throw ApiException.Validation("mongoDatabase", "启用 MongoDB 需要数据库名");
        if (input.RedisEnabled && redisConnection.Length == 0 && existingRedis.Length == 0) throw ApiException.Validation("redisConnectionString", "启用 Redis 需要连接字符串");

        WriteLocal(root =>
        {
            var jwt = root["Jwt"] as JsonObject ?? new JsonObject(); jwt["Issuer"] = issuer; jwt["Audience"] = audience; root["Jwt"] = jwt;
            var mongo = root["Mongo"] as JsonObject ?? new JsonObject(); mongo["Enabled"] = input.MongoEnabled; mongo["Database"] = mongoDatabase.Length > 0 ? mongoDatabase : existingMongoDb; root["Mongo"] = mongo;
            var redis = root["Redis"] as JsonObject ?? new JsonObject(); redis["Enabled"] = input.RedisEnabled; root["Redis"] = redis;
            var cs = root["ConnectionStrings"] as JsonObject ?? new JsonObject();
            if (mongoConnection.Length > 0) cs["Mongo"] = mongoConnection;
            if (redisConnection.Length > 0) cs["Redis"] = redisConnection;
            root["ConnectionStrings"] = cs;
        });
        await events.Publish(new("system.options_changed", "System", "options", null, new { issuer, audience, mongoEnabled = input.MongoEnabled, redisEnabled = input.RedisEnabled }), ct);
        var view = await View(ct);
        return view with { RestartRequired = true };
    }
}

public static class AdminSystemConfigEndpoints
{
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/admin/system/config").RequireAuthorization("system.manage").WithTags("System");
        group.MapGet("", (AdminSystemConfigService service, CancellationToken ct) => service.View(ct));
        group.MapPost("/database/test", (AdminDatabaseTestRequest body, AdminSystemConfigService service, CancellationToken ct) => service.TestDatabase(body, ct));
        group.MapPost("/database", (AdminDatabaseApplyRequest body, AdminSystemConfigService service, CancellationToken ct) => service.ApplyDatabase(body, ct));
        group.MapPost("/jwt/rotate", (AdminSystemConfigService service, CancellationToken ct) => service.RotateJwtKey(ct));
        group.MapPut("/options", (AdminOptionsRequest body, AdminSystemConfigService service, CancellationToken ct) => service.SaveOptions(body, ct));
    }
}
