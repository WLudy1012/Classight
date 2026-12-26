using System.Text;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;

namespace Classight.Identity;

internal sealed class PersonalSpace
{
    public Guid UserId { get; set; }
    public string Mode { get; set; } = "template";
    public string Template { get; set; } = "notebook";
    public string Title { get; set; } = "";
    public string Intro { get; set; } = "";
    public string? Html { get; set; }
    public string? Destination { get; set; }
    public bool IsPublic { get; set; }
    public long Version { get; set; }
}

internal sealed class PersonalSpaceDatabase(DbContextOptions<PersonalSpaceDatabase> options) : DbContext(options)
{
    public DbSet<PersonalSpace> Spaces => Set<PersonalSpace>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        var space = model.Entity<PersonalSpace>().ToTable("classight_personal_spaces");
        space.HasKey(x => x.UserId);
        space.Property(x => x.UserId).HasConversion<string>().ValueGeneratedNever();
        space.Property(x => x.Version).IsConcurrencyToken();
    }

    public static string[] Schema(string? provider)
    {
        const string sql = """
            CREATE TABLE IF NOT EXISTS classight_personal_spaces (
                "UserId" VARCHAR(36) NOT NULL PRIMARY KEY,
                "Mode" VARCHAR(16) NOT NULL,
                "Template" VARCHAR(16) NOT NULL,
                "Title" VARCHAR(100) NOT NULL,
                "Intro" VARCHAR(2000) NOT NULL,
                "Html" TEXT NULL,
                "Destination" VARCHAR(2048) NULL,
                "IsPublic" BOOLEAN NOT NULL,
                "Version" BIGINT NOT NULL
            )
            """;
        return provider == "Pomelo.EntityFrameworkCore.MySql"
            ? [sql.Replace('"', '`').Replace("TEXT NULL", "MEDIUMTEXT NULL", StringComparison.Ordinal) + " DEFAULT CHARSET=utf8mb4"]
            : [sql];
    }
}

internal sealed record PersonalSpaceRequest(string? Mode, string? Template, string? Title, string? Intro, string? Html, string? Destination, bool IsPublic, long? Version);

