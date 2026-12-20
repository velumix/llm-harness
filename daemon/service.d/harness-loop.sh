#!/system/bin/sh
# harness-daemon restart loop, launched detached by harness-daemon.sh
# (the service.d entry point). Runs as uid 0, restarts the daemon on
# exit, logs to the same daemon.log the Termux supervisor used.
#
# IMPORTANT: install this file OUTSIDE service.d, at
# /data/adb/harness/harness-loop.sh. Magisk executes every file in
# service.d, so keeping the loop there too would start two competing
# loops (the launcher's and Magisk's direct exec) - the pidfile guard
# below cannot fully prevent that race before storage unlock.

export PREFIX=/data/data/com.termux/files/usr
export HOME=/data/data/com.termux/files/home
export PATH=$PREFIX/bin:$HOME/.local/bin:$PATH
export LD_LIBRARY_PATH=$PREFIX/lib
# Go binaries (agy, and the daemon's tsnet) default to Android's netd DNS
# resolver, which SELinux denies in the magisk->su drop context
# ("lookup ...: no such host"). Force the pure Go resolver instead; with
# the harness-dns Magisk module providing /etc/resolv.conf (8.8.8.8),
# resolution works via direct UDP from the daemon uid context.
export GODEBUG=netdns=go
# The Muse CLI's held-path walker opens /tmp read-only; Android's /tmp is
# 0771 shell-owned (no read for others), which fails EACCES and surfaces as
# "Agent Definition filesystem source failed: SymlinkOrReparse". The loop
# runs as root, so widen /tmp here. Also give Muse a TMPDIR it can stage
# its shell-sandbox temp dirs in.
chmod 1777 /tmp 2>/dev/null || true
mkdir -p "$HOME/.local/share/muse/tmp" 2>/dev/null || true
export TMPDIR="$HOME/.local/share/muse/tmp"

STATE_DIR="$HOME/.local/state/harness-daemon"
LOG_FILE="$STATE_DIR/daemon.log"
PID_FILE="$STATE_DIR/harness-root.pid"

# Single instance: refuse to start a second loop. Verify the pidfile pid
# really is this script - after a reboot the stale pid may be recycled by
# an unrelated process, and a bare kill -0 check would wrongly exit.
# (Pre-unlock the pidfile under CE storage is unreachable; the guard is
# re-checked implicitly by the pid write after storage unlocks.)
if [ -f "$PID_FILE" ]; then
  oldpid="$(cat "$PID_FILE" 2>/dev/null)"
  if [ -n "$oldpid" ] && [ -r "/proc/$oldpid/cmdline" ] \
     && tr '\0' ' ' < "/proc/$oldpid/cmdline" 2>/dev/null | grep -q 'harness-loop\.sh'; then
    exit 0
  fi
fi

# Magisk runs service.d at late_start, BEFORE first unlock: the Termux
# home lives in credential-encrypted storage and is inaccessible until
# the user unlocks. Poll for it instead of failing; also covers the
# network still coming up (tsnet failures retry in the loop below).
i=0
while [ ! -d "$HOME/harness" ] && [ "$i" -lt 720 ]; do
  i=$((i + 1))
  sleep 5
done
mkdir -p "$STATE_DIR"
echo $$ > "$PID_FILE"
# Post-wait recheck: a duplicate loop that passed the pre-wait guard
# while CE storage was locked will have overwritten the pidfile.
sleep 1
if [ "$(cat "$PID_FILE" 2>/dev/null)" != "$$" ]; then
  exit 0
fi

[ -f "$HOME/.config/harness-daemon/env" ] && set -a && . "$HOME/.config/harness-daemon/env" && set +a
while ! cd "$HOME/harness" 2>/dev/null; do
  sleep 5
done

while true; do
  echo "[$(date -Is)] Starting Go tsnet harness-daemon (root service)..." >> "$LOG_FILE"
  # The SUPERVISOR stays root (autostart, survival), but the daemon
  # itself drops to HARNESS_RUN_UID (the Termux app uid on the phone)
  # via Magisk su: a root daemon's children inherit uid 0, and a raw
  # setuid down from the magisk context cannot exec Termux binaries
  # (SELinux app-data categories). su handles the uid+context switch
  # the way Termux:Boot launches always did.
  if [ -n "$HARNESS_RUN_UID" ]; then
    # Magisk su resets HOME to /data for the target uid; restore the Termux
    # home so the daemon and its children (agy credential lookup, shell
    # provider ~ expansion) resolve paths against the real home.
    su "$HARNESS_RUN_UID" -c "HOME=$HOME PATH=$PATH exec $HOME/harness/harness-daemon" >> "$LOG_FILE" 2>&1
  else
    "$HOME/harness/harness-daemon" >> "$LOG_FILE" 2>&1
  fi
  EXIT_CODE=$?
  echo "[$(date -Is)] harness-daemon exited ($EXIT_CODE), restarting in 3s..." >> "$LOG_FILE"
  if [ "$(wc -l < "$LOG_FILE" 2>/dev/null || echo 0)" -gt 5000 ]; then
    tail -n 2000 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"
  fi
  sleep 3
done
