// Comando totp: genera el codigo TOTP de 6 digitos para una cuenta de SIGCOURSE.
// Es una herramienta interna: el secreto nunca debe llegar al webview.
package main

import (
	"bufio"
	"crypto/hmac"
	"crypto/sha1" // #nosec G505 -- TOTP (RFC 6238) usa HMAC-SHA1 para ser compatible con las apps autenticadoras.
	"encoding/base32"
	"encoding/binary"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"
)

const period = 30

func code(secret string, at time.Time) (string, int, error) {
	normalized := strings.ToUpper(strings.NewReplacer(" ", "", "-", "").Replace(strings.TrimSpace(secret)))
	if normalized == "" {
		return "", 0, errors.New("secreto vacío")
	}
	for len(normalized)%8 != 0 {
		normalized += "="
	}
	key, err := base32.StdEncoding.DecodeString(normalized)
	if err != nil {
		return "", 0, fmt.Errorf("secreto base32 inválido: %w", err)
	}
	unix := at.Unix()
	if unix < 0 {
		return "", 0, errors.New("fecha anterior a 1970")
	}
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(unix/period)) // #nosec G115 -- unix >= 0 validado arriba.
	mac := hmac.New(sha1.New, key)
	mac.Write(counter[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	value := (uint32(sum[offset])&0x7f)<<24 |
		uint32(sum[offset+1])<<16 |
		uint32(sum[offset+2])<<8 |
		uint32(sum[offset+3])
	remaining := period - int(at.Unix()%period)
	return fmt.Sprintf("%06d", value%1_000_000), remaining, nil
}

// loadDotEnv define SIGCOURSE_TOTP_SECRET desde .env si no vino del entorno.
func loadDotEnv(path string) {
	if strings.TrimSpace(os.Getenv("SIGCOURSE_TOTP_SECRET")) != "" {
		return
	}
	f, err := os.Open(path) // #nosec G304 -- archivo local fijo, no viene del usuario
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
		if !ok || strings.TrimSpace(k) != "SIGCOURSE_TOTP_SECRET" {
			continue
		}
		_ = os.Setenv(k, strings.Trim(strings.TrimSpace(v), `"\'`))
		return
	}
}

func main() {
	loadDotEnv(".env")
	secret := flag.String("secret", "", "secreto TOTP base32 (por defecto SIGCOURSE_TOTP_SECRET)")
	raw := flag.Bool("raw", false, "imprimir solo el código")
	flag.Parse()

	s := strings.TrimSpace(*secret)
	if s == "" {
		s = strings.TrimSpace(os.Getenv("SIGCOURSE_TOTP_SECRET"))
	}
	if s == "" {
		fmt.Fprintln(os.Stderr, "error: falta el secreto (usa -secret o la variable SIGCOURSE_TOTP_SECRET)")
		os.Exit(2)
	}
	now := time.Now()
	c, remaining, err := code(s, now)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
	if *raw {
		fmt.Println(c)
		return
	}
	fmt.Printf("%s  (válido %ds, expira %s)\n", c, remaining, now.Add(time.Duration(remaining)*time.Second).Format("15:04:05"))
}
