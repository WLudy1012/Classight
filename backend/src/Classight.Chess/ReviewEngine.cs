using System.Diagnostics;
using System.Text;

namespace Classight.Chess;

internal class UciEngine : IDisposable
{
    private readonly Process process;
    internal string Name { get; private set; } = "UCI";
    private readonly HashSet<string> options = new(StringComparer.OrdinalIgnoreCase);
    private int minimumSkill = 1;
    private int maximumSkill;
    internal bool SupportsSkill(int skill) => skill >= minimumSkill && skill <= maximumSkill;

    internal UciEngine(string path)
    {
        process = Process.Start(new ProcessStartInfo(path) {
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            CreateNoWindow = true, UseShellExecute = false, StandardInputEncoding = Encoding.ASCII
        }) ?? throw new IOException("Engine did not start.");
        process.StandardInput.NewLine = "\n";
        process.StandardInput.AutoFlush = true;
        process.BeginErrorReadLine();
    }

    internal Task Send(string command, CancellationToken ct) => process.StandardInput.WriteLineAsync(command.AsMemory(), ct);
    internal async Task<string> Read(CancellationToken ct) =>
        await process.StandardOutput.ReadLineAsync(ct) ?? throw new IOException("Engine exited.");

    internal async Task Identify(CancellationToken ct)
    {
        await Send("uci", ct);
        string line;
        while ((line = await Read(ct)) != "uciok")
        {
            if (line.StartsWith("id name ", StringComparison.Ordinal)) Name = line[8..];
            if (!line.StartsWith("option name ", StringComparison.Ordinal)) continue;
            var type = line.IndexOf(" type ", StringComparison.Ordinal);
            if (type <= 12) continue;
            var name = line[12..type];
            options.Add(name);
            if (name != "Skill Level") continue;
            var tokens = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var min = Array.IndexOf(tokens, "min");
            var max = Array.IndexOf(tokens, "max");
            if (min >= 0 && max >= 0 && int.TryParse(tokens.ElementAtOrDefault(min + 1), out var low)
                && int.TryParse(tokens.ElementAtOrDefault(max + 1), out var high))
                (minimumSkill, maximumSkill) = (low, high);
        }
    }

    internal Task SetIfSupported(string name, string value, CancellationToken ct) =>
        options.Contains(name) ? Send($"setoption name {name} value {value}", ct) : Task.CompletedTask;

    internal async Task Ready(int multiPv, CancellationToken ct, int hash = 16)
    {
        await Send("setoption name Threads value 1", ct);
        await Send($"setoption name Hash value {hash}", ct);
        await Send($"setoption name MultiPV value {multiPv}", ct);
        await Send("isready", ct);
        while (await Read(ct) != "readyok") { }
    }

    public void Dispose()
    {
        try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
        catch (InvalidOperationException) { }
        finally { process.Dispose(); }
    }
}

internal sealed class ReviewEngine(string path) : UciEngine(path)
{
    internal const int Depth = 10;

    internal async Task Initialize(CancellationToken ct)
    {
        await Identify(ct);
        await Ready(2, ct);
    }

    private sealed record Variation(string Move, int? Score);

    private async Task<Dictionary<int, Variation>> Search(string? restrict, CancellationToken ct)
    {
        var results = new Dictionary<int, Variation>();
        await Send($"go depth {Depth}" + (restrict is null ? "" : " searchmoves " + restrict), ct);
        while (true)
        {
            var line = await Read(ct);
            if (line.StartsWith("bestmove ", StringComparison.Ordinal)) return results;
            if (!line.StartsWith("info depth ", StringComparison.Ordinal)) continue;
            var tokens = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (!int.TryParse(tokens[2], out var depth) || depth != Depth || tokens.Contains("upperbound") || tokens.Contains("lowerbound")) continue;
            var s = Array.IndexOf(tokens, "score");
            var pv = Array.IndexOf(tokens, "pv");
            var m = Array.IndexOf(tokens, "multipv");
            if (s < 0 || s + 2 >= tokens.Length || pv < 0 || pv + 1 >= tokens.Length) continue;
            var order = m >= 0 && m + 1 < tokens.Length && int.TryParse(tokens[m + 1], out var rank) ? rank : 1;
            var score = tokens[s + 1] == "cp" && int.TryParse(tokens[s + 2], out var cp) ? cp : (int?)null;
            results[order] = new(tokens[pv + 1], score);
        }
    }

    internal async Task<DecisionSample?> Evaluate(string[] moves, int index, CancellationToken ct)
    {
        await Send("position startpos moves " + string.Join(' ', moves, 0, index), ct);
        var lines = await Search(null, ct);
        if (!lines.TryGetValue(1, out var top) || !lines.TryGetValue(2, out var second) || top.Score is not int best || second.Score is not int runnerUp) return null;
        var played = moves[index];
        int? actual = played == top.Move ? best : played == second.Move ? runnerUp : (await Search(played, ct)).GetValueOrDefault(1)?.Score;
        return actual is int value ? new(index + 1, played, top.Move, Math.Max(0, best - value), Math.Max(0, best - runnerUp), played == top.Move) : null;
    }

}
