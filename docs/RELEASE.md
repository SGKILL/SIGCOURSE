# Release y actualizaciones

## Publicar una versión
1. Actualiza `VERSION` (por ejemplo `0.2.0`) y la sección `notes` del release.
2. Commit y tag:
   ```bash
   git tag -a v0.2.0 -m "SIGCOURSE 0.2.0"
   git push origin master --tags
   ```
3. El workflow `.github/workflows/release.yml` compila el `.deb` y el `.AppImage`, calcula `SHA256SUMS`, genera el SBOM y publica el release en GitHub.

Secretos del repositorio necesarios para el workflow: `SUPABASE_URL` y `SUPABASE_ANON_KEY` (Settings → Secrets and variables → Actions). La `anon` key es pública por diseño; la `service_role` nunca se configura en el CI del cliente.

## Visibilidad del repositorio
GitHub Releases hereda la visibilidad del repositorio: si el repo es **privado**, solo los colaboradores con acceso pueden descargar los binarios. Para que cualquier usuario baje las releases hay que:
- hacer público el repo, o
- mantenerlo privado y publicar los binarios en un hosting propio (S3/R2/sitio), apuntando `SIGCOURSE_UPDATE_URL` al manifiesto correspondiente.

## Actualizaciones
- La app consulta el último release al iniciar (`internal/update`).
- En AppImage descarga el asset, verifica el SHA-256 contra `SHA256SUMS` y reemplaza el archivo; en `.deb` deriva al gestor de paquetes.
- El changelog se muestra una sola vez por versión.

## Actualizar una instalación existente
- **AppImage:** con un release nuevo publicado, la app lo detecta al iniciar y ofrece actualizar (o se descarga el AppImage nuevo y se reemplaza el archivo). Si el repo es privado el updater no puede ver el release: hay que hacerlo público o alojar los binarios y apuntar `SIGCOURSE_UPDATE_URL`.
- **.deb:** descargar el paquete nuevo del release e instalarlo encima: `sudo apt install ./sigcourse-x86_64.deb`. No se auto-reemplaza.
- Una instalación vieja no ve cambios hasta que exista un release con un tag de versión mayor (por ejemplo `v0.2.0`) y los assets `.AppImage` + `SHA256SUMS`.

## Pendiente antes de un release público
- Firma criptográfica de los artefactos (el SHA-256 por sí solo no autentica el origen).
- Prueba de instalación limpia en Ubuntu/Fedora (VM).
- Revisión legal de `docs/TERMS.md`.
