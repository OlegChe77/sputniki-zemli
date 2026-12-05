# Сборка программы: dist\Спутники Земли\ и dist\Спутники-Земли-<версия>.zip
# Запуск: powershell -ExecutionPolicy Bypass -File desktop\build.ps1
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path 'node_modules\electron')) { npm install; if ($LASTEXITCODE) { throw 'npm install не удался' } }
if (-not (Test-Path 'icon.ico')) { node tools\make-icon.js }
node build.js
if ($LASTEXITCODE) { throw 'сборка не удалась' }
