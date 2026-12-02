# claude-kit installer for Windows.
# By hand: double-click INSTALLER-WINDOWS.cmd. By Claude: see bootstrap.ps1 (one command).
param([string]$Prenom)

# Continue, not Stop: in Windows PowerShell 5.1 any stderr line from git/gh/winget would
# otherwise abort the script. Failures are checked explicitly through $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Src = $PSScriptRoot
$Kit = Join-Path $HOME '.claude\kit'
$RepoUrl = 'https://github.com/Maxou9595/claude-kit.git'
# Run by Claude (no keyboard): never wait for an answer that nobody can type.
$Interactive = -not [Console]::IsInputRedirected

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
              [Environment]::GetEnvironmentVariable('Path', 'User') + ';' +
              (Join-Path $HOME '.local\bin')
}

Write-Host '=============================================' -ForegroundColor Green
Write-Host '  Installation du kit Claude Code (VS Code)' -ForegroundColor Green
Write-Host '=============================================' -ForegroundColor Green
if (-not $Prenom -and $Interactive) { $Prenom = Read-Host 'Ton prénom (Claude t''appellera comme ça)' }

Step 'Logiciels nécessaires : Git, Node.js, GitHub CLI, VS Code, Chrome'
if (-not (Have winget)) {
  throw 'winget introuvable : installe « App Installer » depuis le Microsoft Store, puis relance.'
}
$packages = @(
  @{ cmd = 'git';  id = 'Git.Git' },
  @{ cmd = 'node'; id = 'OpenJS.NodeJS.LTS' },
  @{ cmd = 'gh';   id = 'GitHub.cli' },
  @{ cmd = 'code'; id = 'Microsoft.VisualStudioCode' }
)
foreach ($p in $packages) {
  if (Have $p.cmd) { Write-Host "  OK  $($p.cmd) déjà installé" }
  else {
    Write-Host "  ... installation de $($p.id)"
    winget install --id $p.id -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
    Update-SessionPath
  }
}
$chromePaths = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
                 "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
                 "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe")
if (-not ($chromePaths | Where-Object { Test-Path $_ })) {
  Write-Host '  ... installation de Google Chrome'
  winget install --id Google.Chrome -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
} else { Write-Host '  OK  Chrome déjà installé' }
Update-SessionPath
foreach ($c in 'git', 'node') {
  if (-not (Have $c)) { throw "$c reste introuvable après installation : ferme cette fenêtre et relance l'installeur." }
}

Step 'Serveur de langage TypeScript (plugin typescript-lsp)'
if (Have 'typescript-language-server') { Write-Host '  OK  déjà installé' }
else { npm install -g typescript-language-server typescript --silent | Out-Host }

Step 'Claude Code (programme officiel Anthropic)'
if (Test-Path (Join-Path $HOME '.local\bin\claude.exe')) { Write-Host '  OK  Claude Code déjà installé' }
else {
  $tmp = Join-Path $env:TEMP 'claude-install.ps1'
  Invoke-WebRequest -Uri 'https://claude.ai/install.ps1' -OutFile $tmp -UseBasicParsing
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File $tmp | Out-Host
  Update-SessionPath
}

Step 'Connexion à GitHub (facultative : sert au MCP GitHub)'
$ghOk = $false
if (Have 'gh') {
  gh auth status *> $null
  if ($LASTEXITCODE -ne 0 -and $Interactive) {
    Write-Host '  Le navigateur va s''ouvrir : recopie le code affiché.'
    gh auth login --hostname github.com --git-protocol https --web
  }
  gh auth status *> $null
  $ghOk = ($LASTEXITCODE -eq 0)
}
if ($ghOk) { Write-Host '  OK  connecté à GitHub' }
else { Write-Host '  Ignoré pour l''instant. Plus tard : « gh auth login --web » dans un terminal, puis relancer l''installeur.' }

Step 'Récupération du kit (mises à jour automatiques)'
$env:GIT_TERMINAL_PROMPT = '0'
if (Test-Path (Join-Path $Kit '.git')) {
  git -C $Kit pull --ff-only --quiet
} else {
  $clone = Join-Path $env:TEMP ('claude-kit-' + [guid]::NewGuid().ToString('N'))
  git clone --quiet $RepoUrl $clone
  if ($LASTEXITCODE -eq 0) {
    if (Test-Path $Kit) { Remove-Item $Kit -Recurse -Force }
    Move-Item $clone $Kit
  } else {
    Write-Warning 'GitHub injoignable : installation depuis ce dossier, sans mise à jour automatique.'
    if (Test-Path $Kit) { Remove-Item $Kit -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $Kit | Out-Null
    Copy-Item -Path (Join-Path $Src '*') -Destination $Kit -Recurse -Force
  }
}
if (Test-Path (Join-Path $Kit '.git')) { Write-Host '  OK  kit synchronisé avec GitHub' }

Step 'Configuration de Claude (règles, réglages, MCP, plugins, VS Code)'
node (Join-Path $Kit 'lib\apply.mjs') --install "--prenom=$Prenom"

Write-Host ''
Write-Host '=============================================' -ForegroundColor Green
Write-Host '  Terminé. Il reste à faire :' -ForegroundColor Green
Write-Host '=============================================' -ForegroundColor Green
Write-Host '  1. Recharger VS Code (Ctrl+Shift+P, puis « Developer: Reload Window »).'
Write-Host '  2. Chrome piloté : Claude l''ouvre lui-même quand il en a besoin (raccourci « Chrome-MCP » sur le bureau aussi).'
Write-Host '  3. Dans Claude, taper /mcp et connecter Vercel, Supabase, etc. au moment où il en a besoin.'
