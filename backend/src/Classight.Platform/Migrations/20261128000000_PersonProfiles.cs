using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Classight.Platform.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261128000000_PersonProfiles")]
public sealed class PersonProfiles : Migration
{
    protected override void Up(MigrationBuilder migration)
    {
        migration.Sql("""
            ALTER TABLE "Members" ADD COLUMN "Listed" boolean NOT NULL DEFAULT TRUE;
            ALTER TABLE "Members" ALTER COLUMN "Listed" DROP DEFAULT;
            UPDATE "Members" m SET "UserId" = NULL WHERE "UserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = m."UserId");
            ALTER TABLE "Members" ADD CONSTRAINT "FK_Members_Users_UserId" FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE RESTRICT;
            """);
    }
    protected override void Down(MigrationBuilder migration)
    {
        migration.Sql("""
            ALTER TABLE "Members" DROP CONSTRAINT "FK_Members_Users_UserId";
            ALTER TABLE "Members" DROP COLUMN "Listed";
            """);
    }
}
