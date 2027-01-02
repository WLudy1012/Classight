using Microsoft.EntityFrameworkCore;

namespace Classight.Guess;

internal sealed class GuessBank
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public string Mode { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Enabled { get; set; }
    public int ItemCount { get; set; }
    public string Items { get; set; } = "[]";
    public long Version { get; set; }
}

internal sealed class GuessRound
{
    public Guid UserId { get; set; }
    public string Mode { get; set; } = "";
    public Guid Id { get; set; }
    public string BankId { get; set; } = "";
    public string BankName { get; set; } = "";
    public string Status { get; set; } = "";
    public string Answer { get; set; } = "";
    public string Aliases { get; set; } = "[]";
    public string Turns { get; set; } = "[]";
    public long Version { get; set; }
}

internal sealed class GuessDatabase(DbContextOptions<GuessDatabase> options) : DbContext(options)
{
    public DbSet<GuessBank> Banks => Set<GuessBank>();
    public DbSet<GuessRound> Rounds => Set<GuessRound>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var bank = model.Entity<GuessBank>().ToTable("classight_guess_banks");
        bank.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        bank.HasIndex(x => new { x.Mode, x.Name }).IsUnique();
        bank.Property(x => x.Version).IsConcurrencyToken();
        var round = model.Entity<GuessRound>().ToTable("classight_guess_rounds");
        round.HasKey(x => new { x.UserId, x.Mode });
        round.Property(x => x.UserId).HasConversion<string>();
        round.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        round.HasIndex(x => x.Id).IsUnique();
        round.Property(x => x.Version).IsConcurrencyToken();
    }

    public static string[] Schema(string? provider)
    {
        string[] sql = [
            """
            CREATE TABLE IF NOT EXISTS classight_guess_banks (
                "Id" VARCHAR(36) NOT NULL PRIMARY KEY,
                "Mode" VARCHAR(12) NOT NULL,
                "Name" VARCHAR(48) NOT NULL,
                "Enabled" BOOLEAN NOT NULL,
                "ItemCount" INTEGER NOT NULL,
                "Items" TEXT NOT NULL,
                "Version" BIGINT NOT NULL,
                UNIQUE ("Mode", "Name")
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS classight_guess_rounds (
                "UserId" VARCHAR(36) NOT NULL,
                "Mode" VARCHAR(12) NOT NULL,
                "Id" VARCHAR(36) NOT NULL UNIQUE,
                "BankId" VARCHAR(36) NOT NULL,
                "BankName" VARCHAR(48) NOT NULL,
                "Status" VARCHAR(12) NOT NULL,
                "Answer" VARCHAR(80) NOT NULL,
                "Aliases" TEXT NOT NULL,
                "Turns" TEXT NOT NULL,
                "Version" BIGINT NOT NULL,
                PRIMARY KEY ("UserId", "Mode")
            )
            """
        ];
        return provider == "Pomelo.EntityFrameworkCore.MySql"
            ? sql.Select(s => s.Replace('"', '`').Replace(" TEXT ", " MEDIUMTEXT ") + " DEFAULT CHARSET=utf8mb4").ToArray()
            : sql;
    }
}
