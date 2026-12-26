using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Classight.Platform.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261127000000_CompleteCoreSchema")]
public sealed class CompleteCoreSchema : Migration
{
    protected override void Up(MigrationBuilder migration)
    {
        migration.Sql("""
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "LastLoginAt" bigint NULL;
            CREATE TABLE IF NOT EXISTS "MeetingSessions" (
                "Id" uuid NOT NULL,
                "Version" bigint NOT NULL,
                "CreatedAt" bigint NOT NULL,
                "Deleted" boolean NOT NULL,
                "Title" character varying(200) NOT NULL,
                "Date" date NOT NULL,
                "Description" text NOT NULL,
                "SlotMinutes" integer NOT NULL,
                "AllowTeams" boolean NOT NULL,
                "MaxTeamSize" integer NOT NULL,
                "SubmissionsOpen" boolean NOT NULL,
                "Status" character varying(16) NOT NULL,
                CONSTRAINT "PK_MeetingSessions" PRIMARY KEY ("Id")
            );
            CREATE INDEX IF NOT EXISTS "IX_MeetingSessions_Date" ON "MeetingSessions" ("Date");
            ALTER TABLE "MeetingSessions" ADD COLUMN IF NOT EXISTS "SubmissionsOpen" boolean NOT NULL DEFAULT TRUE;
            CREATE TABLE IF NOT EXISTS "SpeechTeams" (
                "Id" uuid NOT NULL,
                "Version" bigint NOT NULL,
                "CreatedAt" bigint NOT NULL,
                "Deleted" boolean NOT NULL,
                "SessionId" uuid NOT NULL,
                "Name" character varying(100) NOT NULL,
                "LeaderId" uuid NOT NULL,
                "JoinCode" character varying(16) NOT NULL,
                CONSTRAINT "PK_SpeechTeams" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_SpeechTeams_MeetingSessions_SessionId" FOREIGN KEY ("SessionId") REFERENCES "MeetingSessions" ("Id") ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS "IX_SpeechTeams_SessionId" ON "SpeechTeams" ("SessionId");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_SpeechTeams_JoinCode" ON "SpeechTeams" ("JoinCode");
            CREATE TABLE IF NOT EXISTS "SpeechTeamMembers" (
                "Id" uuid NOT NULL,
                "Version" bigint NOT NULL,
                "CreatedAt" bigint NOT NULL,
                "Deleted" boolean NOT NULL,
                "SessionId" uuid NOT NULL,
                "TeamId" uuid NOT NULL,
                "UserId" uuid NOT NULL,
                CONSTRAINT "PK_SpeechTeamMembers" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_SpeechTeamMembers_SpeechTeams_TeamId" FOREIGN KEY ("TeamId") REFERENCES "SpeechTeams" ("Id") ON DELETE CASCADE
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_SpeechTeamMembers_SessionId_UserId" ON "SpeechTeamMembers" ("SessionId", "UserId");
            CREATE INDEX IF NOT EXISTS "IX_SpeechTeamMembers_TeamId" ON "SpeechTeamMembers" ("TeamId");
            CREATE TABLE IF NOT EXISTS "SpeechEntries" (
                "Id" uuid NOT NULL,
                "Version" bigint NOT NULL,
                "CreatedAt" bigint NOT NULL,
                "Deleted" boolean NOT NULL,
                "SessionId" uuid NOT NULL,
                "Position" integer NOT NULL,
                "OwnerId" uuid NOT NULL,
                "TeamId" uuid NULL,
                "Topic" character varying(200) NOT NULL,
                "Status" character varying(16) NOT NULL,
                "StartedAt" bigint NULL,
                "FinishedAt" bigint NULL,
                CONSTRAINT "PK_SpeechEntries" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_SpeechEntries_MeetingSessions_SessionId" FOREIGN KEY ("SessionId") REFERENCES "MeetingSessions" ("Id") ON DELETE CASCADE,
                CONSTRAINT "FK_SpeechEntries_SpeechTeams_TeamId" FOREIGN KEY ("TeamId") REFERENCES "SpeechTeams" ("Id") ON DELETE SET NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_SpeechEntries_SessionId_OwnerId" ON "SpeechEntries" ("SessionId", "OwnerId");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_SpeechEntries_TeamId" ON "SpeechEntries" ("TeamId");
            CREATE INDEX IF NOT EXISTS "IX_SpeechEntries_SessionId_Position" ON "SpeechEntries" ("SessionId", "Position");
            CREATE TABLE IF NOT EXISTS "Coursewares" (
                "Id" uuid NOT NULL,
                "Version" bigint NOT NULL,
                "CreatedAt" bigint NOT NULL,
                "Deleted" boolean NOT NULL,
                "EntryId" uuid NOT NULL,
                "UploaderId" uuid NOT NULL,
                "Kind" character varying(16) NOT NULL,
                "OriginalName" character varying(255) NOT NULL,
                "StorageKey" character varying(64) NOT NULL,
                "Size" bigint NOT NULL,
                "ConversionStatus" character varying(16) NOT NULL,
                "PdfKey" character varying(64) NULL,
                "WebEntry" character varying(255) NULL,
                CONSTRAINT "PK_Coursewares" PRIMARY KEY ("Id"),
                CONSTRAINT "FK_Coursewares_SpeechEntries_EntryId" FOREIGN KEY ("EntryId") REFERENCES "SpeechEntries" ("Id") ON DELETE CASCADE
            );
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Coursewares_EntryId" ON "Coursewares" ("EntryId");
            """);
    }

    protected override void Down(MigrationBuilder migration)
    {
        // These tables also exist in older installations created outside migrations.
    }
}
