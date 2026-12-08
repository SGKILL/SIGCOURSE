package ingest

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// Fetcher abstracts HTTP access so the crawler can be tested offline.
type Fetcher interface {
	Fetch(ctx context.Context, rawURL string) (string, error)
}

// HTTPFetcher performs rate-limited GET requests and caches responses on disk.
type HTTPFetcher struct {
	Client    *http.Client
	UserAgent string
	Delay     time.Duration
	CacheDir  string
	Refresh   bool

	mu   sync.Mutex
	last time.Time
}

func NewHTTPFetcher(delay time.Duration, cacheDir string, refresh bool) *HTTPFetcher {
	return &HTTPFetcher{
		Client:    &http.Client{Timeout: 30 * time.Second},
		UserAgent: "SIGCOURSE-ingest/1.0 (+https://github.com/SGKILL/SIGCOURSE)",
		Delay:     delay,
		CacheDir:  cacheDir,
		Refresh:   refresh,
	}
}

func (f *HTTPFetcher) Fetch(ctx context.Context, rawURL string) (string, error) {
	cachePath := ""
	if f.CacheDir != "" {
		sum := sha256.Sum256([]byte(rawURL))
		cachePath = filepath.Join(f.CacheDir, hex.EncodeToString(sum[:])+".html")
		if !f.Refresh {
			if b, err := os.ReadFile(cachePath); err == nil { // #nosec G304 -- cache path derived from sha256
				return string(b), nil
			}
		}
	}

	if err := f.wait(ctx); err != nil {
		return "", err
	}

	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			backoff := time.Duration(attempt*attempt) * time.Second
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-time.After(backoff):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("User-Agent", f.UserAgent)
		resp, err := f.Client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		_ = resp.Body.Close()
		if readErr != nil {
			lastErr = readErr
			continue
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("status %s", resp.Status)
			continue
		}
		if resp.StatusCode >= 400 {
			return "", fmt.Errorf("status %s", resp.Status)
		}
		text := string(body)
		if cachePath != "" {
			if err := os.MkdirAll(filepath.Dir(cachePath), 0o750); err == nil {
				_ = os.WriteFile(cachePath, body, 0o600)
			}
		}
		return text, nil
	}
	if lastErr == nil {
		lastErr = errors.New("fetch falló")
	}
	return "", lastErr
}

func (f *HTTPFetcher) wait(ctx context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.Delay > 0 && !f.last.IsZero() {
		wait := time.Until(f.last.Add(f.Delay))
		if wait > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(wait):
			}
		}
	}
	f.last = time.Now()
	return nil
}

// Entry is one row of a fancy-index directory listing.
type Entry struct {
	Name  string
	URL   string
	IsDir bool
}

var (
	rowRe   = regexp.MustCompile(`(?s)<a href="([^"]+)"(?: title="[^"]*")?>(.*?)</a>.*?<td class="size">([^<]*)</td>`)
	hrefRe2 = regexp.MustCompile(`^([^?#]*)`)
)

var mediaExts = map[string]bool{
	".mp4": true, ".mkv": true, ".webm": true, ".avi": true, ".mov": true,
	".m4v": true, ".wmv": true, ".flv": true, ".mpg": true, ".mpeg": true,
	".ogv": true, ".ts": true, ".3gp": true,
}

var skipDirs = map[string]bool{
	"subs": true, "subtitle": true, "subtitles": true, "captions": true,
	"capitulos": true, "capítulos": true,
}

