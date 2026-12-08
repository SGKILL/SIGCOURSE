// Paquete proxy: servidor HTTP local que reenvía el video del origen al webview.
// El webview solo ve URLs 127.0.0.1 firmadas con HMAC; la URL de origen nunca sale
// de este proceso ni se escribe en logs.
//
// El origen de elhacker.info no soporta Range, así que el proxy descarga el video
// a un archivo temporal y sirve los rangos desde ahí a medida que llegan los bytes.
package proxy

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Resolver devuelve la URL de origen de una lección para la sesión actual.
type Resolver func(ctx context.Context, lessonID string) (string, error)

type cachedSource struct {
	url     string
	expires time.Time
}

type stream struct {
	file        *os.File
	path        string
	contentType string

	mu       sync.Mutex
	changed  chan struct{}
	size     int64
	total    int64
	err      error
	done     bool
	lastUsed time.Time
}

func (s *stream) notifyLocked() {
	close(s.changed)
	s.changed = make(chan struct{})
}

func (s *stream) fail(err error) {
	s.mu.Lock()
	if s.err == nil {
		s.err = err
	}
	s.done = true
	s.notifyLocked()
	s.mu.Unlock()
}

func (s *stream) finish() {
	s.mu.Lock()
	s.done = true
	s.notifyLocked()
	s.mu.Unlock()
}

