using Microsoft.EntityFrameworkCore;

namespace Classight.Blog;

public sealed class BlogPost
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Title { get; set; } = "";
    public string Summary { get; set; } = "";
    public string Body { get; set; } = "";
    public long UpdatedAt { get; set; }
    public long? PublishedAt { get; set; }
    public long Version { get; set; } = 1;
}

public sealed class BlogDatabase(DbContextOptions<BlogDatabase> options) : DbContext(options)
{
    public DbSet<BlogPost> Posts => Set<BlogPost>();
    public DbSet<BlogPostFormat> Formats => Set<BlogPostFormat>();
    public DbSet<BlogAttachment> Attachments => Set<BlogAttachment>();
    public DbSet<BlogComment> Comments => Set<BlogComment>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var post = model.Entity<BlogPost>().ToTable("classight_blog_posts");
        post.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        post.Property(x => x.AuthorId).HasConversion<string>();
        post.Property(x => x.Version).IsConcurrencyToken();

        var format = model.Entity<BlogPostFormat>().ToTable("classight_blog_formats");
        format.HasKey(x => x.PostId);
        format.Property(x => x.PostId).HasConversion<string>().ValueGeneratedNever();
        format.HasOne<BlogPost>().WithOne().HasForeignKey<BlogPostFormat>(x => x.PostId);

        var attachment = model.Entity<BlogAttachment>().ToTable("classight_blog_attachments");
        attachment.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        attachment.Property(x => x.PostId).HasConversion<string>();
        attachment.HasOne<BlogPost>().WithMany().HasForeignKey(x => x.PostId);

        var comment = model.Entity<BlogComment>().ToTable("classight_blog_comments");
        comment.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        comment.Property(x => x.PostId).HasConversion<string>();
        comment.Property(x => x.AuthorId).HasConversion<string>();
        comment.HasOne<BlogPost>().WithMany().HasForeignKey(x => x.PostId).OnDelete(DeleteBehavior.Cascade);
    }

    public static string[] Schema(string? provider)
    {
        var mysql = provider == "Pomelo.EntityFrameworkCore.MySql";
        var table = """
            CREATE TABLE IF NOT EXISTS classight_blog_posts (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "AuthorId" VARCHAR(36) NOT NULL,
                "AuthorName" VARCHAR(200) NOT NULL,
                "Title" VARCHAR(160) NOT NULL,
                "Summary" VARCHAR(280) NOT NULL,
                "Body" TEXT NOT NULL,
                "UpdatedAt" BIGINT NOT NULL,
                "PublishedAt" BIGINT NULL,
                "Version" BIGINT NOT NULL
            """;
        const string formats = """
            CREATE TABLE IF NOT EXISTS classight_blog_formats (
                "PostId" VARCHAR(36) NOT NULL PRIMARY KEY,
                "Format" VARCHAR(16) NOT NULL,
                FOREIGN KEY ("PostId") REFERENCES classight_blog_posts ("Id") ON DELETE CASCADE
            )
            """;
        const string attachments = """
            CREATE TABLE IF NOT EXISTS classight_blog_attachments (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "PostId" VARCHAR(36) NOT NULL,
                "Name" VARCHAR(480) NOT NULL,
                "ContentType" VARCHAR(64) NOT NULL,
                "Size" BIGINT NOT NULL,
                FOREIGN KEY ("PostId") REFERENCES classight_blog_posts ("Id") ON DELETE CASCADE
            )
            """;
        const string comments = """
            CREATE TABLE IF NOT EXISTS classight_blog_comments (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "PostId" VARCHAR(36) NOT NULL,
                "AuthorId" VARCHAR(36) NOT NULL,
                "AuthorName" VARCHAR(200) NOT NULL,
                "Body" VARCHAR(1000) NOT NULL,
                "CreatedAt" BIGINT NOT NULL,
                FOREIGN KEY ("PostId") REFERENCES classight_blog_posts ("Id") ON DELETE CASCADE
            """;
        string[] existing = mysql
            ? [table.Replace('"', '`') + ", INDEX blog_published (`PublishedAt`, `Id`), INDEX blog_author (`AuthorId`, `UpdatedAt`, `Id`)) DEFAULT CHARSET=utf8mb4", formats.Replace('"', '`') + " DEFAULT CHARSET=utf8mb4", attachments.Replace('"', '`') + " DEFAULT CHARSET=utf8mb4"]
            : [table + ")", "CREATE INDEX IF NOT EXISTS blog_published ON classight_blog_posts (\"PublishedAt\", \"Id\")", "CREATE INDEX IF NOT EXISTS blog_author ON classight_blog_posts (\"AuthorId\", \"UpdatedAt\", \"Id\")", formats, attachments, "CREATE INDEX IF NOT EXISTS blog_attachments_post ON classight_blog_attachments (\"PostId\")"];
        return mysql
            ? [.. existing, comments.Replace('"', '`') + ", INDEX blog_comments_post (`PostId`, `CreatedAt`, `Id`)) DEFAULT CHARSET=utf8mb4"]
            : [.. existing, comments + ")", "CREATE INDEX IF NOT EXISTS blog_comments_post ON classight_blog_comments (\"PostId\", \"CreatedAt\", \"Id\")"];
    }
}

public sealed class BlogComment
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid PostId { get; set; }
    public Guid AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Body { get; set; } = "";
    public long CreatedAt { get; set; }
}

public sealed class BlogPostFormat
{
    public Guid PostId { get; set; }
    public string Format { get; set; } = "text";
}

public sealed class BlogAttachment
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid PostId { get; set; }
    public string Name { get; set; } = "";
    public string ContentType { get; set; } = "";
    public long Size { get; set; }
}
