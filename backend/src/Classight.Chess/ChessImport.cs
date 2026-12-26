using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace Classight.Chess;

/// <summary>
/// Outbound HTTP for the public chess.com/Lichess APIs. Prefers IPv4 addresses because some
/// hosts publish AAAA records without a working IPv6 route, which otherwise stalls .NET's
/// connection attempt until the request times out. Owned by the plugin so it is disposed on hot reload.
/// </summary>
internal sealed class ChessFetcher : IDisposable
{
    private readonly SocketsHttpHandler handler;
    private readonly HttpClient client;

    public ChessFetcher()
    {
        handler = new SocketsHttpHandler
        {
            ConnectTimeout = TimeSpan.FromSeconds(8),
            AutomaticDecompression = DecompressionMethods.All,
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            ConnectCallback = async (context, ct) =>
            {
                var addresses = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, ct).ConfigureAwait(false);
                var ordered = addresses.OrderBy(address => address.AddressFamily == AddressFamily.InterNetwork ? 0 : 1).ToArray();
                Exception? last = null;
                foreach (var address in ordered)
                {
                    if (address.AddressFamily != AddressFamily.InterNetwork && address.AddressFamily != AddressFamily.InterNetworkV6) continue;
                    var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                    try
                    {
                        await socket.ConnectAsync(new IPEndPoint(address, context.DnsEndPoint.Port), ct).ConfigureAwait(false);
                        return new NetworkStream(socket, ownsSocket: true);
                    }
                    catch (Exception ex) when (ex is SocketException or OperationCanceledException)
                    {
                        socket.Dispose();
                        last = ex;
                        if (ct.IsCancellationRequested) break;
                    }
                }
                throw last ?? new HttpRequestException($"No reachable address for {context.DnsEndPoint.Host}");
            },
        };
        client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(20) };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Classight/3.0 (+https://hzqj2701.top)");
    }

    public HttpClient Client => client;

    public void Dispose()
    {
        client.Dispose();
        handler.Dispose();
    }
}

public sealed record ImportChessComRequest(string? Username, int? Max);
public sealed record ImportLichessRequest(string? Username, int? Max);
public sealed record ImportPgnRequest(string? Pgn, string? Source);

public sealed record ImportedGameSummary(Guid Id, string Source, string ExternalId, string? Url, string WhiteName, string BlackName,
    int? WhiteRating, int? BlackRating, string Result, string? Winner, string? Status, string? TimeControl, string? TimeClass,
    bool Rated, long? PlayedAt, int Plies, long ImportedAt);

public sealed record ImportedGameDetail(Guid Id, string Source, string ExternalId, string? Url, string WhiteName, string BlackName,
    int? WhiteRating, int? BlackRating, string Result, string? Winner, string? Status, string? TimeControl, string? TimeClass,
    bool Rated, long? PlayedAt, int Plies, long ImportedAt, string[] Moves, string FinalFen, string Pgn);

public sealed record ImportResult(int Imported, int Skipped, IReadOnlyList<ImportedGameSummary> Games);

