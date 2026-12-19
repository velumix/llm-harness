package main

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

type Run struct {
	ID         string    `json:"id"`
	Mode       string    `json:"mode"`     // "llm" | "shell"
	Provider   string    `json:"provider"` // "anthropic" | "openai" | "gemini" | "echo" | "shell"
	Model      string    `json:"model"`
	Status     string    `json:"status"` // "queued" | "running" | "done" | "failed" | "cancelled"
	Prompt     string    `json:"prompt"`
	Output     string    `json:"output"`
	Error      string    `json:"error,omitempty"`
	DurationMs int64     `json:"duration_ms"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type LogEntry struct {
	Seq    int64     `json:"seq"`
	RunID  string    `json:"run_id"`
	TS     time.Time `json:"ts"`
	Stream string    `json:"stream"` // "system" | "stdout" | "stderr" | "token"
	Line   string    `json:"line"`
}

type Settings struct {
	DefaultProvider string `json:"default_provider"`
	DefaultModel    string `json:"default_model"`
	SystemPrompt    string `json:"system_prompt"`
	OpenAIBaseURL   string `json:"openai_base_url"`
	AnthropicKey    string `json:"anthropic_api_key,omitempty"`
	OpenAIKey       string `json:"openai_api_key,omitempty"`
	GeminiKey       string `json:"gemini_api_key,omitempty"`
}

type PublicSettings struct {
	DefaultProvider string `json:"default_provider"`
	DefaultModel    string `json:"default_model"`
	SystemPrompt    string `json:"system_prompt"`
	OpenAIBaseURL   string `json:"openai_base_url"`
	HasAnthropicKey bool   `json:"has_anthropic_key"`
	HasOpenAIKey    bool   `json:"has_openai_key"`
	HasGeminiKey    bool   `json:"has_gemini_key"`
}

type SettingsPatch struct {
	DefaultProvider *string `json:"default_provider"`
	DefaultModel    *string `json:"default_model"`
	SystemPrompt    *string `json:"system_prompt"`
	OpenAIBaseURL   *string `json:"openai_base_url"`
	AnthropicKey    *string `json:"anthropic_api_key"`
	OpenAIKey       *string `json:"openai_api_key"`
	GeminiKey       *string `json:"gemini_api_key"`
}

type Store struct {
	db     *sql.DB
	dbPath string
}

func OpenStore(dbPath string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("mkdir db dir: %w", err)
	}
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)", dbPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)

	schema := `
	CREATE TABLE IF NOT EXISTS runs (
		id TEXT PRIMARY KEY,
		mode TEXT NOT NULL DEFAULT 'llm',
		provider TEXT NOT NULL DEFAULT 'echo',
		model TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL,
		prompt TEXT NOT NULL,
		output TEXT NOT NULL DEFAULT '',
		error TEXT NOT NULL DEFAULT '',
		duration_ms INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE TABLE IF NOT EXISTS run_logs (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		run_id TEXT NOT NULL,
		ts TEXT NOT NULL,
		stream TEXT NOT NULL,
		line TEXT NOT NULL,
		FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE
	);
	CREATE INDEX IF NOT EXISTS idx_run_logs_run_id_seq ON run_logs(run_id, seq);
	CREATE TABLE IF NOT EXISTS settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);
	`
	if _, err := db.Exec(schema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}

	s := &Store{db: db, dbPath: dbPath}
	if err := s.migrateRunsColumns(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate schema: %w", err)
	}
	// Mark any runs left in "running"/"queued" from an abrupt shutdown as failed.
	_, _ = db.Exec(`UPDATE runs SET status = 'failed', error = 'interrupted by daemon restart' WHERE status IN ('queued', 'running')`)
	return s, nil
}

func (s *Store) migrateRunsColumns() error {
	migrations := []struct {
		col string
		ddl string
	}{
		{"mode", "ALTER TABLE runs ADD COLUMN mode TEXT NOT NULL DEFAULT 'llm'"},
		{"provider", "ALTER TABLE runs ADD COLUMN provider TEXT NOT NULL DEFAULT 'echo'"},
		{"model", "ALTER TABLE runs ADD COLUMN model TEXT NOT NULL DEFAULT ''"},
		{"output", "ALTER TABLE runs ADD COLUMN output TEXT NOT NULL DEFAULT ''"},
		{"duration_ms", "ALTER TABLE runs ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0"},
	}

	existing := map[string]bool{}
	rows, err := s.db.Query(`PRAGMA table_info(runs)`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull int
		var dflt sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err == nil {
			existing[name] = true
		}
	}
	_ = rows.Close()

	for _, m := range migrations {
		if !existing[m.col] {
			if _, err := s.db.Exec(m.ddl); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) DBSizeBytes() int64 {
	if fi, err := os.Stat(s.dbPath); err == nil {
		return fi.Size()
	}
	return 0
}

func (s *Store) CreateRun(r Run) error {
	_, err := s.db.Exec(
		`INSERT INTO runs (id, mode, provider, model, status, prompt, output, error, duration_ms, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.Mode, r.Provider, r.Model, r.Status, r.Prompt, r.Output, r.Error, r.DurationMs,
		r.CreatedAt.UTC().Format(time.RFC3339Nano),
		r.UpdatedAt.UTC().Format(time.RFC3339Nano),
	)
	return err
}

