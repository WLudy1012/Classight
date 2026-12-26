using System.Text;
using System.Text.RegularExpressions;

namespace Classight.Chess;

internal sealed class PgnException(string message) : Exception(message);

/// <summary>Portable Game Notation reader that validates every move against the rules engine.</summary>
internal static class Pgn
{
    internal sealed record ParsedGame(
        IReadOnlyDictionary<string, string> Tags, string Moves, string FinalFen, string Result, string? Winner,
        int Plies, string? TimeControl, string? TimeClass, bool Rated, long? PlayedAt, string? GameId, string? Url,
        string WhiteName, string BlackName, int? WhiteElo, int? BlackElo);

    private static readonly Regex Tag = new("^\\[(\\w+)\\s+\"((?:[^\"\\\\]|\\\\.)*)\"\\]", RegexOptions.Multiline | RegexOptions.Compiled);
    private static readonly Regex MoveNumber = new("^\\d+\\.+", RegexOptions.Compiled);

    internal static IReadOnlyList<string> SplitGames(string text)
    {
        text = text.TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
        var matches = Regex.Matches(text, "(?m)^\\[Event\\s");
        if (matches.Count <= 1) return [text];
        var games = new List<string>(matches.Count);
        for (var i = 0; i < matches.Count; i++)
        {
            var start = matches[i].Index;
            var end = i + 1 < matches.Count ? matches[i + 1].Index : text.Length;
            games.Add(text[start..end]);
        }
        return games;
    }

    internal static ParsedGame Parse(string text)
    {
        text = text.TrimStart('\uFEFF', ' ', '\t', '\r', '\n');
        if (string.IsNullOrWhiteSpace(text)) throw new PgnException("PGN 内容为空");
        if (text.Length > 512 * 1024) throw new PgnException("单局 PGN 超过 512 KB 限制");
        var tags = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match match in Tag.Matches(text))
            tags[match.Groups[1].Value] = Regex.Unescape(match.Groups[2].Value);

