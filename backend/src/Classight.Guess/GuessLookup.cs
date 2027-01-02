using System.Text.Json;

namespace Classight.Guess;

internal sealed record GuessReference(string Source, string Text);

internal sealed partial class GuessJudge
{
    private readonly SemaphoreSlim chemistry = new(1, 1);
    private long nextLookup;

    private async Task<GuessReference?> Search(string mode, string answer, string focus, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(9));
        try
        {
            return mode == "block" ? await Block(answer, timeout.Token) : await Formula(answer, focus, timeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return null; }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or InvalidOperationException or KeyNotFoundException) { return null; }
    }

    private async Task<JsonDocument?> Fetch(string url, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.UserAgent.ParseAdd("Classight/3.3 (educational game; https://hzqj2701.top)");
        using var response = await client.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) return null;
        return JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
    }

    private async Task<GuessReference?> Block(string answer, CancellationToken ct)
    {
        var title = answer.StartsWith("minecraft:", StringComparison.OrdinalIgnoreCase) ? answer[10..] : answer;
        if (title.Length == 0 || title.IndexOfAny(['|', ':', '#']) >= 0) return null;
        var english = title.All(char.IsAscii);
        if (english && title.All(c => !char.IsAsciiLetterUpper(c)))
            title = System.Globalization.CultureInfo.InvariantCulture.TextInfo.ToTitleCase(title.Replace('_', ' '));
        var host = english ? "minecraft.wiki" : "zh.minecraft.wiki";
        using var data = await Fetch($"https://{host}/api.php?action=query&prop=extracts&explaintext=1&exchars=1200&redirects=1&format=json&formatversion=2&titles=" +
            Uri.EscapeDataString(title), ct);
        if (data is null) return null;
        var pages = data.RootElement.GetProperty("query").GetProperty("pages");
        if (pages.GetArrayLength() != 1 || !pages[0].TryGetProperty("extract", out var extract) ||
            extract.GetString() is not { Length: > 15 } text) return null;
        return new(host, text);
    }

    private async Task<GuessReference?> Formula(string answer, string focus, CancellationToken ct)
    {
        var formula = GuessBanks.Normalize("formula", answer);
        if (formula.Length == 0 || (!char.IsAsciiLetterUpper(formula[0]) && formula[0] is not ('(' or '[')) ||
            formula.Any(c => !char.IsAsciiLetterOrDigit(c) && !"()[]·.+-".Contains(c))) return null;
        var lookup = formula.All(char.IsAsciiLetterOrDigit) ? "fastformula" : "name";
        await chemistry.WaitAsync(ct);
        try
        {
            var delay = nextLookup - Environment.TickCount64;
            if (delay > 0) await Task.Delay((int)delay, ct);
            nextLookup = Environment.TickCount64 + 250;
        }
        finally { chemistry.Release(); }
        var operation = focus == "composition" ? "property/MolecularFormula,MolecularWeight,IUPACName" : "description";
        using var data = await Fetch($"https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{lookup}/" +
            Uri.EscapeDataString(formula) + $"/{operation}/JSON?MaxRecords=1", ct);
        if (data is null) return null;
        if (focus == "composition")
        {
            var rows = data.RootElement.GetProperty("PropertyTable").GetProperty("Properties");
            if (rows.GetArrayLength() == 0 || !rows[0].TryGetProperty("MolecularFormula", out _)) return null;
            return new("PubChem", rows[0].GetRawText());
        }
        var entries = data.RootElement.GetProperty("InformationList").GetProperty("Information");
        var text = string.Join("\n", entries.EnumerateArray().SelectMany(row => new[] { "Title", "Description" }
            .Select(name => row.TryGetProperty(name, out var field) ? field.GetString() : null))
            .Where(value => !string.IsNullOrWhiteSpace(value)));
        if (text.Length == 0) return null;
        return new("PubChem", text[..Math.Min(text.Length, 1800)]);
    }
}
