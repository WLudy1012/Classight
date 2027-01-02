using System.Text;
using System.Text.Json;
using Classight.Platform;
using Classight.SharedKernel;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Classight.Guess;

internal sealed record BankItem(string Answer, params string[] Aliases);
internal sealed record BankWrite(string? Mode, string? Name, bool Enabled, long? Version, BankItem?[]? Items);
internal sealed record BankReset(long? Version);
internal sealed record ManagedBank(Guid Id, bool Builtin, string Mode, string Name, bool Enabled, long Version, BankItem[] Items);
internal sealed record BankSummary(string Id, string Name, int Count, bool Builtin);
internal sealed record BankContent(string Id, string Name, BankItem[] Items);

internal sealed class GuessBanks(GuessDatabase db)
{
    private static readonly JsonSerializerOptions Json = JsonDefaults.Options;
    public static string Mode(string? value) => value is "block" or "formula"
        ? value : throw ApiException.Validation("mode", "请指定猜方块或猜化学式");
    public static string Normalize(string mode, string text)
    {
        var compact = string.Concat(text.Normalize(NormalizationForm.FormKC).Where(c => !char.IsWhiteSpace(c)));
        if (mode == "formula") return compact;
        var block = compact.Replace("_", "").ToLowerInvariant();
        return block.StartsWith("minecraft:", StringComparison.Ordinal) ? block[10..] : block;
    }

    private static BankItem[] Validate(string mode, BankItem?[]? items)
    {
        if (items is not { Length: >= 1 and <= 300 }) throw ApiException.Validation("items", "每个题库需包含 1 至 300 道题");
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new BankItem[items.Length];
        for (var i = 0; i < items.Length; i++)
        {
            var item = items[i] ?? throw ApiException.Validation("items", $"第 {i + 1} 题不能为空");
            string Check(string? raw)
            {
                var text = Input.Required(raw, "items", 80);
                var key = Normalize(mode, text);
                if (key.Length == 0 || text.Any(char.IsControl)) throw ApiException.Validation("items", $"第 {i + 1} 题的答案或别名无效");
                if (!seen.Add(key)) throw ApiException.Validation("items", $"第 {i + 1} 题的答案或别名「{text}」重复");
                return text;
            }
            if (item.Aliases is { Length: > 8 }) throw ApiException.Validation("items", $"第 {i + 1} 题最多可设 8 个别名");
            result[i] = new(Check(item.Answer), (item.Aliases ?? []).Select(Check).ToArray());
        }
        return result;
    }

    private static BankItem[] Items(GuessBank bank) => JsonSerializer.Deserialize<BankItem[]>(bank.Items, Json)!;
    private static readonly Guid BlockId = new("b19aab63-bc54-49fc-bf92-32242bef5c11");
    private static readonly Guid FormulaId = new("206ce108-bc43-4d63-9289-1644fc30a794");
    private static Guid DefaultId(string mode) => mode == "block" ? BlockId : FormulaId;
    private static BankContent Default(string mode) => mode == "block" ? BuiltinBanks.Block : BuiltinBanks.Formula;
    private static string? DefaultMode(Guid id) => id == BlockId ? "block" : id == FormulaId ? "formula" : null;
    private static ManagedBank View(GuessBank bank) =>
        new(bank.Id, bank.Id == DefaultId(bank.Mode), bank.Mode, bank.Name, bank.Enabled, bank.Version, Items(bank));

    public async Task<BankSummary[]> Choices(string mode, CancellationToken ct)
    {
        var key = DefaultId(mode);
        var rows = await db.Banks.AsNoTracking().Where(x => x.Mode == mode && (x.Enabled || x.Id == key))
            .OrderBy(x => x.Name).Select(x => new { x.Id, x.Name, x.ItemCount, x.Enabled }).ToListAsync(ct);
        var current = rows.FirstOrDefault(x => x.Id == key);
        var choices = new List<BankSummary>();
        if (current is null)
        {
            var original = Default(mode);
            choices.Add(new(mode, original.Name, original.Items.Length, true));
        }
        else if (current.Enabled) choices.Add(new(mode, current.Name, current.ItemCount, true));
        choices.AddRange(rows.Where(x => x.Id != key).Select(x => new BankSummary(x.Id.ToString(), x.Name, x.ItemCount, false)));
        return choices.ToArray();
    }

