package main

import "strings"

// ModelInfo is one selectable model for a provider. Label falls back to ID
// in clients when empty.
type ModelInfo struct {
	ID      string `json:"id"`
	Label   string `json:"label,omitempty"`
	Default bool   `json:"default,omitempty"`
}

// curatedProviderModels are the built-in picker lists for providers whose
// model catalogs are not queryable from the daemon without extra API calls.
// The first entry of each list matches defaultModelForProvider in runner.go
// so the picker's "Default" option runs exactly what an empty model field
// would run. The portal also offers a Custom free-text option, so a stale
// ID here never blocks launching a run.
var curatedProviderModels = map[string][]string{
	"anthropic": {
		"claude-sonnet-4-20250514",
		"claude-opus-4-1-20250805",
		"claude-sonnet-4-5-20250929",
		"claude-haiku-4-5-20251001",
	},
	"openai": {
		"gpt-4o-mini",
		"gpt-4o",
		"gpt-4.1-mini",
		"gpt-4.1",
		"o4-mini",
	},
	"gemini": {
		"gemini-2.5-flash",
		"gemini-2.5-pro",
		"gemini-2.5-flash-lite",
		"gemini-2.0-flash",
	},
	// ChatGPT via Codex CLI sign-in. First entry must match
	// defaultModelForProvider's chatgpt pin (user-requested GPT-6.3).
	"chatgpt": {
		"gpt-6.3-astra",
		"gpt-6.2-astra",
		"gpt-6.2-sol",
		"gpt-6.1-terra",
		"gpt-6.1-sol",
		"gpt-6-astra",
		"gpt-6-sol",
		"gpt-6-luna",
		"gpt-5.6-luna",
	},
	// Muse via Muse CLI (proot fake rootfs on Android).
	// First entry must match defaultModelForProvider's muse pin.
	"muse": {
		"muse-ember-1.1",
		"muse-wonder-1.0",
		"muse-wonder-full-1.0",
		"muse-ember-1.0",
		"muse-spark-1.3",
		"muse-spark-1.2",
	},
	"echo": {"local-echo"},
	"shell": {"termux-bash"},
}

func toModelInfos(ids []string, defaultID string) []ModelInfo {
	out := make([]ModelInfo, 0, len(ids))
	for _, id := range ids {
		out = append(out, ModelInfo{ID: id, Default: id == defaultID})
	}
	return out
}

// resolveProviderModels returns the picker list for provider. agyModels is
// the live `agy models` output and is only consulted for antigravity, which
// has no stable curated catalog; when agy is unavailable or signed out the
// antigravity list falls back to the single "default" alias the runner
// already understands. ok is false for unknown providers.
func resolveProviderModels(provider string, agyModels []string) (models []ModelInfo, defaultID string, ok bool) {
	provider = strings.TrimSpace(strings.ToLower(provider))
	switch provider {
	case "antigravity":
		var ids []string
		for _, id := range agyModels {
			if t := strings.TrimSpace(id); t != "" {
				ids = append(ids, t)
			}
		}
		if len(ids) == 0 {
			ids = []string{"default"}
		}
		return toModelInfos(ids, "default"), "default", true
	default:
		ids, found := curatedProviderModels[provider]
		if !found {
			return nil, "", false
		}
		return toModelInfos(ids, ids[0]), ids[0], true
	}
}
