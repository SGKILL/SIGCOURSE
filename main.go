package main

import (
	"bufio"
	"embed"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/sigkill/sigcourse/internal/auth"
	"github.com/sigkill/sigcourse/internal/buildinfo"
	"github.com/sigkill/sigcourse/internal/catalog"
	"github.com/sigkill/sigcourse/internal/certs"
	"github.com/sigkill/sigcourse/internal/community"
	"github.com/sigkill/sigcourse/internal/exam"
	"github.com/sigkill/sigcourse/internal/lab"
	"github.com/sigkill/sigcourse/internal/mediaenv"
	"github.com/sigkill/sigcourse/internal/metrics"
	"github.com/sigkill/sigcourse/internal/plans"
	"github.com/sigkill/sigcourse/internal/player"
	"github.com/sigkill/sigcourse/internal/proxy"
	"github.com/sigkill/sigcourse/internal/update"
	"github.com/sigkill/sigcourse/internal/websec"
	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

// dotEnvKeys limita lo que un .env puede aportar: un archivo suelto en el
// directorio actual no debe poder cambiar la base ni el canal de actualización.
var dotEnvKeys = map[string]bool{
	"SUPABASE_URL":      true,
	"SUPABASE_ANON_KEY": true,
}

func loadDotEnv(path string) {
	f, err := os.Open(path) // #nosec G304 -- fixed local config file name, not user input
	if err != nil {
		return
	}
	defer func() { _ = f.Close() }()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		v = strings.Trim(v, `"'`)
		if k == "" || !dotEnvKeys[k] {
			continue
		}
		if _, exists := os.LookupEnv(k); !exists {
			_ = os.Setenv(k, v)
		}
	}
}

// applyBuildDefaults completa la configuración con lo embebido en el release.
func applyBuildDefaults() {
	if os.Getenv("SUPABASE_URL") == "" && buildinfo.SupabaseURL != "" {
		_ = os.Setenv("SUPABASE_URL", buildinfo.SupabaseURL)
	}
	if os.Getenv("SUPABASE_ANON_KEY") == "" && buildinfo.SupabaseAnonKey != "" {
		_ = os.Setenv("SUPABASE_ANON_KEY", buildinfo.SupabaseAnonKey)
	}
}

func main() {
	// La configuración embebida del release manda: un .env suelto no puede
	// redirigir la app a otra base. En desarrollo no hay valores embebidos.
	applyBuildDefaults()
	loadDotEnv(".env")
	mediaenv.Configure()

	authCfg, err := auth.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	catalogCfg, err := catalog.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	examCfg, err := exam.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	certsCfg, err := certs.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	communityCfg, err := community.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	labCfg, err := lab.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	metricsCfg, err := metrics.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	plansCfg, err := plans.ConfigFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	authSvc := auth.NewService(authCfg)
	catalogSvc := catalog.NewService(catalogCfg, authSvc.AccessToken)
	examSvc := exam.NewService(examCfg, authSvc.AccessToken)
	certsSvc := certs.NewService(certsCfg, authSvc.AccessToken)
	labSvc := lab.NewService(labCfg, authSvc.AccessToken, func(name string, data any) {
		application.Get().Event.Emit(name, data)
	})
	metricsSvc := metrics.NewService(metricsCfg, authSvc.AccessToken)
	plansSvc := plans.NewService(plansCfg, authSvc.AccessToken)
	communitySvc := community.NewService(communityCfg, authSvc.AccessToken)
	updateSvc := update.NewService()

	proxySvc, err := proxy.New(catalogSvc.LessonSource)
	if err != nil {
		log.Fatal(err)
	}
	if err := proxySvc.Start(); err != nil {
		log.Fatal(err)
	}
	defer func() { _ = proxySvc.Close() }()
	playerSvc := player.NewService(proxySvc, catalogSvc)

	assetOptions := application.AssetOptions{
		Handler: application.BundledAssetFileServer(assets),
	}
	// En dev el frontend lo sirve Vite (HMR usa scripts inline y websockets):
	// la CSP estricta se aplica solo al bundle empaquetado.
	if os.Getenv("FRONTEND_DEVSERVER_URL") == "" {
		assetOptions.Middleware = func(next http.Handler) http.Handler {
			return websec.Headers(next)
		}
	}

	app := application.New(application.Options{
		Name:        "SIGCOURSE",
		Description: "SIGKILL cybersecurity training desktop app",
		Services: []application.Service{
			application.NewService(authSvc),
			application.NewService(catalogSvc),
			application.NewService(examSvc),
			application.NewService(certsSvc),
			application.NewService(labSvc),
			application.NewService(metricsSvc),
			application.NewService(plansSvc),
			application.NewService(communitySvc),
			application.NewService(playerSvc),
			application.NewService(updateSvc),
		},
		Assets: assetOptions,
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "SIGCOURSE",
		Width:            1280,
		Height:           800,
		BackgroundColour: application.NewRGB(5, 8, 5),
		URL:              "/",
	})

	// kill-switch: el sandbox no sobrevive al cierre de la app
	defer labSvc.KillLab()
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
