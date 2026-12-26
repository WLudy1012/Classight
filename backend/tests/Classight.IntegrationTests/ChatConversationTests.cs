using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class ChatConversationTests
{
    private const string Api = "/api/v1/plugins/chat/api";

    private static JsonElement Find(JsonElement list, Guid id) =>
        list.GetProperty("items").EnumerateArray().Single(x => x.GetProperty("id").GetGuid() == id);

    [Fact]
    public async Task Direct_conversations_are_private_and_track_unread_and_read_state()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var alphaMember = await Kit.Member(app, admin, "dm_alpha");
        using var alpha = alphaMember.Client;
        var betaMember = await Kit.Member(app, admin, "dm_beta");
        using var beta = betaMember.Client;
        var gammaMember = await Kit.Member(app, admin, "dm_gamma");
        using var gamma = gammaMember.Client;

        var people = await Kit.Json(await alpha.GetAsync($"{Api}/people?q=dm_bet"));
        Assert.Single(people.EnumerateArray());
        Assert.Equal("dm_beta", people[0].GetProperty("displayName").GetString());

        var direct = await Kit.Json(await alpha.PostAsJsonAsync($"{Api}/conversations/direct", new { userId = betaMember.Id }));
        var id = direct.GetProperty("id").GetGuid();
        Assert.Equal("direct", direct.GetProperty("kind").GetString());
        Assert.Equal("dm_beta", direct.GetProperty("title").GetString());
        Assert.Equal(id, (await Kit.Json(await alpha.PostAsJsonAsync($"{Api}/conversations/direct", new { userId = betaMember.Id }))).GetProperty("id").GetGuid());

        await Kit.Json(await alpha.PostAsJsonAsync($"{Api}/conversations/{id}/messages", new { clientId = Guid.NewGuid(), body = "晚上一起复习？" }));
        var before = Find(await Kit.Json(await beta.GetAsync($"{Api}/conversations")), id);
        Assert.Equal(1, before.GetProperty("unread").GetInt32());
        Assert.Equal("晚上一起复习？", before.GetProperty("lastBody").GetString());

        await Kit.Problem(await gamma.GetAsync($"{Api}/conversations/{id}/messages"), HttpStatusCode.NotFound, "resource.not_found");
        await Kit.Problem(await gamma.PostAsJsonAsync($"{Api}/conversations/{id}/messages", new { clientId = Guid.NewGuid(), body = "偷偷插话" }), HttpStatusCode.NotFound, "resource.not_found");

        var messages = await Kit.Json(await beta.GetAsync($"{Api}/conversations/{id}/messages"));
        var lastId = Assert.Single(messages.GetProperty("items").EnumerateArray()).GetProperty("id").GetInt64();
        Assert.Equal(HttpStatusCode.NoContent, (await beta.PostAsJsonAsync($"{Api}/conversations/{id}/read", new { lastId })).StatusCode);
        Assert.Equal(0, Find(await Kit.Json(await beta.GetAsync($"{Api}/conversations")), id).GetProperty("unread").GetInt32());

        await Kit.Json(await beta.PostAsJsonAsync($"{Api}/conversations/{id}/messages", new { clientId = Guid.NewGuid(), body = "好" }));
        Assert.Equal(1, Find(await Kit.Json(await alpha.GetAsync($"{Api}/conversations")), id).GetProperty("unread").GetInt32());

        // Deleting a direct conversation only removes it for the person who left; the other side
        // keeps the history and must still see who the conversation was with.
        Assert.Equal(HttpStatusCode.NoContent, (await beta.PostAsJsonAsync($"{Api}/conversations/{id}/leave", new { })).StatusCode);
        await Kit.Problem(await beta.GetAsync($"{Api}/conversations/{id}/messages"), HttpStatusCode.NotFound, "resource.not_found");
        var remaining = Find(await Kit.Json(await alpha.GetAsync($"{Api}/conversations")), id);
        Assert.Equal("dm_beta", remaining.GetProperty("title").GetString());
        Assert.Single(remaining.GetProperty("memberIds").EnumerateArray());
        // The reply above is still unseen, so it stays counted as unread.
        Assert.Equal(1, remaining.GetProperty("unread").GetInt32());
    }

    [Fact]
    public async Task Group_chats_can_be_created_renamed_extended_and_left()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var ownerMember = await Kit.Member(app, admin, "group_owner");
        using var owner = ownerMember.Client;
        var secondMember = await Kit.Member(app, admin, "group_second");
        using var second = secondMember.Client;
        var thirdMember = await Kit.Member(app, admin, "group_third");
        using var third = thirdMember.Client;

        var group = await Kit.Json(await owner.PostAsJsonAsync($"{Api}/conversations/group", new { title = "学习小组", memberIds = new[] { secondMember.Id, thirdMember.Id } }));
        var id = group.GetProperty("id").GetGuid();
        Assert.Equal("group", group.GetProperty("kind").GetString());
        Assert.Equal("学习小组", group.GetProperty("title").GetString());
        Assert.Equal(3, group.GetProperty("memberIds").GetArrayLength());

        Assert.Equal("学习小组", Find(await Kit.Json(await second.GetAsync($"{Api}/conversations")), id).GetProperty("title").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await third.PostAsJsonAsync($"{Api}/conversations/{id}/leave", new { })).StatusCode);
        await Kit.Problem(await third.GetAsync($"{Api}/conversations/{id}/messages"), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Equal(2, Find(await Kit.Json(await owner.GetAsync($"{Api}/conversations")), id).GetProperty("memberIds").GetArrayLength());

        await Kit.Problem(await second.PatchAsJsonAsync($"{Api}/conversations/{id}", new { title = "改名" }), HttpStatusCode.Forbidden, "permission.denied");
        var renamed = await Kit.Json(await owner.PatchAsJsonAsync($"{Api}/conversations/{id}", new { title = "期末复习" }));
        Assert.Equal("期末复习", renamed.GetProperty("title").GetString());

        var extended = await Kit.Json(await owner.PostAsJsonAsync($"{Api}/conversations/{id}/members", new { userIds = new[] { thirdMember.Id } }));
        Assert.Equal(3, extended.GetProperty("memberIds").GetArrayLength());

        var message = await Kit.Json(await third.PostAsJsonAsync($"{Api}/conversations/{id}/messages", new { clientId = Guid.NewGuid(), body = "我回来了" }));
        Assert.Equal(1, Find(await Kit.Json(await owner.GetAsync($"{Api}/conversations")), id).GetProperty("unread").GetInt32());
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"{Api}/conversations/{id}/members/{secondMember.Id}")).StatusCode);
        await Kit.Problem(await second.GetAsync($"{Api}/conversations/{id}/messages"), HttpStatusCode.NotFound, "resource.not_found");

        // Owners can still remove their own message in a conversation they belong to.
        Assert.Equal(HttpStatusCode.NoContent, (await third.DeleteAsync($"{Api}/conversations/{id}/messages/{message.GetProperty("id").GetInt64()}")).StatusCode);
    }

    [Fact]
    public async Task Deletion_respects_conversation_membership_and_moderation()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var alphaMember = await Kit.Member(app, admin, "del_alpha");
        using var alpha = alphaMember.Client;
        var betaMember = await Kit.Member(app, admin, "del_beta");
        using var beta = betaMember.Client;

        var direct = await Kit.Json(await alpha.PostAsJsonAsync($"{Api}/conversations/direct", new { userId = betaMember.Id }));
        var id = direct.GetProperty("id").GetGuid();
        var message = await Kit.Json(await alpha.PostAsJsonAsync($"{Api}/conversations/{id}/messages", new { clientId = Guid.NewGuid(), body = "原始内容" }));
        var messageId = message.GetProperty("id").GetInt64();

        await Kit.Problem(await beta.DeleteAsync($"{Api}/conversations/{id}/messages/{messageId}"), HttpStatusCode.Forbidden, "permission.denied");
        await Kit.Problem(await admin.DeleteAsync($"{Api}/conversations/{id}/messages/{messageId}"), HttpStatusCode.NotFound, "resource.not_found");
        Assert.Equal(HttpStatusCode.NoContent, (await alpha.DeleteAsync($"{Api}/conversations/{id}/messages/{messageId}")).StatusCode);
        var after = await Kit.Json(await beta.GetAsync($"{Api}/conversations/{id}/messages"));
        var entry = Assert.Single(after.GetProperty("items").EnumerateArray());
        Assert.True(entry.GetProperty("deleted").GetBoolean());
        Assert.Equal("", entry.GetProperty("body").GetString());
    }

    [Fact]
    public async Task Conversation_list_requires_sign_in_and_starts_with_the_class_room()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var member = await Kit.Member(app, admin, "list_member");
        using var client = member.Client;
        await Kit.Problem(await app.Client().GetAsync($"{Api}/conversations"), HttpStatusCode.Unauthorized, "auth.token_invalid");
        var list = await Kit.Json(await client.GetAsync($"{Api}/conversations"));
        var room = Assert.Single(list.GetProperty("items").EnumerateArray());
        Assert.Equal("class", room.GetProperty("kind").GetString());
        Assert.Equal(0, room.GetProperty("unread").GetInt32());
    }
}
