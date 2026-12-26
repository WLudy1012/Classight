using System.Net.Http.Json;
using Classight.Api;
using Classight.Platform;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace Classight.IntegrationTests;

public sealed class RoleMigrationTests
{
    [Fact]
    public async Task Legacy_admin_role_is_merged_into_teacher_role_without_losing_assignments()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var member = await Kit.Member(app, admin, "role_merge_member");

        Guid adminRoleId;
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var legacy = new Role { Name = "Admin", Description = "Legacy administrator", BuiltIn = true, Permissions = ["users.manage"] };
            db.Roles.Add(legacy);
            var invite = new Invite { Code = "LEGACYADMIN", RoleId = legacy.Id, MaxUses = 1, ExpiresAt = DateTimeOffset.UtcNow.AddDays(1) };
            db.Invites.Add(invite);
            db.UserRoles.Add(new UserRole { UserId = member.Id, RoleId = legacy.Id });
            await db.SaveChangesAsync();
            adminRoleId = legacy.Id;
        }

        await DatabaseBootstrap.Initialize(app.Services, app.Services.GetRequiredService<IConfiguration>(), app.Services.GetRequiredService<IHostEnvironment>(), CancellationToken.None);

        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.True((await db.Roles.SingleAsync(x => x.Id == adminRoleId)).Deleted);
            var roleNames = await db.UserRoles.Where(x => x.UserId == member.Id)
                .Join(db.Roles, link => link.RoleId, role => role.Id, (link, role) => role.Name).ToListAsync();
            Assert.Contains("老师", roleNames);
            Assert.Equal("老师", await db.Roles.Where(x => x.Id == db.Invites.Single(i => i.Code == "LEGACYADMIN").RoleId).Select(x => x.Name).FirstAsync());
        }
    }

    [Fact]
    public async Task Existing_custom_teacher_and_committee_roles_become_built_in_and_receive_defaults()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));

        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            foreach (var name in new[] { "老师", "班委" })
            {
                var role = await db.Roles.SingleAsync(x => x.Name == name);
                role.BuiltIn = false;
                role.Permissions = [];
            }
            await db.SaveChangesAsync();
            await SystemState.Update(db, doc => doc.RoleDefaultsVersion = 0, CancellationToken.None);
        }

        await DatabaseBootstrap.Initialize(app.Services, app.Services.GetRequiredService<IConfiguration>(), app.Services.GetRequiredService<IHostEnvironment>(), CancellationToken.None);

        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var teacher = await db.Roles.AsNoTracking().SingleAsync(x => x.Name == "老师");
            var committee = await db.Roles.AsNoTracking().SingleAsync(x => x.Name == "班委");
            Assert.True(teacher.BuiltIn);
            Assert.True(committee.BuiltIn);
            Assert.Contains("users.manage", teacher.Permissions);
            Assert.Contains("blog.moderate", committee.Permissions);
        }
    }

    [Fact]
    public async Task Invite_registration_defaults_to_student_role()
    {
        await using var app = new ApiFactory();
        using var admin = app.As(await Kit.Login(app.Client(), "admin", "IntegrationAdmin123!"));
        var invite = await Kit.Json(await admin.PostAsJsonAsync("/api/v1/admin/invites", new { maxUses = 1, expiresAt = DateTimeOffset.UtcNow.AddDays(1) }));
        Assert.Equal("同学", invite.GetProperty("role").GetString());
        using var guest = app.Client();
        var registered = await Kit.Json(await guest.PostAsJsonAsync("/api/v1/auth/register", new
        {
            inviteCode = invite.GetProperty("code").GetString(),
            username = "role_default_member",
            displayName = "Default member",
            password = "MemberPass12345!",
        }));
        Assert.Contains(registered.GetProperty("user").GetProperty("roles").EnumerateArray(), x => x.GetString() == "同学");
    }
}
