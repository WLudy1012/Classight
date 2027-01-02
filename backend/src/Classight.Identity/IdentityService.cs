using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Classight.Contracts;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;

namespace Classight.Identity;

public record AccountRoster(Guid Id, bool Listed, string? Title, DateOnly? JoinedOn, string? Intro, long Version)
{
    public static AccountRoster? For(User user) => user.MemberProfile is { Deleted: false } m ? new(m.Id, m.Listed, m.Title, m.JoinedOn, m.Intro, m.Version) : null;
}
public record RosterUpdate(long? Version = null, string? Intro = null, bool? Listed = null, string? Title = null, string? JoinedOn = null);
public record UserSelf(Guid Id, string Username, string DisplayName, string RealName, string? AvatarUrl, string? Email, string Bio, string[] Roles, string[] Permissions, DateTimeOffset CreatedAt, long Version, AccountRoster? Roster, bool PasswordChangeRequired = false);
public record AdminUserView(Guid Id, string Username, string DisplayName, string RealName, string? Email, string? AvatarUrl, string[] Roles, string Status, DateTimeOffset CreatedAt, DateTimeOffset? LastLoginAt, long Version, Guid? MemberId, bool MemberListed, long? MemberVersion, bool CanClaimMember, string Bio, AccountRoster? Roster);
public record LoginRequest(string Account, string Password, CaptchaProof? Captcha = null);
public record RegisterRequest(string InviteCode, string Username, string DisplayName, string Password, string? Email, CaptchaProof? Captcha = null, string? RealName = null);
public record RegistrationApplicationRequest(string Username, string DisplayName, string? RealName, string? Email, string Password, CaptchaProof? Captcha = null);
public record RegistrationDecisionRequest(string? Note = null, long? Version = null);
public record RegistrationApplicationView(Guid Id, string Username, string DisplayName, string RealName, string? Email, string Status,
    string? ReviewNote, Guid? ReviewedBy, string? ReviewerName, DateTimeOffset? ReviewedAt, Guid? UserId, DateTimeOffset CreatedAt, long Version);
public record ChangePasswordRequest(string? CurrentPassword, string NewPassword);
public record ProfileRequest(string? DisplayName, string? Bio, string? Email, long? Version, RosterUpdate? Roster = null, string? RealName = null, string? Username = null);
public record RoleAssignment(Guid[] RoleIds, long? Version);
public record UserCreateRequest(string Username, string DisplayName, string? Password, string? Email, string[] Roles, Guid? MemberId = null, long? MemberVersion = null, string? Bio = null, RosterUpdate? Roster = null, string? RealName = null);
public record VersionRequest(long? Version);
public record RoleRequest(string Name, string? Description, string[] Permissions, long? Version);
public record InviteRequest(string? Code, string Role, int MaxUses, DateTimeOffset? ExpiresAt);

public sealed class IdentityService(AppDbContext db, ISiteSettingsReader settings, IConfiguration config, IClock clock, ICurrentUser current, IEventBus events, IJwtKeyProvider jwtKeys, IDistributedLock locks) : IIdentityQueries
{
    public const string DeletedLoginPrefix = "~DELETED-";

