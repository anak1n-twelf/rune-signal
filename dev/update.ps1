<#
.SYNOPSIS
  Installs or updates a zip install of the Signal plugin from its GitHub releases.

.DESCRIPTION
  For zip installs only. Package installs made with opencode plugin add are updated with
  opencode plugin update; this script stops before changing anything while Signal is configured in
  OpenCode's global config, so it cannot create a second copy beside the package.

  Rune does not update plugins; it only updates the app. This script downloads the latest release asset
  (signal-<version>.zip), backs up the installed folder, and replaces it. Signal's settings live in Rune's own
  store, outside the plugin folder, so they are never touched.

  It refuses to replace a junction (the development setup); update that checkout with git instead.

.PARAMETER PluginsDir
  The Rune plugins folder for a zip install. Default: %APPDATA%\rune-opencode\plugins

.PARAMETER Repo
  GitHub repository. Default: anak1n-twelf/rune-signal

.PARAMETER Check
  Only print the installed and latest versions.

.PARAMETER Force
  Replace even when the installed version looks current, or when the target is a junction. It does not override
  the package-install check.

.EXAMPLE
  pwsh dev/update.ps1 -Check

.EXAMPLE
  pwsh dev/update.ps1
#>
param(
  [string]$PluginsDir = "$env:APPDATA\rune-opencode\plugins",
  [string]$Repo = "anak1n-twelf/rune-signal",
  [switch]$Check,
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$target = Join-Path $PluginsDir "signal"
$headers = @{ "User-Agent" = "rune-signal-updater"; "Accept" = "application/vnd.github+json" }

# Signal can also be installed as a package (opencode plugin add). That copy lives in OpenCode's cache and is
# listed in the global opencode.json(c). Writing a zip copy into PluginsDir as well would load Signal twice, so
# stop before downloading or touching anything when the global config names it.
function Get-ConfiguredSignalEntries {
  $configHome = if ($env:XDG_CONFIG_HOME -and $env:XDG_CONFIG_HOME.Trim()) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE ".config" }
  $configDir = Join-Path $configHome "opencode"
  $entries = @()
  foreach ($name in @("opencode.jsonc", "opencode.json")) {
    $file = Join-Path $configDir $name
    if (-not (Test-Path -LiteralPath $file)) { continue }
    $text = Get-Content -LiteralPath $file -Raw
    if (-not $text) { continue }
    # Drop comments outside strings, then read the plugin entries of "plugins" (or the old "plugin") arrays.
    $clean = [regex]::Replace($text, '"(?:\\.|[^"\\])*"|//[^\r\n]*|/\*[\s\S]*?\*/', {
      param($m)
      if ($m.Value.StartsWith('"')) { $m.Value } else { '' }
    })
    foreach ($array in [regex]::Matches($clean, '"(?:plugins|plugin)"\s*:\s*\[(.*?)\]', [Text.RegularExpressions.RegexOptions]::Singleline)) {
      foreach ($item in [regex]::Matches($array.Groups[1].Value, '"((?:\\.|[^"\\])*)"')) {
        if ($item.Groups[1].Value -match '(^|[/#:@])rune-signal([#@/]|$)') {
          $entries += "$file -> $($item.Groups[1].Value)"
        }
      }
    }
  }
  return $entries
}

$configured = @(Get-ConfiguredSignalEntries)
if ($configured.Count -gt 0) {
  $nl = [Environment]::NewLine
  throw ("Signal is already configured in OpenCode's global config:" + $nl + "  " + ($configured -join ($nl + "  ")) + $nl +
    "Package installs are updated with 'opencode plugin update' (or removed with 'opencode plugin remove github:anak1n-twelf/rune-signal#main'). " +
    "This script only replaces zip installs under $PluginsDir; nothing was changed.")
}

function Get-InstalledVersion {
  $manifest = Join-Path $target "plugin.toml"
  if (-not (Test-Path $manifest)) { return $null }
  $m = Select-String -Path $manifest -Pattern '^\s*version\s*=\s*"([^"]+)"' | Select-Object -First 1
  if ($m) { return $m.Matches[0].Groups[1].Value }
  return "unknown"
}

Write-Host "Querying https://github.com/$Repo/releases/latest ..."
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers $headers
$asset = $release.assets | Where-Object { $_.name -match '^signal-.*\.zip$' } | Select-Object -First 1
if (-not $asset) { throw "The latest release ($($release.tag_name)) has no signal-*.zip asset." }

$installed = Get-InstalledVersion
Write-Host "Installed: $(if ($installed) { $installed } else { 'none' })"
Write-Host "Latest:    $($release.tag_name)  ($($asset.name), $([math]::Round($asset.size / 1KB)) KB)"

if ($Check) { return }

if ($installed -eq $release.tag_name.TrimStart("v") -and -not $Force) {
  Write-Host "Already up to date. Use -Force to reinstall."
  return
}

if (Test-Path $target) {
  $item = Get-Item $target -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and -not $Force) {
    throw "$target is a junction (development setup). Update that checkout with git, or pass -Force to replace the junction with a copy."
  }
}

$tmp = Join-Path $env:TEMP ("rune-signal-update-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp $asset.name
Write-Host "Downloading $($release.tag_name) ..."
Invoke-WebRequest -Uri $asset.browser_download_url -Headers @{ "User-Agent" = "rune-signal-updater" } -OutFile $zip
Expand-Archive -Path $zip -DestinationPath $tmp -Force

$staged = Join-Path $tmp "signal"
if (-not (Test-Path (Join-Path $staged "plugin.toml"))) { throw "The release does not contain signal/plugin.toml." }
if (-not (Test-Path (Join-Path $staged "init.js"))) { throw "The release does not contain signal/init.js." }

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backups = Join-Path (Split-Path $PluginsDir -Parent) "plugin-backups"
if (Test-Path $target) {
  New-Item -ItemType Directory -Force $backups | Out-Null
  $backup = Join-Path $backups ("signal-" + $stamp)
  Copy-Item $target $backup -Recurse -Force
  Write-Host "Backup: $backup"
  if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    Remove-Item $target -Recurse -Force
  } else {
    # Remove the junction itself, not its contents.
    cmd /c rmdir "$target" | Out-Null
  }
}

New-Item -ItemType Directory -Force $PluginsDir | Out-Null
Move-Item $staged $target
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Installed $($release.tag_name) at $target"
Write-Host "Reload it in Rune: Settings > Extensions > Plugins > Signal > Reload, or restart Rune."
Write-Host "Signal's settings in Rune's plugin store were not touched."
