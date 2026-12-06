$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"

if (-not (Test-Path $Python)) {
  Write-Error "Virtual environment not found at $Python"
  exit 1
}

Set-Location $RepoRoot
& $Python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