        var body = Strip(Tag.Replace(text, ""));
        var tokens = body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var position = Position.Parse(Position.Initial);
        var uci = new List<string>(160);
        string? result = null;
        var i = 0;
        for (; i < tokens.Length; i++)
        {
            var token = tokens[i];
            if (token is "1-0" or "0-1" or "1/2-1/2" or "*") { result = token; break; }
            if (token.StartsWith('$') || token.StartsWith('[')) continue;
            if (token.Equals("e.p.", StringComparison.OrdinalIgnoreCase) || token.Equals("e.p", StringComparison.OrdinalIgnoreCase) || token.Equals("ep", StringComparison.OrdinalIgnoreCase)) continue;
            if (token.All(ch => ch is '!' or '?')) continue;
            while (MoveNumber.Match(token) is { Success: true } number && token.Length > number.Length) token = token[number.Length..];
            if (token.Length == 0 || MoveNumber.IsMatch(token)) continue;
            if (token.StartsWith("...")) { token = token.TrimStart('.'); if (token.Length == 0) continue; }
            var legal = position.Legal();
            var played = Match(position, legal, token);
            if (played == default) throw new PgnException($"第 {uci.Count + 1} 步无法识别或不符合规则：{tokens[i]}");
            uci.Add(played.Code);
            position = position.Apply(played);
        }
        if (uci.Count == 0) throw new PgnException("PGN 中没有可用的着法");
        result ??= tags.GetValueOrDefault("Result") ?? "*";
        if (result is "1-0" or "0-1" or "1/2-1/2" or "*") { }
        else result = "*";
        var winner = result == "1-0" ? "white" : result == "0-1" ? "black" : null;
        var date = TagDate(tags);
        var (timeControl, timeClass, rated) = TimeControl(tags);
        var gameId = tags.GetValueOrDefault("GameId") ?? tags.GetValueOrDefault("GameID");
        var url = tags.GetValueOrDefault("Site");
        if (url is not null && !url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) url = null;
        if (gameId is null && url is not null)
        {
            var slash = url.TrimEnd('/').LastIndexOf('/');
            if (slash >= 0 && slash + 1 < url.TrimEnd('/').Length) gameId = url.TrimEnd('/')[(slash + 1)..];
        }
        var whiteName = tags.GetValueOrDefault("White") ?? "White";
        var blackName = tags.GetValueOrDefault("Black") ?? "Black";
        int? whiteElo = int.TryParse(tags.GetValueOrDefault("WhiteElo"), out var we) ? we : null;
        int? blackElo = int.TryParse(tags.GetValueOrDefault("BlackElo"), out var be) ? be : null;
        return new(tags, string.Join(' ', uci), position.Fen(), result, winner, uci.Count, timeControl, timeClass, rated,
            date?.ToUnixTimeMilliseconds(), gameId, url, whiteName.Length > 200 ? whiteName[..200] : whiteName,
            blackName.Length > 200 ? blackName[..200] : blackName, whiteElo, blackElo);
    }

    private static (string? TimeControl, string? TimeClass, bool Rated) TimeControl(IReadOnlyDictionary<string, string> tags)
    {
        var raw = tags.GetValueOrDefault("TimeControl") ?? tags.GetValueOrDefault("TimeControl");
        string? tc = null, timeClass = null;
        if (!string.IsNullOrWhiteSpace(raw))
        {
            // Lichess "300+3"; chess.com archives use "600" or "1/259200"; TimeClass tag often says bullet/blitz/rapid.
            tc = raw.Length <= 32 ? raw : raw[..32];
            if (raw.Contains('/')) tc = "correspondence";
            else if (int.TryParse(raw.Split('+')[0], out var seconds))
                timeClass = seconds < 180 ? "bullet" : seconds < 600 ? "blitz" : seconds < 1800 ? "rapid" : "classical";
        }
        timeClass ??= tags.GetValueOrDefault("TimeClass")?.ToLowerInvariant();
        var eventName = tags.GetValueOrDefault("Event") ?? "";
        var rated = !eventName.StartsWith("casual", StringComparison.OrdinalIgnoreCase)
            && !string.Equals(tags.GetValueOrDefault("Mode"), "casual", StringComparison.OrdinalIgnoreCase);
        return (tc, timeClass, rated);
    }

    private static DateTimeOffset? TagDate(IReadOnlyDictionary<string, string> tags)
    {
        var dateText = tags.GetValueOrDefault("UTCDate") ?? tags.GetValueOrDefault("Date");
        var timeText = tags.GetValueOrDefault("UTCTime") ?? tags.GetValueOrDefault("Time");
        if (dateText is null || !DateTime.TryParseExact(dateText, "yyyy.MM.dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var date)) return null;
        if (timeText is not null && TimeSpan.TryParse(timeText, System.Globalization.CultureInfo.InvariantCulture, out var time)) date += time;
        return new DateTimeOffset(DateTime.SpecifyKind(date, DateTimeKind.Utc));
    }

    /// <summary>Removes comments, variations, NAGs and result annotations, leaving only SAN tokens and result tokens.</summary>
    private static string Strip(string body)
    {
        var output = new StringBuilder(body.Length);
        var brace = 0;
        var variation = 0;
        var lineComment = false;
        for (var i = 0; i < body.Length; i++)
        {
            var c = body[i];
            if (lineComment) { if (c == '\n') lineComment = false; continue; }
            if (brace > 0)
            {
                if (c == '{') brace++;
                else if (c == '}') brace--;
                continue;
            }
            if (variation > 0)
            {
                if (c == '(') variation++;
                else if (c == ')') variation--;
                continue;
            }
            if (c == '{') { brace = 1; continue; }
            if (c == '(') { variation = 1; continue; }
            if (c == ';') { lineComment = true; continue; }
            if (c == '%' && (i == 0 || body[i - 1] is '\n' or '\r')) { lineComment = true; continue; }
            if (c == '$')
            {
                // A NAG such as $1 or $14: skip the whole annotation, not just the '$'.
                while (i + 1 < body.Length && char.IsAsciiDigit(body[i + 1])) i++;
                output.Append(' ');
                continue;
            }
            output.Append(c);
        }
        return output.ToString();
    }

    private static Move Match(Position position, IReadOnlyList<Move> legal, string token)
    {
        var san = Normalize(token);
        if (san.Length == 0) return default;
        foreach (var move in legal)
            if (Normalize(ToSan(position, move, legal)) == san) return move;
        return default;
    }

    private static string Normalize(string san) => san.Replace("0", "O").Replace("=", "").Replace("+", "").Replace("#", "").Replace("!", "").Replace("?", "").Replace("e.p.", "").Replace(" ", "").Trim();

    internal static string ToSan(Position position, Move move, IReadOnlyList<Move> legal)
    {
        var piece = char.ToLowerInvariant(position.PieceAt(move.From));
        var from = Position.Square(move.From);
        var to = Position.Square(move.To);
        var capture = position.PieceAt(move.To) != '\0' || piece == 'p' && move.To == position.EnPassant;
        if (piece == 'k' && Math.Abs(move.From - move.To) == 2) return move.To > move.From ? "O-O" : "O-O-O";
        var text = new StringBuilder();
        if (piece != 'p')
        {
            text.Append(char.ToUpperInvariant(piece));
            var sameKind = legal.Where(m => m.From != move.From && m.To == move.To && char.ToLowerInvariant(position.PieceAt(m.From)) == piece).ToList();
            if (sameKind.Count > 0)
            {
                if (!sameKind.Any(m => m.From % 8 == move.From % 8)) text.Append(from[0]);
                else if (!sameKind.Any(m => m.From / 8 == move.From / 8)) text.Append(from[1]);
                else text.Append(from);
            }
        }
        else if (capture) text.Append(from[0]);
        if (capture) text.Append('x');
        text.Append(to);
        if (piece == 'p' && move.Promotion != '\0') text.Append('=').Append(char.ToUpperInvariant(move.Promotion));
        var next = position.Apply(move);
        if (next.Check) text.Append(next.Legal().Count == 0 ? '#' : '+');
        return text.ToString();
    }
}
