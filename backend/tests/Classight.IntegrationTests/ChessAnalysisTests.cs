using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class ChessAnalysisTests
{
    private const string Analysis = "/api/v1/plugins/chess/api/analysis";
    private const string StartFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    private sealed class EngineFactAttribute : FactAttribute
    {
        public EngineFactAttribute(string variable)
        {
            if (!File.Exists(Environment.GetEnvironmentVariable(variable))) Skip = $"Set {variable} to the local engine executable.";
        }
    }

    [EngineFact("CLASSIGHT_TEST_STOCKFISH")]
    public async Task Analysis_returns_white_perspective_lines_best_move_and_terminal_results()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "analysis_player");
        app.Services.GetRequiredService<IConfiguration>()["Chess:StockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH");

        var start = await Kit.Json(await player.Client.PostAsJsonAsync(Analysis, new { fen = StartFen, depth = 10, multiPv = 3 }));
        Assert.Contains("Stockfish", start.GetProperty("engine").GetString());
        Assert.Equal(StartFen, start.GetProperty("fen").GetString());
        Assert.Equal(10, start.GetProperty("depth").GetInt32());
        Assert.Equal(3, start.GetProperty("multiPv").GetInt32());
        var lines = start.GetProperty("lines").EnumerateArray().ToArray();
        Assert.Equal(3, lines.Length);
        Assert.Equal(1, lines[0].GetProperty("rank").GetInt32());
        Assert.Equal(lines[0].GetProperty("uci").GetString(), start.GetProperty("bestMove").GetString());
        Assert.True(lines[0].GetProperty("pv").GetArrayLength() > 0);
        Assert.True(start.GetProperty("nodes").GetInt64() > 0);
        Assert.True(start.GetProperty("timeMs").GetInt32() >= 0);
        var cp = start.GetProperty("cpWhite");
        if (cp.ValueKind == JsonValueKind.Number) Assert.InRange(cp.GetInt32(), -120, 120);

        // White is missing a queen: the evaluation is from White's perspective, so it is strongly negative.
        var lostQueenFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1";
        var lost = await Kit.Json(await player.Client.PostAsJsonAsync(Analysis, new { fen = lostQueenFen, depth = 8, multiPv = 1 }));
        Assert.True(lost.GetProperty("cpWhite").GetInt32() < -200, lost.ToString());

        // Terminal positions return immediately without a search.
        var mate = await Kit.Json(await player.Client.PostAsJsonAsync(Analysis, new { fen = "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1", depth = 8, multiPv = 1 }));
        Assert.Equal("checkmate", mate.GetProperty("terminal").GetString());
        Assert.Empty(mate.GetProperty("lines").EnumerateArray());
        Assert.Equal(0, mate.GetProperty("depth").GetInt32());
    }

    [Fact]
    public async Task Analysis_validates_fen_requires_auth_and_reports_missing_engine()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "analysis_guard");
        var config = app.Services.GetRequiredService<IConfiguration>();
        config["Chess:StockfishPath"] = Path.Combine(app.Root, "missing-stockfish");

        using var anonymous = app.Client();
        await Kit.Problem(await anonymous.PostAsJsonAsync(Analysis, new { fen = StartFen }), HttpStatusCode.Unauthorized, "auth.token_invalid");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Analysis, new { fen = "not a fen" }), HttpStatusCode.UnprocessableEntity, "chess.invalid_position");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Analysis, new { fen = StartFen }), HttpStatusCode.ServiceUnavailable, "chess.engine_missing");
    }
}
