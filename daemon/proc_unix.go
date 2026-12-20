//go:build !windows

package main

import (
	"log"
	"os"
	"os/exec"
	"sync"
	"syscall"
)

var runIdentityWarnOnce sync.Once

// prepareChild puts the child in its own process group so cancellation
// can kill the whole group (pipelines, subshells) instead of just the
// shell. When the daemon runs as root (e.g. the Magisk service on the
// phone), the child is also dropped to the unprivileged identity from
// resolveRunIdentity so user code never executes as uid 0.
func prepareChild(cmd *exec.Cmd) {
	attr := &syscall.SysProcAttr{Setpgid: true}
	if uid, gid, ok := resolveRunIdentity(os.Geteuid(), os.Getenv("HARNESS_RUN_UID"), os.Getenv("HARNESS_RUN_GID")); ok {
		attr.Credential = &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)}
		if os.Getenv("HARNESS_RUN_UID") == "" {
			runIdentityWarnOnce.Do(func() {
				log.Printf("warning: daemon is root and HARNESS_RUN_UID is unset; runs execute as nobody (%d)", nobodyUID)
			})
		}
	}
	cmd.SysProcAttr = attr
}

func killProcessGroup(proc *os.Process) {
	if proc != nil {
		_ = syscall.Kill(-proc.Pid, syscall.SIGKILL)
	}
}
