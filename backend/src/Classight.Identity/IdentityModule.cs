using Classight.Contracts;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.Identity;

public sealed class IdentityModule : IModule
{
    public string Name => "Identity";
    public IEnumerable<PermissionDefinition> DeclarePermissions() => new[] { "users.read", "users.manage", "roles.manage", "invites.manage" }.Select(x => new PermissionDefinition(x, Name, x));
    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<IdentityService>();
        services.AddPluginDatabase<PersonalTokenDatabase>(options => new(options), PersonalTokenDatabase.Schema);
        services.AddScoped<PersonalTokens>();
        services.AddPluginDatabase<PersonalSpaceDatabase>(options => new(options), PersonalSpaceDatabase.Schema);
        services.AddScoped<PersonalSpaceService>();
        var dataProtection = services.AddDataProtection();
        var keyDirectory = configuration["DataProtection:KeyDirectory"];
        if (!string.IsNullOrWhiteSpace(keyDirectory))
            dataProtection.SetApplicationName("Classight").PersistKeysToFileSystem(new DirectoryInfo(keyDirectory));
        services.AddScoped<IIdentityQueries>(sp => sp.GetRequiredService<IdentityService>());
    }
    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var auth = endpoints.MapGroup("/api/v1/auth").WithTags("Auth");
        auth.MapGet("/captcha", (ICaptchaVerification captcha, CancellationToken ct) => captcha.Public(ct));
        auth.MapPost("/login", async (LoginRequest body, IdentityService service, ICaptchaVerification captcha, HttpContext http, CancellationToken ct) => { await captcha.Verify(body.Captcha, http, ct); return await service.Login(body, http, ct); });
        auth.MapPost("/register", async (RegisterRequest body, IdentityService service, ICaptchaVerification captcha, AppDbContext db, ISiteSettingsReader settings, IClock clock, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            await captcha.Verify(body.Captcha, http, ct);
            if ((await settings.Get<SecuritySettings>("security", ct)).RegistrationMode != "invite") throw ApiException.Forbidden();
            var code = Input.Required(body.InviteCode, "inviteCode", 64);
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var invite = await db.Invites.SingleOrDefaultAsync(x => x.Code == code && !x.Deleted, ct) ?? throw new ApiException(422, "invite.invalid", "邀请码无效");
            if (invite.ExpiresAt <= clock.UtcNow) throw new ApiException(410, "invite.expired", "邀请码已过期");
            if (invite.UsedCount >= invite.MaxUses) throw new ApiException(422, "invite.invalid", "邀请码使用次数已耗尽");
            var role = await db.Roles.SingleOrDefaultAsync(x => x.Id == invite.RoleId && !x.Deleted, ct) ?? throw new ApiException(422, "invite.invalid", "邀请角色已失效");
            var user = await service.NewUser(body.Username, body.DisplayName, body.Password, body.Email, [role], ct);
            user.RealName = Input.Optional(body.RealName, "realName", 100) ?? "";
            invite.UsedCount++;
            await db.SaveChangesAsync(ct);
            var response = await service.SignIn(user, http, ct);
            await events.Publish(new("user.registered", "User", user.Id.ToString(), null, service.Self(user), new UserRegistered(user.Id)), ct);
            await transaction.CommitAsync(ct);
            return response;
        });
        auth.MapPost("/refresh", (IdentityService service, HttpContext http, CancellationToken ct) => service.Refresh(http, ct));
        auth.MapPost("/registration-applications", async (RegistrationApplicationRequest body, IdentityService service, AppDbContext db,
            ISiteSettingsReader settings, ICaptchaVerification captcha, IClock clock, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            await captcha.Verify(body.Captcha, http, ct);
            if ((await settings.Get<SecuritySettings>("security", ct)).RegistrationMode != "apply")
                throw new ApiException(403, "registration.closed", "当前未开放注册申请");
            var username = IdentityService.CheckUsername(body.Username);
            var displayName = Input.Required(body.DisplayName, "displayName", 100);
            var realName = Input.Optional(body.RealName, "realName", 100) ?? "";
            var email = Input.Email(body.Email);
            await service.ValidatePassword(body.Password ?? "", ct);
            var normalized = username.ToUpperInvariant();
            var normalizedEmail = email?.ToUpperInvariant();
            if (await db.Users.AnyAsync(x => x.NormalizedUsername == normalized || normalizedEmail != null && x.NormalizedEmail == normalizedEmail, ct))
                throw new ApiException(409, "user.already_exists", "用户名或邮箱已被使用",
                    new Dictionary<string, string[]> { ["username"] = ["用户名或邮箱已被使用"] });
            if (await db.RegistrationApplications.AnyAsync(x => !x.Deleted && x.Status == "pending" &&
                (x.NormalizedUsername == normalized || normalizedEmail != null && x.NormalizedEmail == normalizedEmail), ct))
                throw new ApiException(409, "registration.pending_exists", "该用户名或邮箱已有待审核的注册申请",
                    new Dictionary<string, string[]> { ["username"] = ["该用户名或邮箱已有待审核的注册申请"] });
            var application = new RegistrationApplication
            {
                Username = username, NormalizedUsername = normalized, DisplayName = displayName, RealName = realName,
                Email = email, NormalizedEmail = normalizedEmail, PasswordHash = service.HashPassword(body.Password!),
                Status = "pending", CreatedAt = clock.UtcNow,
            };
            db.RegistrationApplications.Add(application);
            await db.SaveChangesAsync(ct);
            await events.Publish(new("registration.submitted", "RegistrationApplication", application.Id.ToString(), null,
                new { application.Username, application.DisplayName, application.RealName, application.Email }), ct);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Created($"/api/v1/auth/registration-applications/{application.Id}",
                new { id = application.Id, status = application.Status, message = "申请已提交，请等待管理员审核" });
        });
        auth.MapGet("/registration-applications/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) =>
        {
            var application = await db.RegistrationApplications.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct)
                ?? throw ApiException.NotFound();
            return Results.Ok(new { id = application.Id, status = application.Status, username = application.Username,
                displayName = application.DisplayName, reviewNote = application.ReviewNote, createdAt = application.CreatedAt,
                reviewedAt = application.ReviewedAt });
        });
        auth.MapGet("/me", async (IdentityService service, CancellationToken ct) => service.Self(await service.RequireUser(ct))).RequireAuthorization();
        auth.MapPost("/logout", async (AppDbContext db, ICurrentUser user, HttpContext http, CancellationToken ct) =>
        {
            var session = await db.Sessions.SingleAsync(x => x.Id == user.SessionId, ct);
            session.Revoked = true; await db.SaveChangesAsync(ct); IdentityService.DeleteCookie(http); return Results.NoContent();
        }).RequireAuthorization();
        auth.MapPost("/logout-all", async (IdentityService service, AppDbContext db, ICurrentUser user, HttpContext http, CancellationToken ct) =>
        {
            await service.RevokeSessions(user.Id!.Value, null, ct); await db.SaveChangesAsync(ct); IdentityService.DeleteCookie(http); return Results.NoContent();
        }).RequireAuthorization();
        auth.MapPost("/password/change", async (ChangePasswordRequest body, IdentityService service, AppDbContext db, ICurrentUser current, IEventBus events, CancellationToken ct) =>
        {
            var user = await service.RequireUser(ct);
            // A freshly provisioned account has no known main password yet, so the first change only needs the session.
            if (!user.PasswordChangeRequired && !service.Verify(user, body.CurrentPassword)) throw new ApiException(401, "auth.invalid_credentials", "当前密码错误");
            await service.ValidatePassword(body.NewPassword, ct); service.SetPassword(user, body.NewPassword);
            await service.RevokeSessions(user.Id, current.SessionId, ct); await db.SaveChangesAsync(ct);
            await events.Publish(new("user.password_changed", "User", user.Id.ToString(), null, null), ct);
            return Results.NoContent();
        }).RequireAuthorization();
        auth.MapGet("/sessions", async (AppDbContext db, ICurrentUser user, IClock clock, CancellationToken ct) => await db.Sessions.AsNoTracking().Where(x => x.UserId == user.Id && !x.Revoked && x.ExpiresAt > clock.UtcNow).OrderByDescending(x => x.LastSeenAt).Select(x => new { x.Id, x.Device, x.Ip, x.CreatedAt, x.LastSeenAt, current = x.Id == user.SessionId }).ToListAsync(ct)).RequireAuthorization();
        auth.MapDelete("/sessions/{id:guid}", async (Guid id, AppDbContext db, ICurrentUser user, HttpContext http, CancellationToken ct) =>
        {
            var session = await db.Sessions.SingleOrDefaultAsync(x => x.Id == id && x.UserId == user.Id, ct) ?? throw ApiException.NotFound();
            session.Revoked = true; await db.SaveChangesAsync(ct);
            if (id == user.SessionId) IdentityService.DeleteCookie(http);
            return Results.NoContent();
        }).RequireAuthorization();
        var me = endpoints.MapGroup("/api/v1/me").WithTags("Me").RequireAuthorization();
        PersonalSpaceEndpoints.Map(endpoints, me);
        PersonalTokens.Map(me);
        me.MapGet("/profile", async (IdentityService service, CancellationToken ct) => service.Self(await service.RequireUser(ct)))
            .WithMetadata(new PersonalTokenAccess("profile.read"));
        me.MapPatch("/profile", async (ProfileRequest body, IdentityService service, HttpContext http, CancellationToken ct) =>
        {
            var user = await service.RequireUser(ct); await service.UpdateProfile(user, body, http, ct); return service.Self(user);
        });
        me.MapGet("/console", async (IdentityService service, IClassProfileQueries classes, AppDbContext db, ICurrentUser current, CancellationToken ct) =>
        {
            var user = await service.RequireUser(ct);
            var shortcuts = new[] {
                new { key = "profile", label = "console.profile", route = "/console/profile", permission = (string?)null },
                new { key = "security", label = "console.security", route = "/console/security", permission = (string?)null },
                new { key = "class", label = "console.classInfo", route = "/class", permission = (string?)null },
                new { key = "admin", label = "console.admin", route = "/admin", permission = (string?)"site.settings.read" },
                new { key = "center", label = "center.title", route = "/center", permission = (string?)null },
                new { key = "admin-users", label = "console.adminUsers", route = "/admin/users", permission = (string?)"users.read" }
            }.Where(x => x.permission is null || current.Can(x.permission));
            return new { user = service.Self(user), linkedMember = await classes.GetLinkedMember(user.Id, ct), shortcuts, unreadNotifications = await db.Notifications.CountAsync(x => x.UserId == user.Id && x.ReadAt == null, ct) };
        });
        MapAdmin(endpoints);
    }
    private static void MapAdmin(IEndpointRouteBuilder endpoints)
    {
        var users = endpoints.MapGroup("/api/v1/admin/users").WithTags("Admin Users").RequireAuthorization();
        users.MapGet("", async (IdentityService service, HttpContext http, CancellationToken ct) =>
        {
            var query = service.Users.Where(x => !x.Deleted); var request = http.Request;
            if (request.Query.TryGetValue("id", out var idText))
            {
                if (!Guid.TryParse(idText, out var id)) throw ApiException.Validation("id", "无效账号 ID");
                query = query.Where(x => x.Id == id);
            }
            if (request.Query.TryGetValue("claimable", out var claimText))
            {
                if (!bool.TryParse(claimText, out var claimable) || !claimable) throw ApiException.Validation("claimable", "须为 true");
                query = query.Where(IdentityService.Claimable);
            }
            var search = Input.Optional(request.Query["q"], "q", 100);
            if (!string.IsNullOrEmpty(search))
            {
                // Case-insensitive on every provider (SQLite/MySQL/PostgreSQL); includes email as the contract promises.
                var needle = search.ToLowerInvariant();
                query = query.Where(x => x.Username.ToLower().Contains(needle) || x.DisplayName.ToLower().Contains(needle)
                    || x.RealName.ToLower().Contains(needle) || (x.Email != null && x.Email.ToLower().Contains(needle)));
            }
            if (request.Query.TryGetValue("role", out var role))
            {
                var value = Input.Optional(role, "role", 64);
                value = RoleNames.Canonical(value);
                query = query.Where(x => x.UserRoles.Any(r => r.Role.Name == value));
            }
            if (request.Query.TryGetValue("status", out var status))
            {
                if (status != "active" && status != "disabled") throw ApiException.Validation("status", "须为 active 或 disabled");
                var disabled = status == "disabled"; query = query.Where(x => x.Disabled == disabled);
            }
            var (page, size) = Input.Paging(request);
            var ordered = QuerySort.Apply(query, request, "-createdAt", new Dictionary<string, string> { ["createdAt"] = "CreatedAt", ["username"] = "Username", ["displayName"] = "DisplayName", ["name"] = "DisplayName" });
            var total = await query.CountAsync(ct);
            var items = await ordered.Skip((page - 1) * size).Take(size).ToListAsync(ct);
            return new Page<AdminUserView>(items.Select(service.Admin).ToArray(), total, page, size);
        }).RequireAuthorization("users.read");
        users.MapGet("/{id:guid}", async (Guid id, IdentityService service, CancellationToken ct) =>
        {
            var user = await service.Users.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            return service.Admin(user);
        }).RequireAuthorization("users.read");
        users.MapPost("", async (UserCreateRequest body, IdentityService service, AppDbContext db, ICurrentUser current, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var names = (body.Roles ?? []).Select(RoleNames.Canonical).Distinct().ToArray();
            if (names.Length == 0) names = [RoleNames.Student];
            var roles = await db.Roles.Where(x => names.Contains(x.Name) && !x.Deleted).ToListAsync(ct);
            if (roles.Count != names.Length) throw ApiException.Validation("roles", "角色不存在");
            await service.GuardRoles(roles, ct);
            var temporaryPassword = body.Password is null ? await service.GenerateTemporaryPassword(ct) : null;
            // An account created without a password gets an undisclosed random main password plus a short-lived
            // temporary password; the holder must set a main password after signing in with it.
            var mainPassword = body.Password ?? await service.GenerateTemporaryPassword(ct);
            Member? member = null;
            if (body.MemberId is { } memberId)
            {
                if (!current.Can("class.members.manage")) throw ApiException.Forbidden();
                member = await db.Members.SingleOrDefaultAsync(x => x.Id == memberId && !x.Deleted, ct) ?? throw ApiException.NotFound();
                Input.Version(http, body.MemberVersion, member.Version);
                if (member.UserId.HasValue) throw ApiException.Conflict("该档案已有登录账号");
            }
            var user = await service.NewUser(body.Username, body.DisplayName, mainPassword, body.Email, roles, ct, member);
            user.Bio = Input.Optional(body.Bio, "bio") ?? "";
            user.RealName = Input.Optional(body.RealName, "realName", 100) ?? "";
            if (temporaryPassword is not null) { service.SetTemporaryPassword(user, temporaryPassword); user.PasswordChangeRequired = true; }
            if (body.Roster is not null)
            {
                if (!current.Can("class.members.manage")) throw ApiException.Forbidden();
                IdentityService.ApplyRoster(user.MemberProfile!, body.Roster);
            }
            await db.SaveChangesAsync(ct);
            await events.Publish(new("user.created", "User", user.Id.ToString(), null, service.Self(user), new UserRegistered(user.Id)), ct);
            if (temporaryPassword is not null) http.Response.Headers.CacheControl = "no-store";
            var view = service.Admin(user); return Results.Created($"/api/v1/admin/users/{user.Id}", new { view.Id, view.Username, view.DisplayName, view.RealName, view.Email, view.AvatarUrl, view.Roles, view.Status, view.CreatedAt, view.LastLoginAt, view.Version, view.MemberId, view.MemberListed, view.MemberVersion, view.CanClaimMember, view.Bio, view.Roster, temporaryPassword, temporaryPasswordExpiresAt = temporaryPassword is null ? (DateTimeOffset?)null : user.TemporaryPasswordExpiresAt, passwordChangeRequired = user.PasswordChangeRequired });
        }).RequireAuthorization("users.manage");
        users.MapPatch("/{id:guid}", async (Guid id, ProfileRequest body, IdentityService service, ICurrentUser current, HttpContext http, CancellationToken ct) =>
        {
            var user = await service.Users.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            await service.GuardManage(user, ct);
            if (body.Roster is not null && !current.Can("class.members.manage")) throw ApiException.Forbidden();
            await service.UpdateProfile(user, body, http, ct, manageRoster: true);
            return service.Admin(user);
        }).RequireAuthorization("users.manage");
        foreach (var action in new[] { "disable", "enable", "reset-password" })
        {
            users.MapPost("/{id:guid}/" + action, async (Guid id, VersionRequest? body, IdentityService service, AppDbContext db, IEventBus events, HttpContext http, CancellationToken ct) =>
            {
                var user = await service.Users.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
                await service.GuardManage(user, ct); if (body?.Version is not null || http.Request.Headers.IfMatch.Count > 0) Input.Version(http, body?.Version, user.Version);
                var before = new { user.Disabled }; string? temporaryPassword = null;
                if (action == "disable") { await service.GuardLastAdmin(user, ct); IdentityService.GuardProtectedAccount(user); user.Disabled = true; }
                else if (action == "enable") { user.Disabled = false; user.FailedAttempts = 0; user.LockedUntil = null; }
                else { temporaryPassword = await service.GenerateTemporaryPassword(ct); service.SetTemporaryPassword(user, temporaryPassword); user.FailedAttempts = 0; user.LockedUntil = null; }
                // A temporary password is an additional short-lived credential; the main password and sessions stay valid.
                if (action == "disable") await service.RevokeSessions(user.Id, null, ct);
                await db.SaveChangesAsync(ct);
                await events.Publish(new("user." + action, "User", user.Id.ToString(), before, new { user.Disabled }, action == "disable" ? new UserDisabled(user.Id) : null), ct);
                if (temporaryPassword is not null) http.Response.Headers.CacheControl = "no-store";
                return action == "reset-password"
                    ? Results.Ok(new { temporaryPassword, temporaryPasswordExpiresAt = user.TemporaryPasswordExpiresAt, user = service.Admin(user) })
                    : Results.Ok(service.Admin(user));
            }).RequireAuthorization("users.manage");
        }
        users.MapPut("/{id:guid}/roles", async (Guid id, RoleAssignment body, IdentityService service, AppDbContext db, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var user = await service.Users.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            await service.GuardManage(user, ct); if (body.Version is not null || http.Request.Headers.IfMatch.Count > 0) Input.Version(http, body.Version, user.Version);
            var ids = body.RoleIds?.Distinct().ToArray() ?? []; var roles = await db.Roles.Where(x => ids.Contains(x.Id) && !x.Deleted).ToListAsync(ct);
            if (roles.Count != ids.Length || roles.Count == 0) throw ApiException.Validation("roleIds", "必须指定有效角色");
            await service.GuardRoles(roles, ct);
            if (user.UserRoles.Any(x => x.Role.Name == "SuperAdmin") && roles.All(x => x.Name != "SuperAdmin")) { IdentityService.GuardProtectedAccount(user); await service.GuardLastAdmin(user, ct); }
            var before = service.Self(user);
            db.UserRoles.RemoveRange(user.UserRoles.Where(x => !ids.Contains(x.RoleId)));
            foreach (var role in roles.Where(x => user.UserRoles.All(r => r.RoleId != x.Id))) user.UserRoles.Add(new() { User = user, UserId = user.Id, Role = role, RoleId = role.Id });
            db.Entry(user).Property(x => x.Version).IsModified = true;
            await service.RevokeSessions(user.Id, null, ct); await db.SaveChangesAsync(ct);
            await events.Publish(new("user.roles_changed", "User", id.ToString(), before, service.Self(user), new UserRolesChanged(id)), ct);
            return Results.NoContent();
        }).RequireAuthorization("users.manage");
        users.MapDelete("/{id:guid}", async (Guid id, IdentityService service, AppDbContext db, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var user = await service.Users.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            await service.GuardManage(user, ct); await service.GuardLastAdmin(user, ct); IdentityService.GuardProtectedAccount(user); if (http.Request.Headers.IfMatch.Count > 0) Input.Version(http, null, user.Version);
            var before = service.Self(user);
            user.Deleted = true;
            IdentityService.ReleaseLoginIdentifiers(user);
            await service.RevokeSessions(id, null, ct);
            if (user.MemberProfile is { } member)
            {
                member.Deleted = true;
                member.Listed = false;
            }
            await db.SaveChangesAsync(ct); await events.Publish(new("user.deleted", "User", id.ToString(), before, null), ct); return Results.NoContent();
        }).RequireAuthorization("users.manage");
        endpoints.MapPost("/api/v1/admin/class/members/{id:guid}/link-user", ClaimMember)
            .RequireAuthorization("users.manage", "class.members.manage");
        MapRolesAndInvites(endpoints);
    }
    public sealed record ClaimRequest(Guid UserId, long Version, long UserVersion, long SourceVersion);

    private static async Task<IResult> ClaimMember(Guid id, ClaimRequest request, IdentityService identity, AppDbContext db, IEventBus events, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var user = await identity.Users.SingleOrDefaultAsync(x => x.Id == request.UserId && !x.Deleted, ct) ?? throw ApiException.NotFound();
        await identity.GuardManage(user, ct);
        var target = await db.Members.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
        var source = user.MemberProfile;
        if (target.UserId != null || source == null || !IdentityService.CanClaimMember(user))
            throw ApiException.Conflict("仅可将空白私有档案合并至尚未开通登录的成员");
        if (target.Version != request.Version || source.Version != request.SourceVersion || user.Version != request.UserVersion)
            throw new ApiException(409, "resource.version_mismatch", "账号或成员档案已变更，请刷新后重试");
        user.MemberProfile = null;
        source.UserId = null;
        source.Deleted = true;
        await db.SaveChangesAsync(ct);
        user.MemberProfile = target;
        target.UserId = user.Id;
        if (user.AvatarId is { } avatar) target.AvatarUrl = $"/api/v1/media/{avatar}";
        user.DisplayName = target.DisplayName;
        db.Entry(user).Property(x => x.Version).IsModified = true;
        await db.SaveChangesAsync(ct);
        await events.Publish(new("member.claimed", "Member", target.Id.ToString(), new { memberId = source.Id }, new { memberId = target.Id, userId = user.Id }, new MemberLinked(target.Id, user.Id)), ct);
        await transaction.CommitAsync(ct);
        return Results.Ok(new { target.Id, target.DisplayName, target.Listed, target.Title, target.AvatarUrl, target.JoinedOn, target.Role, target.Intro, target.Version, linkedUserId = user.Id });
    }

    private static void MapRolesAndInvites(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/v1/admin/assignable-roles", async (IdentityService identity, AppDbContext db, ICurrentUser current, CancellationToken ct) =>
        {
            if (!current.Can("users.manage") && !current.Can("invites.manage") && !current.Can("roles.manage")) throw ApiException.Forbidden();
            var actor = await identity.RequireUser(ct);
            var groups = await db.Roles.AsNoTracking().Where(x => !x.Deleted).OrderBy(x => x.Name).ToListAsync(ct);
            return groups.Where(role => identity.CanGrant(actor, role)).Select(role => new { role.Id, role.Name }).ToArray();
        }).RequireAuthorization().WithTags("Roles");
        var roles = endpoints.MapGroup("/api/v1/admin/roles").WithTags("Roles").RequireAuthorization("roles.manage");
        roles.MapGet("", async (AppDbContext db, CancellationToken ct) => await db.Roles.AsNoTracking().Where(x => !x.Deleted).OrderBy(x => x.Name).ToListAsync(ct));
        roles.MapGet("/{id:guid}", async (Guid id, AppDbContext db, CancellationToken ct) => await db.Roles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound());
        roles.MapPost("", async (RoleRequest body, AppDbContext db, IPermissionCatalog catalog, IdentityService identity, IEventBus events, CancellationToken ct) =>
        {
            var role = new Role(); await ApplyRole(role, body, db, catalog, identity, ct); db.Roles.Add(role); await db.SaveChangesAsync(ct);
            await events.Publish(new("role.created", "Role", role.Id.ToString(), null, role), ct); return Results.Created($"/api/v1/admin/roles/{role.Id}", role);
        });
        roles.MapPut("/{id:guid}", async (Guid id, RoleRequest body, AppDbContext db, IPermissionCatalog catalog, IdentityService identity, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var role = await db.Roles.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            if (body.Version is not null || http.Request.Headers.IfMatch.Count > 0) Input.Version(http, body.Version, role.Version);
            if (role.Name == "SuperAdmin") throw ApiException.Conflict("SuperAdmin 权限不可修改");
            await identity.GuardRoles([role], ct);
            if (role.BuiltIn && role.Name != body.Name) throw ApiException.Conflict("内置角色不可重命名");
            var before = new { role.Name, role.Description, role.Permissions };
            await ApplyRole(role, body, db, catalog, identity, ct); await db.SaveChangesAsync(ct);
            await events.Publish(new("role.updated", "Role", role.Id.ToString(), before, role), ct); return role;
        });
        roles.MapDelete("/{id:guid}", async (Guid id, AppDbContext db, IdentityService identity, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var role = await db.Roles.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            if (http.Request.Headers.IfMatch.Count > 0) Input.Version(http, null, role.Version);
            await identity.GuardRoles([role], ct);
            if (role.BuiltIn || await db.UserRoles.AnyAsync(x => x.RoleId == id && !x.User.Deleted, ct) || await db.Invites.AnyAsync(x => x.RoleId == id && !x.Deleted, ct)) throw ApiException.Conflict("内置或仍被使用的角色不可删除");
            role.Deleted = true; await db.SaveChangesAsync(ct); await events.Publish(new("role.deleted", "Role", id.ToString(), role, null), ct); return Results.NoContent();
        });
        endpoints.MapGet("/api/v1/admin/permissions", (IPermissionCatalog catalog) => catalog.All.GroupBy(x => x.Module).Select(x => new { module = x.Key, permissions = x.ToArray() })).RequireAuthorization("roles.manage").WithTags("Roles");
        var invites = endpoints.MapGroup("/api/v1/admin/invites").WithTags("Invites").RequireAuthorization("invites.manage");
        invites.MapGet("", async (AppDbContext db, IdentityService identity, HttpContext http, CancellationToken ct) =>
        {
            // 邀请码是授予角色的凭据：列表和撤销都只能覆盖操作者本身可授予的角色（与 assignable-roles 对齐）。
            // 否则仅有 invites.manage 的“老师”可以读到 SuperAdmin 或其它高权角色的邀请码并抢注账号。
            var actor = await identity.RequireUser(ct);
            var grantable = (await db.Roles.AsNoTracking().Where(x => !x.Deleted).ToListAsync(ct))
                .Where(role => identity.CanGrant(actor, role)).ToDictionary(role => role.Id, role => role.Name);
            var query = db.Invites.AsNoTracking().Where(x => !x.Deleted && grantable.Keys.Contains(x.RoleId));
            var page = await QuerySort.Page(query, http.Request, ct);
            return new Page<object>(page.Items.Select(x => (object)new { x.Id, x.Code, role = grantable[x.RoleId], x.MaxUses, expiresAt = x.ExpiresAt.Year >= 9999 ? (DateTimeOffset?)null : x.ExpiresAt, x.UsedCount, x.Version, x.CreatedAt }).ToArray(), page.Total, page.Number, page.PageSize);
        });
        invites.MapPost("", async (InviteRequest body, AppDbContext db, IdentityService identity, IClock clock, IEventBus events, CancellationToken ct) =>
        {
            if (body.MaxUses is < 1 or > 10000 || (body.ExpiresAt is { } expiry && expiry <= clock.UtcNow)) throw ApiException.Validation("expiresAt", "使用次数须为 1–10000，到期时间（填写时）须在未来");
            var roleName = string.IsNullOrWhiteSpace(body.Role) ? RoleNames.Student : RoleNames.Canonical(body.Role);
            var role = await db.Roles.SingleOrDefaultAsync(x => x.Name == roleName && !x.Deleted, ct) ?? throw ApiException.Validation("role", "角色不存在");
            await identity.GuardRoles([role], ct);
            var code = body.Code is null ? IdentityService.NewToken()[..24] : Input.Required(body.Code, "code", 64);
            if (code.Length < 12) throw ApiException.Validation("code", "邀请码至少 12 位");
            if (await db.Invites.AnyAsync(x => x.Code == code, ct)) throw ApiException.Conflict("邀请码已存在");
            var invite = new Invite { Code = code, RoleId = role.Id, MaxUses = body.MaxUses, ExpiresAt = (body.ExpiresAt ?? DateTimeOffset.MaxValue).ToUniversalTime() };
            db.Invites.Add(invite); await db.SaveChangesAsync(ct);
            await events.Publish(new("invite.created", "Invite", invite.Id.ToString(), null, new { invite.Id, role = role.Name, invite.MaxUses, invite.ExpiresAt }), ct);
            return Results.Created($"/api/v1/admin/invites/{invite.Id}", new { invite.Id, invite.Code, role = role.Name, invite.MaxUses, expiresAt = invite.ExpiresAt.Year >= 9999 ? (DateTimeOffset?)null : invite.ExpiresAt, invite.UsedCount, invite.Version });
        });
        invites.MapDelete("/{id:guid}", async (Guid id, AppDbContext db, IdentityService identity, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var invite = await db.Invites.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            var role = await db.Roles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == invite.RoleId && !x.Deleted, ct);
            if (role is null || !identity.CanGrant(await identity.RequireUser(ct), role)) throw ApiException.Forbidden();
            if (http.Request.Headers.IfMatch.Count > 0) Input.Version(http, null, invite.Version); invite.Deleted = true; await db.SaveChangesAsync(ct);
            await events.Publish(new("invite.deleted", "Invite", id.ToString(), new { invite.Id }, null), ct); return Results.NoContent();
        });

        var applications = endpoints.MapGroup("/api/v1/admin/registration-applications").WithTags("RegistrationApplications");
        applications.MapGet("", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
        {
            var query = db.RegistrationApplications.AsNoTracking().Where(x => !x.Deleted);
            var status = Input.Optional(http.Request.Query["status"], "status", 16);
            if (!string.IsNullOrEmpty(status))
            {
                if (status is not ("pending" or "approved" or "rejected")) throw ApiException.Validation("status", "须为 pending、approved 或 rejected");
                query = query.Where(x => x.Status == status);
            }
            var search = Input.Optional(http.Request.Query["q"], "q", 100);
            if (!string.IsNullOrEmpty(search))
            {
                var needle = search.ToLowerInvariant();
                query = query.Where(x => x.Username.ToLower().Contains(needle) || x.DisplayName.ToLower().Contains(needle)
                    || x.RealName.ToLower().Contains(needle) || (x.Email != null && x.Email.ToLower().Contains(needle)));
            }
            var (page, size) = Input.Paging(http.Request);
            var total = await query.CountAsync(ct);
            var items = await query.OrderByDescending(x => x.CreatedAt).Skip((page - 1) * size).Take(size).ToListAsync(ct);
            var reviewerIds = items.Where(x => x.ReviewedBy.HasValue).Select(x => x.ReviewedBy!.Value).Distinct().ToArray();
            var reviewers = reviewerIds.Length == 0 ? new Dictionary<Guid, string>()
                : await db.Users.Where(x => reviewerIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.DisplayName, ct);
            return new Page<RegistrationApplicationView>(items.Select(x => ApplicationView(x, reviewers)).ToArray(), total, page, size);
        }).RequireAuthorization("users.read");
        applications.MapPost("/{id:guid}/approve", async (Guid id, RegistrationDecisionRequest? body, IdentityService service, AppDbContext db,
            ICurrentUser current, IClock clock, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var application = await db.RegistrationApplications.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            if (application.Status != "pending") throw new ApiException(409, "registration.already_reviewed", "该申请已处理，请刷新列表");
            Input.Version(http, body?.Version, application.Version);
            var role = await db.Roles.SingleOrDefaultAsync(x => x.Name == RoleNames.Student && !x.Deleted, ct)
                ?? throw new ApiException(409, "role.missing", "默认角色「同学」不存在，无法通过申请");
            var before = new { application.Status };
            var user = await service.NewUser(application.Username, application.DisplayName, "", application.Email, [role], ct,
                passwordHash: application.PasswordHash);
            user.RealName = application.RealName;
            application.Status = "approved";
            application.ReviewNote = Input.Optional(body?.Note, "note", 500);
            application.ReviewedBy = current.Id;
            application.ReviewedAt = clock.UtcNow;
            application.UserId = user.Id;
            application.Version++;
            await db.SaveChangesAsync(ct);
            await events.Publish(new("registration.approved", "RegistrationApplication", application.Id.ToString(), before,
                new { application.Status, application.ReviewNote, application.UserId }, new UserRegistered(user.Id)), ct);
            await events.Publish(new("user.created", "User", user.Id.ToString(), null, service.Self(user), new UserRegistered(user.Id)), ct);
            return Results.Ok(new { application = ApplicationView(application, new Dictionary<Guid, string>()), user = service.Admin(user) });
        }).RequireAuthorization("users.manage");
        applications.MapPost("/{id:guid}/reject", async (Guid id, RegistrationDecisionRequest? body, AppDbContext db, ICurrentUser current,
            IClock clock, IEventBus events, HttpContext http, CancellationToken ct) =>
        {
            var application = await db.RegistrationApplications.SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct) ?? throw ApiException.NotFound();
            if (application.Status != "pending") throw new ApiException(409, "registration.already_reviewed", "该申请已处理，请刷新列表");
            Input.Version(http, body?.Version, application.Version);
            var before = new { application.Status };
            application.Status = "rejected";
            application.ReviewNote = Input.Optional(body?.Note, "note", 500);
            application.ReviewedBy = current.Id;
            application.ReviewedAt = clock.UtcNow;
            application.Version++;
            await db.SaveChangesAsync(ct);
            await events.Publish(new("registration.rejected", "RegistrationApplication", application.Id.ToString(), before,
                new { application.Status, application.ReviewNote }, null), ct);
            return Results.Ok(new { application = ApplicationView(application, new Dictionary<Guid, string>()) });
        }).RequireAuthorization("users.manage");
    }
    private static RegistrationApplicationView ApplicationView(RegistrationApplication application, IReadOnlyDictionary<Guid, string> reviewers) =>
        new(application.Id, application.Username, application.DisplayName, application.RealName, application.Email, application.Status,
            application.ReviewNote, application.ReviewedBy,
            application.ReviewedBy is { } id && reviewers.TryGetValue(id, out var name) ? name : null,
            application.ReviewedAt, application.UserId, application.CreatedAt, application.Version);
    private static async Task ApplyRole(Role role, RoleRequest body, AppDbContext db, IPermissionCatalog catalog, IdentityService identity, CancellationToken ct)
    {
        var name = Input.Required(body.Name, "name", 64);
        if (await db.Roles.AnyAsync(x => x.Id != role.Id && x.Name == name, ct)) throw ApiException.Conflict("角色名称已存在");
        var permissions = body.Permissions?.Distinct().Order(StringComparer.Ordinal).ToArray() ?? [];
        if (permissions.Except(role.Permissions).Except(catalog.All.Select(x => x.Code)).Any()) throw ApiException.Validation("permissions", "包含未注册的权限码");
        var candidate = new Role { Name = name, Permissions = permissions }; await identity.GuardRoles([candidate], ct);
        role.Name = name; role.Description = Input.Optional(body.Description, "description") ?? ""; role.Permissions = permissions;
    }
}
