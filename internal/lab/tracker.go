package lab

import "strings"

// Tracker reconstruye la línea que se escribe en la terminal para validarla
// antes de que bash la ejecute.
type Tracker struct {
	line strings.Builder
}

// Feed procesa datos del teclado. Devuelve lo que se reenvía al PTY y los
// comandos bloqueados (línea + motivo).
func (t *Tracker) Feed(data string, check func(string) error) (forward string, blocked []string) {
	var f strings.Builder
	for i := 0; i < len(data); i++ {
		b := data[i]
		switch b {
		case '\r', '\n':
			line := t.line.String()
			t.line.Reset()
			if err := check(line); err != nil {
				f.WriteString("\x15") // Ctrl+U: readline limpia la línea
				blocked = append(blocked, line+" :: "+err.Error())
			} else {
				f.WriteByte(b)
			}
		case 0x1b:
			// secuencia de escape (flechas, etc.): reenviar sin trackear
			f.WriteByte(b)
			if i+1 < len(data) && (data[i+1] == '[' || data[i+1] == 'O') {
				j := i + 2
				for j < len(data) {
					c := data[j]
					f.WriteByte(c)
					if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '~' {
						break
					}
					j++
				}
				i = j
			}
		case 0x7f, 0x08:
			line := t.line.String()
			if line != "" {
				t.line.Reset()
				t.line.WriteString(line[:len(line)-1])
			}
			f.WriteByte(b)
		case 0x03, 0x15: // Ctrl+C / Ctrl+U
			t.line.Reset()
			f.WriteByte(b)
		default:
			if b >= 0x20 || b == '\t' {
				t.line.WriteByte(b)
			}
			f.WriteByte(b)
		}
	}
	return f.String(), blocked
}
