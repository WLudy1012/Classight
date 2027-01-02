using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.Chess;

public sealed class ChessModule : IPluginModule
{
    public string Name => "Chess";
    public PluginManifest Manifest => new("chess", "国际象棋", "班级实时对弈与观战，含人机对战（1–9 级）、棋力、计时大厅、Stockfish 19 棋局分析、反作弊复核与外部对局导入", "1.6.0", WorkspacePath: "chess", Permission: "chess.play", Icon: "grid");
    public IEnumerable<PermissionDefinition> DeclarePermissions() => [
        new("chess.play", Name, "创建、加入和观战国际象棋对局，导入对局数据"),
        new("chess.review", Name, "复核已结束棋局的公平竞赛数据")
    ];

    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IManagedPlugin>(new ManagedPlugin("chess", true));
        services.AddPluginDatabase<ChessDatabase>(options => new(options), ChessDatabase.Schema);
        services.AddSingleton<GameChanges>();
        services.AddSingleton<FairPlayReview>();
        services.AddSingleton<ChessFetcher>();
        services.AddSingleton<ChessBot>();
        services.AddSingleton<ChessAnalysis>();
        services.AddScoped<ChessService>();
        services.AddScoped<ChessImportService>();
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var routes = endpoints.MapGroup("/api/v1/plugins/chess/api").RequireAuthorization("chess.play").WithTags("Chess");
        routes.AddEndpointFilter(async (ctx, next) =>
        {
            var http = ctx.HttpContext;
            var services = http.RequestServices;
            if (!await services.GetRequiredService<PluginStateStore>().IsEnabled("chess", http.RequestAborted)) throw ApiException.NotFound();
            await ChessStorage.Ensure(services.GetRequiredService<ChessDatabase>(), services.GetRequiredService<PluginDatabase.Schema<ChessDatabase>>(), http.RequestAborted);
            return await next(ctx);
        });
        var games = routes.MapGroup("/games");
        games.MapGet("", ([FromServices] ChessService svc, CancellationToken ct) => svc.Lobby(ct));
        games.MapPost("", (int? initialSeconds, int? incrementSeconds, bool? rated, [FromServices] ChessService svc, CancellationToken ct) => svc.Create(new CreateGameRequest(initialSeconds, incrementSeconds, rated), ct));
        games.MapGet("/bot/options", ([FromServices] ChessBot bot, CancellationToken ct) => bot.Options(ct));
        games.MapPost("/bot", ([FromBody] BotGameRequest input, [FromServices] ChessService svc, CancellationToken ct) => svc.CreateBot(input, ct));
        routes.MapPost("/analysis", async ([FromBody] AnalysisRequest input, [FromServices] ChessAnalysis analysis,
            [FromServices] ICurrentUser current, [FromServices] IRateLimitStore limits, CancellationToken ct) =>
        {
            // Full-game analysis walks every ply; leave enough headroom for a complete long game.
            if (!await limits.Take("chess.analysis:" + (current.Id ?? Guid.Empty), 240, TimeSpan.FromMinutes(1), ct))
                throw new ApiException(429, "rate.limited", "分析请求过于频繁，请稍后重试");
            return await analysis.Analyze(input, ct);
        });
        games.MapGet("/rating", ([FromServices] ChessService svc, CancellationToken ct) => svc.MyRating(ct));
        games.MapGet("/leaderboard", ([FromServices] ChessService svc, CancellationToken ct) => svc.Leaderboard(ct));
        games.MapGet("/reviews", ([FromServices] ChessDatabase db, [FromServices] FairPlayReview review, CancellationToken ct) => review.Catalog(db, ct))
            .RequireAuthorization("chess.review");
        games.MapGet("/{id:guid}/anti-cheat", (Guid id, [FromServices] ChessDatabase db, [FromServices] FairPlayReview review, CancellationToken ct) => review.Screen(db, id, ct))
            .RequireAuthorization("chess.review");
        games.MapPost("/{id:guid}/review", (Guid id, [FromServices] ChessDatabase db, [FromServices] FairPlayReview review, CancellationToken ct) => review.Review(db, id, ct))
            .RequireAuthorization("chess.review");
        games.MapGet("/{id:guid}/spectate", (Guid id, int? after, [FromServices] ChessService svc, CancellationToken ct) => svc.Watch(id, after, ct, spectator: true));
        games.MapGet("/{id:guid}", (Guid id, int? after, [FromServices] ChessService svc, CancellationToken ct) => svc.Watch(id, after, ct));
        games.MapPost("/{id:guid}/join", (Guid id, [FromServices] ChessService svc, CancellationToken ct) => svc.Join(id, ct));
        games.MapPost("/{id:guid}/move", (Guid id, [FromBody] MoveRequest input, [FromServices] ChessService svc, CancellationToken ct) => svc.Play(id, input, ct));
        games.MapPost("/{id:guid}/leave", (Guid id, [FromBody] RevisionRequest input, [FromServices] ChessService svc, CancellationToken ct) => svc.Leave(id, input, ct));
        games.MapPost("/{id:guid}/draw", (Guid id, [FromBody] RevisionRequest input, [FromServices] ChessService svc, CancellationToken ct) => svc.ClaimDraw(id, input, ct));

