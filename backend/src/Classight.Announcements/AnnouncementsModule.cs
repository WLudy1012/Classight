using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.Announcements;

public sealed record NoticeWrite(string? Title, string? Body, bool Pinned, long? Version, Guid? ClientId);
public sealed record NoticeStatus(string? Status, long? Version);
public sealed record NoticeView(Guid Id, string Title, string Body, bool Pinned, Guid AuthorId, string AuthorName, DateTimeOffset PublishedAt,
    DateTimeOffset UpdatedAt, string Status, long Version);

public sealed class AnnouncementsModule : IPluginModule
{
    private const string Id = "announcements";
    private const string Path = "/api/v1/plugins/announcements/api/notices";
    public string Name => "Announcements";
    public PluginManifest Manifest => new(Id, "Noticeboard", "Publish and pin announcements for class members", "1.0.0",
        WorkspacePath: Id, Permission: "announcements.read", Icon: "announcement");
    public IEnumerable<PermissionDefinition> DeclarePermissions() =>
        [new("announcements.read", Name, "阅读班级公告"), new("announcements.manage", Name, "发布、编辑、置顶和撤下班级公告")];

    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IManagedPlugin>(new ManagedPlugin(Id, true));
        services.AddPluginDatabase<AnnouncementDatabase>(options => new(options), AnnouncementDatabase.Schema);
        services.AddScoped<NoticeService>();
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var routes = endpoints.MapGroup(Path).RequireAuthorization("announcements.read").WithTags(Name).WithMetadata(new PersonalTokenAccess("announcements.read"));
        routes.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "private,no-store";
            var services = http.RequestServices;
            if (!await services.GetRequiredService<PluginStateStore>().IsEnabled(Id, http.RequestAborted)) throw ApiException.NotFound();
            await services.GetRequiredService<PluginDatabase.Schema<AnnouncementDatabase>>().Ensure(services.GetRequiredService<AnnouncementDatabase>(), http.RequestAborted);
            return await next(context);
        });
        routes.MapGet("", (HttpRequest request, [FromServices] NoticeService service, CancellationToken ct) => service.List(request, ct));
        routes.MapGet("/{id:guid}", (Guid id, [FromServices] NoticeService service, CancellationToken ct) => service.Get(id, ct));
        routes.MapPost("", async ([FromBody] NoticeWrite input, [FromServices] NoticeService service, CancellationToken ct) =>
        {
            var item = await service.Publish(input, ct);
            return Results.Created($"{Path}/{item.Id}", item);
        }).RequireAuthorization("announcements.manage");
        routes.MapPut("/{id:guid}", (Guid id, [FromBody] NoticeWrite input, HttpContext http, [FromServices] NoticeService service, CancellationToken ct) =>
            service.Edit(id, input, http, ct)).RequireAuthorization("announcements.manage");
        routes.MapPatch("/{id:guid}/status", (Guid id, [FromBody] NoticeStatus input, HttpContext http, [FromServices] NoticeService service, CancellationToken ct) =>
            service.ChangeStatus(id, input, http, ct)).RequireAuthorization("announcements.manage");
    }
}

public sealed class NoticeService(AnnouncementDatabase db, AppDbContext users, ICurrentUser current, IClock clock)
{
    private static NoticeView View(Notice item) => new(item.Id, item.Title, item.Body, item.Pinned, item.AuthorId, item.AuthorName,
        DateTimeOffset.FromUnixTimeMilliseconds(item.PublishedAt), DateTimeOffset.FromUnixTimeMilliseconds(item.UpdatedAt),
        item.Withdrawn ? "withdrawn" : "published", item.Version);

