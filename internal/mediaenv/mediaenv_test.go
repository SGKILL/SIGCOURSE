package mediaenv

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPluginPath(t *testing.T) {
	exists := func(p string) bool {
		return p == "/usr/lib64/gstreamer-1.0" || p == "/usr/lib/gstreamer-1.0"
	}
	got := PluginPath(exists)
	want := strings.Join([]string{"/usr/lib/gstreamer-1.0", "/usr/lib64/gstreamer-1.0"}, string(os.PathListSeparator))
	if got != want {
		t.Fatalf("PluginPath = %q, quiero %q", got, want)
	}
	if PluginPath(func(string) bool { return false }) != "" {
		t.Fatal("sin directorios debe devolver vacío")
	}
}

func TestFirstExisting(t *testing.T) {
	paths := []string{"/a", "/b", "/c"}
	if got := FirstExisting(paths, func(p string) bool { return p == "/b" }); got != "/b" {
		t.Fatalf("FirstExisting = %q", got)
	}
	if got := FirstExisting(paths, func(string) bool { return false }); got != "" {
		t.Fatalf("FirstExisting = %q, quiero vacío", got)
	}
}

func TestConfigureRespectsExisting(t *testing.T) {
	t.Setenv("GST_PLUGIN_SYSTEM_PATH_1_0", "/custom/plugins")
	t.Setenv("GST_PLUGIN_SCANNER", "/custom/scanner")
	t.Setenv("GST_REGISTRY_1_0", "/custom/registry.bin")
	Configure()
	if got := os.Getenv("GST_PLUGIN_SYSTEM_PATH_1_0"); got != "/custom/plugins" {
		t.Fatalf("pisó GST_PLUGIN_SYSTEM_PATH_1_0: %q", got)
	}
	if got := os.Getenv("GST_PLUGIN_SCANNER"); got != "/custom/scanner" {
		t.Fatalf("pisó GST_PLUGIN_SCANNER: %q", got)
	}
	if got := os.Getenv("GST_REGISTRY_1_0"); got != "/custom/registry.bin" {
		t.Fatalf("pisó GST_REGISTRY_1_0: %q", got)
	}
}

func TestConfigureSetsRegistry(t *testing.T) {
	t.Setenv("GST_PLUGIN_SYSTEM_PATH_1_0", "/custom/plugins")
	t.Setenv("GST_PLUGIN_SCANNER", "/custom/scanner")
	t.Setenv("GST_REGISTRY_1_0", "")
	_ = os.Unsetenv("GST_REGISTRY_1_0")
	Configure()
	got := os.Getenv("GST_REGISTRY_1_0")
	cache, err := os.UserCacheDir()
	if err != nil {
		t.Skip("sin cache dir")
	}
	if got != filepath.Join(cache, "sigcourse", "gst-registry.bin") {
		t.Fatalf("GST_REGISTRY_1_0 = %q", got)
	}
}
