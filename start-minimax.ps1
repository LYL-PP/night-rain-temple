# Start upstream Claude Code with MiniMax-M4 via the unified gateway.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$envFile = Join-Path $PSScriptRoot ".env"
$line = Get-Content -LiteralPath $envFile | Where-Object { $_ -like "SKYNET_RATING_KEY=*" } | Select-Object -First 1
if (-not $line) { throw "SKYNET_RATING_KEY missing in .env" }
$key = $line.Split("=", 2)[1].Trim()

# ANTHROPIC_AUTH_TOKEN -> Authorization: Bearer (this gateway rejects x-api-key).
$env:ANTHROPIC_BASE_URL = "http://go-skynet.woa.com"
$env:ANTHROPIC_AUTH_TOKEN = $key
$env:ANTHROPIC_DEFAULT_MODEL = "MiniMax-M4"
$env:ANTHROPIC_MODEL = "MiniMax-M4"

$claude = "C:/Users/louisxzlu/.tclaude/tcli/runtime/claude-code-2.1.303/claude.exe"
if (-not (Test-Path -LiteralPath $claude)) { throw "claude.exe not found: $claude" }

# Pre-check: upstream still has intermittent 401 / 429 / slow responses.
$body = @{ model = "MiniMax-M4"; max_tokens = 64; messages = @(@{ role = "user"; content = "ping" }) } | ConvertTo-Json -Depth 5
$hdr = @{ Authorization = "Bearer $key"; "anthropic-version" = "2023-06-01" }
$ok = $false
for ($i = 1; $i -le 6; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "$($env:ANTHROPIC_BASE_URL)/v1/messages" -Method POST -Headers $hdr -ContentType "application/json" -Body $body -UseBasicParsing -TimeoutSec 90
        if ($r.StatusCode -eq 200) { Write-Host "Gateway OK (attempt $i)"; $ok = $true; break }
    } catch {
        Write-Host "Gateway attempt $i failed, retrying..."
        Start-Sleep -Seconds 2
    }
}
if (-not $ok) { Write-Host "WARNING: pre-check failed after 6 attempts; starting anyway" }

& $claude --model MiniMax-M4 --permission-mode acceptEdits --allowedTools "Bash" @args
