using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Classight.Chess;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class ChessEnhancementTests
{
    [Fact]
    public async Task Old_chess_tables_are_upgraded_with_clock_columns_and_a_playing_game_gets_a_full_clock()
    {
        var path = Path.Combine(Path.GetTempPath(), "chess-upgrade-" + Guid.NewGuid().ToString("N") + ".db");
        try
        {
            var options = new DbContextOptionsBuilder<ChessDatabase>().UseSqlite("Data Source=" + path).Options;
            await using var db = new ChessDatabase(options);
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TABLE classight_chess_games (
                    "Id" VARCHAR(36) PRIMARY KEY, "WhiteId" VARCHAR(36) NOT NULL, "BlackId" VARCHAR(36),
                    "WhiteName" VARCHAR(200) NOT NULL, "BlackName" VARCHAR(200), "Status" VARCHAR(32) NOT NULL,
                    "Winner" VARCHAR(8), "Fen" VARCHAR(128) NOT NULL, "Moves" TEXT NOT NULL, "Positions" TEXT NOT NULL,
                    "Revision" INTEGER NOT NULL, "Updated" BIGINT NOT NULL)
                """);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO classight_chess_games ("Id","WhiteId","BlackId","WhiteName","BlackName","Status","Winner","Fen","Moves","Positions","Revision","Updated")
                VALUES ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333','W','B','playing',NULL,'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq',3,1000)
                """);
            await db.Database.ExecuteSqlRawAsync("""CREATE TABLE classight_chess_seats ("UserId" VARCHAR(36) PRIMARY KEY, "GameId" VARCHAR(36) NOT NULL)""");

            await ChessDatabase.Upgrade(db, CancellationToken.None);

            var columns = await db.Database.SqlQueryRaw<long>("SELECT COUNT(*) AS \"Value\" FROM pragma_table_info('classight_chess_games') WHERE name IN ('InitialSeconds','IncrementSeconds','Rated','WhiteTimeMs','BlackTimeMs','LastMoveAt','StartedAt','MoveTimes','RatedApplied')").SingleAsync();
            Assert.Equal(9, columns);
            var row = await db.Games.AsNoTracking().SingleAsync();
            Assert.Equal(600, row.InitialSeconds);
            Assert.True(row.Rated);
            Assert.False(row.RatedApplied);
            Assert.Equal(600000, row.WhiteTimeMs);
            Assert.Equal(600000, row.BlackTimeMs);
            Assert.Equal(1000, row.LastMoveAt);
            Assert.Equal("", row.MoveTimes);
        }
        finally { try { File.Delete(path); } catch { } }
    }
    private const string Api = "/api/v1/plugins/chess/api";
    private const string Games = Api + "/games";

    private sealed record Game(ApiFactory App, HttpClient White, HttpClient Black, string Path, JsonElement State);

    private static async Task<Game> Start(ApiFactory app, string whiteName, string blackName, string query, JsonElement? createBody = null)
    {
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var whiteUser = await Kit.Member(app, admin, whiteName);
        var blackUser = await Kit.Member(app, admin, blackName);
        var created = createBody is { } body
            ? await Kit.Json(await whiteUser.Client.PostAsJsonAsync(Games + query, body))
            : await Kit.Json(await whiteUser.Client.PostAsync(Games + query, null));
        var path = $"{Games}/{created.GetProperty("room").GetProperty("id").GetGuid()}";
        var joined = await Kit.Json(await blackUser.Client.PostAsync(path + "/join", null));
        return new(app, whiteUser.Client, blackUser.Client, path, joined);
    }

    private static async Task<JsonElement> Move(Game game, bool white, JsonElement state, string move) =>
        await Kit.Json(await (white ? game.White : game.Black).PostAsJsonAsync(game.Path + "/move", new { revision = state.GetProperty("revision").GetInt32(), move }));

    private static async Task<JsonElement> Rating(Game game, bool white) =>
        await Kit.Json(await (white ? game.White : game.Black).GetAsync(Games + "/rating"));

    [Fact]
    public async Task Rated_games_update_glicko_ratings_and_expose_clocks_and_ratings_in_the_lobby()
    {
        await using var app = new ApiFactory();
        var game = await Start(app, "rated_white", "rated_black", "?initialSeconds=300&incrementSeconds=3&rated=true");
        Assert.Equal(300000, game.State.GetProperty("whiteTimeMs").GetInt64());
        Assert.Equal(300000, game.State.GetProperty("blackTimeMs").GetInt64());
        Assert.Equal(3, game.State.GetProperty("incrementSeconds").GetInt32());
        Assert.True(game.State.GetProperty("rated").GetBoolean());
        Assert.Equal(1500, game.State.GetProperty("room").GetProperty("whiteRating").GetInt32());
        Assert.Equal(1500, game.State.GetProperty("room").GetProperty("blackRating").GetInt32());

        // Fool's mate: 1. f3 e5 2. g4 Qh4#
        var s = await Move(game, true, game.State, "f2f3");
        s = await Move(game, false, s, "e7e5");
        s = await Move(game, true, s, "g2g4");
        s = await Move(game, false, s, "d8h4");
        Assert.Equal("checkmate", s.GetProperty("room").GetProperty("status").GetString());
        Assert.Equal("black", s.GetProperty("room").GetProperty("winner").GetString());
        Assert.Equal(4, s.GetProperty("moveTimes").GetArrayLength());

        var black = await Rating(game, false);
        var white = await Rating(game, true);
        Assert.True(black.GetProperty("rating").GetInt32() > 1500);
        Assert.True(white.GetProperty("rating").GetInt32() < 1500);
        Assert.Equal(1, black.GetProperty("games").GetInt32());
        Assert.Equal(1, black.GetProperty("wins").GetInt32());
        Assert.Equal(1, white.GetProperty("losses").GetInt32());
        Assert.True(black.GetProperty("peak").GetInt32() >= black.GetProperty("rating").GetInt32());

        var lobby = await Kit.Json(await game.Black.GetAsync(Games));
        Assert.True(lobby.GetProperty("me").GetProperty("rating").GetInt32() > 1500);
        var room = Assert.Single(lobby.GetProperty("mine").EnumerateArray());
        Assert.True(room.GetProperty("blackRating").GetInt32() > 1500);
        Assert.Equal(300, room.GetProperty("initialSeconds").GetInt32());
        Assert.True(room.GetProperty("rated").GetBoolean());

        var board = await Kit.Json(await game.Black.GetAsync(Games + "/leaderboard"));
        Assert.Contains(board.EnumerateArray(), entry => entry.GetProperty("name").GetString() == "rated_black");
    }

    [Fact]
    public async Task Unrated_games_and_cancelled_rooms_do_not_change_ratings()
    {
        await using var app = new ApiFactory();
        var game = await Start(app, "casual_white", "casual_black", "?rated=false&initialSeconds=600");
        Assert.False(game.State.GetProperty("rated").GetBoolean());
        var s = await Move(game, true, game.State, "e2e4");
        s = await Move(game, false, s, "e7e5");
        s = await Kit.Json(await game.White.PostAsJsonAsync(game.Path + "/leave", new { revision = s.GetProperty("revision").GetInt32() }));
        Assert.Equal("resigned", s.GetProperty("room").GetProperty("status").GetString());
        var white = await Rating(game, true);
        Assert.Equal(1500, white.GetProperty("rating").GetInt32());
        Assert.Equal(0, white.GetProperty("games").GetInt32());
    }

    [Fact]
    public async Task Running_out_of_time_flags_the_game_and_updates_ratings()
    {
        await using var app = new ApiFactory();
        var game = await Start(app, "flag_white", "flag_black", "?initialSeconds=30&incrementSeconds=0&rated=true");
        Assert.Equal(30000, game.State.GetProperty("whiteTimeMs").GetInt64());
        // Move the clock start into the past so white's remaining time is exhausted (no real waiting).
        using (var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=" + Path.Combine(app.Root, "test.db")))
        {
            await connection.OpenAsync();
            using var command = connection.CreateCommand();
            command.CommandText = "UPDATE classight_chess_games SET LastMoveAt = LastMoveAt - 31500";
            await command.ExecuteNonQueryAsync();
        }
        var flagged = await Kit.Json(await game.White.GetAsync(game.Path));
        Assert.Equal("timeout", flagged.GetProperty("room").GetProperty("status").GetString());
        Assert.Equal("black", flagged.GetProperty("room").GetProperty("winner").GetString());
        Assert.Equal(0, flagged.GetProperty("whiteTimeMs").GetInt64());
        var black = await Rating(game, false);
        Assert.True(black.GetProperty("rating").GetInt32() > 1500);
        Assert.Equal(1, black.GetProperty("wins").GetInt32());
    }

    [Fact]
    public async Task Create_accepts_time_control_and_rejects_out_of_range_values()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "clock_creator");
        await Kit.Problem(await player.Client.PostAsync(Games + "?initialSeconds=5", null), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await player.Client.PostAsync(Games + "?incrementSeconds=999", null), HttpStatusCode.BadRequest, "validation.failed");
        var created = await Kit.Json(await player.Client.PostAsync(Games + "?initialSeconds=180&incrementSeconds=2&rated=false", null));
        Assert.Equal(180, created.GetProperty("room").GetProperty("initialSeconds").GetInt32());
        Assert.Equal(2, created.GetProperty("room").GetProperty("incrementSeconds").GetInt32());
        Assert.False(created.GetProperty("room").GetProperty("rated").GetBoolean());
    }

    private const string ScholarPgn = "[Event \"Casual blitz game\"]\n[Site \"https://lichess.org/abcd1234\"]\n[Date \"2026.12.01\"]\n[UTCTime \"10:00:00\"]\n[White \"Alice\"]\n[Black \"Bob\"]\n[Result \"1-0\"]\n[WhiteElo \"1600\"]\n[BlackElo \"1500\"]\n[TimeControl \"300+3\"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0\n";

    private const string FoolPgn = "[Event \"Casual bullet game\"]\n[Site \"https://lichess.org/efgh5678\"]\n[Date \"2026.12.02\"]\n[White \"Carol\"]\n[Black \"Dave\"]\n[Result \"0-1\"]\n[WhiteElo \"1400\"]\n[BlackElo \"1450\"]\n[TimeControl \"60+0\"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n";

    [Fact]
    public async Task Pgn_import_validates_moves_deduplicates_and_can_be_replayed_or_deleted()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "pgn_importer");
        var first = await Kit.Json(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = ScholarPgn }));
        Assert.Equal(1, first.GetProperty("imported").GetInt32());
        var summary = Assert.Single(first.GetProperty("games").EnumerateArray());
        Assert.Equal("pgn", summary.GetProperty("source").GetString());
        Assert.Equal("Alice", summary.GetProperty("whiteName").GetString());
        Assert.Equal("Bob", summary.GetProperty("blackName").GetString());
        Assert.Equal(1600, summary.GetProperty("whiteRating").GetInt32());
        Assert.Equal("1-0", summary.GetProperty("result").GetString());
        Assert.Equal("white", summary.GetProperty("winner").GetString());
        Assert.Equal(7, summary.GetProperty("plies").GetInt32());
        Assert.Equal("300+3", summary.GetProperty("timeControl").GetString());
        Assert.Equal("blitz", summary.GetProperty("timeClass").GetString());
        Assert.Equal("https://lichess.org/abcd1234", summary.GetProperty("url").GetString());

        var again = await Kit.Json(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = ScholarPgn }));
        Assert.Equal(0, again.GetProperty("imported").GetInt32());
        Assert.Equal(1, again.GetProperty("skipped").GetInt32());

        var multi = await Kit.Json(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = ScholarPgn + "\n\n" + FoolPgn }));
        Assert.Equal(1, multi.GetProperty("imported").GetInt32());

        var list = await Kit.Json(await player.Client.GetAsync(Api + "/imports"));
        Assert.Equal(2, list.GetArrayLength());
        var id = summary.GetProperty("id").GetGuid();
        var detail = await Kit.Json(await player.Client.GetAsync($"{Api}/imports/{id}"));
        var moves = detail.GetProperty("moves").EnumerateArray().Select(x => x.GetString()).ToArray();
        Assert.Equal(new[] { "e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7" }, moves);
        Assert.Contains("Qxf7#", detail.GetProperty("pgn").GetString());

        var other = await Kit.Member(app, admin, "pgn_other");
        await Kit.Problem(await other.Client.GetAsync($"{Api}/imports/{id}"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await admin.DeleteAsync($"{Api}/imports/{id}"), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Equal(HttpStatusCode.NoContent, (await player.Client.DeleteAsync($"{Api}/imports/{id}")).StatusCode);
        Assert.Single((await Kit.Json(await player.Client.GetAsync(Api + "/imports"))).EnumerateArray());
    }

    [Fact]
    public async Task Pgn_import_understands_castling_promotion_and_check_suffixes()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "pgn_castle");
        const string castling = "[Event \"Castling\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 *\n";
        var first = await Kit.Json(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = castling }));
        var game = Assert.Single(first.GetProperty("games").EnumerateArray());
        Assert.Equal(10, game.GetProperty("plies").GetInt32());
        var detail = await Kit.Json(await player.Client.GetAsync($"{Api}/imports/{game.GetProperty("id").GetGuid()}"));
        Assert.Equal("e1g1", detail.GetProperty("moves").EnumerateArray().ElementAt(6).GetString());

        const string promotion = "[Event \"Promotion\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. h4 g5 2. hxg5 h6 3. gxh6 Nf6 4. h7 Ng8 5. hxg8=Q+ *\n";
        var second = await Kit.Json(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = promotion }));
        var promo = Assert.Single(second.GetProperty("games").EnumerateArray());
        var promoDetail = await Kit.Json(await player.Client.GetAsync($"{Api}/imports/{promo.GetProperty("id").GetGuid()}"));
        Assert.Equal("h7g8q", promoDetail.GetProperty("moves").EnumerateArray().Last().GetString());
        Assert.Equal(9, promo.GetProperty("plies").GetInt32());
    }

    [Fact]
    public async Task Pgn_import_handles_variations_nags_bom_and_en_passant_suffixes()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "pgn_robust");
        const string api = Api + "/imports/pgn";

        // Parenthesised variations are alternate lines: their moves must be skipped, not truncate the game.
        var variation = await Kit.Json(await player.Client.PostAsJsonAsync(api, new { pgn = "[Event \"Variation\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 *" }));
        var v = Assert.Single(variation.GetProperty("games").EnumerateArray());
        Assert.Equal(4, v.GetProperty("plies").GetInt32());
        var vd = await Kit.Json(await player.Client.GetAsync($"{Api}/imports/{v.GetProperty("id").GetGuid()}"));
        Assert.Equal(new[] { "e2e4", "e7e5", "g1f3", "b8c6" }, vd.GetProperty("moves").EnumerateArray().Select(x => x.GetString()).ToArray());

        // Numeric annotation glyphs ($1, $14, ...) are metadata and must not become SAN tokens.
        var nag = await Kit.Json(await player.Client.PostAsJsonAsync(api, new { pgn = "[Event \"NAG\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 $1 e5 2. Nf3 $14 Nc6 3. Bb5 $2 a6 *" }));
        Assert.Equal(6, Assert.Single(nag.GetProperty("games").EnumerateArray()).GetProperty("plies").GetInt32());

        // A UTF-8 BOM (common from Windows editors) must not make the first game disappear.
        var bom = await Kit.Json(await player.Client.PostAsJsonAsync(api, new { pgn = "\uFEFF[Event \"BOM single\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. d4 d5 *" }));
        Assert.Equal(2, Assert.Single(bom.GetProperty("games").EnumerateArray()).GetProperty("plies").GetInt32());
        const string g1 = "[Event \"BOM multi 1\"]\n[White \"W1\"]\n[Black \"B1\"]\n[Result \"*\"]\n\n1. c4 c5 *";
        const string g2 = "[Event \"BOM multi 2\"]\n[White \"W2\"]\n[Black \"B2\"]\n[Result \"*\"]\n\n1. f4 f5 *";
        var multi = await Kit.Json(await player.Client.PostAsJsonAsync(api, new { pgn = "\uFEFF" + g1 + "\n\n" + g2 }));
        Assert.Equal(2, multi.GetProperty("imported").GetInt32());
        Assert.Equal(new[] { "W1", "W2" }, multi.GetProperty("games").EnumerateArray().Select(x => x.GetProperty("whiteName").GetString()).ToArray());

        var ep = await Kit.Json(await player.Client.PostAsJsonAsync(api, new { pgn = "[Event \"En passant\"]\n[White \"W\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 a6 2. e5 d5 3. exd6 e.p. *" }));
        var e = Assert.Single(ep.GetProperty("games").EnumerateArray());
        Assert.Equal(5, e.GetProperty("plies").GetInt32());
        var ed = await Kit.Json(await player.Client.GetAsync($"{Api}/imports/{e.GetProperty("id").GetGuid()}"));
        Assert.Equal("e5d6", ed.GetProperty("moves").EnumerateArray().Last().GetString());
    }

    [Fact]
    public async Task Pgn_import_rejects_malformed_games_and_invalid_usernames()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "pgn_reject");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Api + "/imports/pgn", new { pgn = "1. e4 e4" }), HttpStatusCode.UnprocessableEntity, "chess.import_invalid");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Api + "/imports/lichess", new { username = "bad name!", max = 1 }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Api + "/imports/chesscom", new { username = "x" }), HttpStatusCode.BadRequest, "validation.failed");
    }

    [Fact]
    public async Task Anti_cheat_screening_reports_move_time_behaviour_for_reviewers_only()
    {
        await using var app = new ApiFactory();
        var game = await Start(app, "screen_white", "screen_black", "?initialSeconds=300");
        var s = game.State;
        // A short opening sequence gives both sides well over eight timed moves.
        foreach (var (whiteTurn, move) in new[] { (true, "e2e4"), (false, "e7e5"), (true, "g1f3"), (false, "b8c6"), (true, "f1b5"), (false, "a7a6"),
                     (true, "b5a4"), (false, "g8f6"), (true, "e1g1"), (false, "f8e7"), (true, "f1e1"), (false, "b7b5"), (true, "a4b3"), (false, "d7d6"),
                     (true, "c2c3"), (false, "e8g8"), (true, "h2h3"), (false, "c6b8"), (true, "d2d4"), (false, "b8d7") })
            s = await Move(game, whiteTurn, s, move);
        s = await Kit.Json(await game.White.PostAsJsonAsync(game.Path + "/leave", new { revision = s.GetProperty("revision").GetInt32() }));
        Assert.Equal("resigned", s.GetProperty("room").GetProperty("status").GetString());
        Assert.Equal(20, s.GetProperty("moveTimes").GetArrayLength());

        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var screen = await Kit.Json(await admin.GetAsync(game.Path + "/anti-cheat"));
        Assert.True(screen.GetProperty("moveTimesAvailable").GetBoolean());
        var report = screen.GetProperty("antiCheat");
        Assert.InRange(report.GetProperty("score").GetInt32(), 0, 100);
        Assert.Contains(report.GetProperty("level").GetString(), new[] { "low", "medium", "high" });
        var white = report.GetProperty("white");
        Assert.True(white.GetProperty("averageMoveMs").GetDouble() >= 0);
        Assert.True(white.GetProperty("fastMoveRatio").GetDouble() >= 0);
        Assert.True(white.GetProperty("fastMoveRatio").GetDouble() <= 1);

        using var player = game.White;
        await Kit.Problem(await player.GetAsync(game.Path + "/anti-cheat"), HttpStatusCode.Forbidden, "permission.denied");
    }
}
