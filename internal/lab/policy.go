// Paquete lab: validación de comandos, perfil de Firejail y sesión PTY.
package lab

import (
	"errors"
	"fmt"
	"path"
	"regexp"
	"strings"
)

// Policy es la allowlist/denylist de un lab.
type Policy struct {
	Allow []string `json:"allow"`
	Deny  []string `json:"deny"`
}

var builtinDeny = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\b(sudo|doas|su)\b`),
	regexp.MustCompile(`(?i)\bmkfs\b`),
	regexp.MustCompile(`(?i)\bdd\s+if=/dev`),
	regexp.MustCompile(`(?i)\brm\s+-rf\s+/(\s|$)`),
	regexp.MustCompile(`:\s*\(\s*\)\s*\{`),
}

var segmentSep = regexp.MustCompile(`\|\||&&|\||;|\n`)

func splitSegments(cmd string) []string {
	return segmentSep.Split(cmd, -1)
}

func firstToken(segment string) string {
	for _, tok := range strings.Fields(segment) {
		if strings.Contains(tok, "=") && !strings.HasPrefix(tok, "=") {
			name := tok[:strings.Index(tok, "=")]
			if regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`).MatchString(name) {
				continue // asignación de entorno
			}
		}
		return strings.Trim(tok, `"'`)
	}
	return ""
}

func (p Policy) allowed(tok string) bool {
	base := path.Base(tok)
	for _, entry := range p.Allow {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if ok, _ := path.Match(entry, tok); ok {
			return true
		}
		if ok, _ := path.Match(entry, base); ok {
			return true
		}
	}
	return false
}

// Check valida un comando completo (puede tener pipes, && y ;).
func (p Policy) Check(cmd string) error {
	cmd = strings.TrimSpace(cmd)
	if cmd == "" {
		return nil
	}
	if strings.Contains(cmd, "$(") || strings.Contains(cmd, "`") {
		return errors.New("sustitución de comandos no permitida")
	}
	normalized := cmd
	for _, r := range []string{"2>&1", "1>&2", ">&2", "&>"} {
		normalized = strings.ReplaceAll(normalized, r, " ")
	}
	if regexp.MustCompile(`(^|[^&])&([^&]|$)`).MatchString(normalized) {
		return errors.New("ejecución en segundo plano no permitida")
	}
	for _, re := range builtinDeny {
		if re.MatchString(cmd) {
			return errors.New("patrón peligroso bloqueado")
		}
	}
	for _, expr := range p.Deny {
		re, err := regexp.Compile(expr)
		if err != nil {
			continue
		}
		if re.MatchString(cmd) {
			return fmt.Errorf("patrón bloqueado: %s", expr)
		}
	}
	for _, seg := range splitSegments(cmd) {
		tok := firstToken(seg)
		if tok == "" {
			continue
		}
		if !p.allowed(tok) {
			return fmt.Errorf("comando no permitido: %s", tok)
		}
	}
	return nil
}
