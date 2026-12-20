package main

import "testing"

func TestResolveProviderModels(t *testing.T) {
	t.Run("antigravity uses live agy list", func(t *testing.T) {
		models, def, ok := resolveProviderModels("antigravity", []string{"Gemini 3.5 Flash", "Claude Sonnet 4.5"})
		if !ok || def != "default" {
			t.Fatalf("ok=%v def=%q", ok, def)
		}
		if len(models) != 2 || models[0].ID != "Gemini 3.5 Flash" {
			t.Fatalf("models=%+v", models)
		}
	})
	t.Run("antigravity falls back to default alias", func(t *testing.T) {
		models, def, ok := resolveProviderModels("antigravity", nil)
		if !ok || def != "default" || len(models) != 1 || models[0].ID != "default" || !models[0].Default {
			t.Fatalf("models=%+v def=%q ok=%v", models, def, ok)
		}
	})
	t.Run("curated defaults match runner defaults", func(t *testing.T) {
		for provider, want := range map[string]string{
			"anthropic": "claude-sonnet-4-20250514",
			"openai":    "gpt-4o-mini",
			"gemini":    "gemini-2.5-flash",
			"chatgpt":   "gpt-6.3-astra",
			"muse":      "muse-ember-1.1",
			"echo":      "local-echo",
			"shell":     "termux-bash",
		} {
			models, def, ok := resolveProviderModels(provider, nil)
			if !ok || def != want {
				t.Errorf("%s: def=%q want %q ok=%v", provider, def, want, ok)
				continue
			}
			if len(models) == 0 || models[0].ID != want || !models[0].Default {
				t.Errorf("%s: first=%+v", provider, models)
			}
			flagged := 0
			for _, m := range models {
				if m.Default {
					flagged++
				}
			}
			if flagged != 1 {
				t.Errorf("%s: %d defaults flagged", provider, flagged)
			}
		}
	})
	t.Run("unknown and empty provider rejected", func(t *testing.T) {
		for _, p := range []string{"", "  ", "bogus"} {
			if _, _, ok := resolveProviderModels(p, nil); ok {
				t.Errorf("provider %q unexpectedly ok", p)
			}
		}
	})
	t.Run("provider is case and space tolerant", func(t *testing.T) {
		if _, _, ok := resolveProviderModels(" OpenAI ", nil); !ok {
			t.Fatal("expected ok")
		}
	})
}
