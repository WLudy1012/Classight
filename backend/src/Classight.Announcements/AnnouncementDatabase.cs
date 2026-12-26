using Microsoft.EntityFrameworkCore;

namespace Classight.Announcements;

public sealed class Notice
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public bool Pinned { get; set; }
    public bool Withdrawn { get; set; }
    public long PublishedAt { get; set; }
    public long UpdatedAt { get; set; }
    public long Version { get; set; } = 1;
}

public sealed class AnnouncementDatabase(DbContextOptions<AnnouncementDatabase> options) : DbContext(options)
{
    public DbSet<Notice> Notices => Set<Notice>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var notice = model.Entity<Notice>().ToTable("classight_announcements");
        notice.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        notice.Property(x => x.AuthorId).HasConversion<string>();
        notice.Property(x => x.Version).IsConcurrencyToken();
    }

    public static string[] Schema(string? provider)
    {
        const string table = """
            CREATE TABLE IF NOT EXISTS classight_announcements (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "AuthorId" VARCHAR(36) NOT NULL,
                "AuthorName" VARCHAR(200) NOT NULL,
                "Title" VARCHAR(160) NOT NULL,
                "Body" TEXT NOT NULL,
                "Pinned" BOOLEAN NOT NULL,
                "Withdrawn" BOOLEAN NOT NULL,
                "PublishedAt" BIGINT NOT NULL,
                "UpdatedAt" BIGINT NOT NULL,
                "Version" BIGINT NOT NULL
            """;
        const string order = "(\"Withdrawn\", \"Pinned\", \"PublishedAt\", \"Id\")";
        if (provider == "Pomelo.EntityFrameworkCore.MySql")
            return [(table + ", INDEX announcement_order " + order + ") DEFAULT CHARSET=utf8mb4").Replace('"', '`')];
        return [table + ")", "CREATE INDEX IF NOT EXISTS announcement_order ON classight_announcements " + order];
    }
}
