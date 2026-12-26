using System.Text;

namespace Classight.Chess;

internal readonly record struct Move(int From, int To, char Promotion = '\0')
{
    public string Code => Position.Square(From) + Position.Square(To) + (Promotion == '\0' ? "" : Promotion.ToString());
}

internal sealed class Position(char[] board, bool white, string rights, int ep, int halfmoves, int fullmove)
{
    public const string Initial = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    private static readonly (int X, int Y)[] Diagonal = [(1, 1), (1, -1), (-1, 1), (-1, -1)];
    private static readonly (int X, int Y)[] Straight = [(0, 1), (0, -1), (1, 0), (-1, 0)];
    private static readonly (int X, int Y)[] Rays = [..Diagonal, ..Straight];
    private static readonly (int X, int Y)[] Knight = [(1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1)];
    private char[] Board => board;
    public bool White => white;
    public int Halfmoves => halfmoves;
    public char PieceAt(int square) => board[square];
    public int EnPassant => ep;
    public static string Square(int i) => $"{(char)('a' + i % 8)}{1 + i / 8}";
    private static int Index(int x, int y) => x is >= 0 and < 8 && y is >= 0 and < 8 ? 8 * y + x : -1;
    private static char Piece(char kind, bool side) => side ? char.ToUpperInvariant(kind) : kind;

    public static Position Parse(string fen)
    {
        var parts = fen.Split(' ');
        var cells = new char[64];
        var rows = parts[0].Split('/');
        for (var rank = 0; rank < 8; rank++)
        {
            var i = rank * 8;
            foreach (var piece in rows[7 - rank])
                if (char.IsDigit(piece)) i += piece - '0';
                else cells[i++] = piece;
        }
        var target = parts[3] == "-" ? -1 : Index(parts[3][0] - 'a', parts[3][1] - '1');
        return new(cells, parts[1] == "w", parts[2].Trim('-'), target, int.Parse(parts[4]), int.Parse(parts[5]));
    }

    public string Fen()
    {
        var output = new StringBuilder();
        for (var y = 7; y >= 0; y--)
        {
            var empty = 0;
            for (var x = 0; x < 8; x++)
            {
                var c = board[y * 8 + x];
                if (c == 0) { empty++; continue; }
                if (empty > 0) output.Append(empty);
                empty = 0;
                output.Append(c);
            }
            if (empty > 0) output.Append(empty);
            if (y > 0) output.Append('/');
        }
        return $"{output} {(white ? "w" : "b")} {(rights.Length > 0 ? rights : "-")} {(ep < 0 ? "-" : Square(ep))} {halfmoves} {fullmove}";
    }

    public string RepetitionKey(IReadOnlyList<Move> legal)
    {
        var parts = Fen().Split(' ');
        if (ep >= 0 && !legal.Any(m => m.To == ep && char.ToLowerInvariant(board[m.From]) == 'p')) parts[3] = "-";
        return string.Join(' ', parts, 0, 4);
    }

    public bool Check => Attacked(Array.IndexOf(board, Piece('k', white)), !white);

    private bool Attacked(int square, bool byWhite)
    {
        var x = square % 8;
        var y = square / 8;
        bool IsPiece(int target, char kind) => target >= 0 && board[target] == Piece(kind, byWhite);
        var pawnRank = y + (byWhite ? -1 : 1);
        if (IsPiece(Index(x - 1, pawnRank), 'p') || IsPiece(Index(x + 1, pawnRank), 'p')) return true;
        foreach (var (dx, dy) in Knight)
            if (IsPiece(Index(x + dx, y + dy), 'n')) return true;
        foreach (var (dx, dy) in Rays)
        {
            for (var step = 1; ; step++)
            {
                var i = Index(x + dx * step, y + dy * step);
                if (i < 0) break;
                if (board[i] == 0) continue;
                if (IsPiece(i, 'q') || IsPiece(i, dx * dy == 0 ? 'r' : 'b') || step == 1 && IsPiece(i, 'k')) return true;
                break;
            }
        }
        return false;
    }

    public List<Move> Legal()
    {
        var legal = new List<Move>(40);
        foreach (var move in Candidates())
        {
            var next = Apply(move);
            if (!next.Attacked(Array.IndexOf(next.Board, Piece('k', white)), !white)) legal.Add(move);
        }
        return legal;
    }

