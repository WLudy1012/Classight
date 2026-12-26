namespace Classight.SharedKernel;

public sealed record PersonalTokenAccess(string Scope, bool AllowWrites = false);
