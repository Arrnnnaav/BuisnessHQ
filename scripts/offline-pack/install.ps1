# Installs BusinessOS and its AI models from this folder, without internet or administrator rights.
# Safe to run again: files already in place are checked and kept, and the workspace is not touched.
$ErrorActionPreference = 'Stop'

function Get-Sha256([string]$Path) {
  # Not Get-FileHash: Windows PowerShell cannot load it when started from PowerShell 7.
  $sha = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::OpenRead($Path)
  try { return ([BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $sha.Dispose() }
}
function Test-PackFile([string]$Path, $File) {
  return (Test-Path -LiteralPath $Path -PathType Leaf) -and ((Get-Item -LiteralPath $Path).Length -eq $File.bytes) -and ((Get-Sha256 $Path) -eq $File.sha256)
}

try {
  $pack = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'pack.json') | ConvertFrom-Json
  Write-Host "Installing BusinessOS $($pack.version). This takes a few minutes. Keep this window open."
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'BusinessOS needs 64-bit Windows.' }
  if (Get-Process -Name 'BusinessOS' -ErrorAction SilentlyContinue) { throw 'BusinessOS is open. Close it, then run this again.' }

  $models = Join-Path $env:APPDATA 'business-os\data\models'
  Write-Host 'Checking what is already on this computer...'
  $missing = @($pack.models | Where-Object { -not (Test-PackFile (Join-Path $models $_.path) $_) })
  $needed = 1.5GB + [double]($missing | Measure-Object -Property bytes -Sum).Sum
  $drive = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($models))
  if ($drive.AvailableFreeSpace -lt $needed) { throw ('Not enough free space on {0} Free up {1:N1} GB more, then run this again.' -f $drive.Name, (($needed - $drive.AvailableFreeSpace) / 1GB + 0.1)) }

  Write-Host 'Step 1 of 2: installing the app...'
  $setup = Join-Path $PSScriptRoot $pack.setup.path
  if (-not (Test-PackFile $setup $pack.setup)) { throw 'The setup file is missing or damaged. Copy the whole BusinessOS folder again.' }
  $process = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru
  $null = $process.Handle # keeps the exit code readable
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "The app setup did not finish (code $($process.ExitCode))." }

  Write-Host 'Step 2 of 2: copying the AI...'
  $done = 0
  foreach ($file in $missing) {
    $done++
    Write-Host ('  File {0} of {1} ({2:N1} GB)' -f $done, $missing.Count, ($file.bytes / 1GB))
    $target = Join-Path $models $file.path
    $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target)
    # The app treats a .part file as unfinished, so a copy that is cut off is never used.
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "models\$($file.path)") -Destination "$target.part" -Force
    if (-not (Test-PackFile "$target.part" $file)) {
      Remove-Item -LiteralPath "$target.part" -Force
      throw "The AI file $($file.path) is damaged. Copy the whole BusinessOS folder again."
    }
    Move-Item -LiteralPath "$target.part" -Destination $target -Force
  }

  Write-Host ''
  Write-Host 'Done. BusinessOS is installed, and its AI and voice typing work without internet.' -ForegroundColor Green
  $shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\BusinessOS.lnk'
  if ((Test-Path -LiteralPath $shortcut) -and -not $env:BUSINESSOS_PACK_NO_PAUSE) { Invoke-Item -LiteralPath $shortcut } else { Write-Host 'Open BusinessOS from the Start menu.' }
  exit 0
} catch {
  Write-Host ''
  Write-Host "Not finished: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
