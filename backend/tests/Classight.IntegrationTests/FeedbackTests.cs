using System.Net;
using System.Net.Http.Json;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class FeedbackTests
{
    private const string Mine = "/api/v1/me/feedback";
    private const string Inbox = "/api/v1/admin/feedback";

    [Fact]
    public async Task Members_can_only_read_their_own_feedback_and_staff_can_append_audited_replies()
    {
        await using var app = new ApiFactory();
        using var guest = app.Client();
        using var super = app.As(await Kit.Login(guest, "admin", "IntegrationAdmin123!"));
        var owner = await Kit.Member(app, super, "feedback_author");
        using var author = owner.Client;
        using var other = (await Kit.Member(app, super, "feedback_other")).Client;
        using var staff = (await Kit.Member(app, super, "feedback_staff", "老师")).Client;
        var message = new { category = "bug", title = "  页面无法加载  ", body = "  功能反馈私密正文  " };

        await Kit.Problem(await guest.PostAsJsonAsync(Mine, message), HttpStatusCode.Unauthorized, "auth.token_invalid");
        await Kit.Problem(await author.PostAsJsonAsync(Mine, message with { category = "invalid" }), HttpStatusCode.BadRequest, "validation.failed");
        using var submitted = await author.PostAsJsonAsync(Mine, message);
        Assert.Equal(HttpStatusCode.Created, submitted.StatusCode);
        Assert.True(submitted.Headers.CacheControl?.Private);
        Assert.True(submitted.Headers.CacheControl?.NoStore);
        var created = await Kit.Json(submitted);
        var id = created.GetProperty("id").GetGuid();
        var version = created.GetProperty("version").GetInt64();
        Assert.Equal(owner.Id, created.GetProperty("authorId").GetGuid());
        Assert.Equal("页面无法加载", created.GetProperty("title").GetString());
        Assert.Equal("功能反馈私密正文", created.GetProperty("body").GetString());
        Assert.Equal("new", created.GetProperty("status").GetString());
        Assert.Empty(created.GetProperty("replies").EnumerateArray());

        await Kit.Problem(await other.GetAsync($"{Mine}/{id}"), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Equal(0, (await Kit.Json(await other.GetAsync(Mine))).GetProperty("total").GetInt32());
        await Kit.Problem(await author.GetAsync(Inbox), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await author.PatchAsJsonAsync($"{Inbox}/{id}", new { status = "closed", version }), HttpStatusCode.Forbidden, "permission.denied");
        var filtered = await Kit.Json(await staff.GetAsync(Inbox + "?category=bug&status=new&pageSize=1"));
        Assert.Equal(id, Assert.Single(filtered.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());

        var reply = new { status = "in_progress", reply = "已收到，正在处理。", version };
        var updated = await Kit.Json(await staff.PatchAsJsonAsync($"{Inbox}/{id}", reply));
        Assert.Equal(version + 1, updated.GetProperty("version").GetInt64());
        await Kit.Problem(await staff.PatchAsJsonAsync($"{Inbox}/{id}", reply), HttpStatusCode.Conflict, "resource.version_mismatch");
        await Kit.Json(await staff.PatchAsJsonAsync($"{Inbox}/{id}", reply with { status = "resolved", reply = "已修复。", version = version + 1 }));

        var visible = await Kit.Json(await author.GetAsync($"{Mine}/{id}"));
        Assert.Equal("resolved", visible.GetProperty("status").GetString());
        Assert.Equal(new[] { "已收到，正在处理。", "已修复。" }, visible.GetProperty("replies").EnumerateArray().Select(x => x.GetProperty("body").GetString()));
        var audit = await Kit.Json(await super.GetAsync("/api/v1/admin/audit-logs?action=feedback.updated"));
        Assert.Equal(2, audit.GetProperty("total").GetInt32());
        foreach (var log in audit.GetProperty("items").EnumerateArray())
        {
            var changes = Assert.Single(log.GetProperty("changes").EnumerateArray());
            Assert.Equal(new[] { "status" }, changes.GetProperty("before").EnumerateObject().Select(x => x.Name));
            Assert.Equal(new[] { "status", "replyId" }, changes.GetProperty("after").EnumerateObject().Select(x => x.Name));
        }
    }
}
