# Instala o build atual numa pasta fixa do PC, para uso próprio (sem instalador nem portátil).
# Uso: npm run install:local
#  1. para se o app instalado por este script estiver aberto (a cópia falharia com arquivos em uso);
#  2. electron-vite build + electron-builder --win dir (só a pasta, ~25 s);
#  3. espelha dist\win-unpacked em %LOCALAPPDATA%\yt-dlp-ui-dev;
#  4. cria (uma vez) os atalhos "yt-dlp UI (dev)" no Menu Iniciar e na Área de Trabalho.
# Os dados (cache, sessão, configurações) são os mesmos do app instalado: %APPDATA%\yt-dlp UI.
$ErrorActionPreference = 'Stop'

$appDir = Split-Path -Parent $PSScriptRoot
$target = Join-Path $env:LOCALAPPDATA 'yt-dlp-ui-dev'
$exeName = 'yt-dlp UI.exe'
$exe = Join-Path $target $exeName
$shortcutName = 'yt-dlp UI (dev).lnk'

function Test-Running {
  # processos rodando a partir da pasta de destino
  @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase) })
}

function Stop-IfRunning {
  if ((Test-Running).Count -gt 0) {
    Write-Host ''
    Write-Host "O yt-dlp UI (dev) está aberto ($exe)." -ForegroundColor Red
    Write-Host 'Feche o app e rode "npm run install:local" de novo.' -ForegroundColor Red
    exit 1
  }
}

Stop-IfRunning

Push-Location $appDir
try {
  Write-Host '==> build (electron-vite)' -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build falhou ($LASTEXITCODE)" }

  Write-Host '==> pasta do app (electron-builder --win dir)' -ForegroundColor Cyan
  npx electron-builder --win dir
  if ($LASTEXITCODE -ne 0) { throw "electron-builder falhou ($LASTEXITCODE)" }
} finally {
  Pop-Location
}

$source = Join-Path $appDir 'dist\win-unpacked'
if (-not (Test-Path (Join-Path $source $exeName))) { throw "Não achei $exeName em $source" }

# pode ter sido aberto durante o build
Stop-IfRunning

Write-Host "==> copiando para $target" -ForegroundColor Cyan
robocopy $source $target /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1 | Out-Null
# robocopy: 0-7 = sucesso (com ou sem arquivos copiados), 8+ = erro
if ($LASTEXITCODE -ge 8) { throw "robocopy falhou ($LASTEXITCODE): algum arquivo em $target está em uso?" }

$shell = New-Object -ComObject WScript.Shell
$places = @(
  [Environment]::GetFolderPath('Programs'),
  [Environment]::GetFolderPath('Desktop')
)
foreach ($dir in $places) {
  $lnk = Join-Path $dir $shortcutName
  if (Test-Path $lnk) { continue }
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = $exe
  $s.WorkingDirectory = $target
  $s.IconLocation = "$exe,0"
  $s.Description = 'yt-dlp UI (build local de desenvolvimento)'
  $s.Save()
  Write-Host "Atalho criado: $lnk"
}

# instância única: com outra cópia aberta (ex.: a versão instalada pelo setup), o atalho só traz ela para a frente
$others = @(Get-Process -Name 'yt-dlp UI' -ErrorAction SilentlyContinue)
if ($others.Count -gt 0) {
  Write-Host 'Aviso: há outra cópia do yt-dlp UI aberta; feche-a antes de abrir pelo atalho (o app só permite uma instância).' -ForegroundColor Yellow
}

Write-Host ''
Write-Host "Instalado em $target. Abra pelo atalho 'yt-dlp UI (dev)'." -ForegroundColor Green
