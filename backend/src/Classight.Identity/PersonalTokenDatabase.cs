using Microsoft.EntityFrameworkCore;

namespace Classight.Identity;

public sealed class PersonalToken
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public string Name { get; set; } = "";
    public string Hash { get; set; } = "";
    public string ScopeList { get; set; } = "";
    public long Created { get; set; }
    public long? Expires { get; set; }
    public long? LastUsed { get; set; }
}

public sealed class PersonalTokenDatabase(DbContextOptions<PersonalTokenDatabase> options) : DbContext(options)
{
    public DbSet<PersonalToken> Tokens => Set<PersonalToken>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var token = model.Entity<PersonalToken>().ToTable("classight_personal_tokens");
        token.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        token.Property(x => x.OwnerId).HasConversion<string>();
        token.Property(x => x.Hash).IsConcurrencyToken();
    }

    public static string[] Schema(string? provider)
    {
        const string table = """
            CREATE TABLE IF NOT EXISTS classight_personal_tokens (
              "Id" VARCHAR(36) PRIMARY KEY, "OwnerId" VARCHAR(36) NOT NULL, "Name" VARCHAR(80) NOT NULL,
              "Hash" VARCHAR(64) NOT NULL UNIQUE, "ScopeList" VARCHAR(512) NOT NULL,
              "Created" BIGINT NOT NULL, "Expires" BIGINT NULL, "LastUsed" BIGINT NULL
            """;
        return provider == "Pomelo.EntityFrameworkCore.MySql"
            ? [(table + ", INDEX pat_owner (\"OwnerId\")) DEFAULT CHARSET=utf8mb4").Replace('"', '`')]
            : [table + ")", "CREATE INDEX IF NOT EXISTS pat_owner ON classight_personal_tokens (\"OwnerId\")"];
    }
}
