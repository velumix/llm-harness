//go:build windows

package main

import (
	"os"
	"os/exec"
)

// prepareChild is a no-op on Windows, which has no Unix process groups
// or setuid. Cancellation therefore only terminates the direct child.
func prepareChild(cmd *exec.Cmd) {}

func killProcessGroup(proc *os.Process) {
	if proc != nil {
		_ = proc.Kill()
	}
}
