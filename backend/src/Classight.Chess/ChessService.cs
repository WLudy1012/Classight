using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace Classight.Chess;

public sealed record MoveRequest(int Revision, string? Move);
public sealed record RevisionRequest(int Revision);
public sealed record BotGameRequest(int Level, string? Side);
internal sealed record Room(Guid Id, Guid WhiteId, Guid? BlackId, string WhiteName, string? BlackName, string Status, string? Winner,
    int InitialSeconds, int IncrementSeconds, bool Rated, int WhiteRating, int BlackRating, long Updated, string? BotSide = null, int BotLevel = 0);
internal sealed record LobbyView(IReadOnlyList<Room> Open, IReadOnlyList<Room> Mine, Guid? ActiveId, RatingView Me, IReadOnlyList<Room> Live);
internal sealed record GameView(Room Room, int Revision, string Fen, bool InCheck, string[] Legal, string[] Moves, bool CanClaimDraw,
    long WhiteTimeMs, long BlackTimeMs, long LastMoveAt, long ServerNow, int[] MoveTimes, int InitialSeconds, int IncrementSeconds, bool Rated);
public sealed record RatingView(int Rating, double Deviation, double Volatility, int Games, int Wins, int Losses, int Draws, int Peak, int? Rank);
public sealed record LeaderboardEntry(int Rank, Guid UserId, string Name, int Rating, double Deviation, int Games, int Wins, int Losses, int Draws);
internal sealed record CreateGameRequest(int? InitialSeconds, int? IncrementSeconds, bool? Rated);

