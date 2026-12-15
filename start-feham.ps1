# Feham — start all three services (Windows / PowerShell safe for [ ] in path)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
Write-Host "Starting Feham from: $(Get-Location)" -ForegroundColor Cyan
npm run dev
