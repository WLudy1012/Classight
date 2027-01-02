using Classight.Identity;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;

namespace Classight.Api;

internal static class PersonProfileUpgrade
{
    public static async Task EnsureLegacySchema(AppDbContext db, CancellationToken ct)
    {
        var sqlite = db.Database.IsSqlite();
        var columns = sqlite
            ? "SELECT COUNT(*) FROM pragma_table_info('Members') WHERE name = 'Listed'"
            : "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Members' AND COLUMN_NAME = 'Listed'";
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            async Task<bool> Exists(string sql)
            {
                await using var command = db.Database.GetDbConnection().CreateCommand();
                command.CommandText = sql;
                return Convert.ToInt64(await command.ExecuteScalarAsync(ct)) != 0;
            }
            var lastLogin = sqlite
                ? "SELECT COUNT(*) FROM pragma_table_info('Users') WHERE name = 'LastLoginAt'"
                : "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'LastLoginAt'";
            if (!await Exists(lastLogin))
                await db.Database.ExecuteSqlRawAsync("ALTER TABLE Users ADD COLUMN LastLoginAt BIGINT NULL", ct);
            var realName = sqlite
                ? "SELECT COUNT(*) FROM pragma_table_info('Users') WHERE name = 'RealName'"
                : "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'RealName'";
            if (!await Exists(realName))
                await db.Database.ExecuteSqlRawAsync(sqlite
                    ? "ALTER TABLE Users ADD COLUMN RealName TEXT NOT NULL DEFAULT ''"
                    : "ALTER TABLE Users ADD COLUMN RealName VARCHAR(2000) NOT NULL DEFAULT ''", ct);
            var tempHash = sqlite
                ? "SELECT COUNT(*) FROM pragma_table_info('Users') WHERE name = 'TemporaryPasswordHash'"
                : "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'TemporaryPasswordHash'";
            if (!await Exists(tempHash))
                await db.Database.ExecuteSqlRawAsync(sqlite
                    ? "ALTER TABLE Users ADD COLUMN TemporaryPasswordHash TEXT NULL; ALTER TABLE Users ADD COLUMN TemporaryPasswordExpiresAt BIGINT NULL; ALTER TABLE Users ADD COLUMN PasswordChangeRequired INTEGER NOT NULL DEFAULT 0"
                    : "ALTER TABLE Users ADD COLUMN TemporaryPasswordHash VARCHAR(2000) NULL, ADD COLUMN TemporaryPasswordExpiresAt BIGINT NULL, ADD COLUMN PasswordChangeRequired BOOLEAN NOT NULL DEFAULT FALSE", ct);
            var applicationsTable = sqlite
                ? "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'RegistrationApplications'"
                : "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'RegistrationApplications'";
            if (!await Exists(applicationsTable))
            {
                if (sqlite)
                    await db.Database.ExecuteSqlRawAsync("""
                        CREATE TABLE IF NOT EXISTS "RegistrationApplications" (
                            "Id" TEXT NOT NULL CONSTRAINT "PK_RegistrationApplications" PRIMARY KEY,
                            "Username" TEXT NOT NULL,
                            "NormalizedUsername" TEXT NOT NULL,
                            "DisplayName" TEXT NOT NULL,
                            "RealName" TEXT NOT NULL,
                            "Email" TEXT NULL,
                            "NormalizedEmail" TEXT NULL,
                            "PasswordHash" TEXT NOT NULL,
                            "Status" TEXT NOT NULL,
                            "ReviewNote" TEXT NULL,
                            "ReviewedBy" TEXT NULL,
                            "ReviewedAt" INTEGER NULL,
                            "UserId" TEXT NULL,
                            "Version" INTEGER NOT NULL,
                            "CreatedAt" INTEGER NOT NULL,
                            "Deleted" INTEGER NOT NULL
                        );
                        CREATE INDEX IF NOT EXISTS "IX_RegistrationApplications_NormalizedUsername" ON "RegistrationApplications" ("NormalizedUsername");
                        CREATE INDEX IF NOT EXISTS "IX_RegistrationApplications_Status" ON "RegistrationApplications" ("Status");
                        """, ct);
                else
                    await db.Database.ExecuteSqlRawAsync("""
                        CREATE TABLE IF NOT EXISTS `RegistrationApplications` (
                            `Id` char(36) CHARACTER SET ascii NOT NULL,
                            `Username` varchar(2000) NOT NULL,
                            `NormalizedUsername` varchar(64) NOT NULL,
                            `DisplayName` varchar(2000) NOT NULL,
                            `RealName` varchar(2000) NOT NULL,
                            `Email` varchar(2000) NULL,
                            `NormalizedEmail` varchar(254) NULL,
                            `PasswordHash` varchar(2000) NOT NULL,
                            `Status` varchar(16) NOT NULL,
                            `ReviewNote` varchar(2000) NULL,
                            `ReviewedBy` char(36) CHARACTER SET ascii NULL,
                            `ReviewedAt` bigint NULL,
                            `UserId` char(36) CHARACTER SET ascii NULL,
                            `Version` bigint NOT NULL,
                            `CreatedAt` bigint NOT NULL,
                            `Deleted` tinyint(1) NOT NULL,
                            PRIMARY KEY (`Id`),
                            KEY `IX_RegistrationApplications_NormalizedUsername` (`NormalizedUsername`),
                            KEY `IX_RegistrationApplications_Status` (`Status`)
                        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                        """, ct);
            }
            if (!await Exists(columns))
                await db.Database.ExecuteSqlRawAsync("ALTER TABLE `Members` ADD COLUMN `Listed` BOOLEAN NOT NULL DEFAULT TRUE", ct);
            var reference = sqlite
                ? "SELECT COUNT(*) FROM pragma_foreign_key_list('Members') WHERE \"table\" = 'Users' AND \"from\" = 'UserId'"
                : "SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Members' AND COLUMN_NAME = 'UserId' AND REFERENCED_TABLE_NAME = 'Users'";
            if (await Exists(reference)) return;
            if (sqlite && await Exists("SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name IN ('classight_member_owner_insert','classight_member_owner_update','classight_member_owner_delete','classight_member_owner_rename') HAVING COUNT(*) = 4")) return;
            await db.Database.ExecuteSqlRawAsync("UPDATE Members SET UserId = NULL WHERE UserId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Users WHERE Users.Id = Members.UserId)", ct);
            if (!sqlite)
            {
                await db.Database.ExecuteSqlRawAsync("ALTER TABLE Members ADD CONSTRAINT FK_Members_Users_UserId FOREIGN KEY (UserId) REFERENCES Users (Id) ON DELETE RESTRICT", ct);
                return;
            }
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TRIGGER IF NOT EXISTS classight_member_owner_insert BEFORE INSERT ON Members WHEN NEW.UserId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Users WHERE Id=NEW.UserId) BEGIN SELECT RAISE(ABORT, 'Unknown account'); END;
                CREATE TRIGGER IF NOT EXISTS classight_member_owner_update BEFORE UPDATE OF UserId ON Members WHEN NEW.UserId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Users WHERE Id=NEW.UserId) BEGIN SELECT RAISE(ABORT, 'Unknown account'); END;
                CREATE TRIGGER IF NOT EXISTS classight_member_owner_delete BEFORE DELETE ON Users WHEN EXISTS (SELECT 1 FROM Members WHERE UserId=OLD.Id) BEGIN SELECT RAISE(ABORT, 'Account has a member profile'); END;
                CREATE TRIGGER IF NOT EXISTS classight_member_owner_rename BEFORE UPDATE OF Id ON Users WHEN NEW.Id<>OLD.Id AND EXISTS (SELECT 1 FROM Members WHERE UserId=OLD.Id) BEGIN SELECT RAISE(ABORT, 'Account has a member profile'); END;
                """, ct);
        }
        finally { await db.Database.CloseConnectionAsync(); }
    }

    public static async Task SyncAccountAvatars(AppDbContext db, CancellationToken ct)
    {
        const string marker = "identity.accountAvatars.v1";
        if (await db.Settings.AnyAsync(s => s.Group == marker, ct)) return;
        var users = await db.Users.Include(u => u.MemberProfile)
            .Where(u => !u.Deleted && u.AvatarId != null && u.MemberProfile != null && !u.MemberProfile.Deleted).ToListAsync(ct);
        foreach (var user in users) user.MemberProfile!.AvatarUrl = $"/api/v1/media/{user.AvatarId}";
        db.Settings.Add(new Setting { Group = marker, Json = "true" });
        await db.SaveChangesAsync(ct);
    }

    public static async Task Backfill(AppDbContext db, CancellationToken ct)
    {
        const string marker = "identity.profiles.v1";
        if (await db.Settings.AnyAsync(s => s.Group == marker, ct)) return;
        await db.Members.Where(m => m.Deleted && db.Users.Any(u => u.Id == m.UserId && !u.Deleted))
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.UserId, (Guid?)null).SetProperty(m => m.Version, m => m.Version + 1), ct);
        await db.Members.Where(m => !m.Deleted && db.Users.Any(u => u.Id == m.UserId && u.Deleted))
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.Deleted, true).SetProperty(m => m.Listed, false).SetProperty(m => m.Version, m => m.Version + 1), ct);
        var linked = await db.Users.Include(u => u.MemberProfile).Where(u => !u.Deleted && u.MemberProfile != null).ToListAsync(ct);
        foreach (var user in linked) user.DisplayName = user.MemberProfile!.DisplayName;
        var missing = db.Users.Where(u => !u.Deleted && u.MemberProfile == null);
        var occupied = await db.Members.Where(m => missing.Any(u => u.Id == m.Id)).Select(m => m.Id).ToHashSetAsync(ct);
        foreach (var user in await missing.ToListAsync(ct))
        {
            var profile = IdentityService.PrivateProfile(user);
            if (occupied.Contains(profile.Id)) profile.Id = Guid.CreateVersion7();
            user.MemberProfile = profile;
            db.Members.Add(profile);
        }
        db.Settings.Add(new Setting { Group = marker, Json = "true" });
        await db.SaveChangesAsync(ct);
    }
}
