using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Classight.Guess;

public sealed class GuessModule : IPluginModule
{
    private const string Id = "guess";
    public string Name => "Guess";
    public PluginManifest Manifest => new(Id, "猜谜实验室", "猜方块、猜化学式，向 AI 提问，用是非线索推理出答案。", "1.2.0",
        WorkspacePath: Id, Permission: "guess.play", Icon: "guess");
    public IEnumerable<PermissionDefinition> DeclarePermissions() => [
        new("guess.play", Name, "参与猜方块和猜化学式游戏"),
        new("guess.bank.manage", Name, "查看答案，编辑、启停和恢复默认题库，管理自定义题库")
    ];

    public void AddServices(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IManagedPlugin>(new ManagedPlugin(Id, true));
        services.AddPluginDatabase<GuessDatabase>(options => new(options), GuessDatabase.Schema);
        services.AddSingleton<GuessJudge>();
        services.AddScoped<GuessBanks>();
        services.AddScoped<GuessGame>();
    }

    public void MapEndpoints(IEndpointRouteBuilder endpoints)
    {
        var routes = endpoints.MapGroup("/api/v1/plugins/guess/api").RequireAuthorization().WithTags(Name);
        routes.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "private,no-store";
            var services = http.RequestServices;
            if (!await services.GetRequiredService<PluginStateStore>().IsEnabled(Id, http.RequestAborted)) throw ApiException.NotFound();
            await services.GetRequiredService<PluginDatabase.Schema<GuessDatabase>>().Ensure(services.GetRequiredService<GuessDatabase>(), http.RequestAborted);
            return await next(context);
        });

        var play = routes.MapGroup("").RequireAuthorization("guess.play");
        play.MapGet("/state", (string mode, [FromServices] GuessGame game, CancellationToken ct) => game.State(mode, ct));
        play.MapPost("/start", ([FromBody] StartInput input, [FromServices] GuessGame game, CancellationToken ct) => game.Start(input, ct));
        play.MapPost("/rounds/{id:guid}/ask", (Guid id, [FromBody] AskInput input, [FromServices] GuessGame game, CancellationToken ct) => game.Ask(id, input, ct));
        play.MapPost("/rounds/{id:guid}/guess", (Guid id, [FromBody] AnswerInput input, [FromServices] GuessGame game, CancellationToken ct) => game.Guess(id, input, ct));
        play.MapPost("/rounds/{id:guid}/give-up", (Guid id, [FromServices] GuessGame game, CancellationToken ct) => game.GiveUp(id, ct));

        var banks = routes.MapGroup("/banks").RequireAuthorization("guess.bank.manage");
        banks.MapGet("", (string mode, [FromServices] GuessBanks service, CancellationToken ct) => service.List(mode, ct));
        banks.MapPost("", ([FromBody] BankWrite input, [FromServices] GuessBanks service, HttpContext http, CancellationToken ct) => service.Save(null, input, http, ct));
        banks.MapPut("/{id:guid}", (Guid id, [FromBody] BankWrite input, [FromServices] GuessBanks service, HttpContext http, CancellationToken ct) => service.Save(id, input, http, ct));
        banks.MapPost("/{id:guid}/reset", (Guid id, [FromBody] BankReset input, [FromServices] GuessBanks service, HttpContext http, CancellationToken ct) =>
            service.Reset(id, input.Version, http, ct));
        banks.MapDelete("/{id:guid}", async (Guid id, long? version, [FromServices] GuessBanks service, HttpContext http, CancellationToken ct) =>
        {
            await service.Delete(id, version, http, ct);
            return Results.NoContent();
        });
        GuessJudge.Map(routes);
    }
}