// wait espera hasta que cond() sea true (evaluado con el lock tomado).
func (s *stream) wait(ctx context.Context, cond func() bool) error {
	for {
		s.mu.Lock()
		if cond() {
			s.mu.Unlock()
			return nil
		}
		if s.err != nil {
			err := s.err
			s.mu.Unlock()
			return err
		}
		if s.done {
			s.mu.Unlock()
			return io.EOF
		}
		ch := s.changed
		s.mu.Unlock()
		select {
		case <-ch:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

type Proxy struct {
	resolver Resolver
	secret   []byte
	client   *http.Client
	tempDir  string
	ctx      context.Context
	cancel   context.CancelFunc

	cacheMu sync.Mutex
	cache   map[string]cachedSource

	mu       sync.RWMutex
	streams  map[string]*stream
	server   *http.Server
	listener net.Listener
	base     string
}

// New crea el proxy con un secreto HMAC aleatorio por proceso.
func New(resolver Resolver) (*Proxy, error) {
	if resolver == nil {
		return nil, errors.New("resolver requerido")
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return nil, err
	}
	tempDir, err := os.MkdirTemp("", "sigcourse-video-")
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Proxy{
		resolver: resolver,
		secret:   secret,
		tempDir:  tempDir,
		ctx:      ctx,
		cancel:   cancel,
		cache:    make(map[string]cachedSource),
		streams:  make(map[string]*stream),
		client: &http.Client{
			Transport: &http.Transport{
				Proxy:                 http.ProxyFromEnvironment,
				DialContext:           (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
				TLSHandshakeTimeout:   10 * time.Second,
				ResponseHeaderTimeout: 20 * time.Second,
				MaxIdleConnsPerHost:   4,
			},
			// sin Timeout global: el stream de video puede durar minutos
		},
	}, nil
}

// Prepare valida la fuente y arranca la descarga en segundo plano, así el
// player no espera recién cuando el usuario aprieta play.
func (p *Proxy) Prepare(ctx context.Context, lessonID string) error {
	_, err := p.getStream(ctx, lessonID)
	return err
}

// Status expone el avance de descarga de una lección (sin datos del origen).
type Status struct {
	Loaded int64  `json:"loaded"`
	Total  int64  `json:"total"`
	Done   bool   `json:"done"`
	Error  string `json:"error"`
}

func (p *Proxy) Status(lessonID string) Status {
	p.mu.RLock()
	st := p.streams[lessonID]
	p.mu.RUnlock()
	if st == nil {
		return Status{}
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	out := Status{Loaded: st.size, Total: st.total, Done: st.done}
	if st.err != nil {
		out.Error = "fuente no disponible"
	}
	return out
}

func (p *Proxy) resolve(ctx context.Context, lessonID string) (string, error) {
	p.cacheMu.Lock()
	if c, ok := p.cache[lessonID]; ok && time.Now().Before(c.expires) {
		p.cacheMu.Unlock()
		return c.url, nil
	}
	p.cacheMu.Unlock()

	source, err := p.resolver(ctx, lessonID)
	if err != nil {
		return "", err
	}
	source = strings.TrimSpace(source)
	if source == "" {
		return "", errors.New("fuente vacía")
	}
	p.cacheMu.Lock()
	p.cache[lessonID] = cachedSource{url: source, expires: time.Now().Add(5 * time.Minute)}
	p.cacheMu.Unlock()
	return source, nil
}

// Start escucha en 127.0.0.1 con un puerto aleatorio.
func (p *Proxy) Start() error {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/v/", p.handle)
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}

	p.mu.Lock()
	p.listener = ln
	p.server = server
	p.base = "http://" + ln.Addr().String()
	p.mu.Unlock()

	go func() { _ = server.Serve(ln) }()
	go p.janitor()
	return nil
}

// Close apaga el servidor local y borra los videos temporales.
func (p *Proxy) Close() error {
	p.cancel()
	p.mu.Lock()
	server := p.server
	p.server = nil
	streams := p.streams
	p.streams = make(map[string]*stream)
	p.mu.Unlock()
	for _, st := range streams {
		_ = st.file.Close()
		_ = os.Remove(st.path)
	}
	_ = os.RemoveAll(p.tempDir)
	if server == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	return server.Shutdown(ctx)
}

func (p *Proxy) janitor() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-p.ctx.Done():
			return
		case <-ticker.C:
			p.mu.Lock()
			for id, st := range p.streams {
				st.mu.Lock()
				idle := st.done && time.Since(st.lastUsed) > 15*time.Minute
				st.mu.Unlock()
				if !idle {
					continue
				}
				delete(p.streams, id)
				_ = st.file.Close()
				_ = os.Remove(st.path)
			}
			p.mu.Unlock()
		}
	}
}

func (p *Proxy) sign(lessonID string) string {
	mac := hmac.New(sha256.New, p.secret)
	mac.Write([]byte("v1:" + lessonID))
	return hex.EncodeToString(mac.Sum(nil))
}

// URL devuelve la única URL que puede ver el webview para una lección.
func (p *Proxy) URL(lessonID string) (string, error) {
	if strings.TrimSpace(lessonID) == "" {
		return "", errors.New("lección requerida")
	}
	p.mu.RLock()
	base := p.base
	p.mu.RUnlock()
	if base == "" {
		return "", errors.New("proxy no iniciado")
	}
	return base + "/v/" + url.PathEscape(lessonID) + "?t=" + p.sign(lessonID), nil
}

func (p *Proxy) getStream(ctx context.Context, lessonID string) (*stream, error) {
	p.mu.Lock()
	if st, ok := p.streams[lessonID]; ok {
		st.mu.Lock()
		st.lastUsed = time.Now()
		st.mu.Unlock()
		p.mu.Unlock()
		return st, nil
	}
	p.mu.Unlock()

	source, err := p.resolve(ctx, lessonID)
	if err != nil {
		return nil, err
	}
	f, err := os.CreateTemp(p.tempDir, "video-*.mp4")
	if err != nil {
		return nil, err
	}
	st := &stream{
		file: f, path: f.Name(), changed: make(chan struct{}),
		total: -1, lastUsed: time.Now(),
	}

	p.mu.Lock()
	if existing, ok := p.streams[lessonID]; ok {
		p.mu.Unlock()
		_ = f.Close()
		_ = os.Remove(f.Name())
		return existing, nil
	}
	p.streams[lessonID] = st
	p.mu.Unlock()

	go p.download(st, source)
	return st, nil
}

func (p *Proxy) download(st *stream, source string) {
	// #nosec G704 -- la URL viene de una RPC autenticada de Supabase y no se expone al webview.
	req, err := http.NewRequestWithContext(p.ctx, http.MethodGet, source, nil)
	if err != nil {
		st.fail(err)
		return
	}
	req.Header.Set("User-Agent", "SIGCOURSE/0.1")
	resp, err := p.client.Do(req) // #nosec G704 -- mismo request validado arriba.
	if err != nil {
		st.fail(err)
		return
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		st.fail(fmt.Errorf("origen %s", resp.Status))
		return
	}
	st.mu.Lock()
	st.contentType = resp.Header.Get("Content-Type")
	st.total = resp.ContentLength
	st.notifyLocked()
	st.mu.Unlock()

	buf := make([]byte, 64<<10)
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			st.mu.Lock()
			offset := st.size
			st.mu.Unlock()
			if _, werr := st.file.WriteAt(buf[:n], offset); werr != nil {
				st.fail(werr)
				return
			}
			st.mu.Lock()
			st.size += int64(n)
			st.notifyLocked()
			st.mu.Unlock()
		}
		if rerr == io.EOF {
			st.finish()
			return
		}
		if rerr != nil {
			st.fail(rerr)
			return
		}
	}
}

