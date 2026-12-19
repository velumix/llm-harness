param(
    [switch]$Deploy,
    [string]$SshHost = "pixel-lan"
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
    scp -o BatchMode=yes (Join-Path $daemonDir "harness-daemon") "${SshHost}:~/harness-daemon.new"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $restart = @'
for p in $(ps -ef | awk '/harness-supervisor\.sh|\/harness\/harness-daemon/ && !/awk/ {print $2}'); do
  kill -9 "$p" 2>/dev/null || true
done
sleep 1
mv "$HOME/harness-daemon.new" "$HOME/harness/harness-daemon"
chmod 755 "$HOME/harness/harness-daemon"
rm -f "$HOME/.local/state/harness-daemon/supervisor.pid"
: > "$HOME/.local/state/harness-daemon/daemon.log"
"$HOME/.termux/boot/start-harness.sh"
sleep 4
harness-ctl status
'@
    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($restart.Replace("`r`n", "`n")))
    ssh -o BatchMode=yes $SshHost "echo '$b64' | base64 -d | bash -s"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
