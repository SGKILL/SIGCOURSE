// Paquete buildinfo: datos inyectados en el binario durante el build.
// En desarrollo quedan los valores por defecto; en release se pasan con -ldflags.
package buildinfo

var (
	// Version es la versión semántica del binario.
	Version = "0.1.0-dev"
	// SupabaseURL y SupabaseAnonKey permiten que el binario empaquetado
	// funcione sin un archivo .env. La llave anon es pública por diseño
	// (RLS protege los datos); la service_role nunca se inyecta aquí.
	SupabaseURL     = ""
	SupabaseAnonKey = ""
)