    public async Task<BankContent> Open(string mode, string? bankId, CancellationToken ct)
    {
        Guid id;
        if (bankId == mode) id = DefaultId(mode);
        else if (!Guid.TryParse(bankId, out id)) throw ApiException.Validation("bankId", "请选择当前模式下的题库");
        var bank = await db.Banks.AsNoTracking().SingleOrDefaultAsync(x => x.Mode == mode && x.Id == id, ct);
        var builtin = id == DefaultId(mode);
        if (bank is null && builtin) return Default(mode);
        if (bank is not { Enabled: true }) throw new ApiException(404, "guess.bank_unavailable", "题库已停用或不存在，请重新选择");
        return new(builtin ? mode : bank.Id.ToString(), bank.Name, Items(bank));
    }

    public async Task<ManagedBank[]> List(string mode, CancellationToken ct)
    {
        Mode(mode);
        var key = DefaultId(mode);
        var rows = await db.Banks.AsNoTracking().Where(x => x.Mode == mode).OrderBy(x => x.Name).ToListAsync(ct);
        var original = Default(mode);
        var first = rows.FirstOrDefault(x => x.Id == key) is { } bank ? View(bank)
            : new ManagedBank(key, true, mode, original.Name, true, 0, original.Items);
        return [first, ..rows.Where(x => x.Id != key).Select(View)];
    }

    private async Task<GuessBank> Find(Guid id, long? version, HttpContext http, CancellationToken ct)
    {
        var bank = await db.Banks.SingleOrDefaultAsync(x => x.Id == id, ct);
        if (bank is null)
        {
            var mode = DefaultMode(id) ?? throw ApiException.NotFound();
            bank = new GuessBank { Id = id, Mode = mode };
            db.Banks.Add(bank);
        }
        Input.Version(http, version, bank.Version);
        return bank;
    }

    public Task<ManagedBank> Reset(Guid id, long? version, HttpContext http, CancellationToken ct)
    {
        var mode = DefaultMode(id) ?? throw ApiException.Validation("id", "只能恢复默认题库");
        var original = Default(mode);
        return Save(id, new(mode, original.Name, true, version, original.Items), http, ct);
    }

    public async Task<ManagedBank> Save(Guid? id, BankWrite input, HttpContext http, CancellationToken ct)
    {
        var mode = Mode(input.Mode);
        var name = Input.Required(input.Name, "name", 48);
        var items = Validate(mode, input.Items);
        var bank = id is Guid key ? await Find(key, input.Version, http, ct) : new GuessBank { Mode = mode };
        if (bank.Mode != mode) throw ApiException.Validation("mode", "已创建题库不能更换模式");
        if (bank.Id != DefaultId(mode) && name == Default(mode).Name)
            throw ApiException.Validation("name", "此名称已为默认题库保留");
        if (await db.Banks.AnyAsync(x => x.Mode == mode && x.Id != bank.Id && x.Name == name, ct))
            throw ApiException.Validation("name", "此模式下已存在同名题库");
        bank.Name = name;
        bank.Enabled = input.Enabled;
        bank.ItemCount = items.Length;
        bank.Items = JsonSerializer.Serialize(items, Json);
        bank.Version++;
        if (id is null) db.Banks.Add(bank);
        await db.SaveChangesAsync(ct);
        return View(bank);
    }

    public async Task Delete(Guid id, long? version, HttpContext http, CancellationToken ct)
    {
        if (DefaultMode(id) is not null) throw ApiException.Validation("id", "默认题库可停用或恢复，不能删除");
        db.Banks.Remove(await Find(id, version, http, ct));
        await db.SaveChangesAsync(ct);
    }
}