internal sealed class PersonalSpaceService(AppDbContext accounts, PersonalSpaceDatabase db, PluginDatabase.Schema<PersonalSpaceDatabase> schema, ICurrentUser current)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();

    public Task<object> Mine(CancellationToken ct) => Read(Me, ct);

    /// <summary>
    /// Directory of spaces their owners chose to publish. Only identity, presentation and
    /// the public summary are exposed; page content stays behind the share link.
    /// </summary>
    public async Task<object[]> Directory(string? query, int limit, CancellationToken ct)
    {
        if (limit is < 1 or > 100) limit = 60;
        await schema.Ensure(db, ct);
        var spaces = await db.Spaces.AsNoTracking().Where(x => x.IsPublic).ToListAsync(ct);
        var ids = spaces.Select(x => x.UserId).ToArray();
        var owners = await accounts.Users.AsNoTracking()
            .Where(x => ids.Contains(x.Id) && !x.Deleted && !x.Disabled)
            .Select(x => new { x.Id, x.Username, x.DisplayName })
            .ToDictionaryAsync(x => x.Id, ct);
        var term = query?.Trim();
        var items = spaces
            .Where(x => owners.ContainsKey(x.UserId))
            .Select(x => new { x.UserId, Username = owners[x.UserId].Username, DisplayName = owners[x.UserId].DisplayName, x.Title, x.Intro, x.Mode, x.Template, x.Version })
            .Where(x => string.IsNullOrEmpty(term)
                || x.Username.Contains(term, StringComparison.OrdinalIgnoreCase)
                || x.DisplayName.Contains(term, StringComparison.OrdinalIgnoreCase)
                || x.Title.Contains(term, StringComparison.OrdinalIgnoreCase))
            .OrderBy(x => x.DisplayName, StringComparer.CurrentCulture)
            .Take(limit)
            .ToArray();
        return items.Cast<object>().ToArray();
    }

    public async Task<object> Read(Guid id, CancellationToken ct)
    {
        var owner = await ActiveOwner(x => x.Id == id, ct);
        await schema.Ensure(db, ct);
        var space = await db.Spaces.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == id, ct);
        if (id != current.Id && space?.IsPublic != true) throw ApiException.NotFound();
        return View(space ?? new PersonalSpace { UserId = id }, owner);
    }

    /// <summary>Public pages are addressed by account name: /spaces/{username}.</summary>
    public async Task<object> ReadByUsername(string username, CancellationToken ct)
    {
        var key = username.Trim().ToUpperInvariant();
        var owner = await ActiveOwner(x => x.NormalizedUsername == key, ct);
        await schema.Ensure(db, ct);
        var space = await db.Spaces.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == owner.Id, ct);
        if (owner.Id != current.Id && space?.IsPublic != true) throw ApiException.NotFound();
        return View(space ?? new PersonalSpace { UserId = owner.Id }, owner);
    }

    public async Task<object> Save(PersonalSpaceRequest input, HttpContext http, CancellationToken ct)
    {
        var id = Me;
        var owner = await ActiveOwner(x => x.Id == id, ct);
        var mode = input.Mode is "template" or "html" or "link" ? input.Mode : throw ApiException.Validation("mode", "请选择个人空间展示方式");
        var template = input.Template is "notebook" or "poster" ? input.Template : throw ApiException.Validation("template", "请选择有效的个人空间模板");
        var title = Input.Optional(input.Title, "title", 100) ?? "";
        var intro = Input.Optional(input.Intro, "intro", 2000) ?? "";
        var html = input.Html;
        if (mode == "html" && (string.IsNullOrWhiteSpace(html) || Encoding.UTF8.GetByteCount(html) > 1024 * 1024 || html.Contains('\0')))
            throw ApiException.Validation("html", "请选择不超过 1 MB 的 UTF-8 HTML 文件");
        string? destination = null;
        if (mode == "link")
        {
            var url = Input.Required(input.Destination, "destination", 2048);
            if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed) || parsed.Scheme is not ("https" or "http") || string.IsNullOrEmpty(parsed.Host) || !string.IsNullOrEmpty(parsed.UserInfo) || parsed.AbsoluteUri.Length > 2048)
                throw ApiException.Validation("destination", "请输入有效的 HTTP 或 HTTPS 网址");
            destination = parsed.AbsoluteUri;
        }

        await schema.Ensure(db, ct);
        var space = await db.Spaces.SingleOrDefaultAsync(x => x.UserId == id, ct);
        Input.Version(http, input.Version, space?.Version ?? 0);
        if (space is null)
        {
            space = new PersonalSpace { UserId = id };
            db.Spaces.Add(space);
        }
        space.Mode = mode;
        space.Template = template;
        space.Title = title;
        space.Intro = intro;
        space.Html = mode == "html" ? html : null;
        space.Destination = destination;
        space.IsPublic = input.IsPublic;
        space.Version++;
        await db.SaveChangesAsync(ct);
        return View(space, owner);
    }

    private sealed record Owner(Guid Id, string Username, string DisplayName);

    private async Task<Owner> ActiveOwner(System.Linq.Expressions.Expression<Func<Classight.Platform.User, bool>> match, CancellationToken ct) =>
        await accounts.Users.AsNoTracking().Where(match).Where(x => !x.Deleted && !x.Disabled)
            .Select(x => new Owner(x.Id, x.Username, x.DisplayName)).SingleOrDefaultAsync(ct) ?? throw ApiException.NotFound();

    private static object View(PersonalSpace space, Owner owner) => new
    {
        space.UserId, owner.Username, owner.DisplayName, space.Mode, space.Template, space.Title, space.Intro, space.Html, space.Destination, space.IsPublic, space.Version
    };
}

internal static class PersonalSpaceEndpoints
{
    internal static void Map(IEndpointRouteBuilder endpoints, RouteGroupBuilder me)
    {
        var ownSpace = me.MapGroup("/space").AddEndpointFilter(NoStore);
        ownSpace.MapGet("", (PersonalSpaceService service, CancellationToken ct) => service.Mine(ct));
        ownSpace.MapPut("", (PersonalSpaceRequest request, PersonalSpaceService service, HttpContext http, CancellationToken ct) => service.Save(request, http, ct));
        // Account names are the canonical public address; GUID links from older releases keep working. One route
        // handles both so a username that happens to look like a GUID is not shadowed by the legacy handler.
        endpoints.MapGet("/api/v1/spaces/{key}", async (string key, PersonalSpaceService service, CancellationToken ct) =>
        {
            try { return await service.ReadByUsername(key, ct); }
            catch (ApiException notFound) when (notFound.Status == 404 && Guid.TryParse(key, out var id))
            {
                return await service.Read(id, ct);
            }
        }).WithTags("Personal spaces").AddEndpointFilter(NoStore);
        endpoints.MapGet("/api/v1/spaces", (string? q, int? limit, PersonalSpaceService service, CancellationToken ct) => service.Directory(q, limit ?? 60, ct))
            .RequireAuthorization().WithTags("Personal spaces").AddEndpointFilter(NoStore);
    }

    private static ValueTask<object?> NoStore(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        context.HttpContext.Response.Headers.CacheControl = "private,no-store";
        return next(context);
    }
}