/// <summary>
/// Reads public games from chess.com and Lichess (or a pasted PGN) and stores validated move lists
/// in the member's own game library. Every imported move is replayed through the rules engine.
/// </summary>
internal sealed class ChessImportService(ChessDatabase db, ICurrentUser current, IClock clock, IRateLimitStore limits, ChessFetcher fetcher)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();
    private const int MaxGamesPerRequest = 20;

    private static readonly Regex UsernamePattern = new("^[A-Za-z0-9_-]{2,50}$", RegexOptions.Compiled);

    private static ImportedGameSummary Summary(ChessImport x) => new(x.Id, x.Source, x.ExternalId, x.Url, x.WhiteName, x.BlackName,
        x.WhiteRating, x.BlackRating, x.Result, x.Winner, x.Status, x.TimeControl, x.TimeClass, x.Rated, x.PlayedAt, x.Plies, x.ImportedAt);

    private static ImportedGameDetail Detail(ChessImport x) => new(x.Id, x.Source, x.ExternalId, x.Url, x.WhiteName, x.BlackName,
        x.WhiteRating, x.BlackRating, x.Result, x.Winner, x.Status, x.TimeControl, x.TimeClass, x.Rated, x.PlayedAt, x.Plies, x.ImportedAt,
        x.Moves.Split(' ', StringSplitOptions.RemoveEmptyEntries), x.FinalFen, x.Pgn);

    private async Task TakeImportBudget(CancellationToken ct)
    {
        if (!await limits.Take("chess.import:" + Me, 12, TimeSpan.FromMinutes(1), ct)) throw new ApiException(429, "rate.limited", "导入过于频繁，请稍后再试");
    }

    private static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)))[..24].ToLowerInvariant();

    private async Task<ImportResult> Store(IReadOnlyList<(string Source, Pgn.ParsedGame Parsed, string Raw, string? Url)> games, CancellationToken ct)
    {
        var me = Me;
        var existing = await db.Imports.AsNoTracking().Where(x => x.UserId == me).Select(x => new { x.Source, x.ExternalId }).ToListAsync(ct);
        var known = existing.Select(x => x.Source + "\n" + x.ExternalId).ToHashSet(StringComparer.Ordinal);
        var added = new List<ChessImport>();
        var skipped = 0;
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        foreach (var (source, parsed, raw, url) in games)
        {
            var externalId = (parsed.GameId ?? Hash(raw)).Length > 160 ? (parsed.GameId ?? Hash(raw))[..160] : (parsed.GameId ?? Hash(raw));
            if (!known.Add(source + "\n" + externalId)) { skipped++; continue; }
            var row = new ChessImport
            {
                Id = Guid.CreateVersion7(), UserId = me, Source = source, ExternalId = externalId,
                Url = url ?? parsed.Url, TimeControl = parsed.TimeControl, TimeClass = parsed.TimeClass, Rated = parsed.Rated,
                WhiteName = parsed.WhiteName, BlackName = parsed.BlackName, WhiteRating = parsed.WhiteElo, BlackRating = parsed.BlackElo,
                Result = parsed.Result, Winner = parsed.Winner, Status = parsed.Tags.GetValueOrDefault("Termination"),
                PlayedAt = parsed.PlayedAt, Pgn = raw.Length > 512 * 1024 ? raw[..(512 * 1024)] : raw, Moves = parsed.Moves,
                FinalFen = parsed.FinalFen, Plies = parsed.Plies, ImportedAt = now,
            };
            db.Imports.Add(row);
            added.Add(row);
        }
        if (added.Count > 0) await db.SaveChangesAsync(ct);
        return new(added.Count, skipped, added.Select(Summary).ToList());
    }

    public async Task<ImportResult> ImportPgn(ImportPgnRequest input, CancellationToken ct)
    {
        await TakeImportBudget(ct);
        if (string.IsNullOrWhiteSpace(input.Pgn)) throw ApiException.Validation("pgn", "请粘贴 PGN 对局内容");
        if (input.Pgn.Length > 512 * 1024) throw ApiException.Validation("pgn", "PGN 内容超过 512 KB 限制");
        var source = input.Source is "chesscom" or "lichess" ? input.Source : "pgn";
        var games = new List<(string, Pgn.ParsedGame, string, string?)>();
        foreach (var raw in Pgn.SplitGames(input.Pgn.Trim()).Take(MaxGamesPerRequest))
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            try
            {
                var parsed = Pgn.Parse(raw);
                games.Add((source, parsed, raw.Trim(), null));
            }
            catch (PgnException) { /* skip malformed game, the caller still gets the valid ones */ }
        }
        if (games.Count == 0) throw new ApiException(422, "chess.import_invalid", "无法解析 PGN：请确认内容包含完整着法且为国际象棋标准规则");
        return await Store(games, ct);
    }

    public async Task<ImportResult> ImportFromLichess(ImportLichessRequest input, CancellationToken ct)
    {
        await TakeImportBudget(ct);
        var name = Username(input.Username, "lichess");
        var max = Math.Clamp(input.Max ?? 10, 1, MaxGamesPerRequest);
        var client = fetcher.Client;
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://lichess.org/api/games/user/{Uri.EscapeDataString(name)}?max={max}&clocks=false&evals=false&pgnInJson=false");
        request.Headers.Accept.ParseAdd("application/x-chess-pgn");
        using var response = await Send(client, request, "Lichess", ct);
        var text = await response.Content.ReadAsStringAsync(ct);
        var games = new List<(string, Pgn.ParsedGame, string, string?)>();
        foreach (var raw in Pgn.SplitGames(text).Take(max))
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            try
            {
                var parsed = Pgn.Parse(raw);
                var site = parsed.Url ?? (parsed.GameId is { } gid ? $"https://lichess.org/{gid}" : null);
                games.Add(("lichess", parsed, raw.Trim(), site));
            }
            catch (PgnException) { }
        }
        if (games.Count == 0) throw new ApiException(422, "chess.import_not_found", $"Lichess 用户 {name} 没有可导入的标准对局");
        return await Store(games, ct);
    }

    public async Task<ImportResult> ImportFromChessCom(ImportChessComRequest input, CancellationToken ct)
    {
        await TakeImportBudget(ct);
        var name = Username(input.Username, "chess.com");
        var max = Math.Clamp(input.Max ?? 10, 1, MaxGamesPerRequest);
        var client = fetcher.Client;
        using var archivesRequest = new HttpRequestMessage(HttpMethod.Get, $"https://api.chess.com/pub/player/{Uri.EscapeDataString(name)}/games/archives");
        archivesRequest.Headers.Accept.ParseAdd("application/json");
        using var archivesResponse = await Send(client, archivesRequest, "chess.com", ct);
        using var archiveDoc = JsonDocument.Parse(await archivesResponse.Content.ReadAsStringAsync(ct));
        if (!archiveDoc.RootElement.TryGetProperty("archives", out var archiveList)) throw new ApiException(422, "chess.import_not_found", $"未找到 chess.com 用户 {name} 的公开对局");
        var archives = archiveList.EnumerateArray().Select(x => x.GetString()).Where(x => x is not null).Reverse().Take(3).ToList();
        var games = new List<(string, Pgn.ParsedGame, string, string?)>();
        foreach (var archive in archives)
        {
            if (games.Count >= max) break;
            using var monthRequest = new HttpRequestMessage(HttpMethod.Get, archive!);
            monthRequest.Headers.Accept.ParseAdd("application/json");
            using var monthResponse = await Send(client, monthRequest, "chess.com", ct);
            using var monthDoc = JsonDocument.Parse(await monthResponse.Content.ReadAsStringAsync(ct));
            if (!monthDoc.RootElement.TryGetProperty("games", out var monthGames)) continue;
            foreach (var game in monthGames.EnumerateArray().Reverse())
            {
                if (games.Count >= max) break;
                if (game.TryGetProperty("rules", out var rules) && rules.GetString() is { Length: > 0 } rule && !rule.Equals("chess", StringComparison.OrdinalIgnoreCase)) continue;
                if (!game.TryGetProperty("pgn", out var pgnElement) || pgnElement.GetString() is not { Length: > 0 } raw) continue;
                var url = game.TryGetProperty("url", out var urlElement) ? urlElement.GetString() : null;
                try
                {
                    var parsed = Pgn.Parse(raw);
                    var white = game.TryGetProperty("white", out var w) && w.TryGetProperty("rating", out var wr) && wr.TryGetInt32(out var wri) ? wri : parsed.WhiteElo;
                    var black = game.TryGetProperty("black", out var b) && b.TryGetProperty("rating", out var br) && br.TryGetInt32(out var bri) ? bri : parsed.BlackElo;
                    if (game.TryGetProperty("time_control", out var tc) && tc.GetString() is { Length: > 0 } tcText) parsed = parsed with { TimeControl = tcText.Length > 32 ? tcText[..32] : tcText };
                    parsed = parsed with { WhiteElo = white, BlackElo = black, Url = url ?? parsed.Url };
                    games.Add(("chesscom", parsed, raw.Trim(), url));
                }
                catch (PgnException) { }
            }
        }
        if (games.Count == 0) throw new ApiException(422, "chess.import_not_found", $"chess.com 用户 {name} 没有可导入的标准对局");
        return await Store(games, ct);
    }

    private static string Username(string? value, string platform)
    {
        var name = value?.Trim() ?? "";
        if (!UsernamePattern.IsMatch(name)) throw ApiException.Validation("username", $"请输入有效的 {platform} 用户名");
        return name;
    }

    private static async Task<HttpResponseMessage> Send(HttpClient client, HttpRequestMessage request, string platform, CancellationToken ct)
    {
        HttpResponseMessage response;
        try { response = await client.SendAsync(request, ct); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { throw new ApiException(504, "chess.import_timeout", $"{platform} 响应超时，请稍后再试"); }
        catch (HttpRequestException) { throw new ApiException(502, "chess.import_unreachable", $"无法连接 {platform}，请稍后再试"); }
        if (response.IsSuccessStatusCode) return response;
        var status = response.StatusCode;
        response.Dispose();
        if (status == HttpStatusCode.NotFound) throw new ApiException(422, "chess.import_not_found", $"未找到该 {platform} 用户或其公开对局");
        throw new ApiException(502, "chess.import_failed", $"{platform} 返回了错误（HTTP {(int)status}），请稍后再试");
    }

    public async Task<IReadOnlyList<ImportedGameSummary>> List(CancellationToken ct)
    {
        var me = Me;
        return await db.Imports.AsNoTracking().Where(x => x.UserId == me).OrderByDescending(x => x.ImportedAt).Take(100).Select(x => new ImportedGameSummary(
            x.Id, x.Source, x.ExternalId, x.Url, x.WhiteName, x.BlackName, x.WhiteRating, x.BlackRating, x.Result, x.Winner, x.Status,
            x.TimeControl, x.TimeClass, x.Rated, x.PlayedAt, x.Plies, x.ImportedAt)).ToListAsync(ct);
    }

    public async Task<ImportedGameDetail> Get(Guid id, CancellationToken ct)
    {
        var me = Me;
        var row = await db.Imports.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.UserId == me, ct) ?? throw ApiException.NotFound();
        return Detail(row);
    }

    public async Task Delete(Guid id, CancellationToken ct)
    {
        var me = Me;
        var row = await db.Imports.SingleOrDefaultAsync(x => x.Id == id && x.UserId == me, ct) ?? throw ApiException.NotFound();
        db.Imports.Remove(row);
        await db.SaveChangesAsync(ct);
    }
}
