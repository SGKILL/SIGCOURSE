package lab

import (
	"fmt"
	"strings"
)

// ProfileConfig son las rutas que se aíslan en el sandbox.
type ProfileConfig struct {
	Home    string
	Workdir string
}

// RenderProfile genera el perfil de Firejail: sin red, home de solo lectura y
// el workdir del intento como única zona escribible.
func RenderProfile(cfg ProfileConfig) string {
	home := strings.TrimSpace(cfg.Home)
	workdir := strings.TrimSpace(cfg.Workdir)
	var b strings.Builder
	b.WriteString("# SIGCOURSE lab profile (generado)\n")
	b.WriteString("net none\n")
	b.WriteString("private-tmp\n")
	b.WriteString("nosound\n")
	b.WriteString("novideo\n")
	b.WriteString("noroot\n")
	b.WriteString("caps.drop all\n")
	b.WriteString("seccomp\n")
	if home != "" {
		fmt.Fprintf(&b, "read-only %s\n", home)
	}
	if workdir != "" {
		fmt.Fprintf(&b, "read-write %s\n", workdir)
	}
	return b.String()
}