internal sealed class ChessService(ChessDatabase db, AppDbContext users, ICurrentUser current, IClock clock, GameChanges changes, IRateLimitStore limits, ChessBot bot)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();
    public const int DefaultInitialSeconds = 600;
    public const int MaxInitialSeconds = 7200;
    public const int MaxIncrementSeconds = 180;
    private static readonly RatingView DefaultRating = new(1500, 350, 0.06, 0, 0, 0, 0, 1500, null);
    private long Now => clock.UtcNow.ToUnixTimeMilliseconds();

    private static RatingView ToView(ChessRating? rating, int? rank = null) => rating is null
        ? DefaultRating with { Rank = rank }
        : new(rating.Rating, rating.Deviation, rating.Volatility, rating.Games, rating.Wins, rating.Losses, rating.Draws, rating.Peak, rank);
    private static GlickoRating ToGlicko(ChessRating? rating) => rating is null
        ? Glicko2.New()
        : new(rating.Rating, rating.Deviation, rating.Volatility, rating.Games, rating.Wins, rating.Losses, rating.Draws, rating.Peak);

    private async Task<Dictionary<Guid, RatingView>> RatingsFor(IEnumerable<Guid?> ids, CancellationToken ct)
    {
        var wanted = ids.Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToArray();
        if (wanted.Length == 0) return [];
        var rows = await db.Ratings.AsNoTracking().Where(x => wanted.Contains(x.UserId)).ToListAsync(ct);
        return wanted.ToDictionary(id => id, id => ToView(rows.FirstOrDefault(x => x.UserId == id)));
    }

    private static Room Summary(ChessGame g, IReadOnlyDictionary<Guid, RatingView> ratings) => new(g.Id, g.WhiteId, g.BlackId, g.WhiteName, g.BlackName, g.Status, g.Winner,
        g.InitialSeconds, g.IncrementSeconds, g.Rated,
        g.BotSide == "white" ? 0 : ratings.GetValueOrDefault(g.WhiteId)?.Rating ?? 1500,
        g.BotSide == "black" ? 0 : g.BlackId is { } black ? ratings.GetValueOrDefault(black)?.Rating ?? 1500 : 1500,
        g.Updated, g.BotSide, g.BotLevel);

    private async Task<GameView> View(ChessGame game, CancellationToken ct, bool spectator = false)
    {
        var p = Position.Parse(game.Fen);
        var legal = !spectator && game.Status == "playing" ? p.Legal() : [];
        var claim = !spectator && game.Status == "playing" && (p.Halfmoves >= 100 || Repetitions(game, p.RepetitionKey(legal)) >= 3);
        var ratings = await RatingsFor([game.WhiteId, game.BlackId], ct);
        return new(Summary(game, ratings), game.Revision, game.Fen, p.Check, legal.Select(m => m.Code).ToArray(),
            game.Moves.Split(' ', StringSplitOptions.RemoveEmptyEntries), claim,
            game.WhiteTimeMs, game.BlackTimeMs, game.LastMoveAt, Now,
            spectator ? [] : game.MoveTimes.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => int.TryParse(x, out var ms) ? ms : 0).ToArray(),
            game.InitialSeconds, game.IncrementSeconds, game.Rated);
    }

    private static int Repetitions(ChessGame game, string key) => game.Positions.Split('\n').Count(previous => previous == key);

    public async Task<LobbyView> Lobby(CancellationToken ct)
    {
        var me = Me;
        var openGames = await db.Games.AsNoTracking().Where(x => x.Status == "waiting" && x.WhiteId != me && x.BotSide == null).OrderByDescending(x => x.Updated).Take(100).ToListAsync(ct);
        var mineGames = await db.Games.AsNoTracking().Where(x => x.WhiteId == me || x.BlackId == me).OrderByDescending(x => x.Updated).Take(25).ToListAsync(ct);
        var live = await db.Games.AsNoTracking()
            .Where(x => x.Status == "playing" && x.BotSide == null && x.BlackId != null && x.WhiteId != me && x.BlackId != me)
            .OrderByDescending(x => x.Updated).Take(100).ToListAsync(ct);
        live.RemoveAll(x => Expired(x) is not null);
        var ratings = await RatingsFor(openGames.Concat(mineGames).Concat(live).SelectMany(x => new Guid?[] { x.WhiteId, x.BlackId }), ct);
        var my = await MyRating(ct);
        return new(openGames.Select(x => Summary(x, ratings)).ToList(), mineGames.Select(x => Summary(x, ratings)).ToList(), await Active(ct), my, live.Select(x => Summary(x, ratings)).ToList());
    }

    public async Task<RatingView> MyRating(CancellationToken ct)
    {
        var me = Me;
        var row = await db.Ratings.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == me, ct);
        // Rank only among active accounts, matching the leaderboard (deleted/disabled ratings are not shown there).
        // The identity and chess data live in two different DbContexts, so filter in memory on the active id set.
        var activeIds = (await users.Users.AsNoTracking().Where(x => !x.Deleted && !x.Disabled).Select(x => x.Id).ToListAsync(ct)).ToHashSet();
        var ratings = await db.Ratings.AsNoTracking().Select(x => new { x.UserId, x.Rating }).ToListAsync(ct);
        var better = ratings.Count(x => x.Rating > (row == null ? 1500 : row.Rating) && activeIds.Contains(x.UserId));
        return ToView(row, better + 1);
    }

    public async Task<IReadOnlyList<LeaderboardEntry>> Leaderboard(CancellationToken ct)
    {
        _ = Me;
        var active = await users.Users.AsNoTracking().Where(x => !x.Deleted && !x.Disabled).Select(x => new { x.Id, x.DisplayName }).ToListAsync(ct);
        var names = active.ToDictionary(x => x.Id, x => x.DisplayName);
        var rows = (await db.Ratings.AsNoTracking().ToListAsync(ct)).Where(x => names.ContainsKey(x.UserId))
            .OrderByDescending(x => x.Rating).ThenBy(x => x.Games).Take(50).ToList();
        var result = new List<LeaderboardEntry>(rows.Count);
        for (var i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            result.Add(new(i + 1, row.UserId, names[row.UserId], row.Rating, row.Deviation, row.Games, row.Wins, row.Losses, row.Draws));
        }
        return result;
    }

    private Task<Guid?> Active(CancellationToken ct) => db.Seats.Where(x => x.UserId == Me).Select(x => (Guid?)x.GameId).SingleOrDefaultAsync(ct);
    private async Task<string> Name(CancellationToken ct) => await users.Users.AsNoTracking()
        .Where(x => x.Id == Me && !x.Disabled && !x.Deleted).Select(x => x.DisplayName).SingleOrDefaultAsync(ct) ?? throw ApiException.Forbidden();
    private async Task<ChessGame> Read(Guid id, CancellationToken ct) => await db.Games.AsNoTracking().SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound();
    private void Member(ChessGame game) { if (game.WhiteId != Me && game.BlackId != Me) throw ApiException.Forbidden(); }

    public async Task<GameView> Create(CreateGameRequest? input, CancellationToken ct)
    {
        if (await Active(ct) is Guid currentId) return await View(await Read(currentId, ct), ct);
        if (!await limits.Take("chess.create:" + Me, 8, TimeSpan.FromMinutes(1), ct)) throw new ApiException(429, "rate.limited", "稍后再创建棋局");
        var initial = input?.InitialSeconds ?? DefaultInitialSeconds;
        var increment = input?.IncrementSeconds ?? 0;
        if (initial is < 30 or > MaxInitialSeconds) throw ApiException.Validation("initialSeconds", $"每方初始用时应为 30–{MaxInitialSeconds} 秒");
        if (increment is < 0 or > MaxIncrementSeconds) throw ApiException.Validation("incrementSeconds", $"每步加秒应为 0–{MaxIncrementSeconds} 秒");
        var game = new ChessGame
        {
            Id = Guid.NewGuid(), WhiteId = Me, WhiteName = await Name(ct), Updated = Now,
            InitialSeconds = initial, IncrementSeconds = increment, Rated = input?.Rated ?? true,
        };
        db.Games.Add(game);
        db.Seats.Add(new() { UserId = Me, GameId = game.Id });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            if (await Active(ct) is Guid other) return await View(await Read(other, ct), ct);
            throw;
        }
        return await View(game, ct);
    }

    public async Task<GameView> CreateBot(BotGameRequest input, CancellationToken ct)
    {
        if (await Active(ct) is Guid currentId) return await View(await Read(currentId, ct), ct);
        if (input.Level is < ChessBot.MinLevel or > ChessBot.MaxLevel) throw ApiException.Validation("level", $"AI 难度须为 {ChessBot.MinLevel}–{ChessBot.MaxLevel}");
        var botSide = input.Side is "white" or "black" ? input.Side : throw ApiException.Validation("side", "side 须为 white 或 black");
        if (!await limits.Take("chess.create:" + Me, 8, TimeSpan.FromMinutes(1), ct)) throw new ApiException(429, "rate.limited", "稍后再创建棋局");
        if (botSide == "black") await bot.RequireLevel(input.Level, ct);
        var humanName = await Name(ct);
        var botName = $"AI · Lv.{input.Level}";
        var now = Now;
        var game = new ChessGame
        {
            Id = Guid.NewGuid(), WhiteId = botSide == "white" ? Guid.Empty : Me, BlackId = botSide == "black" ? Guid.Empty : Me,
            WhiteName = botSide == "white" ? botName : humanName, BlackName = botSide == "black" ? botName : humanName,
            Status = "playing", Rated = false, InitialSeconds = 0, IncrementSeconds = 0,
            BotSide = botSide, BotLevel = input.Level, StartedAt = now, LastMoveAt = now, Updated = now,
        };
        db.Games.Add(game);
        db.Seats.Add(new() { UserId = Me, GameId = game.Id });
        // The human's clock for the first move starts once the board is ready (after the AI's opening move).
        if (botSide == "white") { await BotReply(game, ct); game.LastMoveAt = Now; }
        try { return await Save(game, ct); }
        catch (DbUpdateException)
        {
            if (await Active(ct) is Guid other) { db.ChangeTracker.Clear(); return await View(await Read(other, ct), ct); }
            throw;
        }
    }

    private async Task BotReply(ChessGame game, CancellationToken ct)
    {
        if (game.Status != "playing" || game.BotSide is null) return;
        var position = Position.Parse(game.Fen);
        if ((position.White ? "white" : "black") != game.BotSide) return;
        var legal = position.Legal();
        if (legal.Count == 0) return;
        var started = Now;
        var move = await bot.ChooseMove(game, legal, ct);
        ApplyMove(game, position, move, Math.Max(0, Now - started));
    }

    public async Task<GameView> Join(Guid id, CancellationToken ct)
    {
        var game = await db.Games.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound();
        if (game.WhiteId == Me || game.BlackId == Me) return await View(game, ct);
        if (game.Status != "waiting") throw ApiException.Conflict("这个房间已停止等待对手");
        if (await Active(ct) != null) throw ApiException.Conflict("请先结束当前对局");
        var now = Now;
        game.BlackId = Me;
        game.BlackName = await Name(ct);
        game.Status = "playing";
        game.StartedAt = now;
        game.LastMoveAt = now;
        game.WhiteTimeMs = (long)game.InitialSeconds * 1000;
        game.BlackTimeMs = (long)game.InitialSeconds * 1000;
        db.Seats.Add(new() { UserId = Me, GameId = id });
        try { return await Save(game, ct); }
        catch (DbUpdateException)
        {
            if (await Active(ct) is Guid other)
            {
                if (other == id) return await View(await Read(id, ct), ct);
                throw ApiException.Conflict("请先结束当前对局");
            }
            throw;
        }
        catch (ApiException e) when (e.Code == "resource.conflict")
        {
            // Lost a join race or another request already started this game: describe the actual situation.
            db.ChangeTracker.Clear();
            if ((await Read(id, ct)).Status != "waiting") throw ApiException.Conflict("这个房间已停止等待对手");
            throw;
        }
    }

    public async Task<GameView> Watch(Guid id, int? after, CancellationToken ct, bool spectator = false)
    {
        using var subscription = changes.Subscribe(id, out var signal);
        var game = await Read(id, ct);
        if (spectator)
        {
            var recentResult = Finished.Contains(game.Status) && game.Updated >= Now - 30 * 60_000L;
            if (game.BotSide != null || game.BlackId == null || (game.Status != "playing" && !recentResult))
                throw ApiException.NotFound();
        }
        else Member(game);
        if (game.Revision == after && game.Status is "waiting" or "playing")
        {
            // A timed game wakes up when the side to move is about to flag instead of waiting the full long-poll window.
            var wait = game.Status == "playing" && RemainingMs(game) is long remaining
                ? (int)Math.Clamp(remaining + 300, 300, 18_000)
                : 18_000;
            try { await signal.WaitAsync(TimeSpan.FromMilliseconds(wait), ct); }
            catch (TimeoutException) { }
            game = await Read(id, ct);
        }
        if (game.Status == "playing" && Expired(game) is not null)
        {
            await FlagTimeout(game.Id, game.Revision, ct);
            game = await Read(id, ct);
        }
        return await View(game, ct, spectator);
    }

    /// <summary>Time left for the side to move, or null when the game is untimed.</summary>
    private long? RemainingMs(ChessGame game)
    {
        if (game.Status != "playing" || game.InitialSeconds <= 0 || game.LastMoveAt == 0) return null;
        var p = Position.Parse(game.Fen);
        var remaining = p.White ? game.WhiteTimeMs : game.BlackTimeMs;
        return Math.Max(0, remaining - Math.Max(0, Now - game.LastMoveAt));
    }

    /// <summary>Returns the winning side when the side to move has run out of time, otherwise null.</summary>
    private (string Winner, long Elapsed)? Expired(ChessGame game)
    {
        if (game.Status != "playing" || game.InitialSeconds <= 0 || game.LastMoveAt == 0) return null;
        var p = Position.Parse(game.Fen);
        var remaining = p.White ? game.WhiteTimeMs : game.BlackTimeMs;
        var elapsed = Math.Max(0, Now - game.LastMoveAt);
        if (elapsed < remaining) return null;
        return (p.White ? "black" : "white", elapsed);
    }

    /// <summary>
    /// Flags the side to move for a timeout, but only if the game is still the same revision that was observed as
    /// expired. A move committed concurrently (even just after the deadline) must win over this stale snapshot.
    /// </summary>
    private async Task FlagTimeout(Guid id, int expectedRevision, CancellationToken ct)
    {
        var tracked = await db.Games.SingleOrDefaultAsync(g => g.Id == id, ct);
        if (tracked is null || tracked.Status != "playing" || tracked.Revision != expectedRevision)
        {
            db.ChangeTracker.Clear();
            return;
        }
        if (Expired(tracked) is not { } expired) return;
        var p = Position.Parse(tracked.Fen);
        if (p.White) tracked.WhiteTimeMs = 0; else tracked.BlackTimeMs = 0;
        tracked.Status = "timeout";
        tracked.Winner = expired.Winner;
        tracked.LastMoveAt = Now;
        try { await Save(tracked, ct); }
        catch (ApiException) { /* another request already finished the game */ }
        catch (DbUpdateConcurrencyException) { db.ChangeTracker.Clear(); }
    }

    private async Task<ChessGame> ForAction(Guid id, int revision, CancellationToken ct)
    {
        var game = await db.Games.SingleOrDefaultAsync(g => g.Id == id, ct) ?? throw ApiException.NotFound();
        Member(game);
        if (game.Revision != revision) throw ApiException.Conflict("棋局已更新，请查看最新局面");
        return game;
    }

    private Position OnTurn(ChessGame game)
    {
        if (game.Status != "playing") throw ApiException.Conflict("当前棋局无法走棋");
        var p = Position.Parse(game.Fen);
        if ((p.White ? game.WhiteId : game.BlackId) != Me) throw ApiException.Conflict("请等待对手走棋");
        return p;
    }

    public async Task<GameView> Play(Guid id, MoveRequest input, CancellationToken ct)
    {
        var game = await ForAction(id, input.Revision, ct);
        var p = OnTurn(game);
        var now = Now;
        var elapsed = game.LastMoveAt == 0 ? 0 : Math.Max(0, now - game.LastMoveAt);
        var remaining = p.White ? game.WhiteTimeMs : game.BlackTimeMs;
        if (game.InitialSeconds > 0 && game.LastMoveAt != 0 && elapsed >= remaining)
        {
            if (p.White) game.WhiteTimeMs = 0; else game.BlackTimeMs = 0;
            game.Status = "timeout";
            game.Winner = p.White ? "black" : "white";
            game.LastMoveAt = now;
            return await Save(game, ct);
        }
        var move = p.Legal().SingleOrDefault(m => m.Code == input.Move);
        if (move == default) throw ApiException.Validation("move", "这一步不符合走棋规则");
        // Deduct the time spent before this move, then add the per-move increment.
        var after = Math.Max(0, remaining - elapsed) + (long)game.IncrementSeconds * 1000;
        if (p.White) game.WhiteTimeMs = after; else game.BlackTimeMs = after;
        game.LastMoveAt = now;
        ApplyMove(game, p, move, elapsed);
        if (game.Status == "playing" && game.BotSide is not null)
        {
            await BotReply(game, ct);
            // Restart the human's think timer after the AI's reply so the next moveTime excludes the AI's turn.
            game.LastMoveAt = Now;
        }
        return await Save(game, ct);
    }

    /// <summary>Applies a validated move to the game record and detects checkmate or a drawn ending.</summary>
    private static void ApplyMove(ChessGame game, Position position, Move move, long elapsedMs)
    {
        var next = position.Apply(move);
        var replies = next.Legal();
        var key = next.RepetitionKey(replies);
        game.Fen = next.Fen();
        game.Moves = game.Moves.Length == 0 ? move.Code : game.Moves + " " + move.Code;
        game.Positions = next.Halfmoves == 0 ? key : game.Positions + "\n" + key;
        game.MoveTimes = game.MoveTimes.Length == 0 ? Math.Max(0, elapsedMs).ToString() : game.MoveTimes + "," + Math.Max(0, elapsedMs);
        if (replies.Count == 0)
        {
            game.Status = next.Check ? "checkmate" : "stalemate";
            game.Winner = next.Check ? (position.White ? "white" : "black") : null;
        }
        else if (next.InsufficientMaterial()) game.Status = "material";
        else if (Repetitions(game, key) >= 5) game.Status = "repetition";
        else if (next.Halfmoves >= 150) game.Status = "moveLimit";
    }

    public async Task<GameView> ClaimDraw(Guid id, RevisionRequest input, CancellationToken ct)
    {
        var game = await ForAction(id, input.Revision, ct);
        var p = OnTurn(game);
        if (p.Halfmoves >= 100) game.Status = "moveLimit";
        else if (Repetitions(game, p.RepetitionKey(p.Legal())) >= 3) game.Status = "repetition";
        else throw ApiException.Conflict("当前局面不满足和棋申请条件");
        return await Save(game, ct);
    }

    public async Task<GameView> Leave(Guid id, RevisionRequest input, CancellationToken ct)
    {
        var game = await ForAction(id, input.Revision, ct);
        if (game.Status == "waiting") game.Status = "cancelled";
        else if (game.Status == "playing")
        {
            game.Status = "resigned";
            game.Winner = game.WhiteId == Me ? "black" : "white";
        }
        else throw ApiException.Conflict("这盘棋已经结束");
        return await Save(game, ct);
    }

    private static readonly string[] Finished = ["checkmate", "resigned", "timeout", "stalemate", "moveLimit", "material", "repetition"];

    private async Task ApplyRatings(ChessGame game, CancellationToken ct)
    {
        if (game.RatedApplied || !game.Rated || game.BotSide is not null || game.BlackId is not Guid blackId || !Finished.Contains(game.Status)) return;
        var white = await db.Ratings.SingleOrDefaultAsync(x => x.UserId == game.WhiteId, ct);
        var black = await db.Ratings.SingleOrDefaultAsync(x => x.UserId == blackId, ct);
        var whiteNewRow = white is null; var blackNewRow = black is null;
        white ??= new ChessRating { UserId = game.WhiteId, Rating = 1500, Deviation = 350, Volatility = 0.06, Peak = 1500 };
        black ??= new ChessRating { UserId = blackId, Rating = 1500, Deviation = 350, Volatility = 0.06, Peak = 1500 };
        var (whiteScore, blackScore) = game.Winner == "white" ? (1d, 0d) : game.Winner == "black" ? (0d, 1d) : (0.5d, 0.5d);
        // Glicko-2 expects both ratings from before the game; update each against the opponent's pre-game value.
        var whiteBefore = ToGlicko(white); var blackBefore = ToGlicko(black);
        var whiteAfter = Glicko2.Update(whiteBefore, blackBefore, whiteScore);
        var blackAfter = Glicko2.Update(blackBefore, whiteBefore, blackScore);
        Assign(white, whiteAfter, Now); Assign(black, blackAfter, Now);
        if (whiteNewRow) db.Ratings.Add(white);
        if (blackNewRow) db.Ratings.Add(black);
        game.RatedApplied = true;
        static void Assign(ChessRating row, GlickoRating value, long now)
        {
            row.Rating = value.Rating; row.Deviation = value.Deviation; row.Volatility = value.Volatility;
            row.Games = value.Games; row.Wins = value.Wins; row.Losses = value.Losses; row.Draws = value.Draws; row.Peak = value.Peak; row.Updated = now;
        }
    }

    private async Task<GameView> Save(ChessGame game, CancellationToken ct)
    {
        game.Revision++;
        game.Updated = Now;
        if (game.Status is not ("playing" or "waiting")) db.Seats.RemoveRange(await db.Seats.Where(x => x.GameId == game.Id).ToListAsync(ct));
        await ApplyRatings(game, ct);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw ApiException.Conflict("棋局已更新，请查看最新局面"); }
        changes.Notify(game.Id);
        return await View(game, ct);
    }
}
