using Classight.SharedKernel;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Classight.Blog;

public sealed record BlogCommentWrite(string? Body);
public sealed record BlogCommentView(Guid Id, Guid AuthorId, string AuthorName, string Body, DateTimeOffset CreatedAt);

public sealed partial class BlogService
{
    private IQueryable<BlogPost> PublishedPost(Guid postId) =>
        blog.Posts.Where(post => post.Id == postId && post.PublishedAt != null);

    private async Task RequirePublished(Guid postId, CancellationToken ct)
    {
        if (!await PublishedPost(postId).AnyAsync(ct)) throw ApiException.NotFound();
    }

    private static BlogCommentView View(BlogComment comment) => new(comment.Id, comment.AuthorId, comment.AuthorName,
        comment.Body, DateTimeOffset.FromUnixTimeMilliseconds(comment.CreatedAt));

    public async Task<Page<BlogCommentView>> ListComments(Guid postId, HttpRequest request, CancellationToken ct)
    {
        await RequirePublished(postId, ct);
        var (page, size) = Input.Paging(request);
        var query = from comment in blog.Comments.AsNoTracking()
                    join post in PublishedPost(postId) on comment.PostId equals post.Id
                    select comment;
        var total = await query.CountAsync(ct);
        var items = await query.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new(items.Select(View).ToArray(), total, page, size);
    }

    public async Task<BlogCommentView> AddComment(Guid postId, BlogCommentWrite input, CancellationToken ct)
    {
        await using var lease = await locks.Acquire(PostLock(postId), ct);
        await RequirePublished(postId, ct);
        var body = Input.Required(input.Body, "body", 1000);
        var name = await users.Users.AsNoTracking().Where(x => x.Id == Me && !x.Deleted && !x.Disabled)
            .Select(x => x.DisplayName).SingleOrDefaultAsync(ct) ?? throw ApiException.Forbidden();
        var comment = new BlogComment { PostId = postId, AuthorId = Me, AuthorName = name, Body = body, CreatedAt = clock.UtcNow.ToUnixTimeMilliseconds() };
        blog.Comments.Add(comment);
        await blog.SaveChangesAsync(ct);
        return View(comment);
    }

    public async Task DeleteComment(Guid postId, Guid commentId, CancellationToken ct)
    {
        await using var lease = await locks.Acquire(PostLock(postId), ct);
        await RequirePublished(postId, ct);
        var comment = await blog.Comments.SingleOrDefaultAsync(x => x.Id == commentId && x.PostId == postId, ct)
            ?? throw ApiException.NotFound();
        if (comment.AuthorId != Me && !current.Can("blog.moderate")) throw ApiException.Forbidden();
        blog.Comments.Remove(comment);
        await blog.SaveChangesAsync(ct);
    }
}
