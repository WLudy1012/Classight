using Classight.Identity;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace Classight.Api;

public static class DatabaseBootstrap
{
    private static readonly string[] ClassPermissions = ["blog.read", "blog.write", "blog.comment", "chat.read", "chat.send", "chess.play", "guess.play", "announcements.read"];
    private static readonly string[] StudentPermissions = ["media.upload", "speech.participate", .. ClassPermissions];
    private static readonly string[] CommitteePermissions =
        ["blog.moderate", "chat.moderate", "announcements.manage", "feedback.manage", "chess.review", "speech.manage", "timetable.manage", "class.profile.write", "class.timeline.manage"];
    private static readonly string[] TeacherPermissions =
        ["class.members.manage", "content.manage", "users.read", "users.manage", "invites.manage", "site.settings.read", "audit.read"];

    /// <summary>The permissions a built-in role gets by default. SuperAdmin always receives everything.</summary>
    public static bool Default(string role, string code) => role switch
    {
        RoleNames.Owner => true,
        RoleNames.Student => StudentPermissions.Contains(code),
        RoleNames.Committee => StudentPermissions.Contains(code) || CommitteePermissions.Contains(code),
        RoleNames.Teacher => StudentPermissions.Contains(code) || CommitteePermissions.Contains(code) || TeacherPermissions.Contains(code),
        _ => false,
    };

    /// <summary>Creates the schema, built-in roles, default settings and (when a Bootstrap password is configured) the first administrator.
    /// Does nothing until a database is configured, so a fresh install can reach the setup wizard.</summary>
    public static async Task Initialize(IServiceProvider services, IConfiguration config, IHostEnvironment environment, CancellationToken ct)
    {
        var database = services.GetRequiredService<DatabaseConfig>();
        if (!database.Configured) return;
        await using var scope = services.CreateAsyncScope(); var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var ensureCreated = database.Provider == "MySql" && database.AutoMigrate || database.Provider == "Sqlite" && database.AllowSqlite;
        if (ensureCreated)
        {
            await db.Database.EnsureCreatedAsync(ct);
            await PersonProfileUpgrade.EnsureLegacySchema(db, ct);
        }
        else if (database.AutoMigrate) await db.Database.MigrateAsync(ct);

        var catalog = scope.ServiceProvider.GetRequiredService<IPermissionCatalog>();
        var codes = catalog.All.Select(x => x.Code).ToArray();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await PersonProfileUpgrade.Backfill(db, ct);
        await PersonProfileUpgrade.SyncAccountAvatars(db, ct);
        var deletedUsers = await db.Users.Where(x => x.Deleted &&
            (!x.NormalizedUsername.StartsWith(IdentityService.DeletedLoginPrefix) || x.NormalizedEmail != null)).ToListAsync(ct);
        foreach (var user in deletedUsers) IdentityService.ReleaseLoginIdentifiers(user);
        var system = await SystemState.Read(db, ct);
        // Roles from earlier releases used technical names; converge them on the class duties without
        // touching user or invite references (roles are referenced by id).
        await EnsureRoleLayout(db, ct);
        // Databases from before permission tracking already hold every code except the speech ones.
        var seeded = (system?.SeededPermissions ?? (system is null && !await db.Roles.AnyAsync(ct) ? Array.Empty<string>() : codes.Where(x => !x.StartsWith("speech.") && !ClassPermissions.Contains(x) && !CommitteePermissions.Contains(x)).ToArray())).ToHashSet();
        var builtIn = RoleNames.BuiltIn;
        var existing = await db.Roles.Where(x => builtIn.Contains(x.Name) && !x.Deleted).ToListAsync(ct);
        foreach (var name in builtIn)
        {
            var role = existing.SingleOrDefault(x => x.Name == name);
            if (role is null) { db.Roles.Add(new Role { Name = name, Description = Describe(name), BuiltIn = true, Permissions = codes.Where(x => Default(name, x)).ToArray() }); continue; }
            var missing = codes.Where(x => !seeded.Contains(x) && Default(name, x) && !role.Permissions.Contains(x)).ToArray();
            if (missing.Length > 0) role.Permissions = role.Permissions.Concat(missing).ToArray();
        }
        // v2 introduces the duty-based groups (同学/班委/老师). Grant their documented defaults once,
        // including to roles an administrator created by hand before this release.
        if ((system?.RoleDefaultsVersion ?? 0) < 2)
            foreach (var role in existing)
                role.Permissions = role.Permissions.Union(codes.Where(code => Default(role.Name, code))).ToArray();
        var defaults = new Dictionary<string, object> { ["site"] = new SiteSettings(), ["appearance"] = new AppearanceSettings(), ["security"] = new SecuritySettings(), ["storage"] = new StorageSettings(), ["speech"] = new SpeechSettings() };
        foreach (var (group, value) in defaults) if (!await db.Settings.AnyAsync(x => x.Group == group, ct)) db.Settings.Add(new Setting { Group = group, Json = JsonDefaults.Serialize(value) });
        if (!await db.ClassProfiles.AnyAsync(ct)) db.ClassProfiles.Add(new ClassProfile());
        await db.SaveChangesAsync(ct);
        await SystemState.Update(db, d =>
        {
            d.SeededPermissions = seeded.Union(codes).ToArray();
            d.RoleDefaultsVersion = Math.Max(d.RoleDefaultsVersion, 2);
        }, ct);

        if (!await db.Users.AnyAsync(ct) && config["Bootstrap:Password"] is { Length: > 0 } password)
        {
            var identity = scope.ServiceProvider.GetRequiredService<IdentityService>(); var role = await db.Roles.SingleAsync(x => x.Name == RoleNames.Owner, ct);
            await identity.NewUser(config["Bootstrap:Username"] ?? "admin", "Administrator", password, null, [role], ct); await db.SaveChangesAsync(ct);
            await SystemState.WriteSetupCompleted(db, true, ct); // a preset administrator means the operator configured the server by hand
        }
        await transaction.CommitAsync(ct);
    }

