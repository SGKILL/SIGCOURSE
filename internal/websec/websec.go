// Paquete websec: cabeceras de seguridad del webview.
package websec

import "net/http"

// Policy restringe el contenido del webview a los assets locales.
// style-src permite estilos inline (Tailwind + framer-motion los usan);
// media-src https: es necesario para la radio online; connect-src permite
// el proxy local de video en 127.0.0.1.
const Policy = "default-src 'self'; " +
	"script-src 'self'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob:; " +
	"font-src 'self' data:; " +
	"media-src 'self' https: blob: http://127.0.0.1:*; " +
	"connect-src 'self' http://127.0.0.1:*; " +
	"object-src 'none'; " +
	"base-uri 'none'; " +
	"frame-ancestors 'none'; " +
	"form-action 'self'"

// Headers agrega CSP y cabeceras defensivas a cada respuesta del asset server.
func Headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", Policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}