    public static void ReleaseLoginIdentifiers(User user)
    {
        user.NormalizedUsername = $"{DeletedLoginPrefix}{user.Id:N}";
        user.NormalizedEmail = null;
    }
    public const string CookieName = "classight.refresh";
    private readonly PasswordHasher<User> hasher = new(new Microsoft.Extensions.Options.OptionsWrapper<PasswordHasherOptions>(new() { IterationCount = 210000 }));
    public IQueryable<User> Users => db.Users.Include(x => x.MemberProfile).Include(x => x.UserRoles).ThenInclude(x => x.Role);
    public async Task<User> RequireUser(CancellationToken ct) => await Users.SingleOrDefaultAsync(x => x.Id == current.Id && !x.Deleted, ct) ?? throw ApiException.NotFound();
    public UserSelf Self(User user) => new(user.Id, user.Username, user.DisplayName, user.RealName, user.AvatarId is { } avatar ? $"/api/v1/media/{avatar}" : user.MemberProfile?.AvatarUrl, user.Email, user.Bio, user.UserRoles.Where(x => !x.Role.Deleted).Select(x => x.Role.Name).ToArray(), Permissions(user), user.CreatedAt, user.Version, AccountRoster.For(user), user.PasswordChangeRequired);
    public AdminUserView Admin(User user) => new(user.Id, user.Username, user.DisplayName, user.RealName, user.Email, user.AvatarId is { } avatar ? $"/api/v1/media/{avatar}" : user.MemberProfile?.AvatarUrl, user.UserRoles.Where(x => !x.Role.Deleted).Select(x => x.Role.Name).ToArray(), user.Disabled ? "disabled" : "active", user.CreatedAt, user.LastLoginAt, user.Version, user.MemberProfile?.Id, user.MemberProfile?.Listed ?? false, user.MemberProfile?.Version, CanClaimMember(user), user.Bio, current.Can("class.members.manage") ? AccountRoster.For(user) : null);
    public static readonly System.Linq.Expressions.Expression<Func<User, bool>> Claimable = u => u.MemberProfile != null && !u.MemberProfile.Deleted && !u.MemberProfile.Listed && u.MemberProfile.Id == u.Id && u.MemberProfile.Role == "student" && (u.MemberProfile.Title == null || u.MemberProfile.Title == "") && (u.MemberProfile.Intro == null || u.MemberProfile.Intro == "") && (u.AvatarId.HasValue || u.MemberProfile.AvatarUrl == null || u.MemberProfile.AvatarUrl == "") && u.MemberProfile.JoinedOn == null;
    public static readonly Func<User, bool> CanClaimMember = Claimable.Compile();
    public static Member PrivateProfile(User user) => new() { Id = user.Id, UserId = user.Id, DisplayName = user.DisplayName, CreatedAt = user.CreatedAt, Listed = false };
    public static string[] Permissions(User user) => user.UserRoles.Where(x => !x.Role.Deleted).SelectMany(x => x.Role.Permissions).Distinct().Order().ToArray();
    public async Task<UserSummary?> GetUser(Guid id, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().Include(u => u.MemberProfile).SingleOrDefaultAsync(x => x.Id == id && !x.Deleted, ct);
        return user is null ? null : new(user.Id, user.Username, user.DisplayName, user.AvatarId is { } avatar ? $"/api/v1/media/{avatar}" : user.MemberProfile?.AvatarUrl);
    }
    public async Task ValidatePassword(string password, CancellationToken ct)
    {
        var policy = await settings.Get<SecuritySettings>("security", ct);
        if (string.IsNullOrEmpty(password) || password.Length < policy.MinPasswordLength || password.Length > 128 || !password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            throw new ApiException(422, "password.too_weak", $"密码需为 {policy.MinPasswordLength}–128 位，包含字母和数字");
    }
    /// <summary>Lifetime of an administrator-issued secondary password (single use; the main password is untouched).</summary>
    public static readonly TimeSpan TemporaryPasswordLifetime = TimeSpan.FromHours(2);

    public async Task<string> GenerateTemporaryPassword(CancellationToken ct)
    {
        var policy = await settings.Get<SecuritySettings>("security", ct);
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%+";
        string password;
        do
        {
            password = RandomNumberGenerator.GetString(alphabet, Math.Max(24, policy.MinPasswordLength));
        } while (!password.Any(char.IsUpper) || !password.Any(char.IsLower) || !password.Any(char.IsDigit) || password.All(char.IsLetterOrDigit));
        return password;
    }
    public void SetPassword(User user, string password)
    {
        user.PasswordHash = hasher.HashPassword(user, password);
        user.FailedAttempts = 0; user.LockedUntil = null;
        user.TemporaryPasswordHash = null; user.TemporaryPasswordExpiresAt = null;
        user.PasswordChangeRequired = false;
    }
    /// <summary>Stores a short-lived secondary password without touching the main password.</summary>
    public void SetTemporaryPassword(User user, string password)
    {
        user.TemporaryPasswordHash = hasher.HashPassword(user, password);
        user.TemporaryPasswordExpiresAt = clock.UtcNow.Add(TemporaryPasswordLifetime);
    }
    public void ClearTemporaryPassword(User user) { user.TemporaryPasswordHash = null; user.TemporaryPasswordExpiresAt = null; }
    public bool Verify(User user, string? password) => !string.IsNullOrEmpty(password) && password.Length <= 128 && hasher.VerifyHashedPassword(user, user.PasswordHash, password) != PasswordVerificationResult.Failed;
    public bool VerifyTemporary(User user, string? password) =>
        !string.IsNullOrEmpty(password) && password.Length <= 128 && !string.IsNullOrEmpty(user.TemporaryPasswordHash)
        && user.TemporaryPasswordExpiresAt > clock.UtcNow
        && hasher.VerifyHashedPassword(user, user.TemporaryPasswordHash, password) != PasswordVerificationResult.Failed;
    /// <summary>Hashes a password for storage without creating an account yet (used by registration applications).</summary>
    public string HashPassword(string password) => hasher.HashPassword(new User(), password);
    public async Task<User> NewUser(string username, string displayName, string password, string? email, IReadOnlyList<Role> roles, CancellationToken ct, Member? existingMember = null, string? passwordHash = null)
    {
        username = CheckUsername(username);
        email = Input.Email(email);
        var normalized = username.ToUpperInvariant(); var normalizedEmail = email?.ToUpperInvariant();
        if (await db.Users.AnyAsync(x => x.NormalizedUsername == normalized || normalizedEmail != null && x.NormalizedEmail == normalizedEmail, ct)) throw new ApiException(409, "user.already_exists", "用户名或邮箱已被使用");
        if (passwordHash is null) await ValidatePassword(password, ct);
        var user = new User { Username = username, NormalizedUsername = normalized, DisplayName = existingMember?.DisplayName ?? Input.Required(displayName, "displayName", 100), Email = email, NormalizedEmail = normalizedEmail, CreatedAt = clock.UtcNow };
        if (passwordHash is null) SetPassword(user, password);
        else { user.PasswordHash = passwordHash; user.PasswordChangeRequired = false; }
        user.UserRoles = roles.Select(role => new UserRole { User = user, UserId = user.Id, Role = role, RoleId = role.Id }).ToList();
        db.Users.Add(user);
        user.MemberProfile = existingMember ?? PrivateProfile(user);
        user.MemberProfile.UserId = user.Id;
        if (existingMember is null) db.Members.Add(user.MemberProfile);
        return user;
    }
    public async Task<object> Login(LoginRequest request, HttpContext context, CancellationToken ct)
    {
        var account = Input.Required(request.Account, "account", 254).ToUpperInvariant();
        var matches = Users.Where(x => !x.Deleted && (x.NormalizedUsername == account || x.NormalizedEmail == account));
        var id = await matches.Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);
        await using var lease = id.HasValue ? await locks.Acquire($"login:{id.Value:N}", ct) : null;
        var user = id.HasValue ? await matches.SingleOrDefaultAsync(x => x.Id == id.Value, ct) : null;
        if (user?.LockedUntil > clock.UtcNow) throw new ApiException(423, "auth.account_locked", "账号暂时锁定，请稍后重试");
        var main = user is not null && Verify(user, request.Password);
        var temporary = user is not null && !main && VerifyTemporary(user, request.Password);
        if (user is null || !main && !temporary)
        {
            if (user is not null)
            {
                user.FailedAttempts = user.LockedUntil.HasValue ? 1 : user.FailedAttempts + 1;
                user.LockedUntil = user.FailedAttempts >= 5 ? clock.UtcNow.AddMinutes(15) : null;
                await db.SaveChangesAsync(ct);
            }
            else hasher.HashPassword(new User(), "timing-equalization-password");
            throw new ApiException(401, "auth.invalid_credentials", "账号或密码错误");
        }
        if (user.Disabled) throw new ApiException(403, "auth.account_disabled", "账号已禁用");
        // An administrator-issued temporary password is a secondary credential: single use, short lived.
        if (temporary) ClearTemporaryPassword(user);
        user.FailedAttempts = 0; user.LockedUntil = null; user.LastLoginAt = clock.UtcNow;
        return await SignIn(user, context, ct);
    }
    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
    public static string NewToken() => Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(48));
    public async Task<object> SignIn(User user, HttpContext context, CancellationToken ct)
    {
        var policy = await settings.Get<SecuritySettings>("security", ct);
        var token = NewToken();
        var session = new Session { UserId = user.Id, RefreshHash = Hash(token), ExpiresAt = clock.UtcNow.AddHours(policy.SessionHours), LastSeenAt = clock.UtcNow, CreatedAt = clock.UtcNow, Device = context.Request.Headers.UserAgent.ToString()[..Math.Min(context.Request.Headers.UserAgent.ToString().Length, 300)], Ip = context.Connection.RemoteIpAddress?.ToString() ?? "unknown" };
        db.Sessions.Add(session); await db.SaveChangesAsync(ct);
        SetCookie(context, token, session.ExpiresAt);
        var (accessToken, expiresIn) = AccessToken(user, session, policy.AccessTokenMinutes);
        return new { accessToken, expiresIn, user = Self(user) };
    }
    public async Task<object> Refresh(HttpContext context, CancellationToken ct)
    {
        var raw = context.Request.Cookies[CookieName];
        if (string.IsNullOrEmpty(raw) || raw.Length > 200) throw new ApiException(401, "auth.token_invalid", "刷新令牌无效");
        var hash = Hash(raw);
        var used = await db.UsedRefreshTokens.SingleOrDefaultAsync(x => x.Hash == hash, ct);
        if (used is not null)
        {
            var previous = await db.Sessions.SingleOrDefaultAsync(x => x.Id == used.SessionId, ct);
            if (previous is not null) { previous.Revoked = true; await db.SaveChangesAsync(ct); }
            DeleteCookie(context);
            throw new ApiException(401, "auth.token_invalid", "检测到刷新令牌重放，会话已撤销");
        }
        var session = await db.Sessions.SingleOrDefaultAsync(x => x.RefreshHash == hash, ct);
        if (session is null || session.Revoked) throw new ApiException(401, "auth.token_invalid", "刷新令牌无效");
        if (session.ExpiresAt <= clock.UtcNow) throw new ApiException(401, "auth.token_expired", "会话已过期");
        var user = await Users.SingleAsync(x => x.Id == session.UserId, ct);
        if (user.Disabled || user.Deleted) throw new ApiException(403, "auth.account_disabled", "账号已禁用");
        var next = NewToken();
        db.UsedRefreshTokens.Add(new() { SessionId = session.Id, Hash = hash, CreatedAt = clock.UtcNow });
        session.RefreshHash = Hash(next); session.LastSeenAt = clock.UtcNow;
        await db.SaveChangesAsync(ct);
        SetCookie(context, next, session.ExpiresAt);
        var policy = await settings.Get<SecuritySettings>("security", ct);
        var (accessToken, expiresIn) = AccessToken(user, session, policy.AccessTokenMinutes);
        return new { accessToken, expiresIn };
    }
    private (string, int) AccessToken(User user, Session session, int minutes)
    {
        var claims = new List<Claim> { new(JwtRegisteredClaimNames.Sub, user.Id.ToString()), new("sid", session.Id.ToString()), new(JwtRegisteredClaimNames.Jti, Guid.CreateVersion7().ToString()) };
        var token = new JwtSecurityToken(config["Jwt:Issuer"], config["Jwt:Audience"], claims, clock.UtcNow.UtcDateTime, clock.UtcNow.AddMinutes(minutes).UtcDateTime, new SigningCredentials(new SymmetricSecurityKey(jwtKeys.KeyBytes), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), minutes * 60);
    }
    public static void SetCookie(HttpContext context, string value, DateTimeOffset expiry) => context.Response.Cookies.Append(CookieName, value, new CookieOptions { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/api/v1/auth", Expires = expiry, IsEssential = true });
    public static void DeleteCookie(HttpContext context) => context.Response.Cookies.Delete(CookieName, new CookieOptions { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/api/v1/auth" });
    public async Task RevokeSessions(Guid userId, Guid? except, CancellationToken ct)
    {
        foreach (var session in await db.Sessions.Where(x => x.UserId == userId && !x.Revoked && x.Id != except).ToListAsync(ct)) session.Revoked = true;
    }
    public static void ApplyRoster(Member member, RosterUpdate fields)
    {
        if (fields.Intro is not null) member.Intro = Input.Optional(fields.Intro, "intro");
        if (fields.Listed.HasValue) member.Listed = fields.Listed.Value;
        if (fields.Title is not null) member.Title = Input.Optional(fields.Title, "title", 100);
        if (fields.JoinedOn is not null)
        {
            if (fields.JoinedOn.Length == 0) member.JoinedOn = null;
            else if (DateOnly.TryParseExact(fields.JoinedOn, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)) member.JoinedOn = date;
            else throw ApiException.Validation("joinedOn", "日期格式须为 YYYY-MM-DD");
        }
    }
    public async Task UpdateProfile(User user, ProfileRequest request, HttpContext context, CancellationToken ct, bool manageRoster = false)
    {
        Input.Version(context, request.Version, user.Version);
        var before = Self(user);
        // Username is the account's unique login identifier. It can be changed, but normalized values must stay
        // unique across all accounts (including soft-deleted ones, whose names remain reserved like at creation).
        if (request.Username is not null)
        {
            var username = CheckUsername(request.Username);
            var normalizedUsername = username.ToUpperInvariant();
            if (normalizedUsername != user.NormalizedUsername)
            {
                if (await db.Users.AnyAsync(x => x.Id != user.Id && x.NormalizedUsername == normalizedUsername, ct))
                    throw new ApiException(409, "user.already_exists", "用户名已被使用", new Dictionary<string, string[]> { ["username"] = ["用户名已被使用"] });
                user.Username = username;
                user.NormalizedUsername = normalizedUsername;
            }
            else
            {
                // Allow a case-only change while keeping the normalized key untouched.
                user.Username = username;
            }
        }
        if (request.DisplayName is not null)
        {
            user.DisplayName = Input.Required(request.DisplayName, "displayName", 100);
            var profile = user.MemberProfile ?? throw ApiException.Conflict("账号缺少成员档案");
            profile.DisplayName = user.DisplayName;
        }
        if (request.RealName is not null) user.RealName = Input.Optional(request.RealName, "realName", 100) ?? "";
        if (request.Roster is { } fields)
        {
            var member = user.MemberProfile ?? throw ApiException.Conflict("账号缺少成员档案");
            if (fields.Version != member.Version) throw new ApiException(409, "resource.version_mismatch", "班级资料已更新，请重新加载");
            if (!manageRoster && (fields.Listed.HasValue || fields.Title is not null || fields.JoinedOn is not null)) throw ApiException.Forbidden();
            ApplyRoster(member, fields);
            db.Entry(user).Property(x => x.Version).IsModified = true;
        }
        if (request.Bio is not null) user.Bio = Input.Optional(request.Bio, "bio") ?? "";
        if (request.Email is not null)
        {
            var email = Input.Email(request.Email); var normalized = email?.ToUpperInvariant();
            if (normalized is not null && await db.Users.AnyAsync(x => x.Id != user.Id && x.NormalizedEmail == normalized, ct)) throw new ApiException(409, "user.already_exists", "邮箱已被使用");
            user.Email = email; user.NormalizedEmail = normalized;
        }
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (request.Username is not null && IsUniqueViolation(ex))
        {
            // Lost a race with another request taking the same name: the unique index on NormalizedUsername is the
            // final guard. Surface it like the pre-check above instead of a 500.
            db.ChangeTracker.Clear();
            throw new ApiException(409, "user.already_exists", "用户名已被使用", new Dictionary<string, string[]> { ["username"] = ["用户名已被使用"] });
        }
        await events.Publish(new("user.updated", "User", user.Id.ToString(), before, Self(user)), ct);
    }

    /// <summary>Validates an account name and returns the trimmed value. Rules match registration/admin creation.</summary>
    public static string CheckUsername(string? value)
    {
        var username = Input.Required(value, "username", 64);
        if (!System.Text.RegularExpressions.Regex.IsMatch(username, "^[a-zA-Z0-9_][a-zA-Z0-9_.-]{2,63}$"))
            throw ApiException.Validation("username", "用户名须为 3–64 位字母、数字、下划线、点或连字符");
        return username;
    }

    private static bool IsUniqueViolation(DbUpdateException ex)
    {
        for (Exception? e = ex; e is not null; e = e.InnerException)
        {
            var text = e.Message;
            if (text.Contains("Duplicate entry", StringComparison.OrdinalIgnoreCase)
                || text.Contains("UNIQUE constraint", StringComparison.OrdinalIgnoreCase)
                || text.Contains("duplicate key", StringComparison.OrdinalIgnoreCase)
                || text.Contains("23505", StringComparison.Ordinal)
                || text.Contains("1062", StringComparison.Ordinal)) return true;
        }
        return false;
    }
    public async Task GuardManage(User target, CancellationToken ct)
    {
        var actor = await RequireUser(ct);
        if (target.UserRoles.Any(x => x.Role.Name == "SuperAdmin") && !actor.UserRoles.Any(x => x.Role.Name == "SuperAdmin")) throw ApiException.Forbidden();
        if (Permissions(target).Any(permission => !current.Can(permission))) throw ApiException.Forbidden();
    }
    public async Task GuardRoles(IEnumerable<Role> roles, CancellationToken ct)
    {
        var actor = await RequireUser(ct);
        if (!roles.All(role => CanGrant(actor, role))) throw ApiException.Forbidden();
    }
    public bool CanGrant(User actor, Role role) =>
        (role.Name != "SuperAdmin" || actor.UserRoles.Any(x => x.Role.Name == "SuperAdmin" && !x.Role.Deleted))
        && role.Permissions.All(current.Can);
    public async Task GuardLastAdmin(User target, CancellationToken ct)
    {
        if (target.Id == current.Id) throw ApiException.Conflict("不能通过此接口禁用、删除或降级当前账号");
        if (target.UserRoles.Any(x => x.Role.Name == RoleNames.Owner) && !await db.Users.AnyAsync(x => x.Id != target.Id && !x.Deleted && !x.Disabled && x.UserRoles.Any(r => r.Role.Name == RoleNames.Owner), ct)) throw ApiException.Conflict("必须保留至少一个可用的 SuperAdmin");
    }
    /// <summary>SuperAdmin accounts cannot be deleted, disabled or demoted by anyone, including other SuperAdmins.</summary>
    public static void GuardProtectedAccount(User target)
    {
        if (target.UserRoles.Any(x => !x.Role.Deleted && x.Role.Name == RoleNames.Owner))
            throw ApiException.Conflict("SuperAdmin 账户受保护，不能删除、禁用或移除其超级管理员角色");
    }
}
