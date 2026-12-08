// Comando analytics: CLI interno del equipo SIGKILL que exporta las vistas
// agregadas y anonimizadas de Supabase. NO se distribuye con el cliente.
//
// Uso:
//
//	SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... go run ./cmd/analytics -out dist/analytics
//
// Solo consulta las vistas fijas de allowedViews por REST; no acepta SQL libre.
package main

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// minK es el piso de k-anonimato del repo: nunca se exportan celdas con menos.
const minK = 20

var allowedViews = []string{
	"analytics_daily",
	"analytics_course",
	"analytics_feature",
	"analytics_exam",
	"analytics_lab",
	"analytics_plan",
}

const defaultViews = "analytics_daily,analytics_course,analytics_feature,analytics_exam,analytics_lab,analytics_plan"

// forbiddenKeys nunca deben aparecer en una fila exportada.
var forbiddenKeys = map[string]bool{
	"user_id":  true,
	"email":    true,
	"apodo":    true,
	"nombre":   true,
	"apellido": true,
	"ip":       true,
}

type config struct {
	supabaseURL    string
	serviceRoleKey string
	outDir         string
	minUsers       int
	views          []string
}

type summary struct {
	GeneratedAt string         `json:"generado_en"`
	MinUsers    int            `json:"min_users"`
	Rows        map[string]int `json:"filas"`
}

func main() {
	client := &http.Client{Timeout: 30 * time.Second}
	if err := run(os.Args[1:], os.Getenv, client, time.Now); err != nil {
		fmt.Fprintln(os.Stderr, "analytics:", err)
		os.Exit(1)
	}
}

func run(args []string, getenv func(string) string, client *http.Client, now func() time.Time) error {
	fs := flag.NewFlagSet("analytics", flag.ContinueOnError)
	outDir := fs.String("out", "dist/analytics", "directorio de salida")
	minUsers := fs.Int("min-users", minK, "mínimo de usuarios distintos por fila")
	viewsRaw := fs.String("views", defaultViews, "vistas separadas por comas")
	if err := fs.Parse(args); err != nil {
		return err
	}

	cfg, err := configFromEnv(getenv)
	if err != nil {
		return err
	}
	cfg.outDir = *outDir
	cfg.minUsers = *minUsers
	if cfg.minUsers < minK {
		return fmt.Errorf("min-users no puede ser menor que %d (k-anonimato)", minK)
	}
	cfg.views, err = parseViews(*viewsRaw)
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	return export(ctx, cfg, client, now)
}

func configFromEnv(getenv func(string) string) (config, error) {
	cfg := config{
		supabaseURL:    strings.TrimRight(strings.TrimSpace(getenv("SUPABASE_URL")), "/"),
		serviceRoleKey: strings.TrimSpace(getenv("SUPABASE_SERVICE_ROLE_KEY")),
	}
	if cfg.supabaseURL == "" {
		return config{}, errors.New("SUPABASE_URL es requerido")
	}
	if cfg.serviceRoleKey == "" {
		return config{}, errors.New("SUPABASE_SERVICE_ROLE_KEY es requerido")
	}
	return cfg, nil
}

func parseViews(raw string) ([]string, error) {
	allowed := make(map[string]bool, len(allowedViews))
	for _, v := range allowedViews {
		allowed[v] = true
	}
	seen := map[string]bool{}
	var views []string
	for _, part := range strings.Split(raw, ",") {
		v := strings.TrimSpace(part)
		if v == "" {
			continue
		}
		if !allowed[v] {
			return nil, fmt.Errorf("vista no permitida: %q", v)
		}
		if seen[v] {
			continue
		}
		seen[v] = true
		views = append(views, v)
	}
	if len(views) == 0 {
		return nil, errors.New("no hay vistas para consultar")
	}
	return views, nil
}

func export(ctx context.Context, cfg config, client *http.Client, now func() time.Time) error {
	if err := os.MkdirAll(cfg.outDir, 0o750); err != nil {
		return err
	}
	sum := summary{
		GeneratedAt: now().UTC().Format(time.RFC3339),
		MinUsers:    cfg.minUsers,
		Rows:        map[string]int{},
	}
	for _, view := range cfg.views {
		rows, err := fetchView(ctx, client, cfg, view)
		if err != nil {
			return err
		}
		rows, err = sanitizeRows(view, rows, cfg.minUsers)
		if err != nil {
			return err
		}
		if err := writeJSON(filepath.Join(cfg.outDir, view+".json"), rows); err != nil {
			return err
		}
		if err := writeCSV(filepath.Join(cfg.outDir, view+".csv"), rows); err != nil {
			return err
		}
		sum.Rows[view] = len(rows)
		fmt.Printf("%s: %d filas\n", view, len(rows))
	}
	if err := writeJSON(filepath.Join(cfg.outDir, "summary.json"), sum); err != nil {
		return err
	}
	fmt.Printf("exportado en %s\n", cfg.outDir)
	return nil
}

