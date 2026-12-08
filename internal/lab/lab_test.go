package lab

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/creack/pty"
)

func TestPolicyCheck(t *testing.T) {
	p := Policy{Allow: []string{"ls", "cat", "echo", "cd", "grep"}, Deny: []string{`rm\s+-rf`}}
	allowed := []string{"ls -la", "cat a | grep x", "echo hola > a.txt", "cd /tmp && ls", "FOO=1 echo hola", "  "}
	for _, c := range allowed {
		if err := p.Check(c); err != nil {
			t.Errorf("Check(%q) = %v, quiero permitido", c, err)
		}
	}
	blocked := []string{"rm -rf /", "ls; rm -rf /", "echo $(whoami)", "echo `id`", "sudo ls", "cat a | nc host 80", "ls &", "python -c 1"}
	for _, c := range blocked {
		if err := p.Check(c); err == nil {
			t.Errorf("Check(%q) debería bloquear", c)
		}
	}
}

func TestPolicyDeny(t *testing.T) {
	p := Policy{Allow: []string{"rm"}, Deny: []string{`rm\s+-rf`}}
	if err := p.Check("rm -rf /tmp/x"); err == nil {
		t.Fatal("la denylist no se aplicó")
	}
	if err := p.Check("rm /tmp/x"); err != nil {
		t.Fatalf("rm simple debería permitirse: %v", err)
	}
}

func TestPolicyEmptyAllowBlocks(t *testing.T) {
	if err := (Policy{}).Check("ls"); err == nil {
		t.Fatal("sin allowlist no se permite nada")
	}
}

func TestTracker(t *testing.T) {
	check := func(cmd string) error {
		if strings.Contains(cmd, "rm") {
			return errors.New("no permitido")
		}
		return nil
	}
	tr := Tracker{}
	forward, blocked := tr.Feed("ls -la\r", check)
	if forward != "ls -la\r" || len(blocked) != 0 {
		t.Fatalf("forward=%q blocked=%v", forward, blocked)
	}

	forward, blocked = tr.Feed("rm x\r", check)
	if strings.Contains(forward, "\r") || !strings.Contains(forward, "\x15") || len(blocked) != 1 {
		t.Fatalf("forward=%q blocked=%v", forward, blocked)
	}

	// backspace
	forward, _ = tr.Feed("lsx\x7f\r", check)
	if forward != "lsx\x7f\r" {
		t.Fatalf("forward=%q", forward)
	}

	// flechas de historial no ensucian la línea
	tr2 := Tracker{}
	forward, blocked = tr2.Feed("\x1b[A\x1b[B\r", check)
	if !strings.Contains(forward, "\r") || len(blocked) != 0 {
		t.Fatalf("forward=%q blocked=%v", forward, blocked)
	}

	// Ctrl+C resetea
	tr3 := Tracker{}
	_, _ = tr3.Feed("rm x", check)
	if _, blocked = tr3.Feed("\x03ls\r", check); len(blocked) != 0 {
		t.Fatalf("blocked=%v", blocked)
	}
}

func TestRenderProfile(t *testing.T) {
	out := RenderProfile(ProfileConfig{Home: "/home/u", Workdir: "/home/u/w"})
	for _, want := range []string{
		"net none", "private-tmp", "noroot", "caps.drop all", "seccomp",
		"read-only /home/u", "read-write /home/u/w",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("falta %q en el perfil:\n%s", want, out)
		}
	}
}

func TestKillLab(t *testing.T) {
	svc := NewService(Config{}, func() string { return "" }, nil)
	cmd := exec.Command("sleep", "60")
	ptmx, err := pty.Start(cmd)
	if err != nil {
		t.Fatal(err)
	}
	svc.sess = &session{cmd: cmd, ptmx: ptmx}
	pid := cmd.Process.Pid
	svc.KillLab()
	if svc.sess != nil {
		t.Fatal("la sesión no se limpió")
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if err := syscall.Kill(pid, 0); err != nil {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("el proceso %d sobrevivió al kill-switch", pid)
}

func TestFirejailProfile(t *testing.T) {
	if _, err := exec.LookPath("firejail"); err != nil {
		t.Skip("firejail no está instalado")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		t.Fatal(err)
	}
	base, err := os.MkdirTemp(home, ".sigcourse-labtest-")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.RemoveAll(base) }()
	work := filepath.Join(base, "work")
	if err := os.MkdirAll(work, 0o700); err != nil {
		t.Fatal(err)
	}
	profilePath := filepath.Join(base, "test.profile")
	if err := os.WriteFile(profilePath, []byte(RenderProfile(ProfileConfig{Home: home, Workdir: work})), 0o600); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	// sin red: curl debe fallar
	script := fmt.Sprintf("echo x > %s/a.txt && echo write=ok; curl -s --max-time 2 http://example.com >/dev/null 2>&1; echo curl=$?", work)
	out, err := exec.CommandContext(ctx, "firejail", "--quiet", "--profile="+profilePath, "--", "/bin/sh", "-c", script).CombinedOutput() // #nosec G204 -- firejail de PATH y perfil generado por la app.
	if err != nil {
		t.Fatalf("firejail: %v: %s", err, out)
	}
	if !strings.Contains(string(out), "write=ok") {
		t.Fatalf("no pudo escribir en el workdir: %s", out)
	}
	if strings.Contains(string(out), "curl=0") {
		t.Fatalf("hay red dentro del sandbox: %s", out)
	}
}