// ParseListing extracts links from an nginx fancy-index page.
func ParseListing(pageURL, body string) ([]Entry, error) {
	base, err := url.Parse(pageURL)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var out []Entry
	for _, m := range rowRe.FindAllStringSubmatch(body, -1) {
		rawHref := html.UnescapeString(m[1])
		name := strings.TrimSuffix(cleanText(m[2]), "/")
		hrefMatch := hrefRe2.FindStringSubmatch(rawHref)
		if len(hrefMatch) < 2 {
			continue
		}
		href := hrefMatch[1]
		if href == "" || href == "../" || strings.HasPrefix(href, "/") || strings.HasPrefix(href, "?") {
			continue
		}
		rel, err := url.PathUnescape(href)
		if err != nil {
			rel = href
		}
		rel = strings.TrimSpace(rel)
		if rel == "" {
			continue
		}
		isDir := strings.HasSuffix(rel, "/")
		rel = strings.TrimSuffix(rel, "/")
		if rel == "" || strings.EqualFold(rel, "favicon.png") || strings.EqualFold(rel, "core") {
			continue
		}
		ref, err := url.Parse(href)
		if err != nil {
			continue
		}
		abs := base.ResolveReference(ref)
		abs.RawQuery = ""
		abs.Fragment = ""
		key := abs.String()
		if seen[key] {
			continue
		}
		seen[key] = true
		if name == "" {
			name = rel
		}
		out = append(out, Entry{Name: name, URL: key, IsDir: isDir})
	}
	sort.SliceStable(out, func(i, j int) bool { return naturalLess(out[i].Name, out[j].Name) })
	return out, nil
}

// Video is one playable file discovered under a course.
type Video struct {
	Name string
	URL  string
}

// CrawlNode is one directory of a course tree.
type CrawlNode struct {
	URL      string
	Name     string
	Videos   []Video
	Children []*CrawlNode
}

// CrawlStats reports the work performed for one course.
type CrawlStats struct {
	Requests int
	Pages    int
}

var errCrawlLimit = errors.New("límite de páginas del curso alcanzado")

// CrawlCourse recursively walks a course directory, following subdirectories
// until it finds media files. Symlink loops are guarded by a visited set.
func CrawlCourse(ctx context.Context, f Fetcher, courseURL, courseName string, maxDepth, maxPages int) (*CrawlNode, CrawlStats, error) {
	if maxDepth <= 0 {
		maxDepth = 8
	}
	if maxPages <= 0 {
		maxPages = 300
	}
	visited := map[string]bool{}
	stats := CrawlStats{}
	var walk func(rawURL, name string, depth int) (*CrawlNode, error)
	walk = func(rawURL, name string, depth int) (*CrawlNode, error) {
		if depth > maxDepth {
			return &CrawlNode{URL: rawURL, Name: name}, nil
		}
		if visited[rawURL] {
			return &CrawlNode{URL: rawURL, Name: name}, nil
		}
		if stats.Pages >= maxPages {
			return nil, errCrawlLimit
		}
		visited[rawURL] = true
		stats.Pages++
		body, err := f.Fetch(ctx, rawURL)
		if err != nil {
			return nil, fmt.Errorf("fetch %s: %w", rawURL, err)
		}
		stats.Requests++
		entries, err := ParseListing(rawURL, body)
		if err != nil {
			return nil, err
		}
		node := &CrawlNode{URL: rawURL, Name: name}
		for _, e := range entries {
			if e.IsDir {
				if skipDirs[strings.ToLower(e.Name)] {
					continue
				}
				child, err := walk(e.URL, e.Name, depth+1)
				if err != nil {
					if errors.Is(err, errCrawlLimit) {
						continue
					}
					return nil, err
				}
				node.Children = append(node.Children, child)
				continue
			}
			if isMedia(e.Name) {
				node.Videos = append(node.Videos, Video{Name: e.Name, URL: e.URL})
			}
		}
		return node, nil
	}
	root, err := walk(courseURL, courseName, 0)
	if err != nil {
		return nil, stats, err
	}
	return root, stats, nil
}

// Module is a normalized unit of a course.
type Module struct {
	Title   string
	Lessons []Lesson
}

// Lesson is a normalized playable lesson.
type Lesson struct {
	Title     string
	SourceURL string
	Kind      string
}

