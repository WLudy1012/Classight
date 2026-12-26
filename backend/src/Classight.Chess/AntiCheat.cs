namespace Classight.Chess;

internal sealed record AntiCheatSide(int Score, string Level, double? TopRate, int LongestRun, double? MeanLoss, double? AverageMoveMs, double? FastMoveRatio, IReadOnlyList<string> Factors);
internal sealed record AntiCheatReport(int Score, string Level, AntiCheatSide White, AntiCheatSide Black, bool MoveTimesAvailable);

/// <summary>
/// Combines engine-agreement evidence (Stockfish top moves and centipawn loss, with the toggle
/// detector) and move-time behaviour into a per-side suspicion score. It is a screening aid for
/// human review, never an automatic verdict.
/// </summary>
internal static class AntiCheatEngine
{
    internal static AntiCheatReport Assess(SideReview white, SideReview black, string moveTimes)
    {
        var times = moveTimes.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => int.TryParse(x, out var ms) ? ms : -1).Where(x => x >= 0).ToArray();
        var w = Side(white, times, 0);
        var b = Side(black, times, 1);
        var score = Math.Max(w.Score, b.Score);
        return new(score, Level(score), w, b, times.Length > 0);
    }

    internal static string Level(int score) => score >= 65 ? "high" : score >= 35 ? "medium" : "low";

    private static AntiCheatSide Side(SideReview review, int[] moveTimes, int parity)
    {
        var factors = new List<string>();
        var samples = review.Samples;
        var n = samples.Count;
        var score = 0.0;
        var topRate = review.TopRate;
        var meanLoss = review.MeanLoss;
        var longestRun = review.Pattern?.LongestRun ?? 0;
        if (n >= 8)
        {
            if (topRate >= 0.8) { score += 30; factors.Add("engine_match"); }
            else if (topRate >= 0.65) score += 15;
            if (meanLoss <= 8) { score += 20; factors.Add("low_cp_loss"); }
            else if (meanLoss <= 20) score += 10;
            if (longestRun >= 8) { score += 25; factors.Add("long_top_streak"); }
            else if (longestRun >= 6) score += 12;
            var llr = review.Pattern?.LogLikelihoodRatio ?? 0;
            if (llr > 4) { score += 15; factors.Add("pattern_evidence"); }
            else if (llr > 2) score += 7;
        }
        // Move times are recorded per ply in order (white = even indexes, black = odd indexes).
        var ownTimes = new List<int>();
        for (var i = parity; i < moveTimes.Length; i += 2) ownTimes.Add(moveTimes[i]);
        double? average = ownTimes.Count > 0 ? Math.Round(ownTimes.Average(), 0) : null;
        double? fastRatio = ownTimes.Count > 0 ? Math.Round(ownTimes.Count(x => x < 1500) / (double)ownTimes.Count, 3) : null;
        if (ownTimes.Count >= 8)
        {
            var topTimes = samples.Where(s => s.Top).Select(s => s.Ply - 1).Where(index => index >= 0 && index < moveTimes.Length)
                .Select(index => moveTimes[index]).Where(ms => ms >= 0).ToList();
            var topAverage = topTimes.Count > 0 ? topTimes.Average() : (double?)null;
            if (fastRatio >= 0.5 && topRate >= 0.7) { score += 20; factors.Add("fast_top_moves"); }
            if (topAverage is < 2500 && topRate >= 0.6) { score += 15; factors.Add("instant_top_moves"); }
            if (average < 1500) { score += 10; factors.Add("very_fast_moves"); }
        }
        var total = (int)Math.Clamp(Math.Round(score), 0, 100);
        return new(total, Level(total), topRate, longestRun, meanLoss, average, fastRatio, factors);
    }
}