func (s *Store) FinishRun(id, status, output, errMsg string, durationMs int64) error {
	_, err := s.db.Exec(
		`UPDATE runs SET status = ?, output = ?, error = ?, duration_ms = ?, updated_at = ? WHERE id = ?`,
		status, output, errMsg, durationMs, time.Now().UTC().Format(time.RFC3339Nano), id,
	)
	return err
}

func (s *Store) UpdateRunStatus(id, status, errMsg string) error {
	_, err := s.db.Exec(
		`UPDATE runs SET status = ?, error = ?, updated_at = ? WHERE id = ?`,
		status, errMsg, time.Now().UTC().Format(time.RFC3339Nano), id,
	)
	return err
}

func (s *Store) DeleteRun(id string) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM runs WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func scanRun(scan func(dest ...any) error) (Run, error) {
	var r Run
	var createdStr, updatedStr string
	if err := scan(&r.ID, &r.Mode, &r.Provider, &r.Model, &r.Status, &r.Prompt, &r.Output, &r.Error, &r.DurationMs, &createdStr, &updatedStr); err != nil {
		return r, err
	}
	r.CreatedAt, _ = time.Parse(time.RFC3339Nano, createdStr)
	r.UpdatedAt, _ = time.Parse(time.RFC3339Nano, updatedStr)
	return r, nil
}

func (s *Store) GetRun(id string) (*Run, error) {
	row := s.db.QueryRow(
		`SELECT id, mode, provider, model, status, prompt, output, error, duration_ms, created_at, updated_at FROM runs WHERE id = ?`,
		id,
	)
	r, err := scanRun(row.Scan)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	return &r, nil
}

func (s *Store) ListRuns(limit int, query string) ([]Run, error) {
	if limit <= 0 || limit > 200 {
		limit = 60
	}
	var (
		rows *sql.Rows
		err  error
	)
	q := strings.TrimSpace(query)
	if q != "" {
		like := "%" + q + "%"
		rows, err = s.db.Query(
			`SELECT id, mode, provider, model, status, prompt, output, error, duration_ms, created_at, updated_at
			 FROM runs WHERE prompt LIKE ? OR output LIKE ? OR provider LIKE ? OR model LIKE ?
			 ORDER BY created_at DESC LIMIT ?`,
			like, like, like, like, limit,
		)
	} else {
		rows, err = s.db.Query(
			`SELECT id, mode, provider, model, status, prompt, output, error, duration_ms, created_at, updated_at
			 FROM runs ORDER BY created_at DESC LIMIT ?`,
			limit,
		)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Run, 0)
	for rows.Next() {
		r, err := scanRun(rows.Scan)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) CountRuns() (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM runs`).Scan(&n)
	return n, err
}

func (s *Store) AppendLog(runID, stream, line string) (LogEntry, error) {
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO run_logs (run_id, ts, stream, line) VALUES (?, ?, ?, ?)`,
		runID, now.Format(time.RFC3339Nano), stream, line,
	)
	if err != nil {
		return LogEntry{}, err
	}
	seq, _ := res.LastInsertId()
	return LogEntry{
		Seq:    seq,
		RunID:  runID,
		TS:     now,
		Stream: stream,
		Line:   line,
	}, nil
}

