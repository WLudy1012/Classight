using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;
using Classight.Contracts;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Classight.SiteAdmin;

internal static class ContributorList
{
    private const string Group = "about:sponsors";
    private sealed record Contribution(Guid? UserId, string Alias, decimal Amount);
    private sealed record Edit(long? Version, Contribution?[]? Items);
    private sealed record Entry(string Name, string? Username, decimal Amount);
    private static readonly JsonSerializerOptions Json = new(JsonDefaults.Options) { Encoder = JavaScriptEncoder.Create(UnicodeRanges.All) };

    public static void Map(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/v1/site/contributors", Read).WithTags("Site");
        var admin = endpoints.MapGroup("/api/v1/admin/contributors").WithTags("Administration").RequireAuthorization("site.settings.read");
        admin.MapGet("", async (AppDbContext db, IConfiguration config, ICurrentUser actor, CancellationToken ct) =>
        {
            var row = await db.Settings.AsNoTracking().SingleOrDefaultAsync(s => s.Group == Group, ct);
            return await AdminView(db, Load(row, config), row?.Version ?? 0, actor, ct);
        });
        admin.MapPut("", Save).RequireAuthorization("site.settings.write");
    }

    private static Contribution[] Load(Setting? row, IConfiguration config) => row is null
        ? config.GetSection("Contributors").Get<Contribution[]>() ?? []
        : JsonSerializer.Deserialize<Contribution[]>(row.Json, Json) ?? [];

    private static async Task<IResult> Read(HttpContext http, IConfiguration config, AppDbContext db, ISiteSettingsReader settings, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers.Vary = "Authorization";
        var row = await db.Settings.AsNoTracking().SingleOrDefaultAsync(s => s.Group == Group, ct);
        var credits = Load(row, config);
        var view = credits.Select(c => new Entry(c.Alias, null, c.Amount)).ToArray();
        if (credits.Length == 0 || (http.User.Identity?.IsAuthenticated != true && !(await settings.Get<SecuritySettings>("security", ct)).ClassInfoPublic))
            return Results.Ok(view);
        var ids = credits.Select(c => c.UserId).OfType<Guid>().ToArray();
        if (ids.Length == 0) return Results.Ok(view);
        var accounts = await db.Users.AsNoTracking()
            .Where(u => ids.Contains(u.Id) && !u.Disabled && !u.Deleted &&
                u.MemberProfile != null && u.MemberProfile.Listed && !u.MemberProfile.Deleted)
            .Select(u => new { u.Id, u.Username, u.RealName }).ToDictionaryAsync(u => u.Id, ct);
        for (var i = 0; i < credits.Length; i++)
            if (credits[i].UserId is Guid id && accounts.TryGetValue(id, out var account))
                view[i] = new(string.IsNullOrWhiteSpace(account.RealName) ? credits[i].Alias : account.RealName, account.Username, credits[i].Amount);
        return Results.Ok(view);
    }

    private static async Task<IResult> AdminView(AppDbContext db, Contribution[] credits, long version, ICurrentUser actor, CancellationToken ct)
    {
        var ids = credits.Select(c => c.UserId).OfType<Guid>().ToArray();
        var accounts = ids.Length > 0 && actor.Can("users.read") ? await db.Users.AsNoTracking()
            .Where(u => ids.Contains(u.Id) && !u.Deleted && !u.Disabled)
            .Select(u => new { u.Id, u.Username, u.RealName, u.DisplayName })
            .ToDictionaryAsync(u => u.Id, ct) : null;
        var items = credits.Select(c =>
        {
            var user = c.UserId is Guid id ? accounts?.GetValueOrDefault(id) : null;
            var name = string.IsNullOrWhiteSpace(user?.RealName) ? user?.DisplayName ?? c.Alias : user.RealName;
            return new { c.UserId, name, username = user?.Username, c.Alias, c.Amount };
        });
        return Results.Ok(new { version, items });
    }

    private static async Task<IResult> Save(Edit input, AppDbContext db, IConfiguration config, ICurrentUser actor, IEventBus events, HttpContext http, CancellationToken ct)
    {
        if (input.Items is not { Length: <= 200 }) throw ApiException.Validation("items", "赞助记录最多 200 条");
        var row = await db.Settings.SingleOrDefaultAsync(s => s.Group == Group, ct);
        Input.Version(http, input.Version, row?.Version ?? 0);
        var before = Load(row, config);
        var linked = new HashSet<Guid>();
        var credits = new Contribution[input.Items.Length];
        for (var i = 0; i < credits.Length; i++)
        {
            var c = input.Items[i] ?? throw ApiException.Validation("items", "赞助记录不能为空");
            var alias = Input.Required(c.Alias, "alias", 40);
            if (alias.Any(char.IsControl)) throw ApiException.Validation("alias", "公开署名不能包含控制字符");
            if (c.Amount is < 0.01m or > 1000000m || decimal.Round(c.Amount, 2) != c.Amount)
                throw ApiException.Validation("amount", "金额应为 0.01 至 1000000 元，最多两位小数");
            if (c.UserId is Guid id && !linked.Add(id)) throw ApiException.Validation("userId", "同一个账号只能绑定一次");
            credits[i] = c with { Alias = alias };
        }

        linked.ExceptWith(before.Select(c => c.UserId).OfType<Guid>());
        if (linked.Count > 0)
        {
            if (!actor.Can("users.read")) throw ApiException.Forbidden();
            var ids = linked.ToArray();
            if (await db.Users.CountAsync(u => ids.Contains(u.Id) && !u.Deleted && !u.Disabled, ct) != ids.Length)
                throw ApiException.Validation("userId", "请选择启用中的账号");
        }

        var json = JsonSerializer.Serialize(credits, Json);
        if (Encoding.UTF8.GetByteCount(json) > 65535) throw ApiException.Validation("items", "赞助记录内容过长，请缩短公开署名");
        if (row is null)
        {
            row = new Setting { Group = Group };
            db.Settings.Add(row);
        }
        row.Json = json;
        await db.SaveChangesAsync(ct);
        static object Summary(Contribution[] entries) => new { count = entries.Length, amount = entries.Sum(c => c.Amount) };
        await events.Publish(new("settings.updated", "Setting", Group, Summary(before), Summary(credits)), ct);
        return await AdminView(db, credits, row.Version, actor, ct);
    }
}
