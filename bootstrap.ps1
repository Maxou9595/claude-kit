# One-command claude-kit install for Windows: downloads the kit from GitHub and runs it.
#   powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Maxou9595/claude-kit/main/bootstrap.ps1))) -Prenom 'Prénom'"
param([string]$Prenom)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$dir = Join-Path $env:TEMP ('claude-kit-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$zip = Join-Path $dir 'kit.zip'
Invoke-WebRequest -Uri 'https://github.com/Maxou9595/claude-kit/archive/refs/heads/main.zip' -OutFile $zip -UseBasicParsing
Expand-Archive -Path $zip -DestinationPath $dir -Force
powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'claude-kit-main\install.ps1') -Prenom $Prenom
