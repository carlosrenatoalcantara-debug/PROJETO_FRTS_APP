# Gera o .zip para a loja do Edge (Partner Center) e atualiza a cópia no OneDrive.
# Uso:  powershell -File extensao-alice\empacotar.ps1
# Só entram manifest, src e icones (sem testes, README nem este script).
$ErrorActionPreference = 'Stop'
$raiz = $PSScriptRoot
$versao = (Get-Content "$raiz\manifest.json" -Raw | ConvertFrom-Json).version
$saida = Join-Path $raiz 'dist'
New-Item -ItemType Directory -Force $saida | Out-Null
$zip = Join-Path $saida "alice-ia-$versao.zip"
if (Test-Path $zip) { Remove-Item $zip }

# Monta numa pasta temporária para o zip ter o manifest na raiz.
$tmp = Join-Path $env:TEMP "alice-pacote-$versao"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item "$raiz\manifest.json" $tmp
Copy-Item -Recurse "$raiz\src" $tmp
New-Item -ItemType Directory "$tmp\icones" | Out-Null
Copy-Item "$raiz\icones\alice-*.png" "$tmp\icones"
# Compress-Archive do PowerShell 5.1 grava "\" nos caminhos e a loja recusa: entradas com "/".
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$tmp = (Get-Item $tmp).FullName   # TEMP pode vir em nome curto (FORTES~1)
$arq = [IO.Compression.ZipFile]::Open($zip, 'Create')
try {
  Get-ChildItem -Recurse -File $tmp | ForEach-Object {
    $nome = $_.FullName.Substring($tmp.Length + 1).Replace('\', '/')
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($arq, $_.FullName, $nome) | Out-Null
  }
} finally { $arq.Dispose() }
Remove-Item -Recurse -Force $tmp
Write-Host "Pacote: $zip"

# Cópia para carregar sem compactação (modo desenvolvedor), enquanto a loja não aprova.
$od = Join-Path $env:USERPROFILE 'OneDrive\Forte Solar\Alice IA - extensao'
if (Test-Path (Split-Path $od)) {
  New-Item -ItemType Directory -Force $od | Out-Null
  Copy-Item -Force "$raiz\manifest.json" $od
  Copy-Item -Recurse -Force "$raiz\src" $od
  New-Item -ItemType Directory -Force "$od\icones" | Out-Null
  Copy-Item -Force "$raiz\icones\alice-*.png" "$od\icones"
  Copy-Item -Force $zip $od
  Write-Host "OneDrive: $od"
}
