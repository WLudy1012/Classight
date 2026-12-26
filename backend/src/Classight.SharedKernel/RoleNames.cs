namespace Classight.SharedKernel;

/// <summary>
/// Canonical names of the built-in class roles. They describe real class duties rather than
/// technical access levels: 同学 (student), 班委 (class committee), 老师 (teacher) and the
/// system owner (SuperAdmin). Older deployments used Member/Admin and are migrated on startup.
/// </summary>
public static class RoleNames
{
    public const string Student = "同学";
    public const string Committee = "班委";
    public const string Teacher = "老师";
    public const string Owner = "SuperAdmin";

    public static readonly string[] BuiltIn = [Student, Committee, Teacher, Owner];

    /// <summary>Maps legacy or English role names to the canonical class duty.</summary>
    public static string Canonical(string? name)
    {
        var value = name?.Trim() ?? "";
        return value switch
        {
            "" => "",
            "Member" or "Student" or "学生" or "同学" => Student,
            "Committee" or "班委" => Committee,
            "Admin" or "Teacher" or "教师" or "老师" => Teacher,
            "SuperAdmin" => Owner,
            _ => value,
        };
    }
}
