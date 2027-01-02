namespace Classight.Guess;

internal static class BuiltinBanks
{
    public static readonly BankContent Block = new("block", "经典方块", [
        new("石头", "stone"), new("圆石", "cobblestone", "鹅卵石"), new("泥土", "dirt"), new("草方块", "grass_block", "草块"),
        new("沙子", "sand", "沙"), new("沙砾", "gravel", "砂砾"), new("砂岩", "sandstone"), new("基岩", "bedrock"),
        new("黑曜石", "obsidian"), new("哭泣的黑曜石", "crying_obsidian", "哭泣黑曜石"), new("深板岩", "deepslate"), new("花岗岩", "granite"),
        new("闪长岩", "diorite"), new("安山岩", "andesite"), new("黏土块", "clay", "粘土块"), new("冰", "ice", "冰块"),
        new("蓝冰", "blue_ice"), new("雪块", "snow_block"), new("南瓜", "pumpkin"), new("西瓜", "melon", "西瓜方块"),
        new("橡木原木", "oak_log"), new("橡木木板", "oak_planks", "橡木板"), new("书架", "bookshelf"), new("玻璃", "glass"),
        new("石砖", "stone_bricks"), new("砖块", "bricks", "红砖块"), new("海绵", "sponge"), new("白色羊毛", "white_wool", "白羊毛"),
        new("煤矿石", "coal_ore"), new("铁矿石", "iron_ore"), new("金矿石", "gold_ore"), new("钻石矿石", "diamond_ore", "钻石矿"),
        new("绿宝石矿石", "emerald_ore"), new("红石矿石", "redstone_ore"), new("青金石矿石", "lapis_ore"), new("铜矿石", "copper_ore"),
        new("铁块", "iron_block"), new("金块", "gold_block"), new("钻石块", "diamond_block"), new("红石块", "redstone_block"),
        new("工作台", "crafting_table", "合成台"), new("熔炉", "furnace"), new("高炉", "blast_furnace"), new("烟熏炉", "smoker"),
        new("箱子", "chest", "木箱"), new("末影箱", "ender_chest"), new("木桶", "barrel"), new("附魔台", "enchanting_table"),
        new("铁砧", "anvil"), new("信标", "beacon"), new("活塞", "piston"), new("黏性活塞", "sticky_piston", "粘性活塞"),
        new("侦测器", "observer", "观察者"), new("漏斗", "hopper"), new("发射器", "dispenser"), new("投掷器", "dropper"),
        new("红石灯", "redstone_lamp"), new("音符盒", "note_block"), new("唱片机", "jukebox"), new("TNT", "炸药")
    ]);

    public static readonly BankContent Formula = new("formula", "常见化学式",
        """
        H2 O2 N2 Cl2 O3 He Ne Ar Fe Cu Al Mg Zn Ag Au Ca S C Si P
        H2O H2O2 CO CO2 SO2 SO3 NO NO2 SiO2 CaO MgO CuO ZnO Al2O3 FeO Fe2O3 Fe3O4 MnO2
        HCl H2SO4 HNO3 H3PO4 H2CO3 NH3 NaOH KOH Ca(OH)2 Al(OH)3 Mg(OH)2 Ba(OH)2
        NaCl KCl CaCl2 Na2CO3 NaHCO3 CaCO3 CuSO4 Na2SO4 KNO3 NH4Cl (NH4)2SO4
        """.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(answer => new BankItem(answer)).ToArray());
}