        var imports = routes.MapGroup("/imports");
        imports.MapGet("", ([FromServices] ChessImportService svc, CancellationToken ct) => svc.List(ct));
        imports.MapGet("/{id:guid}", ([FromServices] ChessImportService svc, Guid id, CancellationToken ct) => svc.Get(id, ct));
        imports.MapDelete("/{id:guid}", async ([FromServices] ChessImportService svc, Guid id, CancellationToken ct) =>
        {
            await svc.Delete(id, ct);
            return Results.NoContent();
        });
        imports.MapPost("/pgn", ([FromBody] ImportPgnRequest input, [FromServices] ChessImportService svc, CancellationToken ct) => svc.ImportPgn(input, ct));
        imports.MapPost("/chesscom", ([FromBody] ImportChessComRequest input, [FromServices] ChessImportService svc, CancellationToken ct) => svc.ImportFromChessCom(input, ct));
        imports.MapPost("/lichess", ([FromBody] ImportLichessRequest input, [FromServices] ChessImportService svc, CancellationToken ct) => svc.ImportFromLichess(input, ct));
    }
}

/// <summary>Runs the plugin DDL and column upgrades once per database connection.</summary>
internal static class ChessStorage
{
    private static readonly SemaphoreSlim Gate = new(1);
    private static volatile string? ready;

    public static async Task Ensure(ChessDatabase db, PluginDatabase.Schema<ChessDatabase> schema, CancellationToken ct)
    {
        await schema.Ensure(db, ct);
        var key = (db.Database.ProviderName ?? "") + "\n" + db.Database.GetConnectionString();
        if (ready == key) return;
        await Gate.WaitAsync(ct);
        try
        {
            if (ready == key) return;
            await ChessDatabase.Upgrade(db, ct);
            ready = key;
        }
        finally { Gate.Release(); }
    }
}

internal sealed class GameChanges
{
    private sealed class Signal
    {
        internal readonly TaskCompletionSource Source = new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal int Count;
    }
    private readonly Dictionary<Guid, Signal> signals = [];

    public IDisposable Subscribe(Guid id, out Task changed)
    {
        lock (signals)
        {
            if (!signals.TryGetValue(id, out var signal)) signals[id] = signal = new();
            signal.Count++;
            changed = signal.Source.Task;
            return new Subscription(() =>
            {
                lock (signals)
                    if (--signal.Count == 0 && signals.GetValueOrDefault(id) == signal) signals.Remove(id);
            });
        }
    }

    public void Notify(Guid id)
    {
        lock (signals)
            if (signals.Remove(id, out var signal)) signal.Source.TrySetResult();
    }

    private sealed class Subscription(Action unsubscribe) : IDisposable { public void Dispose() => unsubscribe(); }
}
