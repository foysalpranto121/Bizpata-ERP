# Starts the Seed Lots & QC demo: the FastAPI backend and the web app in hybrid mode,
# each in its own PowerShell window. Close a window to stop that server.
$root = $PSScriptRoot

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { Write-Error 'uv is not installed: https://docs.astral.sh/uv/'; exit 1 }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Write-Error 'Node.js (npm) is not installed.'; exit 1 }
if (-not (Test-Path "$root\web\node_modules")) { Push-Location "$root\web"; npm install; Pop-Location }

Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location -LiteralPath '$root\backend'; uv run python -m app.cli serve"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location -LiteralPath '$root\web'; npm run dev:live"

Write-Host 'API:     http://127.0.0.1:8100/docs'
Write-Host 'Web app: http://localhost:5173  (QC officer or MD, password: demo)'
