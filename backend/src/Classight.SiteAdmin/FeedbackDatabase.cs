using Microsoft.EntityFrameworkCore;

namespace Classight.SiteAdmin;

internal sealed class FeedbackItem
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Category { get; set; } = "other";
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public string Status { get; set; } = "new";
    public long CreatedAt { get; set; }
    public long UpdatedAt { get; set; }
    public long Version { get; set; } = 1;
    public List<FeedbackReply> Replies { get; set; } = [];
}

internal sealed class FeedbackReply
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid FeedbackId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Body { get; set; } = "";
    public long CreatedAt { get; set; }
    public long FeedbackVersion { get; set; }
}

internal sealed class FeedbackDatabase(DbContextOptions<FeedbackDatabase> options) : DbContext(options)
{
    public DbSet<FeedbackItem> Items => Set<FeedbackItem>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var item = model.Entity<FeedbackItem>().ToTable("classight_feedback");
        item.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        item.Property(x => x.AuthorId).HasConversion<string>();
        item.Property(x => x.Version).IsConcurrencyToken();
        item.HasMany(x => x.Replies).WithOne().HasForeignKey(x => x.FeedbackId).OnDelete(DeleteBehavior.Cascade);

        var reply = model.Entity<FeedbackReply>().ToTable("classight_feedback_replies");
        reply.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        reply.Property(x => x.FeedbackId).HasConversion<string>();
    }

    public static string[] Schema(string? provider)
    {
        const string items = """
            CREATE TABLE IF NOT EXISTS classight_feedback (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "AuthorId" VARCHAR(36) NOT NULL,
                "AuthorName" VARCHAR(200) NOT NULL,
                "Category" VARCHAR(16) NOT NULL,
                "Title" VARCHAR(120) NOT NULL,
                "Body" TEXT NOT NULL,
                "Status" VARCHAR(16) NOT NULL,
                "CreatedAt" BIGINT NOT NULL,
                "UpdatedAt" BIGINT NOT NULL,
                "Version" BIGINT NOT NULL
            """;
        const string replies = """
            CREATE TABLE IF NOT EXISTS classight_feedback_replies (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "FeedbackId" VARCHAR(36) NOT NULL,
                "AuthorName" VARCHAR(200) NOT NULL,
                "Body" TEXT NOT NULL,
                "CreatedAt" BIGINT NOT NULL,
                "FeedbackVersion" BIGINT NOT NULL,
                FOREIGN KEY ("FeedbackId") REFERENCES classight_feedback ("Id") ON DELETE CASCADE
            """;
        return provider == "Pomelo.EntityFrameworkCore.MySql"
            ? [items.Replace('"', '`') + ", INDEX feedback_author (`AuthorId`, `UpdatedAt`, `Id`), INDEX feedback_updated (`UpdatedAt`, `Id`), INDEX feedback_status (`Status`, `UpdatedAt`, `Id`)) DEFAULT CHARSET=utf8mb4",
               replies.Replace('"', '`') + ", UNIQUE INDEX feedback_reply_version (`FeedbackId`, `FeedbackVersion`)) DEFAULT CHARSET=utf8mb4"]
            : [items + ")", replies + ")",
               "CREATE INDEX IF NOT EXISTS feedback_author ON classight_feedback (\"AuthorId\", \"UpdatedAt\", \"Id\")",
               "CREATE INDEX IF NOT EXISTS feedback_updated ON classight_feedback (\"UpdatedAt\", \"Id\")",
               "CREATE INDEX IF NOT EXISTS feedback_status ON classight_feedback (\"Status\", \"UpdatedAt\", \"Id\")",
               "CREATE UNIQUE INDEX IF NOT EXISTS feedback_reply_version ON classight_feedback_replies (\"FeedbackId\", \"FeedbackVersion\")"];
    }
}