    private static string Describe(string name) => name switch
    {
        RoleNames.Student => "班级同学（默认角色）",
        RoleNames.Committee => "班委：管理班级内容、班会与日常公告",
        RoleNames.Teacher => "老师：管理成员账号、班级资料与站点设置",
        _ => name,
    };

    /// <summary>
    /// Renames Member to 同学 and merges Admin into 老师. An existing custom 老师/班委 role is adopted
    /// instead of duplicated, so live deployments keep a single role of each duty.
    /// </summary>
    private static async Task EnsureRoleLayout(AppDbContext db, CancellationToken ct)
    {
        var roles = await db.Roles.ToListAsync(ct);
        foreach (var (name, legacy) in new[] { (RoleNames.Student, "Member"), (RoleNames.Committee, (string?)null), (RoleNames.Teacher, "Admin") })
        {
            var target = roles.FirstOrDefault(x => !x.Deleted && x.Name == name);
            var old = legacy is null ? null : roles.FirstOrDefault(x => !x.Deleted && x.Name == legacy && !ReferenceEquals(x, target));
            if (target is null && old is not null)
            {
                old.Name = name;
                old.BuiltIn = true;
                target = old;
                old = null;
            }
            if (target is null)
            {
                target = new Role { Name = name, Description = Describe(name), BuiltIn = true, Permissions = [] };
                db.Roles.Add(target);
                roles.Add(target);
            }
            else target.BuiltIn = true;
            if (old is not null) await MergeRole(db, old, target, ct);
        }
        await db.SaveChangesAsync(ct);
    }

    private static async Task MergeRole(AppDbContext db, Role from, Role into, CancellationToken ct)
    {
        foreach (var link in await db.UserRoles.Where(x => x.RoleId == from.Id).ToListAsync(ct))
        {
            // UserRole uses a composite key, so a role change is a delete plus an insert.
            db.UserRoles.Remove(link);
            if (!await db.UserRoles.AnyAsync(x => x.UserId == link.UserId && x.RoleId == into.Id, ct))
                db.UserRoles.Add(new UserRole { UserId = link.UserId, RoleId = into.Id, Role = into });
        }
        foreach (var invite in await db.Invites.Where(x => x.RoleId == from.Id).ToListAsync(ct)) invite.RoleId = into.Id;
        from.Deleted = true;
        from.BuiltIn = false;
    }
}
