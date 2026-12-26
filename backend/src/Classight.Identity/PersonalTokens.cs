using System.Security.Claims;
using System.Security.Cryptography;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace Classight.Identity;

public sealed record PersonalTokenRequest(string? Name, string[]? Scopes, DateTimeOffset? ExpiresAt);
public sealed record PersonalTokenView(Guid Id, string Name, string[] Scopes, DateTimeOffset CreatedAt, DateTimeOffset? ExpiresAt, DateTimeOffset? LastUsedAt);

public sealed class PersonalTokens(PersonalTokenDatabase db, PluginDatabase.Schema<PersonalTokenDatabase> schema, AppDbContext accounts,
    IClock clock, ICurrentUser current, IDistributedLock locks, IEventBus events, EndpointDataSource endpoints)
{
    public const string Prefix = "clpat_";
    private Guid Owner => current.Id ?? throw ApiException.Forbidden();
    private static string NewSecret() => Prefix + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
    private static DateTimeOffset? Date(long? value) => value.HasValue ? DateTimeOffset.FromUnixTimeMilliseconds(value.Value) : null;
    private static PersonalTokenView View(PersonalToken token) => new(token.Id, token.Name, token.ScopeList.Split(' '),
        DateTimeOffset.FromUnixTimeMilliseconds(token.Created), Date(token.Expires), Date(token.LastUsed));

    private Dictionary<string, string[]> Available(User user)
    {
        var granted = IdentityService.Permissions(user).Append("profile.read").ToHashSet(StringComparer.Ordinal);
        var requirements = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var endpoint in endpoints.Endpoints)
        {
            var access = endpoint.Metadata.GetOrderedMetadata<PersonalTokenAccess>();
            if (access.Count == 0) continue;
            var scope = access[^1].Scope;
            if (!requirements.TryGetValue(scope, out var required)) requirements[scope] = required = [];
            required.UnionWith(access.Select(rule => rule.Scope).Where(name => name != scope));
        }
        return requirements.Where(pair => granted.Contains(pair.Key) && pair.Value.IsSubsetOf(granted))
            .ToDictionary(pair => pair.Key, pair => pair.Value.Order().ToArray());
    }
    private Task<User?> User(Guid id, CancellationToken ct) => accounts.Users.AsNoTracking().Include(x => x.UserRoles).ThenInclude(x => x.Role)
        .SingleOrDefaultAsync(x => x.Id == id && !x.Disabled && !x.Deleted, ct);

    public static void Map(RouteGroupBuilder me)
    {
        var routes = me.MapGroup("/tokens");
        routes.AddEndpointFilter(async (ctx, next) =>
        {
            ctx.HttpContext.Response.Headers.CacheControl = "private, no-store";
            return await next(ctx);
        });
        routes.MapGet("", (PersonalTokens service, CancellationToken ct) => service.List(ct));
        routes.MapGet("/{id:guid}", async (Guid id, PersonalTokens service, CancellationToken ct) => View(await service.Owned(id, ct)));
        routes.MapPost("", (PersonalTokenRequest input, PersonalTokens service, CancellationToken ct) => service.Create(input, ct));
        routes.MapPost("/{id:guid}/rotate", (Guid id, PersonalTokens service, CancellationToken ct) => service.Rotate(id, ct));
        routes.MapDelete("/{id:guid}", (Guid id, PersonalTokens service, CancellationToken ct) => service.Revoke(id, ct));
    }

    private async Task<object> List(CancellationToken ct)
    {
        await schema.Ensure(db, ct);
        var owner = await User(Owner, ct) ?? throw ApiException.Forbidden();
        var rows = await db.Tokens.AsNoTracking().Where(x => x.OwnerId == Owner).OrderByDescending(x => x.Created).ToListAsync(ct);
        var scopeRequirements = Available(owner);
        return new { availableScopes = scopeRequirements.Keys.Order(), scopeRequirements, tokens = rows.Select(View) };
    }

    private async Task<IResult> Create(PersonalTokenRequest input, CancellationToken ct)
    {
        var name = Input.Required(input.Name, "name", 80);
        var scopes = input.Scopes?.Distinct().Order().ToArray() ?? [];
        var owner = await User(Owner, ct) ?? throw ApiException.Forbidden();
        var available = Available(owner);
        if (scopes.Length == 0 || scopes.Except(available.Keys).Any())
            throw ApiException.Validation("scopes", "请选择账户拥有的访问范围");
        foreach (var scope in scopes)
            if (available[scope].Except(scopes).FirstOrDefault() is { } required)
                throw ApiException.Validation("scopes", $"使用 {scope} 还需选择 {required}");
        if (input.ExpiresAt <= clock.UtcNow) throw ApiException.Validation("expiresAt", "有效期必须在未来");
        await schema.Ensure(db, ct);
        await using var lease = await locks.Acquire($"personal-tokens:{Owner:N}", ct);
        if (await db.Tokens.CountAsync(x => x.OwnerId == Owner, ct) >= 32) throw ApiException.Conflict("请先撤销不再使用的令牌");
        var secret = NewSecret();
        var row = new PersonalToken { OwnerId = Owner, Name = name, Hash = IdentityService.Hash(secret),
            ScopeList = string.Join(' ', scopes), Created = clock.UtcNow.ToUnixTimeMilliseconds(), Expires = input.ExpiresAt?.ToUnixTimeMilliseconds() };
        db.Tokens.Add(row);
        await db.SaveChangesAsync(ct);
        await Audit("created", row, ct);
        return Results.Created($"/api/v1/me/tokens/{row.Id}", new { token = View(row), secret });
    }

    private async Task<PersonalToken> Owned(Guid id, CancellationToken ct)
    {
        await schema.Ensure(db, ct);
        return await db.Tokens.SingleOrDefaultAsync(x => x.Id == id && x.OwnerId == Owner, ct) ?? throw ApiException.NotFound();
    }

    private async Task<IResult> Rotate(Guid id, CancellationToken ct)
    {
        var row = await Owned(id, ct);
        if (row.Expires <= clock.UtcNow.ToUnixTimeMilliseconds()) throw ApiException.Conflict("令牌已过期，请重新创建");
        var secret = NewSecret();
        row.Hash = IdentityService.Hash(secret);
        row.LastUsed = null;
        await db.SaveChangesAsync(ct);
        await Audit("rotated", row, ct);
        return Results.Ok(new { token = View(row), secret });
    }

    private async Task<IResult> Revoke(Guid id, CancellationToken ct)
    {
        var row = await Owned(id, ct);
        db.Tokens.Remove(row);
        await db.SaveChangesAsync(ct);
        await Audit("revoked", row, ct);
        return Results.NoContent();
    }

    private Task Audit(string action, PersonalToken row, CancellationToken ct) =>
        events.Publish(new($"personal_token.{action}", "PersonalToken", row.Id.ToString(), null, new { row.Name, row.ScopeList }), ct);

    public async Task<ClaimsPrincipal?> Authenticate(string secret, CancellationToken ct)
    {
        if (secret.Length != Prefix.Length + 64 || !secret.StartsWith(Prefix, StringComparison.Ordinal)) return null;
        await schema.Ensure(db, ct);
        var hash = IdentityService.Hash(secret);
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var row = await db.Tokens.AsNoTracking().SingleOrDefaultAsync(x => x.Hash == hash && (x.Expires == null || x.Expires > now), ct);
        if (row is null || await User(row.OwnerId, ct) is not { } user) return null;
        var claims = new ClaimsIdentity("PersonalToken");
        claims.AddClaim(new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()));
        claims.AddClaim(new Claim(ClaimTypes.Name, user.Username));
        claims.AddClaims(row.ScopeList.Split(' ').Intersect(IdentityService.Permissions(user).Append("profile.read"))
            .Select(s => new Claim("permission", s)));
        if (row.LastUsed is null || row.LastUsed < now - 300_000)
            await db.Tokens.Where(x => x.Id == row.Id && x.Hash == hash && (x.LastUsed == null || x.LastUsed < now - 300_000))
                .ExecuteUpdateAsync(set => set.SetProperty(x => x.LastUsed, now), ct);
        return new ClaimsPrincipal(claims);
    }
}
