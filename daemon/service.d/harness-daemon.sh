#!/system/bin/sh
# Magisk service.d entry point for the harness-daemon root service.
#
# Install (chmod 755):
#   harness-daemon.sh  - this launcher -> /data/adb/service.d/ (Magisk
#                        runs it at late_start)
#   harness-loop.sh    - the restart loop -> /data/adb/harness/
#                        (NOT service.d, or Magisk would exec it too
#                        and race a second competing loop)
#
# Magisk may not keep long-lived children of service scripts attached
# to the boot stage, so this launcher starts the loop detached in its
# own session and exits immediately. The loop's pidfile/cmdline guard
# makes duplicate launches no-ops.
#
# The daemon binary, DB, tsnet state and plugins stay in the Termux
# home ($HOME/harness); no data migration is needed. Termux:Boot
# (wake-lock + sshd) is unaffected. Deploying a new binary: replace
# $HOME/harness/harness-daemon and kill the running daemon pid - the
# loop restarts it within 3s. NOTE: never leave a backup copy of any
# boot script inside ~/.termux/boot - Termux:Boot executes every file
# in that directory.

LOOP=/data/adb/harness/harness-loop.sh
[ -f "$LOOP" ] || exit 0

if command -v setsid >/dev/null 2>&1; then
  setsid nohup /system/bin/sh "$LOOP" >/dev/null 2>&1 < /dev/null &
else
  nohup /system/bin/sh "$LOOP" >/dev/null 2>&1 < /dev/null &
fi
exit 0
