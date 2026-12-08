// Paquete mediaenv: asegura que el webview encuentre los plugins de GStreamer.
// El AppImage trae las librerías de GStreamer pero no los plugins; sin esta
// configuración WebKit no encuentra autoaudiosink/appsink/appsrc y el proceso
// web se queda colgado al inicializar audio.
package mediaenv

import (
	"os"
	"path/filepath"
	"strings"
)

var pluginDirs = []string{
	"/usr/lib/gstreamer-1.0",
	"/usr/lib64/gstreamer-1.0",
	"/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
	"/usr/lib/aarch64-linux-gnu/gstreamer-1.0",
	"/usr/lib/arm-linux-gnueabihf/gstreamer-1.0",
}

var scannerPaths = []string{
	"/usr/libexec/gstreamer-1.0/gst-plugin-scanner",
	"/usr/lib/gstreamer-1.0/gst-plugin-scanner",
	"/usr/lib64/gstreamer-1.0/gst-plugin-scanner",
	"/usr/lib/x86_64-linux-gnu/gstreamer-1.0/gst-plugin-scanner",
}

// PluginPath devuelve los directorios existentes separados por ':'.
func PluginPath(exists func(string) bool) string {
	var found []string
	for _, dir := range pluginDirs {
		if exists(dir) {
			found = append(found, dir)
		}
	}
	return strings.Join(found, string(os.PathListSeparator))
}

// FirstExisting devuelve la primera ruta que existe, o "".
func FirstExisting(paths []string, exists func(string) bool) string {
	for _, path := range paths {
		if exists(path) {
			return path
		}
	}
	return ""
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func dirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// Configure respeta lo que el usuario ya haya definido.
func Configure() {
	if os.Getenv("GST_PLUGIN_SYSTEM_PATH_1_0") == "" {
		if path := PluginPath(dirExists); path != "" {
			_ = os.Setenv("GST_PLUGIN_SYSTEM_PATH_1_0", path)
		}
	}
	if os.Getenv("GST_PLUGIN_SCANNER") == "" {
		if scanner := FirstExisting(scannerPaths, fileExists); scanner != "" {
			_ = os.Setenv("GST_PLUGIN_SCANNER", scanner)
		}
	}
	// El AppImage monta el binario en una ruta temporal; el cache de plugins
	// del usuario no es del runtime empaquetado.
	if os.Getenv("GST_REGISTRY_1_0") == "" {
		if cache, err := os.UserCacheDir(); err == nil {
			_ = os.Setenv("GST_REGISTRY_1_0", filepath.Join(cache, "sigcourse", "gst-registry.bin"))
		}
	}
}
