package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPluginSlugValidation(t *testing.T) {
	valid := []string{"a", "sys-audit", "a_b-c9", "0abc", strings.Repeat("a", 48)}
	for _, name := range valid {
		if !pluginSlugRe.MatchString(name) {
			t.Errorf("expected %q to be a valid slug", name)
		}
	}
	invalid := []string{"", "-lead", "_lead", "Upper", "has space", "a/b", `a\b`, "../evil", "dot.name", strings.Repeat("a", 49)}
	for _, name := range invalid {
		if pluginSlugRe.MatchString(name) {
			t.Errorf("expected %q to be rejected", name)
		}
	}
}

func TestPluginSaveGetDeleteAndDefaults(t *testing.T) {
	pm := NewPluginManager(t.TempDir())

	detail, err := pm.Save("my-plug", PluginDetail{
		Manifest: PluginManifest{
			Description: "does things",
			Entrypoint:  "custom.py",
			OutputMode:  "bogus",
			Args:        []PluginArg{{Name: "url", Type: "url", Required: true}},
		},
		Code: "print('hi')\n",
	})
	if err != nil {
		t.Fatalf("Save: %v", err)
	}
	m := detail.Manifest
	if m.Name != "my-plug" || m.Title != "my-plug" {
		t.Fatalf("name/title defaults wrong: %+v", m)
	}
	if m.Entrypoint != "custom.py" || m.OutputMode != "markdown" || m.Category != "custom" {
		t.Fatalf("manifest defaults wrong: %+v", m)
	}
	if len(m.Args) != 1 || m.Args[0].Name != "url" || !m.Args[0].Required {
		t.Fatalf("args not preserved: %+v", m.Args)
	}
	if detail.Code != "print('hi')\n" {
		t.Fatalf("code round trip mismatch: %q", detail.Code)
	}

	got, err := pm.Get("my-plug")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.Manifest.Entrypoint != "custom.py" {
		t.Fatalf("Get entrypoint = %q", got.Manifest.Entrypoint)
	}

	deleted, err := pm.Delete("my-plug")
	if err != nil || !deleted {
		t.Fatalf("Delete = %v, %v; want true", deleted, err)
	}
	if _, err := os.Stat(filepath.Join(pm.dir, "my-plug")); !os.IsNotExist(err) {
		t.Fatalf("plugin dir should be gone, stat err = %v", err)
	}
	deleted, err = pm.Delete("my-plug")
	if err != nil || deleted {
		t.Fatalf("second Delete = %v, %v; want false, nil", deleted, err)
	}
}

func TestPluginSaveRejectsInvalidNamesAndTraversal(t *testing.T) {
	root := t.TempDir()
	pm := NewPluginManager(root)
	for _, name := range []string{"../evil", "a/b", "Bad Name", "", "-x"} {
		if _, err := pm.Save(name, PluginDetail{Code: "x"}); err == nil {
			t.Errorf("Save(%q) should be rejected", name)
		}
		if _, err := pm.Get(name); err == nil {
			t.Errorf("Get(%q) should be rejected", name)
		}
		if _, err := pm.Delete(name); err == nil {
			t.Errorf("Delete(%q) should be rejected", name)
		}
	}
	// Nothing may be written outside the plugins dir.
	if _, err := os.Stat(filepath.Join(root, "evil")); !os.IsNotExist(err) {
		t.Fatalf("traversal wrote outside plugin dir (stat err = %v)", err)
	}
}

func TestPluginEntrypointSanitizedToBasename(t *testing.T) {
	root := t.TempDir()
	pm := NewPluginManager(root)
	detail, err := pm.Save("sneaky", PluginDetail{
		Manifest: PluginManifest{Entrypoint: "../../evil.py"},
		Code:     "print('x')\n",
	})
	if err != nil {
		t.Fatalf("Save: %v", err)
	}
	if detail.Manifest.Entrypoint != "evil.py" {
		t.Fatalf("entrypoint not sanitized: %q", detail.Manifest.Entrypoint)
	}
	if _, err := os.Stat(filepath.Join(root, "evil.py")); !os.IsNotExist(err) {
		t.Fatalf("entrypoint escaped plugin dir (stat err = %v)", err)
	}
	if _, err := os.Stat(filepath.Join(root, "sneaky", "evil.py")); err != nil {
		t.Fatalf("expected sanitized entrypoint inside plugin dir: %v", err)
	}
}

func TestPluginReadManifestDefaults(t *testing.T) {
	pm := &PluginManager{dir: t.TempDir()}
	dir := filepath.Join(pm.dir, "rawplug")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	raw := `{"name":"ignored-name","description":"raw desc"}`
	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	m, err := pm.readManifest("rawplug")
	if err != nil {
		t.Fatalf("readManifest: %v", err)
	}
	if m.Name != "rawplug" {
		t.Fatalf("manifest name must be forced to dir name, got %q", m.Name)
	}
	if m.Title != "rawplug" || m.Entrypoint != "main.py" || m.OutputMode != "markdown" || m.Category != "utility" {
		t.Fatalf("readManifest defaults wrong: %+v", m)
	}
}

func TestPluginListSeedsStartersAndSkipsInvalid(t *testing.T) {
	root := t.TempDir()
	pm := NewPluginManager(root) // empty dir -> seeds starter plugins

	resp, err := pm.List(context.Background())
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	var names []string
	for _, p := range resp.Plugins {
		names = append(names, p.Name)
	}
	want := []string{"http-probe", "sys-audit", "web-fetch"}
	if strings.Join(names, ",") != strings.Join(want, ",") {
		t.Fatalf("starter plugins = %v, want sorted %v", names, want)
	}

	// Invalid slug dir and manifest-less dir must be skipped, not listed or fatal.
	bad := filepath.Join(root, "Bad Name")
	if err := os.MkdirAll(bad, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bad, "plugin.json"), []byte(`{}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "no-manifest"), 0o755); err != nil {
		t.Fatal(err)
	}
	resp, err = pm.List(context.Background())
	if err != nil {
		t.Fatalf("List after adding junk dirs: %v", err)
	}
	if len(resp.Plugins) != 3 {
		t.Fatalf("expected still 3 plugins, got %d: %+v", len(resp.Plugins), resp.Plugins)
	}
}

func TestPluginGetMissingRejected(t *testing.T) {
	pm := &PluginManager{dir: t.TempDir()}
	if _, err := pm.Get("missing"); err == nil {
		t.Fatal("Get of missing plugin should error")
	}
	deleted, err := pm.Delete("missing")
	if err != nil || deleted {
		t.Fatalf("Delete missing = %v, %v; want false, nil", deleted, err)
	}
}
