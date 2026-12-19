param(
    [switch]$Deploy,
    [string]$SshHost = "pixel-server"
)

$ErrorActionPreference = "Stop"
$daemonDir = $PSScriptRoot
$ndkRoot = "$env:LOCALAPPDATA\Android\Sdk\ndk"
$latestNdk = Get-ChildItem $ndkRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1
if (-not $latestNdk) { throw "Android NDK not found under $ndkRoot" }

$ndkBin = Join-Path $latestNdk.FullName "toolchains\llvm\prebuilt\windows-x86_64\bin"
$clang = Get-ChildItem $ndkBin -Filter "aarch64-linux-android*-clang.cmd" | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
$ar = Join-Path $ndkBin "llvm-ar.exe"

# Empty libpthread.a stub (Android Bionic embeds pthreads in libc)
$stubDir = Join-Path $env:TEMP "llm-harness-android-stubs"
New-Item -ItemType Directory -Force -Path $stubDir | Out-Null
$stubLib = Join-Path $stubDir "libpthread.a"
if (-not (Test-Path $stubLib)) { & $ar rcs $stubLib }

Push-Location $daemonDir
try {
    # GOOS=linux keeps Tailscale ACME cert support (ipn/localapi/cert.go has !android);
    # linking externally with Android NDK lld aligns PT_TLS to 64 bytes for ARM64 Bionic;
    # tailscale.com/feature/androidbin supplies Termux netlink fallback & CA roots.
    $env:GOOS = "linux"
    $env:GOARCH = "arm64"
    $env:CGO_ENABLED = "1"
    $env:CC = $clang
    $env:CGO_LDFLAGS = "-L$stubDir -llog"

    go build -buildvcs=false -tags "netgo,osusergo" -buildmode=pie -ldflags="-s -w -linkmode=external" -o harness-daemon .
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
"$HOME/.termux/boot/start-harness.sh"
sleep 3
harness-ctl status
'@
    $restart | ssh -o BatchMode=yes $SshHost "tr -d '\r' | bash -s"
}