    private IEnumerable<Move> Candidates()
    {
        for (var from = 0; from < 64; from++)
        {
            var piece = board[from];
            if (piece == 0 || char.IsUpper(piece) != white) continue;
            var kind = char.ToLowerInvariant(piece);
            var x = from % 8;
            var y = from / 8;
            if (kind == 'p')
            {
                var dy = white ? 1 : -1;
                for (var dx = -1; dx <= 1; dx++)
                {
                    var to = Index(x + dx, y + dy);
                    if (to < 0) continue;
                    if (dx == 0 && board[to] != 0) continue;
                    if (dx != 0 && !(board[to] != 0 && char.IsUpper(board[to]) != white || to == ep)) continue;
                    if (y + dy is 0 or 7)
                        foreach (var promote in "qrbn") yield return new(from, to, promote);
                    else yield return new(from, to);
                    if (dx == 0 && y == (white ? 1 : 6) && board[to + 8 * dy] == 0) yield return new(from, to + 8 * dy);
                }
                continue;
            }
            var directions = kind switch { 'n' => Knight, 'b' => Diagonal, 'r' => Straight, _ => Rays };
            foreach (var (dx, dy) in directions)
            {
                for (var step = 1; ; step++)
                {
                    var to = Index(x + dx * step, y + dy * step);
                    if (to < 0 || board[to] != 0 && char.IsUpper(board[to]) == white) break;
                    yield return new(from, to);
                    if (board[to] != 0 || kind is 'n' or 'k') break;
                }
            }
            if (kind != 'k' || from != (white ? 4 : 60) || Check) continue;
            foreach (var kingside in new[] { true, false })
            {
                var step = kingside ? 1 : -1;
                if (!rights.Contains(Piece(kingside ? 'k' : 'q', white))) continue;
                if (board[from + (kingside ? 3 : -4)] != Piece('r', white)) continue;
                if (board[from + step] != 0 || board[from + 2 * step] != 0 || !kingside && board[from - 3] != 0) continue;
                if (!Attacked(from + step, !white)) yield return new(from, from + 2 * step);
            }
        }
    }

    public Position Apply(Move m)
    {
        var cells = (char[])board.Clone();
        var piece = board[m.From];
        var kind = char.ToLowerInvariant(piece);
        cells[m.From] = '\0';
        cells[m.To] = m.Promotion == 0 ? piece : Piece(m.Promotion, white);
        if (kind == 'p' && m.To == ep) cells[m.To + (white ? -8 : 8)] = '\0';
        if (kind == 'k' && Math.Abs(m.From - m.To) == 2)
        {
            var rook = m.From + (m.To > m.From ? 3 : -4);
            cells[(m.From + m.To) / 2] = cells[rook];
            cells[rook] = '\0';
        }
        var castling = rights;
        if (kind == 'k') castling = white ? castling.TrimStart('K', 'Q') : castling.TrimEnd('k', 'q');
        foreach (var square in new[] { m.From, m.To })
            castling = square switch { 0 => castling.Replace("Q", ""), 7 => castling.Replace("K", ""), 56 => castling.Replace("q", ""), 63 => castling.Replace("k", ""), _ => castling };
        var target = kind == 'p' && Math.Abs(m.To - m.From) == 16 ? (m.From + m.To) / 2 : -1;
        return new(cells, !white, castling, target, kind == 'p' || board[m.To] != 0 ? 0 : halfmoves + 1, fullmove + (white ? 0 : 1));
    }

    public bool InsufficientMaterial()
    {
        var count = 0;
        var knight = false;
        var bishopColor = -1;
        for (var i = 0; i < 64; i++)
        {
            switch (char.ToLowerInvariant(board[i]))
            {
                case '\0': case 'k': continue;
                case 'n': knight = true; break;
                case 'b':
                    var squareColor = (i / 8 + i % 8) % 2;
                    if (bishopColor >= 0 && squareColor != bishopColor) return false;
                    bishopColor = squareColor;
                    break;
                default: return false;
            }
            count++;
        }
        return count <= 1 || !knight;
    }
}
