using Microsoft.EntityFrameworkCore;

namespace Classight.Chess;

public sealed class ChessGame
{
    public Guid Id { get; set; }
    public Guid WhiteId { get; set; }
    public Guid? BlackId { get; set; }
    public string WhiteName { get; set; } = "";
    public string? BlackName { get; set; }
    public string Status { get; set; } = "waiting";
    public string? Winner { get; set; }
    public string Fen { get; set; } = Position.Initial;
    public string Moves { get; set; } = "";
    public string Positions { get; set; } = Position.Initial[..Position.Initial.LastIndexOf(" 0", StringComparison.Ordinal)];
    public int Revision { get; set; } = 1;
    public long Updated { get; set; }
    // Time control and clocks (Lichess-style): the side to move has the remaining time at LastMoveAt.
    public int InitialSeconds { get; set; } = 600;
    public int IncrementSeconds { get; set; }
    public bool Rated { get; set; } = true;
    public long WhiteTimeMs { get; set; }
    public long BlackTimeMs { get; set; }
    public long LastMoveAt { get; set; }
    public long StartedAt { get; set; }
    public string MoveTimes { get; set; } = "";
    public bool RatedApplied { get; set; }
    /// <summary>Non-null for a human-vs-computer game: "white" or "black" names the AI side.</summary>
    public string? BotSide { get; set; }
    /// <summary>AI strength 1–8; 0 for human games.</summary>
    public int BotLevel { get; set; }
}

public sealed class ChessSeat
{
    public Guid UserId { get; set; }
    public Guid GameId { get; set; }
}

public sealed class ChessRating
{
    public Guid UserId { get; set; }
    public int Rating { get; set; } = 1500;
    public double Deviation { get; set; } = 350;
    public double Volatility { get; set; } = 0.06;
    public int Games { get; set; }
    public int Wins { get; set; }
    public int Losses { get; set; }
    public int Draws { get; set; }
    public int Peak { get; set; } = 1500;
    public long Updated { get; set; }
}

public sealed class ChessImport
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    /// <summary>chesscom, lichess or pgn.</summary>
    public string Source { get; set; } = "pgn";
    public string ExternalId { get; set; } = "";
    public string? Url { get; set; }
    public string? TimeControl { get; set; }
    public string? TimeClass { get; set; }
    public bool Rated { get; set; }
    public string WhiteName { get; set; } = "";
    public string BlackName { get; set; } = "";
    public int? WhiteRating { get; set; }
    public int? BlackRating { get; set; }
    public string Result { get; set; } = "*";
    public string? Winner { get; set; }
    public string? Status { get; set; }
    public long? PlayedAt { get; set; }
    public string Pgn { get; set; } = "";
    public string Moves { get; set; } = "";
    public string FinalFen { get; set; } = Position.Initial;
    public int Plies { get; set; }
    public long ImportedAt { get; set; }
}

