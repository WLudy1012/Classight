using Classight.Contracts;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Classight.Blog;

public sealed record BlogWrite(string? Title, string? Summary, string? Body, bool Published, long? Version, string? Format);
public sealed record ArticleSummary(Guid Id, Guid AuthorId, string AuthorName, string Title, string Summary, DateTimeOffset UpdatedAt, DateTimeOffset? PublishedAt, long Version);
public sealed record Article(ArticleSummary Info, string Body, string Format, BlogAttachmentView[] Attachments);
public sealed record BlogAttachmentView(Guid Id, string Name, string ContentType, long Size);

public sealed class BlogModule : IPluginModule
{
    private const string Id = "blog";
    public string Name => "Blog";
    public PluginManifest Manifest => new(Id, "Class blog", "Class articles, comments and personal drafts", "1.3.0", WorkspacePath: Id, Permission: "blog.read", Icon: "file");
    public IEnumerable<PermissionDefinition> DeclarePermissions() =>
        [new("blog.read", Name, "阅读班级博客和评论"), new("blog.write", Name, "撰写和发布自己的文章"),
         new("blog.comment", Name, "评论已发布的文章"), new("blog.moderate", Name, "移除班级博客文章和评论")];

    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IManagedPlugin>(new ManagedPlugin(Id, true));
        services.AddPluginDatabase<BlogDatabase>(options => new(options), BlogDatabase.Schema);
        services.AddScoped<BlogService>();
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var routes = endpoints.MapGroup("/api/v1/plugins/blog/api/posts").RequireAuthorization("blog.read").WithTags("Blog").WithMetadata(new PersonalTokenAccess("blog.read"));
        routes.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "private,no-store";
            var services = http.RequestServices;
            if (!await services.GetRequiredService<PluginStateStore>().IsEnabled(Id, http.RequestAborted)) throw ApiException.NotFound();
            await services.GetRequiredService<PluginDatabase.Schema<BlogDatabase>>().Ensure(services.GetRequiredService<BlogDatabase>(), http.RequestAborted);
            return await next(context);
        });
        routes.MapGet("", ([FromServices] BlogService blog, HttpRequest request, CancellationToken ct) => blog.List(request, ct));
        routes.MapGet("/{id:guid}", (Guid id, [FromServices] BlogService blog, CancellationToken ct) => blog.Read(id, ct));
        routes.MapGet("/{id:guid}/comments", (Guid id, [FromServices] BlogService blog, HttpRequest request, CancellationToken ct) => blog.ListComments(id, request, ct));
        routes.MapPost("/{id:guid}/comments", async (Guid id, [FromBody] BlogCommentWrite input, [FromServices] BlogService blog, CancellationToken ct) =>
        {
            var comment = await blog.AddComment(id, input, ct);
            return Results.Created($"/api/v1/plugins/blog/api/posts/{id}/comments/{comment.Id}", comment);
        }).WithMetadata(new PersonalTokenAccess("blog.comment", true)).RequireAuthorization("blog.comment");
        routes.MapDelete("/{id:guid}/comments/{commentId:guid}", async (Guid id, Guid commentId, [FromServices] BlogService blog, CancellationToken ct) =>
        {
            await blog.DeleteComment(id, commentId, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("blog.comment", true));
        routes.MapPost("", async ([FromBody] BlogWrite input, [FromServices] BlogService blog, HttpContext http, CancellationToken ct) =>
        {
            var article = await blog.Save(null, input, http, ct);
            return Results.Created($"/api/v1/plugins/blog/api/posts/{article.Info.Id}", article);
        }).WithMetadata(new PersonalTokenAccess("blog.write", true)).RequireAuthorization("blog.write");
        routes.MapPut("/{id:guid}", (Guid id, [FromBody] BlogWrite input, [FromServices] BlogService blog, HttpContext http, CancellationToken ct) => blog.Save(id, input, http, ct)).WithMetadata(new PersonalTokenAccess("blog.write", true)).RequireAuthorization("blog.write");
        routes.MapPost("/{id:guid}/attachments", async (Guid id, [FromServices] BlogService blog, HttpContext http, CancellationToken ct) =>
        {
            var media = await blog.Upload(id, http, ct);
            return Results.Created($"/api/v1/plugins/blog/api/posts/{id}/attachments/{media.Id}", media);
        }).WithMetadata(new PersonalTokenAccess("blog.write", true)).RequireAuthorization("blog.write").Accepts<IFormFile>("multipart/form-data");
        routes.MapGet("/{id:guid}/attachments/{attachmentId:guid}", (Guid id, Guid attachmentId, [FromServices] BlogService blog, HttpContext http, CancellationToken ct) => blog.Media(id, attachmentId, http, ct));
        routes.MapDelete("/{id:guid}/attachments/{attachmentId:guid}", async (Guid id, Guid attachmentId, [FromServices] BlogService blog, CancellationToken ct) =>
        {
            await blog.RemoveAttachment(id, attachmentId, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("blog.write", true)).RequireAuthorization("blog.write");
        routes.MapDelete("/{id:guid}", async (Guid id, long? version, [FromServices] BlogService blog, HttpContext http, CancellationToken ct) =>
        {
            await blog.Delete(id, version, http, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("blog.write", true));
    }
}

public sealed partial class BlogService(BlogDatabase blog, AppDbContext users, ICurrentUser current, IClock clock, IEventBus events,
    IMediaStorage storage, ISiteSettingsReader settings, IDistributedLock locks, ILogger<BlogService> logger)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();
    private static string PostLock(Guid id) => $"blog:post:{id:N}";
    private static ArticleSummary Summary(BlogPost item) => new(item.Id, item.AuthorId, item.AuthorName, item.Title, item.Summary,
        DateTimeOffset.FromUnixTimeMilliseconds(item.UpdatedAt), item.PublishedAt is long published ? DateTimeOffset.FromUnixTimeMilliseconds(published) : null, item.Version);

    public async Task<Page<ArticleSummary>> List(HttpRequest request, CancellationToken ct)
    {
        var (page, size) = Input.Paging(request);
        var mine = request.Query["scope"].ToString() switch
        {
            "" or "published" => false,
            "mine" => true,
            _ => throw ApiException.Validation("scope", "无效的文章范围")
        };
        var search = Input.Optional(request.Query["q"].ToString(), "q", 100);
        var query = blog.Posts.AsNoTracking();
        if (mine) query = query.Where(x => x.AuthorId == Me);
        else query = query.Where(x => x.PublishedAt != null);
        if (!string.IsNullOrEmpty(search))
        {
            var term = search.ToLowerInvariant();
            query = query.Where(x => x.Title.ToLower().Contains(term) || x.Summary.ToLower().Contains(term));
        }
        var total = await query.CountAsync(ct);
        var items = await (mine ? query.OrderByDescending(x => x.UpdatedAt) : query.OrderByDescending(x => x.PublishedAt))
            .ThenByDescending(x => x.Id).Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new(items.Select(Summary).ToArray(), total, page, size);
    }

    private async Task<BlogPost> Find(Guid id, CancellationToken ct)
    {
        var item = await blog.Posts.SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        if (item.PublishedAt is null && item.AuthorId != Me) throw ApiException.NotFound();
        return item;
    }

    public async Task<Article> Read(Guid id, CancellationToken ct)
    {
        var item = await Find(id, ct);
        var format = await blog.Formats.FindAsync([id], ct);
        return await Detail(item, format?.Format ?? "text", ct);
    }

    private async Task<Article> Detail(BlogPost item, string format, CancellationToken ct)
    {
        var attachments = await blog.Attachments.AsNoTracking().Where(x => x.PostId == item.Id).OrderBy(x => x.Id)
            .Select(x => new BlogAttachmentView(x.Id, x.Name, x.ContentType, x.Size)).ToArrayAsync(ct);
        return new(Summary(item), item.Body, format, attachments);
    }

    public async Task<Article> Save(Guid? id, BlogWrite input, HttpContext http, CancellationToken ct)
    {
        if (input.Format is not (null or "text" or "markdown" or "html")) throw ApiException.Validation("format", "不支持的文章格式");
        await using var lease = id is Guid postId ? await locks.Acquire(PostLock(postId), ct) : null;
        var updated = clock.UtcNow.ToUnixTimeMilliseconds();
        BlogPost item;
        BlogPostFormat? format = null;
        if (id is Guid existing)
        {
            item = await Find(existing, ct);
            if (item.AuthorId != Me) throw ApiException.Forbidden();
            Input.Version(http, input.Version, item.Version);
            item.Version++;
            format = await blog.Formats.FindAsync([existing], ct);
        }
        else
        {
            var name = await users.Users.AsNoTracking().Where(x => x.Id == Me && !x.Disabled && !x.Deleted).Select(x => x.DisplayName).SingleOrDefaultAsync(ct) ?? throw ApiException.Forbidden();
            item = new() { AuthorId = Me, AuthorName = name };
            blog.Posts.Add(item);
        }
        item.Title = Input.Required(input.Title, "title", 160);
        item.Summary = Input.Optional(input.Summary, "summary", 280) ?? "";
        item.Body = Input.Optional(input.Body, "body", 16_000) ?? "";
        if (input.Published && item.Body.Length == 0 && (id is null || !await blog.Attachments.AnyAsync(x => x.PostId == item.Id, ct)))
            throw ApiException.Validation("body", "发布时需要填写正文或添加附件");
        var nextFormat = input.Format ?? format?.Format ?? "text";
        if (format is not null) format.Format = nextFormat;
        else if (nextFormat != "text") blog.Formats.Add(new() { PostId = item.Id, Format = nextFormat });
        item.UpdatedAt = updated;
        item.PublishedAt = input.Published ? item.PublishedAt ?? updated : null;
        await blog.SaveChangesAsync(ct);
        return await Detail(item, nextFormat, ct);
    }

    public async Task Delete(Guid id, long? version, HttpContext http, CancellationToken ct)
    {
        await using var lease = await locks.Acquire(PostLock(id), ct);
        var item = await Find(id, ct);
        if (!(item.AuthorId == Me && current.Can("blog.write")) && !(item.PublishedAt != null && current.Can("blog.moderate"))) throw ApiException.Forbidden();
        Input.Version(http, version, item.Version);
        var attachmentIds = await blog.Attachments.Where(x => x.PostId == id).Select(x => x.Id).ToListAsync(ct);
        blog.Posts.Remove(item);
        await blog.SaveChangesAsync(ct);
        foreach (var attachmentId in attachmentIds) await DeleteFile(attachmentId);
        await events.Publish(new("blog.post.deleted", "BlogPost", id.ToString(), new { item.AuthorId }, null), ct);
    }
}
