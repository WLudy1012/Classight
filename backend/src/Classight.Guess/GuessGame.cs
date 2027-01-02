using System.Security.Cryptography;
using System.Text.Json;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace Classight.Guess;

internal sealed record StartInput(string? Mode, string? BankId);
internal sealed record AskInput(string? Question);
internal sealed record AnswerInput(string? Answer);
internal sealed record GuessTurn(string Kind, string Text, bool Yes);
internal sealed record RoundView(Guid Id, string Mode, string BankId, string BankName, string Status, string? Answer, List<GuessTurn> Turns);
internal sealed record GuessState(bool Ready, BankSummary[] Banks, RoundView? Round);

internal sealed class GuessGame(GuessDatabase db, GuessBanks banks, GuessJudge judge, ICurrentUser user,
    IRateLimitStore limits, IDistributedLock locks)
{
    private const int MaxTurns = 100;
    private static readonly JsonSerializerOptions Json = JsonDefaults.Options;
    private Guid Me => user.Id ?? throw ApiException.Forbidden();

    private static RoundView View(GuessRound round, List<GuessTurn>? turns = null) =>
        new(round.Id, round.Mode, round.BankId, round.BankName, round.Status, round.Status == "playing" ? null : round.Answer,
            turns ?? JsonSerializer.Deserialize<List<GuessTurn>>(round.Turns, Json)!);

    private async Task Limit(string operation, int maximum, CancellationToken ct)
    {
        if (!await limits.Take($"guess:{operation}:{Me}", maximum, TimeSpan.FromMinutes(1), ct))
            throw new ApiException(429, "rate.limited", "操作过于频繁，请稍后再试");
    }

    public async Task<GuessState> State(string mode, CancellationToken ct)
    {
        GuessBanks.Mode(mode);
        var round = await db.Rounds.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == Me && x.Mode == mode && x.Status == "playing", ct);
        return new(await judge.Ready(ct), await banks.Choices(mode, ct), round is null ? null : View(round));
    }

    public async Task<RoundView> Start(StartInput input, CancellationToken ct)
    {
        var mode = GuessBanks.Mode(input.Mode);
        await Limit("start", 30, ct);
        await using var lease = await locks.Acquire($"guess:play:{Me}", ct);
        var bank = await banks.Open(mode, input.BankId, ct);
        var round = await db.Rounds.SingleOrDefaultAsync(x => x.UserId == Me && x.Mode == mode, ct);
        if (round is null)
        {
            round = new GuessRound { UserId = Me, Mode = mode };
            db.Rounds.Add(round);
        }
        var choices = bank.Items.Length > 1 && round.BankId == bank.Id
            ? bank.Items.Where(i => i.Answer != round.Answer).ToArray()
            : bank.Items;
        var item = choices[RandomNumberGenerator.GetInt32(choices.Length)];
        round.Id = Guid.NewGuid();
        round.BankId = bank.Id;
        round.BankName = bank.Name;
        round.Answer = item.Answer;
        round.Aliases = JsonSerializer.Serialize(item.Aliases, Json);
        round.Status = "playing";
        round.Turns = "[]";
        round.Version++;
        await db.SaveChangesAsync(ct);
        return View(round, []);
    }

    private async Task<GuessRound> Active(Guid id, CancellationToken ct)
    {
        var round = await db.Rounds.SingleOrDefaultAsync(x => x.UserId == Me && x.Id == id, ct)
            ?? throw ApiException.NotFound();
        if (round.Status != "playing") throw ApiException.Conflict("本局已结束，请重新开始");
        return round;
    }

    public Task<RoundView> Ask(Guid id, AskInput input, CancellationToken ct) =>
        Turn(id, "ask", Input.Required(input.Question, "question", 200), ct);

    public Task<RoundView> Guess(Guid id, AnswerInput input, CancellationToken ct) =>
        Turn(id, "guess", Input.Required(input.Answer, "answer", 80), ct);

    private async Task<RoundView> Turn(Guid id, string kind, string text, CancellationToken ct)
    {
        await Limit(kind, kind == "ask" ? 12 : 60, ct);
        await using var lease = await locks.Acquire($"guess:play:{Me}", ct);
        var round = await Active(id, ct);
        var turns = JsonSerializer.Deserialize<List<GuessTurn>>(round.Turns, Json)!;
        if (turns.LastOrDefault() is { } last && last.Kind == kind && last.Text == text)
            return View(round, turns);

        bool yes;
        if (kind == "ask")
        {
            yes = await judge.Ask(round.Mode, round.Answer, text, ct);
        }
        else
        {
            var guess = GuessBanks.Normalize(round.Mode, text);
            var aliases = JsonSerializer.Deserialize<string[]>(round.Aliases, Json)!;
            yes = aliases.Prepend(round.Answer).Any(candidate => GuessBanks.Normalize(round.Mode, candidate) == guess);
            if (yes) round.Status = "won";
        }

        turns.Add(new(kind, text, yes));
        if (round.Status == "playing" && turns.Count >= MaxTurns) round.Status = "revealed";
        round.Turns = JsonSerializer.Serialize(turns, Json);
        round.Version++;
        await db.SaveChangesAsync(ct);
        return View(round, turns);
    }

    public async Task<RoundView> GiveUp(Guid id, CancellationToken ct)
    {
        await using var lease = await locks.Acquire($"guess:play:{Me}", ct);
        var round = await Active(id, ct);
        round.Status = "revealed";
        round.Version++;
        await db.SaveChangesAsync(ct);
        return View(round);
    }
}
