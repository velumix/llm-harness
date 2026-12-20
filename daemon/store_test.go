package main

import (
	"path/filepath"
	"testing"
	"time"
)

func openTestStore(t *testing.T) *Store {
	t.Helper()
	s, err := OpenStore(filepath.Join(t.TempDir(), "sub", "harness.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func testRun(id, status, prompt string, created time.Time) Run {
	return Run{
		ID: id, Mode: "llm", Provider: "echo", Model: "local-echo",
		Status: status, Prompt: prompt,
		CreatedAt: created, UpdatedAt: created,
	}
}

func TestStoreRunRoundTrip(t *testing.T) {
	s := openTestStore(t)
	created := time.Date(2026, 1, 2, 3, 4, 5, 123456789, time.UTC)
	want := testRun("run-1", "queued", "hello harness", created)
	want.Output = "partial"
	if err := s.CreateRun(want); err != nil {
		t.Fatalf("CreateRun: %v", err)
	}
	got, err := s.GetRun("run-1")
	if err != nil {
		t.Fatalf("GetRun: %v", err)
	}
	if got == nil {
		t.Fatal("GetRun returned nil for existing run")
	}
	if got.Mode != want.Mode || got.Provider != want.Provider || got.Model != want.Model ||
		got.Status != want.Status || got.Prompt != want.Prompt || got.Output != want.Output {
		t.Fatalf("round trip mismatch:\n got %+v\nwant %+v", got, want)
	}
	if !got.CreatedAt.Equal(created) || !got.UpdatedAt.Equal(created) {
		t.Fatalf("timestamps not preserved: got %v / %v, want %v", got.CreatedAt, got.UpdatedAt, created)
	}
}

func TestStoreGetRunMissingReturnsNil(t *testing.T) {
	s := openTestStore(t)
	got, err := s.GetRun("does-not-exist")
	if err != nil {
		t.Fatalf("GetRun missing: %v", err)
	}
	if got != nil {
		t.Fatalf("expected nil run, got %+v", got)
	}
}

func TestStoreDuplicateRunIDRejected(t *testing.T) {
	s := openTestStore(t)
	now := time.Now()
	if err := s.CreateRun(testRun("dup", "queued", "one", now)); err != nil {
		t.Fatalf("first CreateRun: %v", err)
	}
	if err := s.CreateRun(testRun("dup", "queued", "two", now)); err == nil {
		t.Fatal("expected duplicate ID to be rejected")
	}
}

func TestStoreFinishAndStatusUpdates(t *testing.T) {
	s := openTestStore(t)
	if err := s.CreateRun(testRun("r", "running", "p", time.Now())); err != nil {
		t.Fatal(err)
	}
	if err := s.FinishRun("r", "done", "final output", "", 42); err != nil {
		t.Fatalf("FinishRun: %v", err)
	}
	got, _ := s.GetRun("r")
	if got.Status != "done" || got.Output != "final output" || got.DurationMs != 42 {
		t.Fatalf("after FinishRun got %+v", got)
	}
	if err := s.UpdateRunStatus("r", "failed", "boom"); err != nil {
		t.Fatalf("UpdateRunStatus: %v", err)
	}
	got, _ = s.GetRun("r")
	if got.Status != "failed" || got.Error != "boom" {
		t.Fatalf("after UpdateRunStatus got %+v", got)
	}
}

func TestStoreListRunsOrderLimitAndQuery(t *testing.T) {
	s := openTestStore(t)
	base := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	for i, id := range []string{"a", "b", "c"} {
		prompt := "plain prompt"
		if id == "b" {
			prompt = "find the needle here"
		}
		if err := s.CreateRun(testRun(id, "done", prompt, base.Add(time.Duration(i)*time.Second))); err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.ListRuns(0, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 3 || all[0].ID != "c" || all[1].ID != "b" || all[2].ID != "a" {
		t.Fatalf("expected newest-first [c b a], got %+v", all)
	}
	limited, _ := s.ListRuns(2, "")
	if len(limited) != 2 || limited[0].ID != "c" {
		t.Fatalf("limit not honored: %+v", limited)
	}
	filtered, _ := s.ListRuns(60, "needle")
	if len(filtered) != 1 || filtered[0].ID != "b" {
		t.Fatalf("query filter mismatch: %+v", filtered)
	}
	if n, err := s.CountRuns(); err != nil || n != 3 {
		t.Fatalf("CountRuns = %d, %v; want 3", n, err)
	}
}

func TestStoreLogsPaginationAndCascadeDelete(t *testing.T) {
	s := openTestStore(t)
	if err := s.CreateRun(testRun("r", "running", "p", time.Now())); err != nil {
		t.Fatal(err)
	}
	var seqs []int64
	for _, line := range []string{"first", "second", "third"} {
		e, err := s.AppendLog("r", "stdout", line)
		if err != nil {
			t.Fatalf("AppendLog: %v", err)
		}
		seqs = append(seqs, e.Seq)
	}
	if !(seqs[0] < seqs[1] && seqs[1] < seqs[2]) {
		t.Fatalf("seq not increasing: %v", seqs)
	}
	rest, err := s.ListLogs("r", seqs[0])
	if err != nil {
		t.Fatal(err)
	}
	if len(rest) != 2 || rest[0].Line != "second" || rest[1].Line != "third" {
		t.Fatalf("afterSeq pagination mismatch: %+v", rest)
	}
	// Logs for a nonexistent run violate the FK (foreign_keys=ON).
	if _, err := s.AppendLog("ghost", "stdout", "boo"); err == nil {
		t.Fatal("expected FK violation appending log to missing run")
	}

	deleted, err := s.DeleteRun("r")
	if err != nil || !deleted {
		t.Fatalf("DeleteRun = %v, %v; want true", deleted, err)
	}
	deleted, err = s.DeleteRun("r")
	if err != nil || deleted {
		t.Fatalf("second DeleteRun = %v, %v; want false", deleted, err)
	}
	logs, _ := s.ListLogs("r", 0)
	if len(logs) != 0 {
		t.Fatalf("logs should cascade-delete with run, got %+v", logs)
	}
}

func TestStoreSettingsDefaultsPatchAndPublicMasking(t *testing.T) {
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("GEMINI_API_KEY", "")
	s := openTestStore(t)

	cfg, err := s.GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DefaultProvider != "anthropic" || cfg.DefaultModel != "claude-sonnet-4-20250514" {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
	if cfg.AnthropicKey != "" || cfg.OpenAIKey != "" || cfg.GeminiKey != "" {
		t.Fatalf("keys should be empty with cleared env: %+v", cfg)
	}

	provider, model, key := "openai", "gpt-test", "sk-secret-123"
	if err := s.PatchSettings(SettingsPatch{
		DefaultProvider: &provider, DefaultModel: &model, OpenAIKey: &key,
	}); err != nil {
		t.Fatalf("PatchSettings: %v", err)
	}
	cfg, _ = s.GetSettings()
	if cfg.DefaultProvider != "openai" || cfg.DefaultModel != "gpt-test" || cfg.OpenAIKey != "sk-secret-123" {
		t.Fatalf("patch not applied: %+v", cfg)
	}
	pub, err := s.GetPublicSettings()
	if err != nil {
		t.Fatal(err)
	}
	if !pub.HasOpenAIKey || pub.HasAnthropicKey || pub.HasGeminiKey {
		t.Fatalf("public key flags wrong: %+v", pub)
	}
	if pub.DefaultProvider != "openai" || pub.DefaultModel != "gpt-test" {
		t.Fatalf("public settings mismatch: %+v", pub)
	}
}

func TestStoreReopenMarksInterruptedRunsFailed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "harness.db")
	s, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CreateRun(testRun("stale", "running", "p", time.Now())); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s2, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s2.Close() }()
	got, err := s2.GetRun("stale")
	if err != nil || got == nil {
		t.Fatalf("GetRun after reopen: %+v, %v", got, err)
	}
	if got.Status != "failed" || got.Error != "interrupted by daemon restart" {
		t.Fatalf("interrupted run not marked failed: %+v", got)
	}
}
