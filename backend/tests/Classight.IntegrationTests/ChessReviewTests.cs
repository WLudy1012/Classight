using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class ChessReviewTests
{
    private const string Games = "/api/v1/plugins/chess/api/games";

    [Fact]
    public async Task Only_reviewers_can_analyze_completed_games_and_a_missing_engine_is_explicit()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var player = (await Kit.Member(app, admin, "chess_player")).Client;
        app.Services.GetRequiredService<IConfiguration>()["Chess:StockfishPath"] = Path.Combine(app.Root, "absent-engine");
        var game = await Kit.Json(await player.PostAsync(Games, null));
        var path = $"{Games}/{game.GetProperty("room").GetProperty("id").GetGuid()}";
        var joined = await Kit.Json(await admin.PostAsync(path + "/join", null));
        await Kit.Problem(await player.GetAsync(Games + "/reviews"), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await admin.PostAsync(path + "/review", null), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Json(await admin.PostAsJsonAsync(path + "/leave", new { revision = joined.GetProperty("revision").GetInt32() }));
        var catalog = await Kit.Json(await admin.GetAsync(Games + "/reviews"));
        Assert.False(catalog.GetProperty("engineAvailable").GetBoolean());
        Assert.Single(catalog.GetProperty("games").EnumerateArray());
        await Kit.Problem(await player.PostAsync(path + "/review", null), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await admin.PostAsync(path + "/review", null), HttpStatusCode.ServiceUnavailable, "chess.engine_missing");
    }

    private sealed class StockfishFactAttribute : FactAttribute
    {
        public StockfishFactAttribute()
        {
            if (!File.Exists(Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH")))
                Skip = "Set CLASSIGHT_TEST_STOCKFISH to a local Stockfish executable.";
        }
    }

    [StockfishFact]
    public async Task Stockfish_replays_real_moves_and_returns_verifiable_per_side_evidence()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var white = (await Kit.Member(app, admin, "chess_white")).Client;
        using var black = (await Kit.Member(app, admin, "chess_black")).Client;
        app.Services.GetRequiredService<IConfiguration>()["Chess:StockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH");
        var moves = "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 c1g5 h7h6 g5d2 f8g7".Split(' ');
        var game = await Kit.Json(await white.PostAsync(Games, null));
        var path = $"{Games}/{game.GetProperty("room").GetProperty("id").GetGuid()}";
        game = await Kit.Json(await black.PostAsync(path + "/join", null));
        for (var i = 0; i < moves.Length; i++)
            game = await Kit.Json(await (i % 2 == 0 ? white : black).PostAsJsonAsync(path + "/move", new { revision = game.GetProperty("revision").GetInt32(), move = moves[i] }));
        await Kit.Json(await white.PostAsJsonAsync(path + "/leave", new { revision = game.GetProperty("revision").GetInt32() }));
        var analysis = await Kit.Json(await admin.PostAsync(path + "/review", null));
        Assert.Contains("Stockfish", analysis.GetProperty("engine").GetString());
        Assert.Equal(32, analysis.GetProperty("totalPlies").GetInt32());
        foreach (var side in new[] { "white", "black" })
        {
            var result = analysis.GetProperty(side);
            var samples = result.GetProperty("samples").EnumerateArray().ToList();
            Assert.InRange(samples.Count, 8, 10);
            Assert.All(samples, s => {
                Assert.InRange(s.GetProperty("ply").GetInt32(), 13, 32);
                Assert.True(s.GetProperty("loss").GetInt32() >= 0);
            });
            Assert.Equal(JsonValueKind.Object, result.GetProperty("pattern").ValueKind);
            Assert.InRange(result.GetProperty("topRate").GetDouble(), 0, 1);
        }
        Assert.Equal(analysis.ToString(), (await Kit.Json(await admin.PostAsync(path + "/review", null))).ToString());
    }
}