    public async Task<Page<NoticeView>> List(HttpRequest request, CancellationToken ct)
    {
        var (page, size) = Input.Paging(request);
        var withdrawn = request.Query["scope"].ToString() switch
        {
            "" or "published" => false,
            "withdrawn" when current.Can("announcements.manage") => true,
            "withdrawn" => throw ApiException.Forbidden(),
            _ => throw ApiException.Validation("scope", "无效的公告范围")
        };
        var query = db.Notices.AsNoTracking().Where(x => x.Withdrawn == withdrawn);
        var term = Input.Optional(request.Query["q"].ToString(), "q", 100)?.ToLowerInvariant();
        if (!string.IsNullOrEmpty(term))
            query = query.Where(x => x.Title.ToLower().Contains(term) || x.Body.ToLower().Contains(term) || x.AuthorName.ToLower().Contains(term));
        var total = await query.CountAsync(ct);
        var ordered = withdrawn ? query.OrderByDescending(x => x.UpdatedAt) : query.OrderByDescending(x => x.Pinned).ThenByDescending(x => x.PublishedAt);
        var items = await ordered.ThenByDescending(x => x.Id).Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new(items.Select(View).ToArray(), total, page, size);
    }

    public async Task<NoticeView> Get(Guid id, CancellationToken ct)
    {
        var query = db.Notices.AsNoTracking().Where(x => x.Id == id);
        if (!current.Can("announcements.manage")) query = query.Where(x => !x.Withdrawn);
        return View(await query.SingleOrDefaultAsync(ct) ?? throw ApiException.NotFound());
    }

    public async Task<NoticeView> Publish(NoticeWrite input, CancellationToken ct)
    {
        var author = current.Id ?? throw ApiException.Forbidden();
        var title = Input.Required(input.Title, "title", 160);
        var body = Input.Required(input.Body, "body", 12000);
        var id = input.ClientId ?? Guid.CreateVersion7();
        if (id == Guid.Empty) throw ApiException.Validation("clientId", "无效的公告编号");
        var previous = db.Notices.AsNoTracking().Where(x => x.Id == id);
        NoticeView Replayed(Notice item) => item.AuthorId == author && item.Title == title && item.Body == body && item.Pinned == input.Pinned && !item.Withdrawn
            ? View(item) : throw ApiException.Conflict();
        if (input.ClientId.HasValue && await previous.SingleOrDefaultAsync(ct) is { } existing) return Replayed(existing);
        var name = await users.Users.AsNoTracking().Where(x => x.Id == author && !x.Disabled && !x.Deleted).Select(x => x.DisplayName).SingleOrDefaultAsync(ct)
            ?? throw ApiException.Forbidden();
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var notice = new Notice { Id = id, AuthorId = author, AuthorName = name, Title = title, Body = body,
            Pinned = input.Pinned, PublishedAt = now, UpdatedAt = now };
        db.Notices.Add(notice);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) when (input.ClientId.HasValue)
        {
            if (await previous.SingleOrDefaultAsync(ct) is { } saved) return Replayed(saved);
            throw;
        }
        return View(notice);
    }

    private async Task<Notice> ForUpdate(Guid id, long? version, HttpContext http, CancellationToken ct)
    {
        var item = await db.Notices.SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        Input.Version(http, version, item.Version);
        return item;
    }

    public async Task<NoticeView> Edit(Guid id, NoticeWrite input, HttpContext http, CancellationToken ct)
    {
        var item = await ForUpdate(id, input.Version, http, ct);
        item.Title = Input.Required(input.Title, "title", 160);
        item.Body = Input.Required(input.Body, "body", 12000);
        item.Pinned = !item.Withdrawn && input.Pinned;
        return await Save(item, ct);
    }

    public async Task<NoticeView> ChangeStatus(Guid id, NoticeStatus input, HttpContext http, CancellationToken ct)
    {
        var item = await ForUpdate(id, input.Version, http, ct);
        var withdrawn = input.Status switch
        {
            "published" => false,
            "withdrawn" => true,
            _ => throw ApiException.Validation("status", "无效的公告状态")
        };
        if (item.Withdrawn == withdrawn) return View(item);
        item.Withdrawn = withdrawn;
        item.Pinned = false;
        if (!withdrawn) item.PublishedAt = clock.UtcNow.ToUnixTimeMilliseconds();
        return await Save(item, ct);
    }

    private async Task<NoticeView> Save(Notice item, CancellationToken ct)
    {
        item.Version++;
        item.UpdatedAt = clock.UtcNow.ToUnixTimeMilliseconds();
        await db.SaveChangesAsync(ct);
        return View(item);
    }
}
