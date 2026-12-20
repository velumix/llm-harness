package main

import "testing"

func TestCodexAgentMessageText(t *testing.T) {
	tests := []struct {
		name string
		line string
		want string
		ok   bool
	}{
		{
			name: "completed agent message",
			line: `{"type":"item.completed","item":{"id":"msg_1","type":"agent_message","text":"OK"}}`,
			want: "OK",
			ok:   true,
		},
		{
			name: "started agent message ignored",
			line: `{"type":"item.started","item":{"id":"msg_1","type":"agent_message","text":""}}`,
			ok:   false,
		},
		{
			name: "completed command execution ignored",
			line: `{"type":"item.completed","item":{"id":"cmd_1","type":"command_execution","command":"ls","aggregated_output":"x"}}`,
			ok:   false,
		},
		{
			name: "turn completed ignored",
			line: `{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":2}}`,
			ok:   false,
		},
		{name: "not json", line: "OK", ok: false},
		{name: "empty", line: "", ok: false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := codexAgentMessageText(tc.line)
			if ok != tc.ok || got != tc.want {
				t.Fatalf("got (%q, %v) want (%q, %v)", got, ok, tc.want, tc.ok)
			}
		})
	}
}

func TestDefaultModelChatGPTPin(t *testing.T) {
	if got := defaultModelForProvider("chatgpt", "claude-sonnet-4-20250514"); got != "gpt-6.3-astra" {
		t.Fatalf("non-gpt fallback: got %q want gpt-6.3-astra", got)
	}
	if got := defaultModelForProvider("chatgpt", "gpt-6.2-sol"); got != "gpt-6.2-sol" {
		t.Fatalf("gpt fallback: got %q want gpt-6.2-sol", got)
	}
	if got := defaultModelForProvider("chatgpt", ""); got != "gpt-6.3-astra" {
		t.Fatalf("empty fallback: got %q want gpt-6.3-astra", got)
	}
}
