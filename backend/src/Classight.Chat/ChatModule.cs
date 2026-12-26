using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.Chat;

public sealed record SendMessage(Guid ClientId, string? Body);
public sealed record MessageView(long Id, Guid SenderId, string SenderName, string Body, DateTimeOffset SentAt, bool Deleted);
public sealed record ChatPage(IReadOnlyList<MessageView> Items, long? Before);
public sealed record DirectRequest(Guid UserId);
public sealed record GroupRequest(string? Title, Guid[]? MemberIds);
public sealed record ReadRequest(long LastId);
public sealed record RenameRequest(string? Title);
public sealed record MemberRequest(Guid[]? UserIds);
public sealed record PersonView(Guid Id, string DisplayName);
public sealed record ConversationView(
    Guid Id, string Kind, string Title, Guid CreatedBy, IReadOnlyList<Guid> MemberIds, IReadOnlyList<string> MemberNames,
    long LastId, string? LastBody, string? LastSender, DateTimeOffset? LastAt, int Unread);
public sealed record ConversationList(IReadOnlyList<ConversationView> Items);

public sealed class ChatModule : IPluginModule
{
    private const string Id = "chat";
    public string Name => "Chat";
    public PluginManifest Manifest => new(Id, "Class chat", "Direct messages, group chats and the class conversation", "1.1.0", WorkspacePath: Id, Permission: "chat.read", Icon: "chat");
    public IEnumerable<PermissionDefinition> DeclarePermissions() =>
        [new("chat.read", Name, "查看班级群聊、私聊与自建群聊"), new("chat.send", Name, "发送和撤回自己的消息"), new("chat.moderate", Name, "删除成员消息")];

    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IManagedPlugin>(new ManagedPlugin(Id, true));
        services.AddPluginDatabase<ChatDatabase>(options => new(options), ChatDatabase.Schema);
        services.AddScoped<ChatService>();
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var routes = endpoints.MapGroup("/api/v1/plugins/chat/api").RequireAuthorization("chat.read").WithTags("Chat");
        routes.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            var services = http.RequestServices;
            if (!await services.GetRequiredService<PluginStateStore>().IsEnabled(Id, http.RequestAborted)) throw ApiException.NotFound();
            await ChatStorage.Ensure(services.GetRequiredService<ChatDatabase>(), services.GetRequiredService<PluginDatabase.Schema<ChatDatabase>>(), http.RequestAborted);
            return await next(context);
        });

        // The class-wide conversation keeps its original endpoints for clients and scripts.
        var classRoom = routes.MapGroup("/messages").WithMetadata(new PersonalTokenAccess("chat.read"));
        classRoom.MapGet("", (long? before, int? limit, [FromServices] ChatService chat, CancellationToken ct) => chat.Messages(ClassRoom.Id, before, limit ?? 50, ct));
        classRoom.MapPost("", ([FromBody] SendMessage input, [FromServices] ChatService chat, CancellationToken ct) => chat.Send(ClassRoom.Id, input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        classRoom.MapDelete("/{id:long}", async (long id, [FromServices] ChatService chat, CancellationToken ct) =>
        {
            await chat.Delete(id, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("chat.send", true));

        routes.MapGet("/conversations", ([FromServices] ChatService chat, CancellationToken ct) => chat.Conversations(ct))
            .WithMetadata(new PersonalTokenAccess("chat.read"));
        routes.MapGet("/conversations/{id:guid}", (Guid id, [FromServices] ChatService chat, CancellationToken ct) => chat.Conversation(id, ct))
            .WithMetadata(new PersonalTokenAccess("chat.read"));
        routes.MapPost("/conversations/direct", ([FromBody] DirectRequest input, [FromServices] ChatService chat, CancellationToken ct) => chat.CreateDirect(input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapPost("/conversations/group", ([FromBody] GroupRequest input, [FromServices] ChatService chat, CancellationToken ct) => chat.CreateGroup(input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapPatch("/conversations/{id:guid}", (Guid id, [FromBody] RenameRequest input, [FromServices] ChatService chat, CancellationToken ct) => chat.Rename(id, input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapPost("/conversations/{id:guid}/members", (Guid id, [FromBody] MemberRequest input, [FromServices] ChatService chat, CancellationToken ct) => chat.AddMembers(id, input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapDelete("/conversations/{id:guid}/members/{userId:guid}", async (Guid id, Guid userId, [FromServices] ChatService chat, CancellationToken ct) =>
        {
            await chat.RemoveMember(id, userId, ct);
            return Results.NoContent();
        }).RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapPost("/conversations/{id:guid}/leave", async (Guid id, [FromServices] ChatService chat, CancellationToken ct) =>
        {
            await chat.Leave(id, ct);
            return Results.NoContent();
        }).RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapPost("/conversations/{id:guid}/read", async (Guid id, [FromBody] ReadRequest input, [FromServices] ChatService chat, CancellationToken ct) =>
        {
            await chat.MarkRead(id, input, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("chat.read", true));
        routes.MapGet("/conversations/{id:guid}/messages", (Guid id, long? before, int? limit, [FromServices] ChatService chat, CancellationToken ct) => chat.Messages(id, before, limit ?? 50, ct))
            .WithMetadata(new PersonalTokenAccess("chat.read"));
        routes.MapPost("/conversations/{id:guid}/messages", (Guid id, [FromBody] SendMessage input, [FromServices] ChatService chat, CancellationToken ct) => chat.Send(id, input, ct))
            .RequireAuthorization("chat.send").WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapDelete("/conversations/{id:guid}/messages/{messageId:long}", async (Guid id, long messageId, [FromServices] ChatService chat, CancellationToken ct) =>
        {
            await chat.Delete(messageId, ct);
            return Results.NoContent();
        }).WithMetadata(new PersonalTokenAccess("chat.send", true));
        routes.MapGet("/people", (string? q, [FromServices] ChatService chat, CancellationToken ct) => chat.People(q, ct))
            .WithMetadata(new PersonalTokenAccess("chat.read"));
    }
}

/// <summary>Runs the plugin DDL once per database connection and then caches the result.</summary>
internal static class ChatStorage
{
    private static readonly SemaphoreSlim Gate = new(1);
    private static volatile string? ready;

    public static async Task Ensure(ChatDatabase db, PluginDatabase.Schema<ChatDatabase> schema, CancellationToken ct)
    {
        await schema.Ensure(db, ct);
        var key = (db.Database.ProviderName ?? "") + "\n" + db.Database.GetConnectionString();
        if (ready == key) return;
        await Gate.WaitAsync(ct);
        try
        {
            if (ready == key) return;
            await ChatDatabase.Upgrade(db, ct);
            ready = key;
        }
        finally { Gate.Release(); }
    }
}

public sealed class ChatService(ChatDatabase chat, AppDbContext users, ICurrentUser current, IClock clock, IRateLimitStore limits, IEventBus events)
{
    private Guid Me => current.Id ?? throw ApiException.Forbidden();
    private static MessageView View(ChatMessage item) => new(item.Id, item.SenderId, item.SenderName, item.Body, DateTimeOffset.FromUnixTimeMilliseconds(item.SentAt), item.Deleted);

    /* ------------------------------- messages ------------------------------- */

    public async Task<ChatPage> Messages(Guid conversation, long? before, int limit, CancellationToken ct)
    {
        if (before is <= 0 || limit is < 1 or > 100) throw ApiException.Validation("limit", "无效的聊天记录分页参数");
        await Access(conversation, ct);
        var query = conversation == ClassRoom.Id
            ? chat.Messages.AsNoTracking().Where(x => x.ConversationId == null)
            : chat.Messages.AsNoTracking().Where(x => x.ConversationId == conversation);
        if (before is long cursor) query = query.Where(x => x.Id < cursor);
        var entries = await query.OrderByDescending(x => x.Id).Take(limit + 1).ToListAsync(ct);
        var page = entries.Take(limit).Reverse().Select(View).ToArray();
        return new(page, entries.Count > limit ? page[0].Id : null);
    }

    public async Task<MessageView> Send(Guid conversation, SendMessage input, CancellationToken ct)
    {
        if (input.ClientId == Guid.Empty) throw ApiException.Validation("clientId", "须提供消息编号");
        var body = Input.Required(input.Body, "body", 2000);
        var sender = Me;
        await Access(conversation, ct);
        var previous = chat.Messages.AsNoTracking().Where(x => x.SenderId == sender && x.ClientId == input.ClientId);
        var existing = await previous.SingleOrDefaultAsync(ct);
        if (existing is not null) return View(existing);
        if (!await limits.Take("chat.send:" + sender, 30, TimeSpan.FromMinutes(1), ct)) throw new ApiException(429, "rate.limited", "发送频率过高");
        var name = await users.Users.AsNoTracking().Where(x => x.Id == sender && !x.Disabled && !x.Deleted).Select(x => x.DisplayName).SingleOrDefaultAsync(ct) ?? throw ApiException.Forbidden();
        var item = new ChatMessage
        {
            ClientId = input.ClientId,
            SenderId = sender,
            SenderName = name,
            SentAt = clock.UtcNow.ToUnixTimeMilliseconds(),
            Body = body,
            ConversationId = conversation == ClassRoom.Id ? null : conversation,
        };
        chat.Messages.Add(item);
        try { await chat.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            existing = await previous.SingleOrDefaultAsync(ct);
            if (existing is not null) return View(existing);
            throw;
        }
        await AdvanceRead(conversation, sender, item.Id, ct);
        return View(item);
    }

    public async Task Delete(long id, CancellationToken ct)
    {
        var target = await chat.Messages.AsNoTracking()
            .Where(x => x.Id == id)
            .Select(x => new { x.SenderId, x.ConversationId })
            .SingleOrDefaultAsync(ct) ?? throw ApiException.NotFound();
        await Access(target.ConversationId ?? ClassRoom.Id, ct);
        if (!(target.SenderId == Me && current.Can("chat.send")) && !current.Can("chat.moderate")) throw ApiException.Forbidden();
        var updated = await chat.Messages.Where(x => x.Id == id && !x.Deleted)
            .ExecuteUpdateAsync(update => update.SetProperty(x => x.Body, "").SetProperty(x => x.Deleted, true), ct);
        if (updated > 0 && target.SenderId != Me)
            await events.Publish(new("chat.message.removed", "ChatMessage", id.ToString(System.Globalization.CultureInfo.InvariantCulture), new { sender = target.SenderId }, null), ct);
    }

    /* ----------------------------- conversations ---------------------------- */

    public async Task<ConversationList> Conversations(CancellationToken ct)
    {
        var me = Me;
        await EnsureClassMember(me, ct);
        var memberships = await chat.Members.AsNoTracking().Where(x => x.UserId == me && !x.Left).ToListAsync(ct);
        var others = memberships.Where(x => x.ConversationId != ClassRoom.Id).Select(x => x.ConversationId).ToArray();
        var conversations = await chat.Conversations.AsNoTracking()
            .Where(x => x.Id == ClassRoom.Id || others.Contains(x.Id)).ToListAsync(ct);
        var views = await Build(me, conversations, memberships, ct);
        return new(views.OrderByDescending(x => x.LastAt ?? DateTimeOffset.MinValue).ToArray());
    }

    public async Task<ConversationView> Conversation(Guid id, CancellationToken ct)
    {
        var me = Me;
        await EnsureClassMember(me, ct);
        var memberships = await chat.Members.AsNoTracking().Where(x => x.UserId == me && !x.Left).ToListAsync(ct);
        var conversation = await chat.Conversations.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        if (id != ClassRoom.Id && memberships.All(x => x.ConversationId != id)) throw ApiException.NotFound();
        var views = await Build(me, [conversation], memberships, ct);
        return views.Count == 1 ? views[0] : throw ApiException.NotFound();
    }

    public async Task<ConversationView> CreateDirect(DirectRequest input, CancellationToken ct)
    {
        var me = Me;
        if (input.UserId == Guid.Empty || input.UserId == me) throw ApiException.Validation("userId", "请选择一位同学");
        var other = await users.Users.AsNoTracking().Where(x => x.Id == input.UserId && !x.Disabled && !x.Deleted).Select(x => x.Id).SingleOrDefaultAsync(ct);
        if (other == Guid.Empty) throw ApiException.NotFound();
        var key = ChatDatabase.DirectKey(me, other);
        var existing = await chat.Conversations.AsNoTracking().SingleOrDefaultAsync(x => x.DirectKey == key, ct);
        if (existing is not null) return await Rejoin(existing.Id, me, ct);

        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var conversation = new ChatConversation { Id = Guid.CreateVersion7(), Kind = "direct", Title = "", DirectKey = key, CreatedBy = me, CreatedAt = now };
        chat.Conversations.Add(conversation);
        chat.Members.AddRange(
            new ChatMember { ConversationId = conversation.Id, UserId = me, JoinedAt = now, LastReadId = 0 },
            new ChatMember { ConversationId = conversation.Id, UserId = other, JoinedAt = now, LastReadId = 0 });
        try { await chat.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            chat.ChangeTracker.Clear();
            existing = await chat.Conversations.AsNoTracking().SingleOrDefaultAsync(x => x.DirectKey == key, ct);
            if (existing is not null) return await Rejoin(existing.Id, me, ct);
            throw;
        }
        return await Conversation(conversation.Id, ct);
    }

    public async Task<ConversationView> CreateGroup(GroupRequest input, CancellationToken ct)
    {
        var me = Me;
        var title = Input.Required(input.Title, "title", 100);
        var memberIds = await MembersOrThrow(input.MemberIds, me, ct);
        if (memberIds.Count < 2) throw ApiException.Validation("memberIds", "请至少再选择一位同学");
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var conversation = new ChatConversation { Id = Guid.CreateVersion7(), Kind = "group", Title = title, CreatedBy = me, CreatedAt = now };
        chat.Conversations.Add(conversation);
        chat.Members.AddRange(memberIds.Select(id => new ChatMember { ConversationId = conversation.Id, UserId = id, JoinedAt = now, LastReadId = 0 }));
        await chat.SaveChangesAsync(ct);
        return await Conversation(conversation.Id, ct);
    }

    public async Task<ConversationView> Rename(Guid id, RenameRequest input, CancellationToken ct)
    {
        var title = Input.Required(input.Title, "title", 100);
        var conversation = await Owned(id, "group", ct);
        conversation.Title = title;
        await chat.SaveChangesAsync(ct);
        return await Conversation(id, ct);
    }

    public async Task<ConversationView> AddMembers(Guid id, MemberRequest input, CancellationToken ct)
    {
        var conversation = await Owned(id, "group", ct);
        var ids = await MembersOrThrow(input.UserIds, Guid.Empty, ct);
        var current = await chat.Members.Where(x => x.ConversationId == id && !x.Left).Select(x => x.UserId).ToListAsync(ct);
        if (current.Count + ids.Except(current).Count() > 50) throw ApiException.Validation("userIds", "群聊最多 50 人");
        var now = clock.UtcNow.ToUnixTimeMilliseconds();
        var last = await LastMessageId(id, ct);
        var known = await chat.Members.Where(x => x.ConversationId == id).Select(x => x.UserId).ToListAsync(ct);
        foreach (var userId in ids.Except(current))
        {
            if (known.Contains(userId))
                await chat.Members.Where(x => x.ConversationId == id && x.UserId == userId)
                    .ExecuteUpdateAsync(update => update.SetProperty(x => x.Left, false).SetProperty(x => x.LastReadId, last), ct);
            else
                chat.Members.Add(new ChatMember { ConversationId = id, UserId = userId, JoinedAt = now, LastReadId = last });
        }
        await chat.SaveChangesAsync(ct);
        return await Conversation(conversation.Id, ct);
    }

    public async Task RemoveMember(Guid id, Guid userId, CancellationToken ct)
    {
        if (id == ClassRoom.Id) throw ApiException.Forbidden();
        if (userId != Me) await Owned(id, "group", ct);
        var removed = await chat.Members.Where(x => x.ConversationId == id && x.UserId == userId && !x.Left)
            .ExecuteUpdateAsync(update => update.SetProperty(x => x.Left, true), ct);
        if (removed == 0) throw ApiException.NotFound();
        if (!await chat.Members.AnyAsync(x => x.ConversationId == id && !x.Left, ct))
        {
            await chat.Messages.Where(x => x.ConversationId == id).ExecuteDeleteAsync(ct);
            await chat.Members.Where(x => x.ConversationId == id).ExecuteDeleteAsync(ct);
            await chat.Conversations.Where(x => x.Id == id).ExecuteDeleteAsync(ct);
        }
    }

    public async Task Leave(Guid id, CancellationToken ct)
    {
        if (id == ClassRoom.Id) throw ApiException.Forbidden();
        await RemoveMember(id, Me, ct);
    }

    public async Task MarkRead(Guid id, ReadRequest input, CancellationToken ct)
    {
        var me = Me;
        if (id == ClassRoom.Id) await EnsureClassMember(me, ct);
        else await Access(id, ct);
        var member = await chat.Members.SingleOrDefaultAsync(x => x.ConversationId == id && x.UserId == me && !x.Left, ct);
        if (member is null) return;
        var last = Math.Min(input.LastId, await LastMessageId(id, ct));
        if (last <= member.LastReadId) return;
        member.LastReadId = last;
        await chat.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<PersonView>> People(string? query, CancellationToken ct)
    {
        var me = Me;
        var term = query?.Trim();
        var people = users.Users.AsNoTracking().Where(x => x.Id != me && !x.Disabled && !x.Deleted);
        if (!string.IsNullOrWhiteSpace(term)) people = people.Where(x => x.DisplayName.Contains(term));
        return await people.OrderBy(x => x.DisplayName).Take(50).Select(x => new PersonView(x.Id, x.DisplayName)).ToListAsync(ct);
    }

    /* -------------------------------- helpers ------------------------------- */

    private async Task Access(Guid conversation, CancellationToken ct)
    {
        if (conversation == ClassRoom.Id) return;
        if (conversation == Guid.Empty) throw ApiException.NotFound();
        var exists = await chat.Conversations.AsNoTracking().AnyAsync(x => x.Id == conversation, ct)
            && await chat.Members.AsNoTracking().AnyAsync(x => x.ConversationId == conversation && x.UserId == Me && !x.Left, ct);
        if (!exists) throw ApiException.NotFound();
    }

    private async Task<ChatConversation> Owned(Guid id, string kind, CancellationToken ct)
    {
        var conversation = await chat.Conversations.SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound();
        if (conversation.Kind != kind) throw ApiException.Forbidden();
        await Access(id, ct);
        if (conversation.CreatedBy != Me && !current.Can("chat.moderate")) throw ApiException.Forbidden();
        return conversation;
    }

    private async Task<ConversationView> Rejoin(Guid id, Guid me, CancellationToken ct)
    {
        var member = await chat.Members.SingleOrDefaultAsync(x => x.ConversationId == id && x.UserId == me, ct);
        if (member is null)
            chat.Members.Add(new ChatMember { ConversationId = id, UserId = me, JoinedAt = clock.UtcNow.ToUnixTimeMilliseconds(), LastReadId = await LastMessageId(id, ct) });
        else if (member.Left)
        {
            member.Left = false;
            member.LastReadId = await LastMessageId(id, ct);
        }
        else return await Conversation(id, ct);
        await chat.SaveChangesAsync(ct);
        return await Conversation(id, ct);
    }

    private async Task<List<Guid>> MembersOrThrow(Guid[]? ids, Guid include, CancellationToken ct)
    {
        var wanted = (ids ?? []).Append(include).Where(x => x != Guid.Empty).Distinct().ToArray();
        if (wanted.Length > 50) throw ApiException.Validation("memberIds", "群聊最多 50 人");
        var valid = await users.Users.AsNoTracking().Where(x => wanted.Contains(x.Id) && !x.Disabled && !x.Deleted).Select(x => x.Id).ToListAsync(ct);
        if (valid.Count != wanted.Length) throw ApiException.Validation("memberIds", "包含不存在或已停用的账号");
        return valid;
    }

    private async Task AdvanceRead(Guid conversation, Guid me, long messageId, CancellationToken ct)
    {
        var member = await chat.Members.SingleOrDefaultAsync(x => x.ConversationId == conversation && x.UserId == me, ct);
        if (member is null)
        {
            chat.Members.Add(new ChatMember { ConversationId = conversation, UserId = me, JoinedAt = clock.UtcNow.ToUnixTimeMilliseconds(), LastReadId = messageId });
        }
        else
        {
            var changed = member.Left;
            member.Left = false;
            if (member.LastReadId < messageId) { member.LastReadId = messageId; changed = true; }
            if (!changed) return;
        }
        await chat.SaveChangesAsync(ct);
    }

    private async Task EnsureClassMember(Guid me, CancellationToken ct)
    {
        if (await chat.Members.AnyAsync(x => x.ConversationId == ClassRoom.Id && x.UserId == me, ct)) return;
        var last = await chat.Messages.AsNoTracking().Where(x => x.ConversationId == null).MaxAsync(x => (long?)x.Id, ct) ?? 0;
        chat.Members.Add(new ChatMember { ConversationId = ClassRoom.Id, UserId = me, JoinedAt = clock.UtcNow.ToUnixTimeMilliseconds(), LastReadId = last });
        try { await chat.SaveChangesAsync(ct); }
        catch (DbUpdateException) { chat.ChangeTracker.Clear(); }
    }

    private async Task<long> LastMessageId(Guid id, CancellationToken ct) => id == ClassRoom.Id
        ? await chat.Messages.AsNoTracking().Where(x => x.ConversationId == null).MaxAsync(x => (long?)x.Id, ct) ?? 0
        : await chat.Messages.AsNoTracking().Where(x => x.ConversationId == id).MaxAsync(x => (long?)x.Id, ct) ?? 0;

    private async Task<List<ConversationView>> Build(Guid me, List<ChatConversation> conversations, List<ChatMember> memberships, CancellationToken ct)
    {
        var ids = conversations.Where(x => x.Id != ClassRoom.Id).Select(x => x.Id).ToArray();
        var memberRows = new List<ChatMember>();
        if (ids.Length > 0) memberRows = await chat.Members.AsNoTracking().Where(x => ids.Contains(x.ConversationId)).ToListAsync(ct);
        var userIds = memberRows.Select(x => x.UserId).Distinct().ToArray();
        var names = new Dictionary<Guid, string>();
        if (userIds.Length > 0)
            names = await users.Users.AsNoTracking().Where(x => userIds.Contains(x.Id))
                .Select(x => new { x.Id, x.DisplayName }).ToDictionaryAsync(x => x.Id, x => x.DisplayName, ct);

        var last = new Dictionary<Guid, ChatMessage>();
        if (ids.Length > 0)
        {
            var lastIds = await chat.Messages.AsNoTracking()
                .Where(x => x.ConversationId != null && ids.Contains(x.ConversationId.Value))
                .GroupBy(x => x.ConversationId).Select(g => g.Max(x => x.Id)).ToListAsync(ct);
            if (lastIds.Count > 0)
                foreach (var item in await chat.Messages.AsNoTracking().Where(x => lastIds.Contains(x.Id)).ToListAsync(ct))
                    if (item.ConversationId is Guid conversationId) last[conversationId] = item;
        }

        var unread = new Dictionary<Guid, int>();
        if (ids.Length > 0)
            unread = await (from member in chat.Members.AsNoTracking()
                            join message in chat.Messages.AsNoTracking() on member.ConversationId equals message.ConversationId
                            where member.UserId == me && !member.Left && ids.Contains(member.ConversationId) && message.Id > member.LastReadId && !message.Deleted
                            group message by member.ConversationId into g
                            select new { Id = g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Id, x => x.Count, ct);

        var classMember = memberships.First(x => x.ConversationId == ClassRoom.Id);
        var classLast = await chat.Messages.AsNoTracking().Where(x => x.ConversationId == null).OrderByDescending(x => x.Id).FirstOrDefaultAsync(ct);
        var classUnread = await chat.Messages.AsNoTracking().CountAsync(x => x.ConversationId == null && x.Id > classMember.LastReadId && !x.Deleted, ct);

        return conversations.Select(conversation =>
        {
            var classRoom = conversation.Id == ClassRoom.Id;
            var lastMessage = classRoom ? classLast : last.GetValueOrDefault(conversation.Id);
            Guid[] memberIds = classRoom ? [] : memberRows.Where(x => x.ConversationId == conversation.Id && !x.Left).Select(x => x.UserId).ToArray();
            Guid[] allMemberIds = classRoom ? [] : memberRows.Where(x => x.ConversationId == conversation.Id).Select(x => x.UserId).ToArray();
            var memberNames = memberIds.Select(id => names.TryGetValue(id, out var name) ? name : "").ToArray();
            var title = conversation.Title;
            if (classRoom) title = string.IsNullOrWhiteSpace(title) ? "班级群聊" : title;
            else if (conversation.Kind == "direct")
            {
                var other = allMemberIds.FirstOrDefault(id => id != me);
                title = other != Guid.Empty && names.TryGetValue(other, out var name) ? name : "私聊";
            }
            return new ConversationView(
                conversation.Id, conversation.Kind, title, conversation.CreatedBy,
                memberIds, memberNames,
                lastMessage?.Id ?? 0,
                lastMessage is null ? null : lastMessage.Deleted ? "" : lastMessage.Body,
                lastMessage?.SenderName,
                lastMessage is null ? null : DateTimeOffset.FromUnixTimeMilliseconds(lastMessage.SentAt),
                classRoom ? classUnread : unread.GetValueOrDefault(conversation.Id));
        }).ToList();
    }
}