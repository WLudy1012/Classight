using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Classight.Blog;

public sealed partial class BlogService
{
    private const int AttachmentLimit = 12;
    private const long FormOverhead = 1024 * 1024;

    public async Task<BlogAttachmentView> Upload(Guid id, HttpContext http, CancellationToken ct)
    {
        if (!await blog.Posts.AnyAsync(x => x.Id == id && x.AuthorId == Me, ct)) throw ApiException.NotFound();
        if (!http.Request.HasFormContentType) throw ApiException.Validation("file", "须为 multipart/form-data");

        var policy = await settings.Get<StorageSettings>("storage", ct);
        var maxMb = Math.Clamp(policy.MaxUploadMb, 1, 20);
        var limit = maxMb * 1024L * 1024;
        var requestLimit = limit + FormOverhead;
        ApiException TooLarge() => new(413, "blog.file_too_large", $"单个附件不能超过 {maxMb} MB");
        if (http.Request.ContentLength > requestLimit) throw TooLarge();
        if (http.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } bodyLimit) bodyLimit.MaxRequestBodySize = requestLimit;
        http.Features.Set<IFormFeature>(new FormFeature(http.Request, new FormOptions { MultipartBodyLengthLimit = requestLimit }));
        IFormCollection form;
        try { form = await http.Request.ReadFormAsync(ct); }
        catch (InvalidDataException) { throw ApiException.Validation("file", "无效的附件表单"); }
        catch (BadHttpRequestException ex) when (ex.StatusCode == 413) { throw TooLarge(); }
        if (form.Files.Count != 1 || form.Files.GetFile("file") is not { Length: > 0 } file) throw ApiException.Validation("file", "请上传一个非空附件");
        if (file.Length > limit) throw TooLarge();

        var name = CleanName(file.FileName);
        await using var input = file.OpenReadStream();
        var header = new byte[512];
        var size = await input.ReadAtLeastAsync(header, header.Length, false, ct);
        var type = DetectType(header.AsSpan(0, size), name);
        if (type is null) throw new ApiException(422, "blog.file_type", "仅支持常见图片、视频及音频格式");
        input.Position = 0;

        await using var lease = await locks.Acquire(PostLock(id), ct);
        if (!await blog.Posts.AnyAsync(x => x.Id == id && x.AuthorId == Me, ct)) throw ApiException.NotFound();
        if (await blog.Attachments.CountAsync(x => x.PostId == id, ct) >= AttachmentLimit)
            throw new ApiException(409, "blog.attachment_limit", "每篇文章最多添加 12 个附件");

        var attachment = new BlogAttachment { PostId = id, Name = name, ContentType = type, Size = file.Length };
        await storage.Write(attachment.Id.ToString("N"), input, ct);
        try
        {
            blog.Attachments.Add(attachment);
            await blog.SaveChangesAsync(ct);
        }
        catch { await DeleteFile(attachment.Id); throw; }
        return new(attachment.Id, attachment.Name, attachment.ContentType, attachment.Size);
    }

    private async Task<BlogAttachment> FindAttachment(Guid postId, Guid attachmentId, CancellationToken ct) =>
        await blog.Attachments.SingleOrDefaultAsync(x => x.PostId == postId && x.Id == attachmentId, ct) ?? throw ApiException.NotFound();

    public async Task<IResult> Media(Guid postId, Guid attachmentId, HttpContext http, CancellationToken ct)
    {
        await Find(postId, ct);
        var item = await FindAttachment(postId, attachmentId, ct);
        Stream contents;
        try { contents = await storage.Read(item.Id.ToString("N"), ct); }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException) { throw ApiException.NotFound(); }
        http.Response.Headers.XContentTypeOptions = "nosniff";
        http.Response.Headers.ContentSecurityPolicy = "default-src 'none'; sandbox";
        return Results.Stream(contents, item.ContentType, enableRangeProcessing: true);
    }

    public async Task RemoveAttachment(Guid postId, Guid attachmentId, CancellationToken ct)
    {
        await using var lease = await locks.Acquire(PostLock(postId), ct);
        var post = await Find(postId, ct);
        if (post.AuthorId != Me) throw ApiException.Forbidden();
        var attachment = await FindAttachment(postId, attachmentId, ct);
        if (post.PublishedAt is not null && post.Body.Length == 0 && !await blog.Attachments.AnyAsync(x => x.PostId == postId && x.Id != attachmentId, ct))
            throw new ApiException(409, "blog.attachment_required", "请先添加正文或将文章撤回为草稿");
        blog.Attachments.Remove(attachment);
        await blog.SaveChangesAsync(ct);
        await DeleteFile(attachment.Id);
    }

    private async Task DeleteFile(Guid id)
    {
        try { await storage.Delete(id.ToString("N"), CancellationToken.None); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { logger.LogWarning(ex, "Could not remove blog attachment {Id}", id); }
    }

    private static string CleanName(string raw)
    {
        var name = Path.GetFileName(raw.Replace('\\', '/'));
        name = string.Concat(name.EnumerateRunes().Where(rune => !System.Text.Rune.IsControl(rune)).Take(160)).Trim();
        return string.IsNullOrEmpty(name) ? "attachment" : name;
    }

    private static string? DetectType(ReadOnlySpan<byte> bytes, string name)
    {
        if (bytes.StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })) return "image/png";
        if (bytes.StartsWith(new byte[] { 255, 216, 255 })) return "image/jpeg";
        if (bytes.StartsWith("GIF87a"u8) || bytes.StartsWith("GIF89a"u8)) return "image/gif";
        if (bytes.Length >= 12 && bytes.StartsWith("RIFF"u8))
        {
            if (bytes[8..].StartsWith("WEBP"u8)) return "image/webp";
            if (bytes[8..].StartsWith("WAVE"u8)) return "audio/wav";
        }
        if (bytes.Length >= 12 && bytes[4..].StartsWith("ftyp"u8))
            return bytes[8..].StartsWith("M4A "u8) || name.EndsWith(".m4a", StringComparison.OrdinalIgnoreCase) ? "audio/mp4" : "video/mp4";
        if (bytes.StartsWith(new byte[] { 0x1A, 0x45, 0xDF, 0xA3 }) && bytes.IndexOf("webm"u8) >= 0) return "video/webm";
        if (bytes.StartsWith("OggS"u8) && (bytes.IndexOf("OpusHead"u8) >= 0 || bytes.IndexOf("vorbis"u8) >= 0)) return "audio/ogg";
        if (bytes.StartsWith("fLaC"u8)) return "audio/flac";
        if (bytes.StartsWith("ID3"u8) || bytes.Length >= 3 && bytes[0] == 0xff && (bytes[1] & 0xe6) == 0xe2) return "audio/mpeg";
        return null;
    }
}
