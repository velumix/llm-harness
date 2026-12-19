package main

import (
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type SystemStats struct {
	Service          string  `json:"service"`
	Arch             string  `json:"arch"`
	OS               string  `json:"os"`
	Kernel           string  `json:"kernel"`
	DaemonUptimeSecs int64   `json:"daemon_uptime_secs"`
	MemTotalMB       uint64  `json:"mem_total_mb"`
	MemAvailableMB   uint64  `json:"mem_available_mb"`
	MemUsedPct       float64 `json:"mem_used_pct"`
	DiskSummary      string  `json:"disk_summary"`
	DBSizeKB         int64   `json:"db_size_kb"`
	RunCount         int     `json:"run_count"`
	ActiveRuns       int     `json:"active_runs"`
	Goroutines       int     `json:"goroutines"`
	GoHeapMB         float64 `json:"go_heap_mb"`
}

func (a *App) collectSystemStats() SystemStats {
	totalMB, availMB := readMemInfoMB()
	var usedPct float64
	if totalMB > 0 && totalMB >= availMB {
		usedPct = float64(totalMB-availMB) / float64(totalMB) * 100.0
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	runCount, _ := a.store.CountRuns()

	return SystemStats{
		Service:          a.hostname,
		Arch:             runtime.GOARCH,
		OS:               runtime.GOOS,
		Kernel:           runQuickCmd("uname", "-sr"),
		DaemonUptimeSecs: int64(time.Since(a.startedAt).Seconds()),
		MemTotalMB:       totalMB,
		MemAvailableMB:   availMB,
		MemUsedPct:       float64(int(usedPct*10)) / 10.0,
		DiskSummary:      runQuickCmd("sh", "-c", "df -h /data 2>/dev/null | tail -n 1 | awk '{print $3 \" / \" $2 \" (\" $5 \")\"}'"),
		DBSizeKB:         a.store.DBSizeBytes() / 1024,
		RunCount:         runCount,
		ActiveRuns:       a.activeCount(),
		Goroutines:       runtime.NumGoroutine(),
		GoHeapMB:         float64(int(float64(ms.Alloc)/(1024*1024)*10)) / 10.0,
	}
}

func readMemInfoMB() (uint64, uint64) {
	raw, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	var totalKB, availKB uint64
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.HasPrefix(line, "MemTotal:") {
			totalKB = parseFirstUint(strings.TrimPrefix(line, "MemTotal:"))
		} else if strings.HasPrefix(line, "MemAvailable:") {
			availKB = parseFirstUint(strings.TrimPrefix(line, "MemAvailable:"))
		}
	}
	return totalKB / 1024, availKB / 1024
}

func parseFirstUint(s string) uint64 {
	fields := strings.Fields(s)
	if len(fields) == 0 {
		return 0
	}
	v, _ := strconv.ParseUint(fields[0], 10, 64)
	return v
}

func runQuickCmd(bin string, args ...string) string {
	out, err := exec.Command(bin, args...).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}
