-- Términos v5: se quita la mención a un tercero específico en el contenido.

insert into public.terms_versions(version, body_md)
values (5, $terms$# Terminos y Condiciones de SIGCOURSE

Última actualización: 2026-12-08 · versión 5

## 1. Partes y aceptación
Estos Términos y Condiciones ("Términos") regulan el uso de SIGCOURSE, una aplicación de escritorio Linux y servicios asociados operada por la comunidad SIGKILL ("nosotros", "el equipo"). Al registrarte, iniciar sesión o usar la aplicación aceptas estos Términos y la Política de Privacidad descripta en la sección 7. Si no estás de acuerdo, no uses el servicio. La aceptación queda registrada con la versión aceptada y la fecha.

## 2. Descripción del servicio
SIGCOURSE ofrece un catálogo de cursos de ciberseguridad con video, laboratorios aislados, exámenes, certificados de participación, un chat comunitario y un asistente local llamado SIGTERM. Algunas funciones son gratuitas y otras requieren un plan pago (sección 8). El contenido proviene de fuentes propias y de terceros autorizados.

## 3. Elegibilidad, cuentas y seguridad
- Debes tener capacidad legal para contratar. Si sos menor, necesitas autorización de tu representante legal.
- Al registrarte declaras un email real, un apodo, un país de residencia y un idioma de preferencia. El email es el único canal de recuperación.
- El acceso exige un segundo factor TOTP. Eres responsable de resguardar tu contraseña, tu dispositivo y tus códigos. No compartas tu cuenta.
- Puedes pedir la eliminación de tu cuenta. Al eliminarla se borran tus datos asociados, salvo lo que deba conservarse por obligación legal o por registros públicos de certificados (sección 9).
- Podemos suspender o cerrar cuentas por abuso, fraude, suplantación o incumplimiento de estos Términos.

## 4. Uso permitido y conducta
- El uso debe ser exclusivamente educativo, de laboratorio y ético.
- Queda prohibido usar el contenido, las herramientas, los labs o lo aprendido para atacar sistemas de terceros sin autorización legal expresa y por escrito.
- Queda prohibido: intentar evadir el aislamiento de los labs o exámenes, interferir con otros usuarios, hacer scraping masivo, subir malware real fuera de los labs previstos, o publicar contenido ilegal, acosador o discriminatorio en el chat o en los reportes.
- El chat comunitario es público para los usuarios del servicio. No publiques datos personales, credenciales ni material confidencial.
- Los reportes que envíes son visibles para el equipo y se usan para atender tu consulta.

## 5. Laboratorios, exámenes y aislamiento
- Los labs y exámenes se ejecutan en un sandbox (Firejail) provisto "tal cual" ("as is"), sin red. El aislamiento reduce riesgos pero no garantiza contención absoluta, especialmente frente a usuarios con privilegios de root o exploits del kernel.
- El usuario es el único responsable de los comandos que ejecuta y del uso del entorno.
- Los exámenes usan una ventana bloqueada, un contador controlado por el servidor y envío único. Manipular el entorno local no extiende el tiempo.
- Las calificaciones de labs se basan en evidencia del entorno y en la rúbrica almacenada en el servidor.

## 6. Contenido de terceros y propiedad intelectual
- Parte del contenido proviene de terceros y se usa con permiso documentado por el equipo.
- El contenido y las marcas de terceros pertenecen a sus titulares. No podés redistribuirlos fuera de la plataforma sin su autorización.
- El código de SIGCOURSE y sus marcas no pueden copiarse ni revenderse sin acuerdo con el equipo.

## 7. Datos, métricas y privacidad
- Datos que se guardan: cuenta (email, apodo, país declarado, idioma, intereses), inscripciones, progreso de lecciones, mensajes del chat, reportes, planes contratados, certificados emitidos y latidos de sesión (heartbeats).
- El país sale del perfil declarado. Nunca se usa geolocalización por IP.
- Las métricas de uso (heartbeats y eventos) se tratan sobre la base del consentimiento que otorgas al aceptar estos Términos. El consentimiento es libre, informado y revocable en cualquier momento desde Ajustes: al revocarlo se detiene el envío de inmediato, sin afectar la licitud del tratamiento previo.
- Si no deseas que se traten estas métricas, no aceptes los Términos o revoca el consentimiento desde Ajustes.
- Los heartbeats se conservan 12 meses y luego se eliminan automáticamente.
- Podemos generar estadísticas agregadas y anónimas (por ejemplo, país, categoría, horas de estudio) para operar y mejorar el servicio y para reportes comerciales. No vendemos datos personales. La agregación no permite identificarte.
- El registro público de certificados expone serial, hash, título del curso, fecha de emisión y vigencia. No expone tu email.
- El chat y los reportes son leídos por el equipo cuando hace falta moderar o responder. No usamos analítica de terceros ni endpoints publicitarios.
- SIGTERM funciona con contenido local y no envía tus consultas a servidores externos.
- Eres responsable de no incluir datos de terceros en el chat o en los reportes.

## 8. Planes, pagos y reembolsos
- Los planes y sus precios se muestran en la sección de planes de la aplicación y pueden expresarse en dólares estadounidenses (USD) y actualizarse.
- Los pagos se coordinan por email o criptomonedas según se indique. La activación del plan es manual por el equipo hasta integrar un procesador de pagos.
- Un plan pago se renueva o vence según lo contratado. No se reembolsan períodos ya prestados, salvo que la ley aplicable lo exija.
- Las funcionalidades marcadas como "próximamente" no están incluidas hasta que se habiliten.
- Las tutorías son sesiones agendadas con un tutor; su reprogramación requiere aviso previo razonable.

## 9. Certificados
- Los certificados son de participación comunitaria y requieren al menos el 80% de las lecciones del curso.
- NO tienen validez legal, académica ni institucional. No certifican competencia profesional ante organismos oficiales.
- Cada certificado tiene un serial y un hash verificables en el registro público.

## 10. SIGTERM y asistente
SIGTERM es un asistente local con tour guiado y preguntas de opciones simples. Sus respuestas pueden ser incompletas y no constituyen asesoría profesional, legal ni médica.

## 11. Disponibilidad, garantías y responsabilidad
- El servicio se ofrece "tal cual" y "según disponibilidad", sin garantías de idoneidad, disponibilidad ininterrumpida ni error cero.
- En la máxima medida permitida por la ley, el equipo no responde por daños indirectos, pérdida de datos o uso indebido de las herramientas enseñadas.
- Nada de esto limita derechos irrenunciables que la ley te reconozca como consumidor.

## 12. Suspensión y terminación
Podemos suspender o terminar el acceso ante incumplimientos. Puedes terminar tu cuenta cuando quieras. Las secciones de propiedad intelectual, privacidad, certificados y responsabilidad sobreviven a la terminación.

## 13. Cambios a los Términos
Podemos publicar nuevas versiones. Si cambia la versión vigente, al iniciar sesión se te pedirá aceptarlas antes de continuar. El uso posterior implica aceptación.

## 14. Ley aplicable y contacto
Estos Términos se rigen por las leyes de la República Bolivariana de Venezuela, sin perjuicio de las normas de protección al consumidor de tu residencia. Contacto: sigcourse@atomicmail.io.

## 15. Aceptación
Al registrarte confirmas que leíste y aceptas estos Términos y la sección de datos y privacidad.

$terms$)
on conflict (version) do nothing;
