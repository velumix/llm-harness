package main

import "testing"

func TestMuseDeltaText(t *testing.T) {
	tests := []struct {
		name string
		line string
		want string
		ok   bool
	}{
		{
			name: "run output delta",
			line: `{"payload_type":"run.output.delta","payload":{"seq":5,"text":"OK","ts_ms":123,"kind":"run_output_delta"}}`,
			want: "OK",
			ok:   true,
		},
		{
			name: "session started ignored",
			line: `{"payload_type":"session.started","payload":{"session_id":"abc"}}`,
			ok:   false,
		},
		{
			name: "non-json ignored",
			line: "still starting the session (10s)",
			ok:   false,
		},
		{
			name: "empty text ignored",
			line: `{"payload_type":"run.output.delta","payload":{"text":"","kind":"run_output_delta"}}`,
			ok:   false,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := museDeltaText(tc.line)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("got (%q, %v) want (%q, %v)", got, ok, tc.want, tc.ok)
			}
		})
	}
}

func TestDefaultModelMusePin(t *testing.T) {
	if got := defaultModelForProvider("muse", "claude-sonnet-4-20250514"); got != "muse-ember-1.1" {
		t.Fatalf("non-muse fallback: got %q want muse-ember-1.1", got)
	}
	if got := defaultModelForProvider("muse", "muse-spark-1.3"); got != "muse-spark-1.3" {
		t.Fatalf("muse fallback: got %q want muse-spark-1.3", got)
	}
}