func fetchView(ctx context.Context, client *http.Client, cfg config, view string) ([]map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, cfg.supabaseURL+"/rest/v1/"+url.PathEscape(view)+"?select=*", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", cfg.serviceRoleKey)
	req.Header.Set("Authorization", "Bearer "+cfg.serviceRoleKey)
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("vista %s: %w", view, err)
	}
	defer func() { _ = resp.Body.Close() }()

	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, fmt.Errorf("vista %s: %w", view, err)
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("vista %s: supabase respondió %d: %s", view, resp.StatusCode, apiError(data))
	}

	var rows []map[string]any
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if err := dec.Decode(&rows); err != nil {
		return nil, fmt.Errorf("vista %s: respuesta inválida: %w", view, err)
	}
	return rows, nil
}

// apiError extrae el mensaje de PostgREST sin volcar la respuesta completa.
func apiError(data []byte) string {
	var m map[string]any
	if err := json.Unmarshal(data, &m); err == nil {
		for _, k := range []string{"message", "error_description", "error"} {
			if v, ok := m[k].(string); ok && strings.TrimSpace(v) != "" {
				return v
			}
		}
	}
	msg := strings.TrimSpace(string(data))
	if len(msg) > 200 {
		msg = msg[:200] + "..."
	}
	return msg
}

// sanitizeRows aplica la supresión por k y rechaza cualquier fila con PII.
// analytics_daily publica la base de usuarios como "usuarios_activos"; el
// resto de las vistas usa "usuarios". Si no hay ninguno de los dos, la fila
// se descarta porque no se puede verificar el k-anonimato.
func sanitizeRows(view string, rows []map[string]any, minUsers int) ([]map[string]any, error) {
	out := make([]map[string]any, 0, len(rows))
	for i, row := range rows {
		for key := range row {
			if forbiddenKeys[strings.ToLower(strings.TrimSpace(key))] {
				return nil, fmt.Errorf("vista %s fila %d: clave prohibida %q", view, i+1, key)
			}
		}
		users, ok := kValue(row)
		if !ok || int(users) < minUsers {
			continue
		}
		out = append(out, row)
	}
	return out, nil
}

func kValue(row map[string]any) (float64, bool) {
	if v, ok := row["usuarios"]; ok {
		return numberValue(v)
	}
	if v, ok := row["usuarios_activos"]; ok {
		return numberValue(v)
	}
	return 0, false
}

func numberValue(v any) (float64, bool) {
	switch n := v.(type) {
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	default:
		return 0, false
	}
}

// columnKeys devuelve la unión de claves, ordenada, para un CSV determinista.
func columnKeys(rows []map[string]any) []string {
	set := map[string]bool{}
	for _, row := range rows {
		for k := range row {
			set[k] = true
		}
	}
	keys := make([]string, 0, len(set))
	for k := range set {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func writeCSV(path string, rows []map[string]any) error {
	// #nosec G304 -- la ruta sale del directorio de salida y de la lista fija de vistas.
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	w := csv.NewWriter(f)
	keys := columnKeys(rows)
	if len(keys) > 0 {
		if err := w.Write(keys); err != nil {
			_ = f.Close()
			return err
		}
	}
	for _, row := range rows {
		record := make([]string, len(keys))
		for i, k := range keys {
			record[i] = cell(row[k])
		}
		if err := w.Write(record); err != nil {
			_ = f.Close()
			return err
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		_ = f.Close()
		return err
	}
	return f.Close()
}

func cell(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case json.Number:
		return x.String()
	case bool:
		return strconv.FormatBool(x)
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	default:
		b, err := json.Marshal(x)
		if err != nil {
			return fmt.Sprint(x)
		}
		return string(b)
	}
}

func writeJSON(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	// #nosec G306 -- son reportes agregados, no secretos.
	return os.WriteFile(path, b, 0o644)
}
