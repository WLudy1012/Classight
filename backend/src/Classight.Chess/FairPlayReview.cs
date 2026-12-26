using System.ComponentModel;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Classight.Chess;

internal sealed record GameReview(string Engine, int Depth, int TotalPlies, SideReview White, SideReview Black, AntiCheatReport AntiCheat);

internal sealed class FairPlayReview(IConfiguration configuration)
{
    private const int SkipPlies = 12;
    private const int ReviewPlies = 80;
    private readonly SemaphoreSlim gate = new(1);
    private readonly Dictionary<(Guid, int, string, long), GameReview> cache = [];

    private string? FindEngine() => StockfishLocator.Find(configuration);

    private static IQueryable<ChessGame> Finished(ChessDatabase db) => db.Games.AsNoTracking()
        .Where(g => g.BotSide == null && g.BlackId != null && g.Status != "playing" && g.Status != "waiting" && g.Status != "cancelled");

    internal async Task<object> Catalog(ChessDatabase db, CancellationToken ct) => new {
        engineAvailable = FindEngine() != null,
        games = await Finished(db).OrderByDescending(g => g.Updated).Take(30)
            .Select(g => new { g.Id, g.WhiteName, g.BlackName, g.Updated }).ToListAsync(ct)
    };

    /// <summary>Engine-free screening: move-time behaviour only. The full review adds Stockfish agreement evidence.</summary>
    internal async Task<object> Screen(ChessDatabase db, Guid id, CancellationToken ct)
    {
        var game = await db.Games.AsNoTracking().SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound();
        var empty = new SideReview([], null, null, null);
        return new { gameId = game.Id, moveTimesAvailable = game.MoveTimes.Length > 0, antiCheat = AntiCheatEngine.Assess(empty, empty, game.MoveTimes) };
    }

    internal async Task<GameReview> Review(ChessDatabase db, Guid id, CancellationToken ct)
    {
        var game = await Finished(db).SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound();
        var path = FindEngine() ?? throw new ApiException(503, "chess.engine_missing", "服务器尚未配置 Stockfish");
        if (!await gate.WaitAsync(0, ct)) throw new ApiException(429, "chess.review_busy", "服务器正在分析另一盘棋，请稍后重试");
        try
        {
            var key = (game.Id, game.Revision, path, File.GetLastWriteTimeUtc(path).Ticks);
            if (cache.TryGetValue(key, out var cached)) return cached;
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(50));
            var result = await Analyze(path, game.Moves, game.MoveTimes, deadline.Token);
            if (cache.Count == 32) cache.Remove(cache.Keys.First());
            cache[key] = result;
            return result;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        { throw new ApiException(503, "chess.engine_timeout", "引擎分析超时，请稍后重试"); }
        catch (Exception ex) when (ex is IOException or Win32Exception or UnauthorizedAccessException)
        { throw new ApiException(503, "chess.engine_failed", "无法运行分析引擎，请检查可执行文件和运行权限"); }
        finally { gate.Release(); }
    }

    internal static async Task<GameReview> Analyze(string path, string history, string moveTimes = "", CancellationToken ct = default)
    {
        var moves = history.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var position = Position.Parse(Position.Initial);
        List<DecisionSample> white = [], black = [];
        using var engine = new ReviewEngine(path);
        await engine.Initialize(ct);
        for (var i = 0; i < Math.Min(moves.Length, SkipPlies + ReviewPlies); i++)
        {
            ct.ThrowIfCancellationRequested();
            var legal = position.Legal();
            var played = legal.SingleOrDefault(m => m.Code == moves[i]);
            if (played == default) throw ApiException.Conflict("棋谱中有无法重放的着法");
            if (i >= SkipPlies && legal.Count > 1 && await engine.Evaluate(moves, i, ct) is { } sample)
                (position.White ? white : black).Add(sample);
            position = position.Apply(played);
        }
        var whiteReview = ToggleDetector.Describe(white);
        var blackReview = ToggleDetector.Describe(black);
        return new(engine.Name, ReviewEngine.Depth, moves.Length, whiteReview, blackReview, AntiCheatEngine.Assess(whiteReview, blackReview, moveTimes));
    }
}
