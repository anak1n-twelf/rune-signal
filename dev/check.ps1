<#
  Loads the Signal plugin in an isolated OpenCode Rune instance and prints what Rune logs about it.
  It never touches your normal Rune: its own data lives under a scratch RUNE_DIRS_ROOT.

  .\check.ps1                       # the signal/ folder of this checkout
  .\check.ps1 -Seconds 15
  .\check.ps1 -Keep                 # leave the window open (prints its pid)
  .\check.ps1 -Root $env:TEMP\my-check   # official Rune is the default -Exe
#>
param(
  [int]$Seconds = 12,
  [switch]$Keep,
  [string]$Exe = "$env:LOCALAPPDATA/Programs/OpenCode Rune/opencode-desktop.exe",
  [string]$Root = "$env:TEMP\rune-plugin-check"
)
$ErrorActionPreference = 'Stop'
$exe = $Exe
$repoDir = Split-Path $PSScriptRoot -Parent
$pluginDir = Join-Path $repoDir 'signal'

if (-not (Test-Path (Join-Path $pluginDir 'plugin.toml'))) { throw "no plugin.toml under $pluginDir" }

# A parent folder holding only this plugin, as a junction: Rune loads plugins from a folder of folders.
$dir = Join-Path $Root 'plugins'
if (Test-Path $dir) { Get-ChildItem $dir | ForEach-Object { cmd /c rmdir "$($_.FullName)" | Out-Null } } else { New-Item -ItemType Directory -Force $dir | Out-Null }
cmd /c mklink /J "$dir\signal" "$pluginDir" | Out-Null
if (-not (Test-Path (Join-Path $dir 'signal'))) { throw "could not link $dir\signal to $pluginDir" }

New-Item -ItemType Directory -Force "$Root\dirs" | Out-Null
$log = Join-Path $Root 'rune.log'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe
$psi.Arguments = "--plugin-dir `"$dir`" --plugins-eager"
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.EnvironmentVariables['RUNE_DIRS_ROOT'] = "$Root\dirs"
$p = [System.Diagnostics.Process]::Start($psi)
$out = $p.StandardOutput.ReadToEndAsync()
$err = $p.StandardError.ReadToEndAsync()

if ($Keep) { "pid $($p.Id) (log streams until it exits)"; return }
Start-Sleep -Seconds $Seconds
if (-not $p.HasExited) { $p.Kill() }
$p.WaitForExit(5000) | Out-Null
# The isolated instance's background service (opencode-cli serve --service) outlives the app and keeps the
# output pipe open, so stop every process that runs from this scratch root.
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$text = $out.Result + "`n" + $err.Result
Set-Content -Path $log -Value $text -Encoding utf8
$text -split "`n" | Where-Object { $_ -match 'plugin|luau|error|panic|warn' } | ForEach-Object { $_.TrimEnd() }
"--- full log: $log"
