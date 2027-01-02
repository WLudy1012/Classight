using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class ChessBotTests
{
    private const string Games = "/api/v1/plugins/chess/api/games";

    // The 20 legal replies for Black after 1. e4.
    private static readonly HashSet<string> BlackRepliesAfterE4 =
    [
        "a7a6", "a7a5", "b7b6", "b7b5", "c7c6", "c7c5", "d7d6", "d7d5", "e7e6", "e7e5",
        "f7f6", "f7f5", "g7g6", "g7g5", "h7h6", "h7h5", "b8a6", "b8c6", "g8f6", "g8h6",
    ];

    private sealed class EngineFactAttribute : FactAttribute
    {
        public EngineFactAttribute(string variable)
        {
            if (!File.Exists(Environment.GetEnvironmentVariable(variable))) Skip = $"Set {variable} to the local engine executable.";
        }
    }

    [EngineFact("CLASSIGHT_TEST_FAIRY_STOCKFISH")]
    public async Task Human_vs_bot_games_are_unrated_untimed_and_the_ai_answers_automatically()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "ai_player");
        var config = app.Services.GetRequiredService<IConfiguration>();
        config["Chess:FairyStockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_FAIRY_STOCKFISH");
        var options = await Kit.Json(await player.Client.GetAsync(Games + "/bot/options"));
        var optionLevels = options.GetProperty("levels").EnumerateArray().ToArray();
        Assert.All(optionLevels.Where(entry => entry.GetProperty("level").GetInt32() <= 8), entry => Assert.True(entry.GetProperty("available").GetBoolean()));

        var created = await Kit.Json(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 1, side = "black" }));
        var room = created.GetProperty("room");
        Assert.Equal("playing", room.GetProperty("status").GetString());
        Assert.Equal("black", room.GetProperty("botSide").GetString());
        Assert.Equal(1, room.GetProperty("botLevel").GetInt32());
        Assert.False(room.GetProperty("rated").GetBoolean());
        Assert.Equal(0, created.GetProperty("initialSeconds").GetInt32());
        Assert.Equal(0, created.GetProperty("whiteTimeMs").GetInt64());
        Assert.Equal(player.Id, room.GetProperty("whiteId").GetGuid());
        Assert.Equal("AI · Lv.1", room.GetProperty("blackName").GetString());
        var path = $"{Games}/{room.GetProperty("id").GetGuid()}";

        var afterMove = await Kit.Json(await player.Client.PostAsJsonAsync(path + "/move", new { revision = created.GetProperty("revision").GetInt32(), move = "e2e4", }));
        var moves = afterMove.GetProperty("moves").EnumerateArray().Select(x => x.GetString()).ToArray();
        Assert.Equal(2, moves.Length);
        Assert.Equal("e2e4", moves[0]);
        Assert.Contains(moves[1]!, BlackRepliesAfterE4);
        Assert.Equal("playing", afterMove.GetProperty("room").GetProperty("status").GetString());
        Assert.True(afterMove.GetProperty("legal").GetArrayLength() > 0);
        var afterBotMove = afterMove;

        // Resigning an AI game keeps ratings untouched.
        var resigned = await Kit.Json(await player.Client.PostAsJsonAsync(path + "/leave", new { revision = afterBotMove.GetProperty("revision").GetInt32() }));
        Assert.Equal("resigned", resigned.GetProperty("room").GetProperty("status").GetString());
        var rating = await Kit.Json(await player.Client.GetAsync(Games + "/rating"));
        Assert.Equal(1500, rating.GetProperty("rating").GetInt32());
        Assert.Equal(0, rating.GetProperty("games").GetInt32());

        // Bot games never appear in the fair-play review catalog.
        var catalog = await Kit.Json(await admin.GetAsync(Games + "/reviews"));
        Assert.DoesNotContain(catalog.GetProperty("games").EnumerateArray(), g => g.GetProperty("id").GetGuid() == room.GetProperty("id").GetGuid());

        // A bot playing White opens the game by itself, and the human (Black) can answer.
        var second = await Kit.Json(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 2, side = "white" }));
        var secondRoom = second.GetProperty("room");
        Assert.Equal("white", secondRoom.GetProperty("botSide").GetString());
        Assert.Equal(player.Id, secondRoom.GetProperty("blackId").GetGuid());
        Assert.Equal("AI · Lv.2", secondRoom.GetProperty("whiteName").GetString());
        var opening = second.GetProperty("moves").EnumerateArray().Select(x => x.GetString()).ToArray();
        Assert.Single(opening);
        var secondPath = $"{Games}/{secondRoom.GetProperty("id").GetGuid()}";
        var replied = await Kit.Json(await player.Client.PostAsJsonAsync(secondPath + "/move", new { revision = second.GetProperty("revision").GetInt32(), move = "e7e5" }));
        Assert.Equal(3, replied.GetProperty("moves").GetArrayLength());
        Assert.Equal("e7e5", replied.GetProperty("moves")[1].GetString());
        Assert.Equal("playing", replied.GetProperty("room").GetProperty("status").GetString());

        // The lobby only lists AI games under "mine", never as joinable open challenges.
        var lobby = await Kit.Json(await player.Client.GetAsync(Games));
        Assert.Contains(lobby.GetProperty("mine").EnumerateArray(), r => r.GetProperty("id").GetGuid() == secondRoom.GetProperty("id").GetGuid());
        Assert.DoesNotContain(lobby.GetProperty("open").EnumerateArray(), r => r.GetProperty("botSide").ValueKind != JsonValueKind.Null);
        await Kit.Json(await player.Client.PostAsJsonAsync(secondPath + "/leave", new { revision = replied.GetProperty("revision").GetInt32() }));
        for (int level = 3; level <= 8; level++)
        {
            var game = await Kit.Json(await player.Client.PostAsJsonAsync(Games + "/bot", new { level, side = "white" }));
            Assert.Single(game.GetProperty("moves").EnumerateArray());
            Assert.Equal(level, game.GetProperty("room").GetProperty("botLevel").GetInt32());
            var leave = $"{Games}/{game.GetProperty("room").GetProperty("id").GetGuid()}/leave";
            await Kit.Json(await player.Client.PostAsJsonAsync(leave, new { revision = game.GetProperty("revision").GetInt32() }));
        }
    }

    [Fact]
    public async Task Fishnet_presets_remain_visible_but_cannot_create_a_game_without_an_engine()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        app.Services.GetRequiredService<IConfiguration>()["Chess:FairyStockfishPath"] = Path.Combine(app.Root, "missing-engine");
        var options = await Kit.Json(await admin.GetAsync(Games + "/bot/options"));
        Assert.Equal(JsonValueKind.Null, options.GetProperty("engine").ValueKind);
        var levels = options.GetProperty("levels").EnumerateArray().ToArray();
        Assert.Equal(Enumerable.Range(1, 9), levels.Select(x => x.GetProperty("level").GetInt32()));
        Assert.Equal(new[] { -9, -5, -1, 3, 7, 11, 16, 20, 20 }, levels.Select(x => x.GetProperty("skill").GetInt32()));
        Assert.Equal(new[] { 5, 5, 5, 5, 5, 8, 13, 22, 28 }, levels.Select(x => x.GetProperty("depth").GetInt32()));
        Assert.Equal(new[] { 50, 100, 150, 200, 300, 400, 500, 1000, 2000 }, levels.Select(x => x.GetProperty("moveTimeMs").GetInt32()));
        Assert.All(levels, x => Assert.False(x.GetProperty("available").GetBoolean()));
        foreach (var side in new[] { "black", "white" })
            await Kit.Problem(await admin.PostAsJsonAsync(Games + "/bot", new { level = 1, side }), HttpStatusCode.ServiceUnavailable, "chess.engine_missing");
        Assert.Empty((await Kit.Json(await admin.GetAsync(Games))).GetProperty("mine").EnumerateArray());
    }

    [EngineFact("CLASSIGHT_TEST_STOCKFISH")]
    public async Task Level_9_uses_the_Stockfish_engine_and_opens_as_white()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "ai_level9");
        var config = app.Services.GetRequiredService<IConfiguration>();
        config["Chess:StockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH");
        var options = await Kit.Json(await player.Client.GetAsync(Games + "/bot/options"));
        var level9 = Assert.Single(options.GetProperty("levels").EnumerateArray(), item => item.GetProperty("level").GetInt32() == 9);
        Assert.True(level9.GetProperty("available").GetBoolean());
        Assert.Equal(20, level9.GetProperty("skill").GetInt32());
        Assert.Equal(28, level9.GetProperty("depth").GetInt32());
        Assert.Contains("Stockfish", level9.GetProperty("engine").GetString());

        var created = await Kit.Json(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 9, side = "white" }));
        var room = created.GetProperty("room");
        Assert.Equal(9, room.GetProperty("botLevel").GetInt32());
        Assert.Equal("white", room.GetProperty("botSide").GetString());
        Assert.Equal("AI · Lv.9", room.GetProperty("whiteName").GetString());
        Assert.Single(created.GetProperty("moves").EnumerateArray());
        var path = $"{Games}/{room.GetProperty("id").GetGuid()}";
        var leave = await player.Client.PostAsJsonAsync(path + "/leave", new { revision = created.GetProperty("revision").GetInt32() });
        Assert.Equal(HttpStatusCode.OK, leave.StatusCode);
    }

    [EngineFact("CLASSIGHT_TEST_STOCKFISH")]
    public async Task Stockfish_rejects_unsupported_skills_and_keeps_the_game_intact_on_engine_failure()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var config = app.Services.GetRequiredService<IConfiguration>();
        config["Chess:FairyStockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH");
        var options = await Kit.Json(await admin.GetAsync(Games + "/bot/options"));
        var levels = options.GetProperty("levels").EnumerateArray().ToArray();
        var supported = levels.Where(x => x.GetProperty("available").GetBoolean()).ToArray();
        Assert.Contains(supported, x => x.GetProperty("level").GetInt32() == 8);
        foreach (var unsupported in levels.Except(supported))
        {
            var level = unsupported.GetProperty("level").GetInt32();
            await Kit.Problem(await admin.PostAsJsonAsync(Games + "/bot", new { level, side = "black" }),
                HttpStatusCode.ServiceUnavailable, "chess.engine_level_unsupported");
        }
        var game = await Kit.Json(await admin.PostAsJsonAsync(Games + "/bot", new { level = 8, side = "black" }));
        var path = $"{Games}/{game.GetProperty("room").GetProperty("id").GetGuid()}";
        var move = new { revision = game.GetProperty("revision").GetInt32(), move = "e2e4" };
        config["Chess:FairyStockfishPath"] = Path.Combine(app.Root, "offline");
        await Kit.Problem(await admin.PostAsJsonAsync(path + "/move", move), HttpStatusCode.ServiceUnavailable, "chess.engine_missing");
        var unchanged = await Kit.Json(await admin.GetAsync(path));
        Assert.Empty(unchanged.GetProperty("moves").EnumerateArray());
        Assert.Equal(move.revision, unchanged.GetProperty("revision").GetInt32());
        config["Chess:FairyStockfishPath"] = Environment.GetEnvironmentVariable("CLASSIGHT_TEST_STOCKFISH");
        var reply = await Kit.Json(await admin.PostAsJsonAsync(path + "/move", move));
        Assert.Contains(reply.GetProperty("moves")[1].GetString()!, BlackRepliesAfterE4);
    }

    [Fact]
    public async Task Bot_game_creation_validates_level_and_side()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var player = await Kit.Member(app, admin, "ai_invalid");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 0, side = "black" }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 10, side = "black" }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await player.Client.PostAsJsonAsync(Games + "/bot", new { level = 2, side = "green" }), HttpStatusCode.BadRequest, "validation.failed");
    }
}
