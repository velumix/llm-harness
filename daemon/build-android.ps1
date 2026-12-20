param(
    [switch]$Deploy
)

$ErrorActionPreference = "Stop"
$daemonDir = $PSScriptRoot
$ndkRoot = "$env:LOCALAPPDATA\Android\Sdk\ndk"
$latestNdk = Get-ChildItem $ndkRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1
if (-not $latestNdk) { throw "Android NDK not found under $ndkRoot" }

$ndkBin = Join-Path $latestNdk.FullName "toolchains\llvm\prebuilt\windows-x86_64\bin"
$clang = Get-ChildItem $ndkBin -Filter "aarch64-linux-android*-clang.cmd" | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName

Push-Location $daemonDir
try {
    $env:GOOS = "android"
    $env:GOARCH = "arm64"
    $env:CGO_ENABLED = "1"
    $env:CC = $clang

    go build -buildvcs=false -buildmode=pie -ldflags="-s -w" -o harness-daemon .
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "Built $(Join-Path $daemonDir 'harness-daemon')"
} finally {
    Pop-Location
}

if ($Deploy) {
    # Root-service deploy: the daemon runs as uid 0 under the Magisk
    # service.d loop (/data/adb/harness/harness-loop.sh), not the old
    # Termux supervisor (retired) or Termux:Boot. Push the new binary,
    # atomically replace it (mv over a running binary is safe: the old
    # inode lives until exit), then kill the daemon - the loop
    # restarts it within 3s.
    $bin = Join-Path $daemonDir "harness-daemon"
    adb push $bin /data/local/tmp/harness-daemon.new
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $deployScript = @'
HOME_DIR=/data/data/com.termux/files/home
# Keep the previous binary for rollback: cp it to .prev before swap.
# Rollback: mv harness-daemon.prev harness-daemon && pkill -x harness-daemon
[ -f "$HOME_DIR/harness/harness-daemon" ] && cp "$HOME_DIR/harness/harness-daemon" "$HOME_DIR/harness/harness-daemon.prev"
# Kill first: mv over a running executable fails ETXTBSY. The loop's
# 3s restart delay is the window to swap the binary into.
pkill -x harness-daemon || true
# Poll until the old pid is gone (graceful shutdown can exceed 1s) but swap
# before the loop's 3s restart fires.
i=0
while pidof harness-daemon >/dev/null 2>&1 && [ $i -lt 12 ]; do sleep 0.2; i=$((i+1)); done
mv /data/local/tmp/harness-daemon.new "$HOME_DIR/harness/harness-daemon"
chmod 755 "$HOME_DIR/harness/harness-daemon"
sleep 8
tail -n 5 "$HOME_DIR/.local/state/harness-daemon/daemon.log"
ps -A -o PID,PPID,USER,ARGS | grep harness-daemon | grep -v grep
'@
    $deployFile = Join-Path $env:TEMP "harness-deploy.sh"
    Set-Content -Path $deployFile -Value ($deployScript.Replace("`r`n", "`n")) -NoNewline
    adb push $deployFile /data/local/tmp/harness-deploy.sh
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    adb exec-out su -c sh /data/local/tmp/harness-deploy.sh
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    # Off-phone snapshot (DB + tsnet identity + env) so a lost/corrupt
    # phone state is recoverable. Live-copied while the daemon runs;
    # SQLite WAL files are included so recent commits are not lost.
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $backupDir = Join-Path (Split-Path $daemonDir -Parent) "backups\phone\$stamp"
    New-Item -ItemType Directory -Force $backupDir | Out-Null
    $backupScript = @'
HOME_DIR=/data/data/com.termux/files/home
STAGE=/data/local/tmp/harness-backup-stage
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp "$HOME_DIR/harness/harness.db" "$STAGE/" 2>/dev/null
cp "$HOME_DIR/harness/harness.db-wal" "$STAGE/" 2>/dev/null
cp "$HOME_DIR/harness/harness.db-shm" "$STAGE/" 2>/dev/null
cp -r "$HOME_DIR/harness/tsnet-state" "$STAGE/" 2>/dev/null
cp "$HOME_DIR/.config/harness-daemon/env" "$STAGE/harness-env" 2>/dev/null
tar -czf /data/local/tmp/harness-backup.tar.gz -C "$STAGE" .
rm -rf "$STAGE"
'@
    $backupFile = Join-Path $env:TEMP "harness-backup.sh"
    Set-Content -Path $backupFile -Value ($backupScript.Replace("`r`n", "`n")) -NoNewline
    adb push $backupFile /data/local/tmp/harness-backup.sh | Out-Null
    adb exec-out su -c sh /data/local/tmp/harness-backup.sh
    adb pull /data/local/tmp/harness-backup.tar.gz (Join-Path $backupDir "harness-backup.tar.gz")
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "Backup snapshot: $backupDir\harness-backup.tar.gz"
}
