$ErrorActionPreference = 'Stop'

Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
  bun install --frozen-lockfile
  if ($LASTEXITCODE) { exit $LASTEXITCODE }

  if (-not (Get-Item -LiteralPath '.env.local' -Force -ErrorAction SilentlyContinue)) {
    Copy-Item -LiteralPath '.env.local.example' -Destination '.env.local'
  }

  bunx skills@latest install --agent codex --frozen-lockfile
  if ($LASTEXITCODE) { exit $LASTEXITCODE }

  $backup = [IO.File]::ReadAllBytes("$PSScriptRoot/../.gitignore")
  try {
    bunx @expo/agent-cli@latest skills:sync --agent codex
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
  } finally {
    [IO.File]::WriteAllBytes("$PSScriptRoot/../.gitignore", $backup)
  }
} finally {
  Pop-Location
}
