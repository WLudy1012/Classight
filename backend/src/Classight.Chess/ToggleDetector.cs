namespace Classight.Chess;

internal sealed record DecisionSample(int Ply, string Played, string FirstChoice, int Loss, int Gap, bool Top);
internal sealed record TogglePattern(double Fraction, int LongestRun, double LogLikelihoodRatio);
internal sealed record SideReview(IReadOnlyList<DecisionSample> Samples, double? TopRate, double? MeanLoss, TogglePattern? Pattern);

internal static class ToggleDetector
{
    private static readonly double[,] Transition = { { Math.Log(.90), Math.Log(.10) }, { Math.Log(.12), Math.Log(.88) } };

    internal static SideReview Describe(IReadOnlyList<DecisionSample> samples)
    {
        var n = samples.Count;
        if (n == 0) return new(samples, null, null, null);
        return new(samples, Math.Round(samples.Average(s => s.Top ? 1d : 0d), 4),
            Math.Round(samples.Average(s => s.Loss), 1), n >= 8 ? Decode(samples) : null);
    }

    private static TogglePattern Decode(IReadOnlyList<DecisionSample> samples)
    {
        var n = samples.Count;
        var back = new int[n, 2];
        double[] scores = [Math.Log(.85), Math.Log(.15)];
        var baseline = scores[0];
        for (var t = 0; t < n; t++)
        {
            var point = samples[t];
            var loss = Math.Clamp(point.Loss / 100d, 0, 4);
            double[] emit = [-Math.Pow(loss / .55, .85) - Math.Log(.55), -Math.Pow(loss / .09, .85) - Math.Log(.09)];
            if (point.Gap >= 75 && point.Top) { emit[1] += .45; emit[0] -= .25; }
            else if (loss > .80) emit[1] -= 2.50;
            baseline += emit[0] + (t == 0 ? 0 : Transition[0, 0]);
            var next = new double[2];
            for (var state = 0; state < 2; state++)
            {
                if (t == 0) { next[state] = scores[state] + emit[state]; continue; }
                var h = scores[0] + Transition[0, state];
                var e = scores[1] + Transition[1, state];
                back[t, state] = e > h ? 1 : 0;
                next[state] = Math.Max(h, e) + emit[state];
            }
            scores = next;
        }
        var current = scores[1] > scores[0] ? 1 : 0;
        var ratio = Math.Max(0, scores[current] - baseline);
        int count = 0, run = 0, longest = 0;
        for (var t = n - 1; t >= 0; t--)
        {
            count += current;
            run = current == 1 ? run + 1 : 0;
            longest = Math.Max(longest, run);
            current = back[t, current];
        }
        return new(Math.Round((double)count / n, 4), longest, Math.Round(ratio, 3));
    }
}
