#Requires -Version 5.1
<#
.SYNOPSIS
  Detach WorkerLab junctions from local Hermes Agent.
#>
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Hermes = if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }
$SkillsDstRoot = Join-Path $Hermes 'skills'
$SkillsSrc = Join-Path $Root 'skills'

Write-Host "== WorkerLab detach ==" -ForegroundColor Cyan

if (-not (Test-Path $Hermes)) {
  Write-Host "Hermes home not found: $Hermes (nothing to detach)"
  exit 0
}

if (Test-Path $SkillsSrc) {
  Get-ChildItem $SkillsSrc -Directory | ForEach-Object {
    $dst = Join-Path $SkillsDstRoot $_.Name
    if (-not (Test-Path $dst)) {
      Write-Host "Skip (missing): $dst"
      return
    }
    $item = Get-Item $dst -Force
    $isLink = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    if ($isLink) {
      cmd /c "rmdir `"$dst`"" | Out-Null
      Write-Host "Removed junction: $dst"
    } else {
      Write-Warning "Not a junction, leave in place: $dst"
    }
  }
}

Write-Host "WorkerLab detached." -ForegroundColor Green
