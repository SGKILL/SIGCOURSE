package ingest

import (
	"bufio"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/pemistahl/lingua-go"
)

type CourseRow struct {
	Slug        string
	Title       string
	Category    string
	Difficulty  string
	Lang        string
	Description string
	SourceURL   string
}

var hrefRe = regexp.MustCompile(`href="([^"]+)"`)

func ParseIndexHTML(indexURL, html string) ([]CourseRow, error) {
	base := strings.TrimRight(indexURL, "/") + "/"
	seen := map[string]bool{}
	var out []CourseRow
	sc := bufio.NewScanner(strings.NewReader(html))
	sc.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
	for sc.Scan() {
		line := sc.Text()
		matches := hrefRe.FindAllStringSubmatch(line, -1)
		for _, m := range matches {
			href := m[1]
			if href == "" || strings.HasPrefix(href, "?") || strings.HasPrefix(href, "/") || href == "../" {
				continue
			}
			name, err := url.PathUnescape(href)
			if err != nil {
				name = href
			}
			name = strings.TrimSpace(name)
			if name == "" || name == "../" {
				continue
			}
			isDir := strings.HasSuffix(name, "/")
			name = strings.TrimSuffix(name, "/")
			if name == "" || !isDir {
				// only directories are courses
				continue
			}
			if strings.EqualFold(name, "favicon.png") || strings.EqualFold(name, "core") {
				continue
			}
			slug := slugify(name)
			if slug == "" || seen[slug] {
				continue
			}
			seen[slug] = true
			title := cleanTitle(name)
			out = append(out, CourseRow{
				Slug:        slug,
				Title:       title,
				Category:    inferCategory(title),
				Difficulty:  inferDifficulty(title),
				Lang:        inferLang(title),
				Description: "Curso importado desde elhacker.info: " + title,
				SourceURL:   base + href,
			})
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Title < out[j].Title })
	return out, nil
}

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	lastDash := false
	for _, r := range s {
		isAZ := r >= 'a' && r <= 'z'
		is09 := r >= '0' && r <= '9'
		if isAZ || is09 {
			b.WriteRune(r)
			lastDash = false
			continue
		}
		if !lastDash && b.Len() > 0 {
			b.WriteByte('-')
			lastDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 120 {
		out = strings.Trim(out[:120], "-")
	}
	return out
}

// prefijo numérico que traen las carpetas del origen: "11. ", "2) ", "3 - ".
var titleNumberPrefix = regexp.MustCompile(`^\s*(?:\d{1,3}\s*[.):-]\s+)+`)

// NormalizeCourseTitle quita la numeración del origen y colapsa espacios.
func NormalizeCourseTitle(s string) string {
	s = titleNumberPrefix.ReplaceAllString(s, "")
	return strings.Join(strings.Fields(s), " ")
}

func cleanTitle(s string) string {
	s = strings.ReplaceAll(s, "_", " ")
	return NormalizeCourseTitle(s)
}

var (
	langOnce     sync.Once
	langDetector lingua.LanguageDetector
)

func detectLang(text string) (string, float64) {
	langOnce.Do(func() {
		langDetector = lingua.NewLanguageDetectorBuilder().
			FromLanguages(lingua.Spanish, lingua.English).
			Build()
	})
	for _, v := range langDetector.ComputeLanguageConfidenceValues(text) {
		switch v.Language() {
		case lingua.English:
			return "EN", v.Value()
		case lingua.Spanish:
			return "ES", v.Value()
		}
	}
	return "ES", 0
}

// InferLang detecta ES/EN con Lingua. Default: ES (origen elhacker.info).
func InferLang(texts ...string) string {
	joined := strings.TrimSpace(strings.Join(texts, " "))
	if joined == "" {
		return "ES"
	}
	lang, _ := detectLang(joined)
	return lang
}

func inferLang(title string) string {
	return InferLang(title)
}

var esTitleCues = []string{
	" curso", " aprende", " desde ", " para ", " con ", " y ", " analisis", " análisis",
	" seguridad", " introduccion", " introducción", " fundamentos", " instalacion",
	" instalación", " configuracion", " configuración", " completo", " practico",
	" práctico", " clases", " español",
}

var enTitleCues = []string{
	" the ", " of ", " and ", " in ", " to ", " for ", " with ", " from ", " how ",
	" part ", " basics", " course", " training",
	" beginner", " advanced", " essentials", " development", " certified",
	" specialist", " professional", " operator", " hours", " exam", " analysis",
}

// InferCourseLang decide por palabras del título; si no hay señal, usa Lingua
// sobre el título y las lecciones.
func InferCourseLang(title string, lessons []string) string {
	t := " " + strings.ToLower(title) + " "
	es, en := 0, 0
	for _, h := range esTitleCues {
		if strings.Contains(t, h) {
			es++
		}
	}
	for _, h := range enTitleCues {
		if strings.Contains(t, h) {
			en++
		}
	}
	if es > en {
		return "ES"
	}
	if en > es {
		return "EN"
	}
	if lang, conf := detectLang(title); conf >= 0.8 {
		return lang
	}
	texts := make([]string, 0, len(lessons)+2)
	texts = append(texts, title, title)
	texts = append(texts, lessons...)
	return InferLang(texts...)
}

func inferDifficulty(title string) string {
	t := strings.ToLower(title)
	if strings.Contains(t, "avanz") || strings.Contains(t, "advanced") || strings.Contains(t, "expert") || strings.Contains(t, "profesional") {
		return "advanced"
	}
	if strings.Contains(t, "intermedio") || strings.Contains(t, "intermediate") {
		return "intermediate"
	}
	if strings.Contains(t, "desde cero") || strings.Contains(t, "beginner") || strings.Contains(t, "principiante") || strings.Contains(t, "basico") || strings.Contains(t, "básico") || strings.Contains(t, "intro") {
		return "beginner"
	}
	return "beginner"
}

func inferCategory(title string) string {
	t := strings.ToLower(title)
	rules := []struct {
		cat   string
		hints []string
	}{
		{"Web Security", []string{"web", "burp", "owasp", "xss", "sql injection", "sqli", "bug bounty"}},
		{"Network Security", []string{"network", "redes", "wireshark", "nmap", "tcp", "cisco", "ccna"}},
		{"Linux", []string{"linux", "bash", "ubuntu", "debian", "kali"}},
		{"Programming", []string{"python", "javascript", "java ", "c++", "golang", "rust", "program"}},
		{"Cloud", []string{"aws", "azure", "gcp", "cloud", "docker", "kubernetes"}},
		{"Forensics", []string{"forense", "forensics", "dfir", "volatility", "investig"}},
		{"Malware", []string{"malware", "reverse", "reversing", "ida", "ghidra"}},
		{"Blue Team", []string{"soc", "blue team", "siem", "defens"}},
		{"Red Team", []string{"pentest", "hacking", "red team", "offensive", "metasploit", "oscp"}},
	}
	for _, r := range rules {
		for _, h := range r.hints {
			if strings.Contains(t, h) {
				return r.cat
			}
		}
	}
	return "General"
}