func (p *Proxy) handle(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "método no permitido", http.StatusMethodNotAllowed)
		return
	}
	lessonID := strings.TrimPrefix(r.URL.Path, "/v/")
	if lessonID == "" || strings.Contains(lessonID, "/") {
		http.NotFound(w, r)
		return
	}
	token := r.URL.Query().Get("t")
	if !hmac.Equal([]byte(token), []byte(p.sign(lessonID))) {
		http.Error(w, "token inválido", http.StatusForbidden)
		return
	}
	st, err := p.getStream(r.Context(), lessonID)
	if err != nil {
		http.Error(w, "fuente no disponible", http.StatusNotFound)
		return
	}
	st.serve(w, r)
}

func parseRange(header string, total int64) (int64, int64, bool) {
	const prefix = "bytes="
	if !strings.HasPrefix(header, prefix) || total <= 0 {
		return 0, 0, false
	}
	spec := strings.TrimSpace(strings.TrimPrefix(header, prefix))
	if strings.Contains(spec, ",") {
		return 0, 0, false // multipart no soportado
	}
	startStr, endStr, ok := strings.Cut(spec, "-")
	if !ok {
		return 0, 0, false
	}
	if startStr == "" {
		n, err := strconv.ParseInt(endStr, 10, 64)
		if err != nil || n <= 0 {
			return 0, 0, false
		}
		if n > total {
			n = total
		}
		return total - n, total - 1, true
	}
	start, err := strconv.ParseInt(startStr, 10, 64)
	if err != nil || start < 0 || start >= total {
		return 0, 0, false
	}
	end := total - 1
	if endStr != "" {
		e, err := strconv.ParseInt(endStr, 10, 64)
		if err != nil || e < start {
			return 0, 0, false
		}
		if e < end {
			end = e
		}
	}
	return start, end, true
}

func (s *stream) serve(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if err := s.wait(ctx, func() bool { return s.total >= 0 || s.done }); err != nil {
		if ctx.Err() == nil {
			http.Error(w, "origen no disponible", http.StatusBadGateway)
		}
		return
	}
	s.mu.Lock()
	total := s.total
	contentType := s.contentType
	s.mu.Unlock()
	if total <= 0 {
		http.Error(w, "origen sin tamaño", http.StatusBadGateway)
		return
	}
	if contentType == "" {
		contentType = "video/mp4"
	}

	start, end := int64(0), total-1
	partial := false
	if rg := r.Header.Get("Range"); rg != "" {
		s1, e1, ok := parseRange(rg, total)
		if !ok {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", total))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		start, end, partial = s1, e1, true
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Accept-Ranges", "bytes")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if partial {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
	} else {
		w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
		w.WriteHeader(http.StatusOK)
	}
	if r.Method == http.MethodHead {
		return
	}

	flusher, _ := w.(http.Flusher)
	buf := make([]byte, 64<<10)
	pos := start
	for pos <= end {
		if err := s.wait(ctx, func() bool { return s.size > pos || s.done }); err != nil {
			return
		}
		s.mu.Lock()
		size := s.size
		s.lastUsed = time.Now()
		s.mu.Unlock()
		if size <= pos {
			return
		}
		n := int64(len(buf))
		if rem := end - pos + 1; rem < n {
			n = rem
		}
		if avail := size - pos; avail < n {
			n = avail
		}
		read, err := s.file.ReadAt(buf[:n], pos)
		if read > 0 {
			if _, werr := w.Write(buf[:read]); werr != nil {
				return
			}
			pos += int64(read)
			if flusher != nil {
				flusher.Flush()
			}
		}
		if err != nil && err != io.EOF {
			return
		}
	}
}
