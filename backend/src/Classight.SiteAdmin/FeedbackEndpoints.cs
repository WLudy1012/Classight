using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.SiteAdmin;

internal sealed record FeedbackCreate(string? Category, string? Title, string? Body);
internal sealed record FeedbackUpdate(string? Status, string? Reply, long? Version);
internal sealed record FeedbackSummary(Guid Id, Guid AuthorId, string AuthorName, string Category, string Title,
    string Status, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, long Version);
internal sealed record FeedbackReplyView(Guid Id, string AuthorName, string Body, DateTimeOffset CreatedAt);

internal sealed class FeedbackService(FeedbackDatabase store, AppDbContext accounts, ICurrentUser current, IClock clock, IEventBus events)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();

    public async Task<Page<FeedbackSummary>> List(bool admin, HttpRequest request, CancellationToken ct)
    {
        var (page, size) = Input.Paging(request);
        var query = Scope(admin).AsNoTracking();
        var status = request.Query["status"].ToString();
        var category = request.Query["category"].ToString();
        if (status.Length != 0)
        {
            ValidateStatus(status);
            query = query.Where(x => x.Status == status);
        }
        if (category.Length != 0)
        {
            ValidateCategory(category);
            query = query.Where(x => x.Category == category);
        }
        var total = await query.CountAsync(ct);
        var items = await query.OrderByDescending(x => x.UpdatedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new(items.Select(Summary).ToArray(), total, page, size);
    }

    public async Task<object> Read(Guid id, bool admin, CancellationToken ct)
    {
        var item = await Scope(admin).AsNoTracking().Include(x => x.Replies).SingleOrDefaultAsync(x => x.Id == id, ct)
            ?? throw ApiException.NotFound();
        return Detail(item);
    }

    public async Task<IResult> Submit(FeedbackCreate request, CancellationToken ct)
    {
        ValidateCategory(request.Category);
        var authorId = Me;
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var item = new FeedbackItem
        {
            AuthorId = authorId,
            Category = request.Category!,
            Title = Input.Required(request.Title, "title", 120),
            Body = Input.Required(request.Body, "body", 4000),
            AuthorName = await ActiveName(authorId, ct),
            CreatedAt = now,
            UpdatedAt = now,
        };
        store.Items.Add(item);
        await store.SaveChangesAsync(ct);
        return Results.Created($"/api/v1/me/feedback/{item.Id}", Detail(item));
    }

    public async Task<object> Update(Guid id, FeedbackUpdate request, HttpContext http, CancellationToken ct)
    {
        ValidateStatus(request.Status);
        var reply = Input.Optional(request.Reply, "reply", 4000);
        var item = await store.Items.Include(x => x.Replies).SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        Input.Version(http, request.Version, item.Version);
        if (item.Status == request.Status && string.IsNullOrEmpty(reply)) return Detail(item);

        var previousStatus = item.Status;
        item.Status = request.Status!;
        item.Version++;
        item.UpdatedAt = clock.UtcNow.ToUnixTimeMilliseconds();
        FeedbackReply? added = null;
        if (!string.IsNullOrEmpty(reply))
        {
            added = new()
            {
                FeedbackId = item.Id,
                AuthorName = await ActiveName(Me, ct),
                Body = reply,
                CreatedAt = item.UpdatedAt,
                FeedbackVersion = item.Version,
            };
            item.Replies.Add(added);
        }
        await store.SaveChangesAsync(ct);
        await events.Publish(new("feedback.updated", "Feedback", id.ToString(), new { Status = previousStatus }, new { item.Status, ReplyId = added?.Id }), ct);
        return Detail(item);
    }

    private IQueryable<FeedbackItem> Scope(bool admin)
    {
        if (admin) return store.Items;
        var author = Me;
        return store.Items.Where(x => x.AuthorId == author);
    }

    private async Task<string> ActiveName(Guid id, CancellationToken ct) => await accounts.Users.AsNoTracking()
        .Where(x => x.Id == id && !x.Deleted && !x.Disabled).Select(x => x.DisplayName).SingleOrDefaultAsync(ct) ?? throw ApiException.Forbidden();

    private static void ValidateCategory(string? value)
    {
        if (value is not ("bug" or "feature" or "other")) throw ApiException.Validation("category", "请选择有效的反馈类别");
    }

    private static void ValidateStatus(string? value)
    {
        if (value is not ("new" or "in_progress" or "resolved" or "closed")) throw ApiException.Validation("status", "请选择有效的处理状态");
    }

    private static FeedbackSummary Summary(FeedbackItem item) => new(item.Id, item.AuthorId, item.AuthorName, item.Category,
        item.Title, item.Status, DateTimeOffset.FromUnixTimeMilliseconds(item.CreatedAt), DateTimeOffset.FromUnixTimeMilliseconds(item.UpdatedAt), item.Version);

    private static object Detail(FeedbackItem item)
    {
        var info = Summary(item);
        return new
        {
            info.Id, info.AuthorId, info.AuthorName, info.Category, info.Title, info.Status, info.CreatedAt, info.UpdatedAt, info.Version,
            item.Body,
            Replies = item.Replies.OrderBy(x => x.FeedbackVersion).Select(x => new FeedbackReplyView(x.Id, x.AuthorName, x.Body, DateTimeOffset.FromUnixTimeMilliseconds(x.CreatedAt))).ToArray(),
        };
    }
}

internal static class FeedbackEndpoints
{
    internal const string Permission = "feedback.manage";

    internal static void Map(IEndpointRouteBuilder endpoints)
    {
        var mine = endpoints.MapGroup("/api/v1/me/feedback").RequireAuthorization().WithTags("Feedback").AddEndpointFilter(Prepare);
        mine.MapGet("", (FeedbackService feedback, HttpRequest request, CancellationToken ct) => feedback.List(false, request, ct));
        mine.MapPost("", (FeedbackCreate request, FeedbackService feedback, CancellationToken ct) => feedback.Submit(request, ct));
        mine.MapGet("/{id:guid}", (Guid id, FeedbackService feedback, CancellationToken ct) => feedback.Read(id, false, ct));

        var admin = endpoints.MapGroup("/api/v1/admin/feedback").RequireAuthorization(Permission).WithTags("Feedback").AddEndpointFilter(Prepare);
        admin.MapGet("", (FeedbackService feedback, HttpRequest request, CancellationToken ct) => feedback.List(true, request, ct));
        admin.MapGet("/{id:guid}", (Guid id, FeedbackService feedback, CancellationToken ct) => feedback.Read(id, true, ct));
        admin.MapPatch("/{id:guid}", (Guid id, FeedbackUpdate request, FeedbackService feedback, HttpContext http, CancellationToken ct) => feedback.Update(id, request, http, ct));
    }

    private static async ValueTask<object?> Prepare(EndpointFilterInvocationContext invocation, EndpointFilterDelegate next)
    {
        var http = invocation.HttpContext;
        http.Response.Headers.CacheControl = "private,no-store";
        var services = http.RequestServices;
        await services.GetRequiredService<PluginDatabase.Schema<FeedbackDatabase>>().Ensure(services.GetRequiredService<FeedbackDatabase>(), http.RequestAborted);
        return await next(invocation);
    }
}
