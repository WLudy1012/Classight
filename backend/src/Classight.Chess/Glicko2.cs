namespace Classight.Chess;

/// <summary>
/// Glicko-2 rating system (Mark Glickman), the rating model Lichess uses for its pools.
/// One game against one opponent per update; both players are updated in sequence.
/// </summary>
internal readonly record struct GlickoRating(int Rating, double Deviation, double Volatility, int Games, int Wins, int Losses, int Draws, int Peak);

internal static class Glicko2
{
    private const double Scale = 173.7178;
    private const double Tau = 0.5;
    private const double DefaultRating = 1500;
    private const double DefaultDeviation = 350;
    private const double DefaultVolatility = 0.06;
    private const double MinDeviation = 30;
    private const double MaxDeviation = 350;
    private const double Convergence = 0.000001;

    public static GlickoRating New() => new((int)DefaultRating, DefaultDeviation, DefaultVolatility, 0, 0, 0, 0, (int)DefaultRating);

    /// <summary>Returns the post-game rating for a player. score: 1 win, 0.5 draw, 0 loss.</summary>
    public static GlickoRating Update(GlickoRating player, GlickoRating opponent, double score)
    {
        var mu = (player.Rating - DefaultRating) / Scale;
        var phi = player.Deviation / Scale;
        var muOpponent = (opponent.Rating - DefaultRating) / Scale;
        var phiOpponent = opponent.Deviation / Scale;
        var g = G(phiOpponent);
        var expectation = E(mu, muOpponent, phiOpponent);
        var v = 1.0 / (g * g * expectation * (1 - expectation));
        var delta = v * g * (score - expectation);
        var volatility = NewVolatility(player.Volatility, phi, v, delta);
        var phiStar = Math.Sqrt(phi * phi + volatility * volatility);
        var phiNew = 1.0 / Math.Sqrt(1.0 / (phiStar * phiStar) + 1.0 / v);
        var muNew = mu + phiNew * phiNew * g * (score - expectation);
        var rating = Math.Clamp(DefaultRating + Scale * muNew, 100, 3500);
        var deviation = Math.Clamp(Scale * phiNew, MinDeviation, MaxDeviation);
        // Ratings are stored as integers for display; deviation keeps three decimals.
        var rounded = (int)Math.Round(rating);
        return new GlickoRating(rounded, Math.Round(deviation, 3), Math.Round(volatility, 6),
            player.Games + 1,
            player.Wins + (score > 0.5 ? 1 : 0),
            player.Losses + (score < 0.5 ? 1 : 0),
            player.Draws + (Math.Abs(score - 0.5) < 0.0001 ? 1 : 0),
            Math.Max(player.Peak, rounded));
    }

    private static double G(double phi) => 1.0 / Math.Sqrt(1.0 + 3.0 * phi * phi / (Math.PI * Math.PI));

    private static double E(double mu, double muOpponent, double phiOpponent) =>
        1.0 / (1.0 + Math.Exp(-G(phiOpponent) * (mu - muOpponent)));

    private static double NewVolatility(double sigma, double phi, double v, double delta)
    {
        var a = Math.Log(sigma * sigma);
        double F(double x) => Math.Exp(x) * (delta * delta - phi * phi - v - Math.Exp(x)) / (2 * Math.Pow(phi * phi + v + Math.Exp(x), 2)) - (x - a) / (Tau * Tau);
        var epsilon = Convergence;
        double A, B;
        if (delta * delta > phi * phi + v)
        {
            B = Math.Log(delta * delta - phi * phi - v);
        }
        else
        {
            var k = 1;
            while (F(a - k * Tau) < 0 && k < 100) k++;
            B = a - k * Tau;
        }
        A = a;
        double fA = F(A), fB = F(B);
        while (Math.Abs(B - A) > epsilon)
        {
            var C = A + (A - B) * fA / (fB - fA);
            var fC = F(C);
            if (fC * fB <= 0) { A = B; fA = fB; }
            else { fA /= 2; }
            B = C; fB = fC;
        }
        return Math.Exp(A / 2);
    }
}
