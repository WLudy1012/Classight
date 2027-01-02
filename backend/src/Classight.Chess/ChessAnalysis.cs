using System.ComponentModel;
using System.Diagnostics;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.Extensions.Configuration;

namespace Classight.Chess;

public sealed record AnalysisRequest(string? Fen, int? Depth = null, int? MultiPv = null);
public sealed record AnalysisLine(int Rank, string Uci, string[] Pv, int? CpWhite, int? MateWhite, int Depth);
public sealed record AnalysisResult(string Engine, string Fen, int Depth, int MultiPv, string? Terminal, int? CpWhite, int? MateWhite,
    string? BestMove, IReadOnlyList<AnalysisLine> Lines, long Nodes, long Nps, int TimeMs);

/// <summary>
/// Server-side Stockfish analysis for the analysis board. Each request is a bounded, single-threaded
/// search (depth + movetime) so the 2-core production host is never monopolized; requests are serialized.
/// </summary>
internal sealed class ChessAnalysis(IConfiguration configuration)
{
    public const int MinDepth = 8;
    public const int MaxDepth = 18;
    public const int DefaultDepth = 14;
    public const int MaxMultiPv = 5;
    public const int DefaultMultiPv = 3;
    private const int MaxMoveTimeMs = 3000;
    private static readonly TimeSpan RequestDeadline = TimeSpan.FromSeconds(10);
    private readonly SemaphoreSlim searches = new(1, 1);

    public async Task<AnalysisResult> Analyze(AnalysisRequest request, CancellationToken ct)
    {
        var rawFen = request.Fen?.Trim();
        if (string.IsNullOrEmpty(rawFen) || rawFen.Length > 200) throw new ApiException(422, "chess.invalid_position", "FEN 不能为空或过长");
        Position position;
        try { position = Position.Parse(rawFen); }
        catch (Exception error) when (error is FormatException or IndexOutOfRangeException or ArgumentException or OverflowException or InvalidOperationException)
        { throw new ApiException(422, "chess.invalid_position", "FEN 无法解析"); }
        var fen = position.Fen();
        var pieces = position.Legal();
        if (pieces.Count == 0)
            return new("Stockfish", fen, 0, 0, position.Check ? "checkmate" : "stalemate", null, null, null, [], 0, 0, 0);
        var depth = Math.Clamp(request.Depth ?? DefaultDepth, MinDepth, MaxDepth);
        var multiPv = Math.Clamp(request.MultiPv ?? DefaultMultiPv, 1, MaxMultiPv);
        var path = StockfishLocator.Find(configuration)
            ?? throw new ApiException(503, "chess.engine_missing", "服务器尚未配置 Stockfish 分析引擎");
        if (!await searches.WaitAsync(TimeSpan.FromSeconds(8), ct))
            throw new ApiException(429, "rate.limited", "分析引擎正忙，请稍后重试");
        try
        {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(RequestDeadline);
            try
            {
                using var engine = new UciEngine(path);
                await engine.Identify(deadline.Token);
                await engine.Ready(multiPv, deadline.Token, 32);
                await engine.Send("ucinewgame", deadline.Token);
                await engine.SetIfSupported("UCI_AnalyseMode", "true", deadline.Token);
                await engine.Send("position fen " + fen, deadline.Token);
                var timer = Stopwatch.StartNew();
                await engine.Send($"go depth {depth} movetime {MaxMoveTimeMs}", deadline.Token);
                var lines = new Dictionary<int, AnalysisLine>();
                long nodes = 0, nps = 0;
                var reachedDepth = 0;
                var bestMove = (string?)null;
                while (true)
                {
                    var line = await engine.Read(deadline.Token);
                    if (line.StartsWith("bestmove ", StringComparison.Ordinal))
                    {
                        var token = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).ElementAtOrDefault(1);
                        if (!string.IsNullOrEmpty(token) && token != "(none)") bestMove = token;
                        break;
                    }
                    if (!line.StartsWith("info depth ", StringComparison.Ordinal)) continue;
                    var tokens = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    if (!int.TryParse(tokens.ElementAtOrDefault(2), out var lineDepth)) continue;
                    if (tokens.Contains("upperbound") || tokens.Contains("lowerbound")) continue;
                    var scoreIndex = Array.IndexOf(tokens, "score");
                    var pvIndex = Array.IndexOf(tokens, "pv");
                    if (scoreIndex < 0 || scoreIndex + 2 >= tokens.Length || pvIndex < 0 || pvIndex + 1 >= tokens.Length) continue;
                    var rankIndex = Array.IndexOf(tokens, "multipv");
                    var rank = rankIndex >= 0 && rankIndex + 1 < tokens.Length && int.TryParse(tokens[rankIndex + 1], out var parsedRank) ? parsedRank : 1;
                    if (rank < 1 || rank > multiPv) continue;
                    int? cpWhite = null, mateWhite = null;
                    if (tokens[scoreIndex + 1] == "cp" && int.TryParse(tokens[scoreIndex + 2], out var cp))
                        cpWhite = position.White ? cp : -cp;
                    else if (tokens[scoreIndex + 1] == "mate" && int.TryParse(tokens[scoreIndex + 2], out var mate))
                        mateWhite = position.White ? mate : -mate;
                    else continue;
                    var pv = tokens[(pvIndex + 1)..];
                    if (pv.Length == 0) continue;
                    var nodeIndex = Array.IndexOf(tokens, "nodes");
                    var npsIndex = Array.IndexOf(tokens, "nps");
                    if (nodeIndex >= 0 && nodeIndex + 1 < tokens.Length && long.TryParse(tokens[nodeIndex + 1], out var parsedNodes)) nodes = Math.Max(nodes, parsedNodes);
                    if (npsIndex >= 0 && npsIndex + 1 < tokens.Length && long.TryParse(tokens[npsIndex + 1], out var parsedNps)) nps = Math.Max(nps, parsedNps);
                    reachedDepth = Math.Max(reachedDepth, lineDepth);
                    lines[rank] = new(rank, pv[0], pv, cpWhite, mateWhite, lineDepth);
                }
                var ordered = lines.Values.OrderBy(line => line.Rank).ToArray();
                var top = ordered.FirstOrDefault();
                return new(engine.Name, fen, reachedDepth > 0 ? reachedDepth : depth, multiPv, null,
                    top?.CpWhite, top?.MateWhite, bestMove ?? top?.Uci, ordered, nodes, nps, (int)timer.ElapsedMilliseconds);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            { throw new ApiException(503, "chess.engine_timeout", "分析引擎响应超时，请稍后重试"); }
            catch (Exception error) when (error is IOException or InvalidDataException or Win32Exception or UnauthorizedAccessException)
            { throw new ApiException(503, "chess.engine_failed", "分析引擎运行失败，请检查 Stockfish 配置与运行权限"); }
        }
        finally { searches.Release(); }
    }
}
