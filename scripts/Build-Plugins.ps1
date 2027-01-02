#requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$')][string]$Version,
    [ValidateSet('meetings','member-identity','captcha','timetable','blog','chat','chess','guess','announcements')][string[]]$Plugin = @('meetings','member-identity','captcha','timetable','blog','chat','chess','guess','announcements'),
    [string]$OutputDirectory,
    [string]$DotnetPath
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not $OutputDirectory) { $OutputDirectory = "dist/plugins/v$Version" }
$destination = [IO.Path]::GetFullPath($OutputDirectory, $root)
if (Test-Path -LiteralPath $destination) { throw "Choose a new output directory: $destination" }
if (-not $DotnetPath) {
    $local = Join-Path $root $(if ($IsWindows) { '.tools/dotnet/dotnet.exe' } else { '.tools/dotnet/dotnet' })
    $DotnetPath = if (Test-Path -LiteralPath $local) { $local } else { (Get-Command dotnet -ErrorAction Stop).Source }
}
$assemblies = @{ meetings = 'Speech'; 'member-identity' = 'MemberIdentity'; captcha = 'Captcha'; timetable = 'Timetable'; blog = 'Blog'; chat = 'Chat'; chess = 'Chess'; guess = 'Guess'; announcements = 'Announcements' }
$work = Join-Path $root ('dist/plugin-build/' + [Guid]::NewGuid().ToString('N'))
$staging = Join-Path (Split-Path -Parent $destination) ('.classight-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work, $staging -Force | Out-Null
Push-Location -LiteralPath (Join-Path $root 'web')
try {
    & pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw 'Plugin client dependency installation failed.' }
    foreach ($id in $Plugin | Select-Object -Unique) {
        $project = 'Classight.' + $assemblies[$id]
        $projectFile = Join-Path $root "backend/src/$project/$project.csproj"
        $clientDirectory = Join-Path $work "$id/web"
        $assemblyDirectory = Join-Path $work "$id/assembly"
        & node scripts/build-plugin.mjs $id $clientDirectory
        if ($LASTEXITCODE -ne 0) { throw "Could not build $id client." }
        $client = Join-Path $clientDirectory 'client.js'
        & $DotnetPath build $projectFile -c Release "-p:Version=$Version" "-p:ClassightPluginProject=$project" "-p:ClassightPluginClient=$client" -o $assemblyDirectory
        if ($LASTEXITCODE -ne 0) { throw "Could not build $id DLL." }
        Copy-Item -LiteralPath (Join-Path $assemblyDirectory "$project.dll") -Destination $staging
    }
}
finally { Pop-Location }
[IO.Directory]::Move($staging, $destination)
Write-Output "Plugin DLLs: $destination"