// Normalize flattens the crawled tree into modules. Every directory that
// directly contains media becomes a module; wrapper directories are skipped.
func Normalize(root *CrawlNode, courseTitle string) []Module {
	var modules []Module
	var walk func(n *CrawlNode, trail []string)
	walk = func(n *CrawlNode, trail []string) {
		if len(n.Videos) > 0 {
			title := moduleTitle(trail, courseTitle)
			videos := append([]Video{}, n.Videos...)
			sort.SliceStable(videos, func(i, j int) bool { return naturalLess(videos[i].Name, videos[j].Name) })
			lessons := make([]Lesson, 0, len(videos))
			used := map[string]int{}
			for _, v := range videos {
				lt := lessonTitle(v.Name)
				if lt == "" {
					continue
				}
				if used[lt] > 0 {
					used[lt]++
					lt = fmt.Sprintf("%s (%d)", lt, used[lt])
				} else {
					used[lt] = 1
				}
				lessons = append(lessons, Lesson{Title: lt, SourceURL: v.URL, Kind: "video"})
			}
			if len(lessons) > 0 {
				modules = append(modules, Module{Title: title, Lessons: lessons})
			}
		}
		for _, c := range n.Children {
			childTrail := trail
			if !transparentSegment(c, courseTitle) {
				childTrail = append(append([]string{}, trail...), c.Name)
			}
			walk(c, childTrail)
		}
	}
	walk(root, nil)
	return modules
}

var genericSegments = map[string]bool{
	"video": true, "videos": true, "videoclase": true, "videoclases": true,
	"clase": true, "clases": true, "class": true, "classes": true,
	"contenido": true, "content": true, "material": true, "materiales": true,
	"recursos": true, "resources": true, "archivos": true, "files": true,
	"documentos": true, "documents": true, "docs": true, "descargas": true,
}

// transparentSegment reports whether a directory name adds no useful context:
// generic wrappers ("Video Clase") and folders that duplicate the course title.
func transparentSegment(n *CrawlNode, courseTitle string) bool {
	if len(n.Videos) > 0 {
		return false
	}
	key := normKey(n.Name)
	if key == "" {
		return true
	}
	if genericSegments[key] {
		return true
	}
	courseKey := normKey(courseTitle)
	if len(courseKey) >= 8 && len(key) >= 8 && (strings.Contains(key, courseKey) || strings.Contains(courseKey, key)) {
		return true
	}
	return false
}

func normKey(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func moduleTitle(trail []string, courseTitle string) string {
	parts := make([]string, 0, len(trail))
	for _, t := range trail {
		t = cleanText(t)
		if t == "" {
			continue
		}
		parts = append(parts, t)
	}
	if len(parts) == 0 {
		if t := cleanText(courseTitle); t != "" {
			return truncate(t, 140)
		}
		return "Contenido"
	}
	if len(parts) > 2 && len([]rune(strings.Join(parts, " / "))) > 110 {
		parts = parts[len(parts)-2:]
	}
	for i := range parts {
		parts[i] = truncate(parts[i], 90)
	}
	return truncate(strings.Join(parts, " / "), 180)
}

func lessonTitle(filename string) string {
	name := filename
	if i := strings.LastIndex(name, "."); i > 0 {
		name = name[:i]
	}
	name = strings.ReplaceAll(name, "_", " ")
	name = cleanText(name)
	// Strip common numeric prefixes: "001 ", "1. ", "12 - ", "3_".
	name = regexp.MustCompile(`^\s*\d{1,4}(?:\s*[-._)]+\s*|\s+)`).ReplaceAllString(name, "")
	name = strings.Trim(name, " .-_")
	return truncate(name, 200)
}

func isMedia(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	return mediaExts[ext]
}

func cleanText(s string) string {
	s = html.UnescapeString(s)
	s = strings.ReplaceAll(s, "\u00a0", " ")
	s = strings.TrimSpace(s)
	return s
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return strings.TrimSpace(string(r[:n]))
}

func naturalLess(a, b string) bool {
	ar, br := []rune(strings.ToLower(a)), []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(ar) && j < len(br) {
		ca, cb := ar[i], br[j]
		if isDigit(ca) && isDigit(cb) {
			si, sj := i, j
			for si < len(ar) && isDigit(ar[si]) {
				si++
			}
			for sj < len(br) && isDigit(br[sj]) {
				sj++
			}
			na, _ := strconv.Atoi(string(ar[i:si]))
			nb, _ := strconv.Atoi(string(br[j:sj]))
			if na != nb {
				return na < nb
			}
			i, j = si, sj
			continue
		}
		if ca != cb {
			return ca < cb
		}
		i++
		j++
	}
	return len(ar)-i < len(br)-j
}

func isDigit(r rune) bool { return r >= '0' && r <= '9' }
