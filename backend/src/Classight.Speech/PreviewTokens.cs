using System.Security.Cryptography;
using System.Text;
using Classight.SharedKernel;
using System.Buffers.Text;

namespace Classight.Speech;

/// <summary>Short-lived HMAC-signed tokens embedded in preview URLs: base64url(payload) "." base64url(signature).</summary>
public sealed class PreviewTokens(IJwtKeyProvider keys, IClock clock)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);
    /// <summary>Courseware preview tickets live longer: a PDF viewer may lazily request later pages while the user is still reading.</summary>
    public static readonly TimeSpan PreviewLifetime = TimeSpan.FromMinutes(30);
    private const string PreviewSubject = "preview";
    private static ApiException Invalid() => new(401, "preview.token_invalid", "预览链接无效或已过期");

    /// <summary>Token for the live-display page: valid only while the entry is speaking and its review is approved.</summary>
    public (string Token, DateTimeOffset ExpiresAt) Create(Guid coursewareId, Guid displayId)
    {
        var expires = clock.UtcNow.Add(Lifetime);
        return (Encode($"{coursewareId:N}.{displayId:N}.{expires.ToUnixTimeSeconds()}"), expires);
    }

    /// <summary>Token for an authenticated user's own courseware preview: does not require the session to be live.</summary>
    public (string Token, DateTimeOffset ExpiresAt) CreatePreview(Guid coursewareId)
    {
        var expires = clock.UtcNow.Add(PreviewLifetime);
        return (Encode($"{coursewareId:N}.{PreviewSubject}.{expires.ToUnixTimeSeconds()}"), expires);
    }

    private string Encode(string text)
    {
        var payload = Encoding.UTF8.GetBytes(text);
        return Base64Url.EncodeToString(payload) + "." + Base64Url.EncodeToString(Sign(payload));
    }

    private (Guid CoursewareId, string Subject) Decode(string? token)
    {
        if (string.IsNullOrEmpty(token) || token.Length > 256) throw Invalid();
        var parts = token.Split('.');
        if (parts.Length != 2) throw Invalid();
        byte[] payload, signature;
        try { payload = Base64Url.DecodeFromChars(parts[0]); signature = Base64Url.DecodeFromChars(parts[1]); } catch (FormatException) { throw Invalid(); }
        if (!CryptographicOperations.FixedTimeEquals(Sign(payload), signature)) throw Invalid();
        var text = Encoding.UTF8.GetString(payload).Split('.');
        if (text.Length != 3 || !Guid.TryParseExact(text[0], "N", out var id) ||
            !long.TryParse(text[2], out var expiry) || expiry <= clock.UtcNow.ToUnixTimeSeconds()) throw Invalid();
        return (id, text[1]);
    }

    public (Guid CoursewareId, Guid DisplayId) Validate(string? token)
    {
        var (id, subject) = Decode(token);
        if (!Guid.TryParseExact(subject, "N", out var displayId) || subject == PreviewSubject) throw Invalid();
        return (id, displayId);
    }

    /// <summary>Accepts both live-display tokens (return the display id) and courseware preview tickets (null).</summary>
    public (Guid CoursewareId, Guid? DisplayId) ValidateAny(string? token)
    {
        var (id, subject) = Decode(token);
        if (subject == PreviewSubject) return (id, null);
        if (subject.Length == 32 && Guid.TryParseExact(subject, "N", out var displayId)) return (id, displayId);
        throw Invalid();
    }

    private byte[] Sign(byte[] payload) => HMACSHA256.HashData(keys.Derive("preview"), payload);
}
