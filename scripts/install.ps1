#Requires -Version 5.1
<#
.SYNOPSIS
  Attach WorkerLab to local Hermes Agent (junctions only).
  SoT stays in C:\Dev\WorkerLab - no hermes-agent source edits.
#>
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Hermes = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
$SkillsSrc = Join-Path $Root 'skills'
$SkillsDstRoot = Join-Path $Hermes 'skills'

Write-Host "== WorkerLab attach ==" -ForegroundColor Cyan
Write-Host "Repo:   $Root"
Write-Host "Hermes: $Hermes"

if (-not (Test-Path $Hermes)) {
  throw "Hermes home not found: $Hermes - install Hermes Agent first."
}
if (-not (Test-Path $SkillsSrc)) {
  throw "skills/ missing under $Root"
}

function Ensure-Junction($dst, $src) {
  $parent = Split-Path $dst -Parent
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  $want = (Resolve-Path $src).Path
  if (Test-Path $dst) {
    $item = Get-Item $dst -Force
    $isLink = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    $target = $null
    if ($isLink -and $item.Target) { $target = @($item.Target)[0] }
    if ($isLink -and $target) {
      $resolved = Resolve-Path $target -ErrorAction SilentlyContinue
      if ($resolved -and $resolved.Path -eq $want) {
        Write-Host "Junction OK: $dst -> $src"
        return
      }
      Write-Host "Re-pointing junction: $dst"
      cmd /c "rmdir `"$dst`"" | Out-Null
    } else {
      throw "Path exists and is not a junction: $dst - remove manually or run uninstall.ps1 first."
    }
  }
  cmd /c mklink /J "$dst" "$src" | Write-Host
}

Get-ChildItem $SkillsSrc -Directory | ForEach-Object {
  $skillMd = Join-Path $_.FullName 'SKILL.md'
  if (-not (Test-Path $skillMd)) { return }
  $dst = Join-Path $SkillsDstRoot $_.Name
  Ensure-Junction $dst $_.FullName
}

$HermesPyCandidates = @(
  (Join-Path $Hermes 'hermes-agent\venv\Scripts\python.exe'),
  (Join-Path $Hermes 'hermes-agent\.venv\Scripts\python.exe')
)
foreach ($py in $HermesPyCandidates) {
  if (Test-Path $py) {
    Write-Host "Installing workerlab CLI into Hermes venv: $py"
    & $py -m pip install -e $Root -q
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "pip install into Hermes venv failed (skills still attached)"
    } else {
      Write-Host "CLI OK: $py -m workerlab"
    }
    break
  }
}

Write-Host ""
Write-Host "WorkerLab attached. Chat: /workerlab  |  CLI: workerlab smoke" -ForegroundColor Green