func (s *Store) ListLogs(runID string, afterSeq int64) ([]LogEntry, error) {
	rows, err := s.db.Query(
		`SELECT seq, run_id, ts, stream, line FROM run_logs WHERE run_id = ? AND seq > ? ORDER BY seq ASC`,
		runID, afterSeq,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]LogEntry, 0)
	for rows.Next() {
		var e LogEntry
		var tsStr string
		if err := rows.Scan(&e.Seq, &e.RunID, &tsStr, &e.Stream, &e.Line); err != nil {
			return nil, err
		}
		e.TS, _ = time.Parse(time.RFC3339Nano, tsStr)
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *Store) GetSettings() (Settings, error) {
	cfg := Settings{
		DefaultProvider: "anthropic",
		DefaultModel:    "claude-sonnet-4-20250514",
		SystemPrompt:    "You are a concise, high-signal engineering assistant running on a private Tailscale harness.",
		OpenAIBaseURL:   "https://api.openai.com/v1",
		AnthropicKey:    strings.TrimSpace(os.Getenv("ANTHROPIC_API_KEY")),
		OpenAIKey:       strings.TrimSpace(os.Getenv("OPENAI_API_KEY")),
		GeminiKey:       strings.TrimSpace(os.Getenv("GEMINI_API_KEY")),
	}

	rows, err := s.db.Query(`SELECT key, value FROM settings`)
	if err != nil {
		return cfg, err
	}
	defer rows.Close()

	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return cfg, err
		}
		switch k {
		case "default_provider":
			if v != "" {
				cfg.DefaultProvider = v
			}
		case "default_model":
			if v != "" {
				cfg.DefaultModel = v
			}
		case "system_prompt":
			cfg.SystemPrompt = v
		case "openai_base_url":
			if v != "" {
				cfg.OpenAIBaseURL = v
			}
		case "anthropic_api_key":
			if v != "" {
				cfg.AnthropicKey = v
			}
		case "openai_api_key":
			if v != "" {
				cfg.OpenAIKey = v
			}
		case "gemini_api_key":
			if v != "" {
				cfg.GeminiKey = v
			}
		}
	}
	return cfg, rows.Err()
}

func (s *Store) GetPublicSettings() (PublicSettings, error) {
	cfg, err := s.GetSettings()
	if err != nil {
		return PublicSettings{}, err
	}
	return PublicSettings{
		DefaultProvider: cfg.DefaultProvider,
		DefaultModel:    cfg.DefaultModel,
		SystemPrompt:    cfg.SystemPrompt,
		OpenAIBaseURL:   cfg.OpenAIBaseURL,
		HasAnthropicKey: cfg.AnthropicKey != "",
		HasOpenAIKey:    cfg.OpenAIKey != "",
		HasGeminiKey:    cfg.GeminiKey != "",
	}, nil
}

func (s *Store) PatchSettings(p SettingsPatch) error {
	setKV := func(k, v string) error {
		_, err := s.db.Exec(
			`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
			k, strings.TrimSpace(v),
		)
		return err
	}
	if p.DefaultProvider != nil {
		if err := setKV("default_provider", *p.DefaultProvider); err != nil {
			return err
		}
	}
	if p.DefaultModel != nil {
		if err := setKV("default_model", *p.DefaultModel); err != nil {
			return err
		}
	}
	if p.SystemPrompt != nil {
		if err := setKV("system_prompt", *p.SystemPrompt); err != nil {
			return err
		}
	}
	if p.OpenAIBaseURL != nil {
		if err := setKV("openai_base_url", *p.OpenAIBaseURL); err != nil {
			return err
		}
	}
	if p.AnthropicKey != nil {
		if err := setKV("anthropic_api_key", *p.AnthropicKey); err != nil {
			return err
		}
	}
	if p.OpenAIKey != nil {
		if err := setKV("openai_api_key", *p.OpenAIKey); err != nil {
			return err
		}
	}
	if p.GeminiKey != nil {
		if err := setKV("gemini_api_key", *p.GeminiKey); err != nil {
			return err
		}
	}
	return nil
}
