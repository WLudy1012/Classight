using System.ComponentModel;
using Classight.SharedKernel;
using Microsoft.Extensions.Configuration;

namespace Classight.Chess;

internal static class StockfishLocator
{
    public static string? Find(IConfiguration configuration) => Find(configuration["Chess:StockfishPath"], "stockfish");

    public static string? FindBot(IConfiguration configuration)
    {
        var configured = configuration["Chess:FairyStockfishPath"];
        var fairy = Find(configured, "fairy-stockfish");
        return string.IsNullOrWhiteSpace(configured) ? fairy ?? Find(configuration) : fairy;
    }

    private static string? Find(string? configured, string name)
    {
        if (!string.IsNullOrWhiteSpace(configured))
        {
            var full = Path.GetFullPath(configured, AppContext.BaseDirectory);
            return File.Exists(full) ? full : null;
        }
        var executable = OperatingSystem.IsWindows() ? name + ".exe" : name;
        var dirs = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        return dirs.Append("/usr/games").Where(Path.IsPathFullyQualified).Select(d => Path.Combine(d, executable)).FirstOrDefault(File.Exists);
    }
}

internal sealed record BotLevel(int Level, int Skill, int Depth, int MoveTimeMs, bool Available = false);
internal sealed record BotOptions(string? Engine, IReadOnlyList<BotLevel> Levels);

internal sealed class ChessBot(IConfiguration configuration)
{
    public const int MinLevel = 1;
    public const int MaxLevel = 8;
    private static readonly BotLevel[] Presets =
    [
        new(1, -9, 5, 50),
        new(2, -5, 5, 100),
        new(3, -1, 5, 150),
        new(4, 3, 5, 200),
        new(5, 7, 5, 300),
        new(6, 11, 8, 400),
        new(7, 16, 13, 500),
        new(8, 20, 22, 1000)
    ];

    private readonly SemaphoreSlim probe = new(1);
    private readonly SemaphoreSlim searches = new(2);
    private (string Path, DateTime Stamp, BotOptions Options)? cached;

    public async Task<BotOptions> Options(CancellationToken ct)
    {
        var path = StockfishLocator.FindBot(configuration);
        if (path is null) return new(null, Presets);
        await probe.WaitAsync(ct);
        try
        {
            var stamp = File.GetLastWriteTimeUtc(path);
            if (cached is { } entry && entry.Path == path && entry.Stamp == stamp) return entry.Options;
            var result = await Run(path, async (engine, token) =>
            {
                await engine.Ready(1, token);
                var levels = Presets.Select(level => level with { Available = engine.SupportsSkill(level.Skill) }).ToArray();
                return new BotOptions(engine.Name, levels);
            }, ct);
            cached = (path, stamp, result);
            return result;
        }
        finally { probe.Release(); }
    }

    public async Task RequireLevel(int level, CancellationToken ct)
    {
        var options = await Options(ct);
        if (options.Engine is null) throw Missing();
        if (!options.Levels[level - 1].Available) throw Unsupported();
    }

    private static ApiException Missing() => new(503, "chess.engine_missing", "服务器尚未配置人机对战引擎");
    private static ApiException Unsupported() => new(503, "chess.engine_level_unsupported", "当前引擎不支持该等级，请配置支持负数 Skill Level 的 Fairy-Stockfish");

    private static async Task<T> Run<T>(string path, Func<UciEngine, CancellationToken, Task<T>> action, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(8));
        try
        {
            using var engine = new UciEngine(path);
            await engine.Identify(deadline.Token);
            return await action(engine, deadline.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new ApiException(503, "chess.engine_timeout", "人机引擎响应超时，请稍后重试");
        }
        catch (Exception e) when (e is IOException or InvalidDataException or Win32Exception or UnauthorizedAccessException)
        {
            throw new ApiException(503, "chess.engine_failed", "人机引擎运行失败，请检查引擎与运行权限");
        }
    }

    public async Task<Move> ChooseMove(ChessGame game, IReadOnlyList<Move> legal, CancellationToken ct)
    {
        if (game.BotLevel is < MinLevel or > MaxLevel) throw Unsupported();
        var preset = Presets[game.BotLevel - 1];
        var path = StockfishLocator.FindBot(configuration) ?? throw Missing();
        if (!await searches.WaitAsync(TimeSpan.FromSeconds(4), ct))
            throw new ApiException(429, "rate.limited", "人机引擎正忙，请稍后重试");
        try
        {
            return await Run(path, async (engine, token) =>
            {
                if (!engine.SupportsSkill(preset.Skill)) throw Unsupported();
                await engine.Send("ucinewgame", token);
                await engine.SetIfSupported("UCI_Variant", "chess", token);
                await engine.SetIfSupported("UCI_AnalyseMode", "false", token);
                await engine.SetIfSupported("Use NNUE", "false", token);
                await engine.SetIfSupported("UCI_LimitStrength", "false", token);
                await engine.Send($"setoption name Skill Level value {preset.Skill}", token);
                await engine.Ready(1, token);
                await engine.Send(game.Moves.Length == 0 ? "position startpos" : "position startpos moves " + game.Moves, token);
                await engine.Send($"go movetime {preset.MoveTimeMs} depth {preset.Depth}", token);
                while (true)
                {
                    var line = await engine.Read(token);
                    if (!line.StartsWith("bestmove ", StringComparison.Ordinal)) continue;
                    var code = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).ElementAtOrDefault(1);
                    var move = legal.SingleOrDefault(m => m.Code == code);
                    if (move == default) throw new InvalidDataException("Engine returned an illegal move.");
                    return move;
                }
            }, ct);
        }
        finally { searches.Release(); }
    }
}