public sealed class ChessDatabase(DbContextOptions<ChessDatabase> options) : DbContext(options)
{
    public DbSet<ChessGame> Games => Set<ChessGame>();
    public DbSet<ChessSeat> Seats => Set<ChessSeat>();
    public DbSet<ChessRating> Ratings => Set<ChessRating>();
    public DbSet<ChessImport> Imports => Set<ChessImport>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var games = model.Entity<ChessGame>().ToTable("classight_chess_games");
        games.Property(x => x.Id).HasConversion<string>();
        games.Property(x => x.WhiteId).HasConversion<string>();
        games.Property(x => x.BlackId).HasConversion<string>();
        games.Property(x => x.Revision).IsConcurrencyToken();
        var seats = model.Entity<ChessSeat>().ToTable("classight_chess_seats");
        seats.HasKey(x => x.UserId);
        seats.Property(x => x.UserId).HasConversion<string>();
        seats.Property(x => x.GameId).HasConversion<string>();
        var ratings = model.Entity<ChessRating>().ToTable("classight_chess_ratings");
        ratings.HasKey(x => x.UserId);
        ratings.Property(x => x.UserId).HasConversion<string>().ValueGeneratedNever();
        var imports = model.Entity<ChessImport>().ToTable("classight_chess_imports");
        imports.HasKey(x => x.Id);
        imports.Property(x => x.Id).HasConversion<string>().ValueGeneratedNever();
        imports.Property(x => x.UserId).HasConversion<string>();
        imports.HasIndex(x => new { x.UserId, x.Source, x.ExternalId }).IsUnique();
        imports.Property(x => x.Pgn).HasColumnType("text");
        imports.Property(x => x.Moves).HasColumnType("text");
    }

    public static string[] Schema(string? provider)
    {
        var mysql = provider == "Pomelo.EntityFrameworkCore.MySql";
        string Sql(string sql) => mysql ? sql.Replace('"', '`') + " DEFAULT CHARSET=utf8mb4" : sql;
        var history = mysql ? "LONGTEXT" : "TEXT";
        return [
            Sql($"""
                CREATE TABLE IF NOT EXISTS classight_chess_games (
                    "Id" VARCHAR(36) PRIMARY KEY, "WhiteId" VARCHAR(36) NOT NULL, "BlackId" VARCHAR(36),
                    "WhiteName" VARCHAR(200) NOT NULL, "BlackName" VARCHAR(200), "Status" VARCHAR(32) NOT NULL,
                    "Winner" VARCHAR(8), "Fen" VARCHAR(128) NOT NULL, "Moves" {history} NOT NULL, "Positions" TEXT NOT NULL,
                    "Revision" INTEGER NOT NULL, "Updated" BIGINT NOT NULL,
                    "InitialSeconds" INTEGER NOT NULL DEFAULT 600, "IncrementSeconds" INTEGER NOT NULL DEFAULT 0,
                    "Rated" BOOLEAN NOT NULL DEFAULT TRUE, "WhiteTimeMs" BIGINT NOT NULL DEFAULT 0, "BlackTimeMs" BIGINT NOT NULL DEFAULT 0,
                    "LastMoveAt" BIGINT NOT NULL DEFAULT 0, "StartedAt" BIGINT NOT NULL DEFAULT 0,
                    "MoveTimes" {history} NOT NULL, "RatedApplied" BOOLEAN NOT NULL DEFAULT FALSE,
                    "BotSide" VARCHAR(8) NULL, "BotLevel" INTEGER NOT NULL DEFAULT 0
                )
                """),
            Sql("""
                CREATE TABLE IF NOT EXISTS classight_chess_seats ("UserId" VARCHAR(36) PRIMARY KEY, "GameId" VARCHAR(36) NOT NULL)
                """),
            Sql("""
                CREATE TABLE IF NOT EXISTS classight_chess_ratings (
                    "UserId" VARCHAR(36) PRIMARY KEY, "Rating" INTEGER NOT NULL, "Deviation" DOUBLE PRECISION NOT NULL, "Volatility" DOUBLE PRECISION NOT NULL,
                    "Games" INTEGER NOT NULL, "Wins" INTEGER NOT NULL, "Losses" INTEGER NOT NULL, "Draws" INTEGER NOT NULL,
                    "Peak" INTEGER NOT NULL, "Updated" BIGINT NOT NULL
                )
                """),
            Sql($"""
                CREATE TABLE IF NOT EXISTS classight_chess_imports (
                    "Id" VARCHAR(36) PRIMARY KEY, "UserId" VARCHAR(36) NOT NULL, "Source" VARCHAR(16) NOT NULL,
                    "ExternalId" VARCHAR(160) NOT NULL, "Url" VARCHAR(512), "TimeControl" VARCHAR(32), "TimeClass" VARCHAR(16),
                    "Rated" BOOLEAN NOT NULL, "WhiteName" VARCHAR(200) NOT NULL, "BlackName" VARCHAR(200) NOT NULL,
                    "WhiteRating" INTEGER, "BlackRating" INTEGER, "Result" VARCHAR(8) NOT NULL, "Winner" VARCHAR(8), "Status" VARCHAR(32),
                    "PlayedAt" BIGINT, "Pgn" {history} NOT NULL, "Moves" {history} NOT NULL, "FinalFen" VARCHAR(128) NOT NULL,
                    "Plies" INTEGER NOT NULL, "ImportedAt" BIGINT NOT NULL,
                    UNIQUE ("UserId", "Source", "ExternalId")
                )
                """)
        ];
    }

    /// <summary>
    /// Databases created by an older chess plugin lack the clock/rating columns and the new tables.
    /// Idempotent: checks each column before adding it.
    /// </summary>
    public static async Task Upgrade(ChessDatabase db, CancellationToken ct)
    {
        var provider = db.Database.ProviderName ?? "";
        var mysql = provider.Contains("MySql", StringComparison.Ordinal);
        var sqlite = provider.Contains("Sqlite", StringComparison.Ordinal);
        var q = mysql ? "`" : "\"";
        async Task<bool> Exists(string table, string column)
        {
            var sql = sqlite
                ? $"SELECT COUNT(*) AS \"Value\" FROM pragma_table_info('{table}') WHERE name = '{column}'"
                : mysql
                    ? $"SELECT COUNT(*) AS `Value` FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '{table}' AND column_name = '{column}'"
                    : $"SELECT COUNT(*) AS \"Value\" FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '{table}' AND column_name = '{column}'";
            return await db.Database.SqlQueryRaw<long>(sql).SingleAsync(ct) > 0;
        }
        foreach (var (column, definition) in new[]
        {
            ("InitialSeconds", "INTEGER NOT NULL DEFAULT 600"),
            ("IncrementSeconds", "INTEGER NOT NULL DEFAULT 0"),
            ("Rated", "BOOLEAN NOT NULL DEFAULT TRUE"),
            ("WhiteTimeMs", "BIGINT NOT NULL DEFAULT 0"),
            ("BlackTimeMs", "BIGINT NOT NULL DEFAULT 0"),
            ("LastMoveAt", "BIGINT NOT NULL DEFAULT 0"),
            ("StartedAt", "BIGINT NOT NULL DEFAULT 0"),
            // MySQL cannot give TEXT a literal default; existing rows are backfilled below.
            ("MoveTimes", mysql ? "LONGTEXT NULL" : "TEXT NOT NULL DEFAULT ''"),
            ("RatedApplied", "BOOLEAN NOT NULL DEFAULT FALSE"),
            ("BotSide", "VARCHAR(8) NULL"),
            ("BotLevel", "INTEGER NOT NULL DEFAULT 0"),
        })
        {
            if (await Exists("classight_chess_games", column)) continue;
            var sql = $"ALTER TABLE {q}classight_chess_games{q} ADD COLUMN {q}{column}{q} {definition}";
            await db.Database.ExecuteSqlRawAsync(sql, ct);
        }
        if (mysql) await db.Database.ExecuteSqlRawAsync("UPDATE `classight_chess_games` SET `MoveTimes` = '' WHERE `MoveTimes` IS NULL", ct);
        // Games in progress when the clock columns were introduced start with a full clock instead of timing out at once.
        var backfill = $"UPDATE {q}classight_chess_games{q} SET {q}WhiteTimeMs{q} = {q}InitialSeconds{q} * 1000, {q}BlackTimeMs{q} = {q}InitialSeconds{q} * 1000, {q}LastMoveAt{q} = {q}Updated{q} WHERE {q}Status{q} = 'playing' AND {q}LastMoveAt{q} = 0";
        await db.Database.ExecuteSqlRawAsync(backfill, ct);
    }
}
