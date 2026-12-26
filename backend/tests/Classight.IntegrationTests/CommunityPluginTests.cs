using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Classight.Plugins;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class CommunityPluginTests
{
    private const string Blog = "/api/v1/plugins/blog/api/posts";
    private const string Chat = "/api/v1/plugins/chat/api/messages";

    [Fact]
    public async Task Notice_search_applies_visibility_before_counting_and_paging()
    {
        const string path = "/api/v1/plugins/announcements/api/notices";
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var member = (await Kit.Member(app, admin, "notice_reader")).Client;
        var first = await Kit.Json(await admin.PostAsJsonAsync(path, new { title = "活动安排", body = "Campus 100%_A", pinned = true }));
        await Kit.Json(await admin.PostAsJsonAsync(path, new { title = "Campus 讲座", body = "图书馆", pinned = false }));
        await Kit.Json(await admin.PostAsJsonAsync(path, new { title = "周末安排", body = "自习", pinned = false }));
        var page = await Kit.Json(await member.GetAsync(path + "?q=campus&pageSize=1"));
        Assert.Equal(2, page.GetProperty("total").GetInt32());
        Assert.Equal(first.GetProperty("id").GetGuid(), page.GetProperty("items")[0].GetProperty("id").GetGuid());
        var literal = await Kit.Json(await member.GetAsync(path + "?q=%25_"));
        Assert.Equal(1, literal.GetProperty("total").GetInt32());
        var version = first.GetProperty("version").GetInt64();
        await Kit.Json(await admin.PatchAsJsonAsync($"{path}/{first.GetProperty("id").GetGuid()}/status", new { status = "withdrawn", version }));
        Assert.Equal(1, (await Kit.Json(await member.GetAsync(path + "?q=campus"))).GetProperty("total").GetInt32());
        Assert.Equal(1, (await Kit.Json(await admin.GetAsync(path + "?scope=withdrawn&q=campus"))).GetProperty("total").GetInt32());
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(path + "?scope=withdrawn&q=campus")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.GetAsync(path + "?q=" + new string('x', 101))).StatusCode);
    }

    [Fact]
    public async Task Drafts_are_private_until_published_and_owners_can_withdraw_them()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var author = (await Kit.Member(app, admin, "blog_author")).Client;
        using var reader = (await Kit.Member(app, admin, "blog_reader")).Client;
        var draft = new { title = "学习笔记", summary = "复习 Guide", body = "正文", published = false, version = 1 };
        var created = await Kit.Json(await author.PostAsJsonAsync(Blog, draft));
        var path = $"{Blog}/{created.GetProperty("info").GetProperty("id").GetGuid()}";
        await Kit.Problem(await app.Client().GetAsync(Blog), HttpStatusCode.Unauthorized, "auth.token_invalid");
        await Kit.Problem(await reader.GetAsync(path), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await admin.GetAsync(path), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Empty((await Kit.Json(await reader.GetAsync(Blog))).GetProperty("items").EnumerateArray());
        Assert.Single((await Kit.Json(await author.GetAsync($"{Blog}?scope=mine"))).GetProperty("items").EnumerateArray());
        await Kit.Json(await author.PutAsJsonAsync(path, draft with { published = true }));
        Assert.Single((await Kit.Json(await reader.GetAsync($"{Blog}?q=guide"))).GetProperty("items").EnumerateArray());
        Assert.Equal("正文", (await Kit.Json(await reader.GetAsync(path))).GetProperty("body").GetString());
        await Kit.Problem(await reader.PutAsJsonAsync(path, draft with { version = 2 }), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await author.PutAsJsonAsync(path, draft), HttpStatusCode.Conflict, "resource.version_mismatch");
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync(path + "?version=2")).StatusCode);
        await Kit.Problem(await author.GetAsync(path), HttpStatusCode.NotFound, "resource.not_found");

        var published = await Kit.Json(await author.PostAsJsonAsync(Blog, draft with { published = true }));
        path = $"{Blog}/{published.GetProperty("info").GetProperty("id").GetGuid()}";
        await Kit.Json(await admin.PutAsJsonAsync("/api/v1/admin/plugins/blog", new { enabled = false }));
        await Kit.Problem(await author.GetAsync(path), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Json(await admin.PutAsJsonAsync("/api/v1/admin/plugins/blog", new { enabled = true }));
        await Kit.Json(await author.GetAsync(path));
        await Kit.Json(await author.PutAsJsonAsync(path, draft));
        await Kit.Problem(await reader.GetAsync(path), HttpStatusCode.NotFound, "resource.not_found");
    }

    [Fact]
    public async Task Blog_comments_follow_publication_and_allow_only_their_author_or_moderator_to_delete()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var author = (await Kit.Member(app, admin, "post_owner")).Client;
        using var reader = (await Kit.Member(app, admin, "comment_writer")).Client;
        var input = new { title = "课后讨论", body = "大家怎么看？", published = false, version = 1 };
        var post = await Kit.Json(await author.PostAsJsonAsync(Blog, input));
        var path = $"{Blog}/{post.GetProperty("info").GetProperty("id").GetGuid()}";
        var comments = path + "/comments";
        var reply = new { body = "  我来补充。  " };
        await Kit.Problem(await app.Client().GetAsync(comments), HttpStatusCode.Unauthorized, "auth.token_invalid");
        await Kit.Problem(await author.GetAsync(comments), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await reader.PostAsJsonAsync(comments, reply), HttpStatusCode.NotFound, "resource.not_found");

        await Kit.Json(await author.PutAsJsonAsync(path, input with { published = true }));
        await Kit.Problem(await reader.PostAsJsonAsync(comments, new { body = " " }), HttpStatusCode.BadRequest, "validation.failed");
        await Kit.Problem(await reader.PostAsJsonAsync(comments, new { body = new string('a', 1001) }), HttpStatusCode.BadRequest, "validation.failed");
        var first = await Kit.Json(await reader.PostAsJsonAsync(comments, reply));
        Assert.Equal("我来补充。", first.GetProperty("body").GetString());
        var firstId = first.GetProperty("id").GetGuid();
        var second = await Kit.Json(await reader.PostAsJsonAsync(comments, reply));
        var secondId = second.GetProperty("id").GetGuid();
        var page1 = await Kit.Json(await author.GetAsync(comments + "?pageSize=1"));
        var page2 = await Kit.Json(await author.GetAsync(comments + "?pageSize=1&page=2"));
        Assert.Equal(2, page1.GetProperty("total").GetInt32());
        Assert.NotEqual(Assert.Single(page1.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid(),
            Assert.Single(page2.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        await Kit.Problem(await author.DeleteAsync($"{comments}/{firstId}"), HttpStatusCode.Forbidden, "permission.denied");
        var other = await Kit.Json(await author.PostAsJsonAsync(Blog, input with { published = true }));
        var otherPath = $"{Blog}/{other.GetProperty("info").GetProperty("id").GetGuid()}/comments";
        await Kit.Problem(await admin.DeleteAsync($"{otherPath}/{firstId}"), HttpStatusCode.NotFound, "resource.not_found");

        await Kit.Json(await author.PutAsJsonAsync(path, input with { version = 2 }));
        await Kit.Problem(await reader.GetAsync(comments), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await admin.DeleteAsync($"{comments}/{firstId}"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Json(await author.PutAsJsonAsync(path, input with { published = true, version = 3 }));
        Assert.Equal(HttpStatusCode.NoContent, (await reader.DeleteAsync($"{comments}/{firstId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"{comments}/{secondId}")).StatusCode);
        Assert.Empty((await Kit.Json(await reader.GetAsync(comments))).GetProperty("items").EnumerateArray());
        await Kit.Json(await reader.PostAsJsonAsync(comments, reply));
        Assert.Equal(HttpStatusCode.NoContent, (await author.DeleteAsync(path + "?version=4")).StatusCode);
        await Kit.Problem(await reader.GetAsync(comments), HttpStatusCode.NotFound, "resource.not_found");
    }

    [Fact]
    public async Task Blog_uploads_are_authorized_and_support_range_playback()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var author = (await Kit.Member(app, admin, "media_author")).Client;
        using var reader = (await Kit.Member(app, admin, "media_reader")).Client;
        using var visitor = app.Client();
        var draft = new { title = "媒体文章", body = "## 记录", format = "markdown", published = false, version = 1 };
        var created = await Kit.Json(await author.PostAsJsonAsync(Blog, draft));
        var path = $"{Blog}/{created.GetProperty("info").GetProperty("id").GetGuid()}";
        Assert.Equal("markdown", created.GetProperty("format").GetString());

        using var disguised = Attachment("<html>Hello</html>"u8.ToArray(), "pretend.png");
        await Kit.Problem(await author.PostAsync(path + "/attachments", disguised), HttpStatusCode.UnprocessableEntity, "blog.file_type");
        var png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRJ0AAAAASUVORK5CYII=");
        using var upload = Attachment(png, "photo.png");
        var media = await Kit.Json(await author.PostAsync(path + "/attachments", upload));
        var mediaPath = $"{path}/attachments/{media.GetProperty("id").GetGuid()}";
        Assert.Equal("image/png", media.GetProperty("contentType").GetString());
        await Kit.Problem(await reader.GetAsync(mediaPath), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await visitor.GetAsync(mediaPath), HttpStatusCode.Unauthorized, "auth.token_invalid");

        var published = await Kit.Json(await author.PutAsJsonAsync(path, draft with { body = "<strong>发布</strong>", format = "html", published = true }));
        Assert.Equal("html", published.GetProperty("format").GetString());
        Assert.Single(published.GetProperty("attachments").EnumerateArray());
        using var partialRequest = new HttpRequestMessage(HttpMethod.Get, mediaPath) { Headers = { Range = new RangeHeaderValue(0, 7) } };
        using var partial = await reader.SendAsync(partialRequest);
        Assert.Equal(HttpStatusCode.PartialContent, partial.StatusCode);
        Assert.Equal(png[..8], await partial.Content.ReadAsByteArrayAsync());
        Assert.Equal("image/png", partial.Content.Headers.ContentType?.MediaType);
        Assert.Equal(HttpStatusCode.NoContent, (await author.DeleteAsync(mediaPath)).StatusCode);
        await Kit.Problem(await reader.GetAsync(mediaPath), HttpStatusCode.NotFound, "resource.not_found");
    }

    private static MultipartFormDataContent Attachment(byte[] bytes, string name)
    {
        var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(bytes) { Headers = { ContentType = new MediaTypeHeaderValue("image/png") } }, "file", name);
        return form;
    }

    [Fact]
    public async Task Chat_saves_messages_deduplicates_retries_and_preserves_history_across_dll_reload()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        using var sender = (await Kit.Member(app, admin, "chat_sender")).Client;
        using var reader = (await Kit.Member(app, admin, "chat_reader")).Client;
        await Kit.Problem(await app.Client().GetAsync(Chat), HttpStatusCode.Unauthorized, "auth.token_invalid");
        var payload = new { clientId = Guid.NewGuid(), body = "班级群聊第一条消息" };
        var first = await Kit.Json(await sender.PostAsJsonAsync(Chat, payload));
        var id = first.GetProperty("id").GetInt64();
        Assert.Equal(id, (await Kit.Json(await sender.PostAsJsonAsync(Chat, payload))).GetProperty("id").GetInt64());
        var second = await Kit.Json(await reader.PostAsJsonAsync(Chat, new { clientId = Guid.NewGuid(), body = "收到" }));
        var latest = await Kit.Json(await reader.GetAsync($"{Chat}?limit=1"));
        var cursor = latest.GetProperty("before").GetInt64();
        Assert.Equal(second.GetProperty("id").GetInt64(), cursor);
        var older = await Kit.Json(await reader.GetAsync($"{Chat}?limit=1&before={cursor}"));
        Assert.Equal(id, Assert.Single(older.GetProperty("items").EnumerateArray()).GetProperty("id").GetInt64());
        await Kit.Problem(await reader.DeleteAsync($"{Chat}/{id}"), HttpStatusCode.Forbidden, "permission.denied");
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"{Chat}/{id}")).StatusCode);

        var runtime = app.Services.GetRequiredService<PluginRuntime>();
        var file = Path.Combine(runtime.DirectoryPath, "Classight.Chat.dll");
        var backup = file + ".disabled";
        File.Move(file, backup);
        await runtime.ReloadAsync();
        await Kit.Problem(await reader.GetAsync(Chat), HttpStatusCode.NotFound, "resource.not_found");
        File.Move(backup, file);
        await runtime.ReloadAsync();
        var history = await Kit.Json(await reader.GetAsync(Chat));
        var messages = history.GetProperty("items");
        Assert.Equal(2, messages.GetArrayLength());
        Assert.True(messages[0].GetProperty("deleted").GetBoolean());
        Assert.Equal("", messages[0].GetProperty("body").GetString());
        Assert.Equal("收到", messages[1].GetProperty("body").GetString());
        Assert.Equal(HttpStatusCode.NoContent, (await reader.DeleteAsync($"{Chat}/{cursor}")).StatusCode);
    }
}
