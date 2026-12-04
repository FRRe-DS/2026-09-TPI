# Decisión y Justificación de Tecnologías Utilizadas

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9 — Módulo 9: Reservas de Viajes**

## Punto de partida del equipo y criterio de elección (RNF-01)

Ninguno de los nueve integrantes había trabajado antes con Node.js, Express ni TypeScript, y solo uno tenía un contacto inicial con Supabase. Para cumplir la libertad tecnológica (**RNF-01**) priorizamos herramientas con mucha documentación en español e inglés, configuración inicial simple y ayuda del editor para evitar errores al trabajar en equipo de nueve personas; esa misma documentación abundante también mejora los resultados al trabajar con herramientas de inteligencia artificial.

## Backend: Node.js, Express y TypeScript

Elegimos *Node.js* con *Express* para la API REST: siendo nuestro primer servidor web, Express nos permitió levantar el servicio, separar las rutas (`GET`, `POST`, `PATCH`), leer el cuerpo JSON y agregar middlewares propios de errores y trazabilidad (`X-Request-Id`, **RNF-14**) sin complicaciones.

Todo el backend está en *TypeScript*: `backend/src/models/reserva.ts` define en un solo lugar la forma de una reserva, sus direcciones, sus estados válidos y su historial. Con varias personas trabajando en ramas distintas de Git, el editor nos marcaba al momento cuando una capa se conectaba mal con otra, y nos facilitó cumplir los contratos OpenAPI acordados con los demás módulos (**RNF-03**).

Para hablar con la base usamos el driver *`pg` (node-postgres)* en lugar de un ORM: era una herramienta nueva menos por aprender, nos deja escribir SQL estándar en `backend/src/repositories/` y mantener el control total de cuándo se abre, se confirma (`COMMIT`) o se revierte (`ROLLBACK`) una transacción.

## Base de datos: PostgreSQL sobre Supabase

La persistencia propia del módulo (**RNF-05**) va en *PostgreSQL* alojado en *Supabase*: una instancia en la nube lista para usar, sin que cada integrante instale un servidor local, con interfaz web que nos sirvió mientras diseñábamos `db/schema.sql` y cargábamos los datos de prueba (`db/seed.sql`).

El punto más crítico del módulo es impedir que una misma reserva se active dos veces y genere solicitudes duplicadas hacia M5 ante peticiones simultáneas (**RF-9.10** y **RNF-08**). Lo resolvemos con garantías del motor: un `UPDATE` atómico condicionado por el estado (`UPDATE reserva SET estado = 'A' WHERE id = $1 AND estado = 'C'`), la restricción `UNIQUE` en `solicitud_despacho_id`, el rollback si falla la comunicación con M5, y la `clave_idempotencia` que evita reservas duplicadas al crear. Complementan el diseño el tipo *`JSONB`* con validaciones `CHECK` para origen y destino (dirección no vacía, coordenadas dentro de rangos geográficos), las funciones PL/pgSQL que generan `UUIDv7` ordenables temporalmente y los *triggers* que bloquean transiciones de estado inválidas. Como Supabase es PostgreSQL puro, el backend se conecta con `DATABASE_URL` (**RNF-06**) y cambia de entorno sin tocar código.

## Autenticación: Keycloak compartido de la cohorte (RNF-12)

Elegimos *Keycloak*, el proveedor acordado por toda la cohorte: en lugar de que cada módulo invente su propio login y sus tablas de usuarios, todos los servicios confían en el mismo *realm* `ds-2026-realm`, definido por la cátedra y administrado en el repositorio compartido (**2026-TPI-M1**). Nos trajo tres beneficios concretos:

- **Un solo usuario para toda la plataforma.** El frontend (`m9-front`, cliente público con PKCE) inicia sesión contra ese realm y el backend valida el JWT recibido según el emisor (`KEYCLOAK_ISSUER`); los roles `CLIENTE` y `OPERADOR` llegan directamente dentro del token.
- **Token de servicio entre módulos.** Para llamar a M2, M4, M5, M7 u M8, M9 no envía el token del usuario final: se autentica con *client_credentials* usando el cliente `grupo-09` (`backend/src/integraciones/tokenServicio.ts`). El token se guarda en memoria, se renueva 30 segundos antes de vencer y, si llegan varios pedidos juntos, se coordina un único pedido a Keycloak.
- **Local y nube con la misma configuración.** M9 no crea cuentas ni copias de usuarios; apuntar al Keycloak de la cátedra, a uno local o a la nube solo cambia las variables `KEYCLOAK_URL` y `KEYCLOAK_ISSUER` del `.env` (**RNF-18**).

## Mensajería: RabbitMQ para los eventos hacia M8 (RNF-10)

Los avisos al cliente (creación, confirmación, modificación, recordatorio, activación, cancelación y vencimiento) no necesitan una respuesta inmediata: M8 solo debe enterarse de que algo ocurrió. Por eso usamos *RabbitMQ* (**RNF-10**) y no llamadas HTTP síncronas, con el exchange *topic* `movilidad.eventos` del catálogo oficial de M8 y claves de ruteo `reserva.*` derivadas del tipo de evento, de modo que M8 se suscribe con patrones sin conocer los detalles internos de M9.

La decisión de diseño más importante acá es *cuándo* se publica: los eventos se encolan durante la transacción y **solo salen después del `COMMIT`** (`backend/src/db/pool.ts`). Si la transacción se revierte, el evento nunca existió: así evitamos avisar al cliente una confirmación que no ocurrió. El detalle del mecanismo (deduplicación por `reservaId` + tipo, publisher confirms, `messageId = eventoId`, reintentos y comportamiento sin broker) está documentado en [docs/catalogo_eventos.md](catalogo_eventos.md).

## Caché: Redis para estimaciones de ruta (RNF-11)

Incorporamos *Redis* para un caso bien delimitado: las estimaciones de ruta que devuelve M4 (`distancia_km` y `eta_minutos`). La clave es un hash SHA-256 de los parámetros de la consulta y cada entrada vence a los 300 segundos (**TTL**), de modo que los trayectos consultados repetidamente no obliguen a llamar a M4 una y otra vez (**RNF-11**); sin la caché, cada reserva de las pruebas de k6 generaba dos llamadas extra a M4. Si `REDIS_URL` no está configurada o Redis no responde en 500 ms, la caché *se degrada en silencio* (`backend/src/integraciones/cache.ts`) y la consulta sigue normal contra M4: la caché acelera, pero nunca bloquea una reserva, y el `/health` la reporta como dependencia, no como bloqueo.

## Resiliencia: tiempos de espera y reintentos (RNF-13)

En una plataforma distribuida, un módulo lento o caído no puede colgar a M9. Todas las llamadas salientes pasan por un cliente HTTP común (`backend/src/integraciones/httpCliente.ts`) con estas reglas (**RNF-13**):

- **Presupuesto total de 3 segundos por módulo** (`TIMEOUT_MODULOS_MS`), reintentos incluidos: si se agota, responde `503 SERVICIO_NO_DISPONIBLE` y el pedido nunca queda colgado indefinidamente.
- **Hasta 2 reintentos, solo cuando es seguro**: únicamente si la operación es idempotente (es `GET` o lleva `Idempotency-Key`) y la falla fue de red o un `5xx`; los `2xx` y `4xx` son respuestas definitivas del módulo y se devuelven tal cual.
- **Idempotencia antes que reintento ciego**: el cargo por cancelación se registra en M7 con `Idempotency-Key = reservaId` (un reintento no cobra dos veces) y la activación usa `reserva_id` como clave de idempotencia en M5 (si M5 ya tenía la solicitud, responde `200` con el mismo `solicitud_id`).
- **Trazabilidad de punta a punta**: cada llamada reenvía el `X-Request-Id` del pedido original y agrega el token de servicio, así que un problema se sigue en los logs de ambos módulos (**RNF-14**).
- **Valores chicos para dependencias de soporte**: la caché Redis espera como máximo 500 ms y los chequeos del `/health` 1,5 s por dependencia (PostgreSQL, RabbitMQ y Redis), para que ni la caché ni el monitoreo sumen latencia al recorrido crítico.

## Meta de performance (RNF-16)

Con el equipo de DevOps (Grupo 03) acordamos una única meta medible para el recorrido crítico de M9: **con 100 usuarios concurrentes, el p95 debe ser menor a 2 segundos** en el flujo `GET /health` → `POST /reservas` → `GET /reservas/{id}` → `POST /reservas/{id}/cancelar` que instrumenta `k6/reservas-load.js`. El resultado medido fue **p95 = 490 ms con 100 usuarios y 0 % de errores** (5644 requests, 268,90 req/s), muy por debajo de la meta. Dos aclaraciones para no sobreprometer: esas corridas se hicieron con **los demás módulos simulados** (en esa etapa M2, M4, M5 y M7 no estaban publicados), y la corrida de 500 VUs (p95 = 3,2 s) marcó el punto de saturación del entorno local, dato útil para dimensionar el despliegue en la nube. Aun así, los 490 ms dejan más de 1,5 s de margen para absorber la latencia real de los módulos externos.

## Pruebas automatizadas y contenedorización: Vitest, Supertest y Docker

Para validar el funcionamiento del módulo (**RNF-07**) elegimos *Vitest* junto con *Supertest*: Vitest funciona bien con TypeScript sin configuraciones de compilación previa, y con Supertest escribimos pruebas que levantan la app Express y disparan HTTP real para cubrir la ventana de anticipación (**RF-9.2**), la idempotencia de creación, el historial (**RF-9.12**) y la concurrencia de diez activaciones simultáneas con `Promise.all` (**RNF-08**).

Las pruebas de integración necesitaban una base real sin ensuciar la de Supabase que usaba el resto del grupo. Lo resolvimos con **Docker y Docker Compose** (**RNF-04**): además del contenedor de la API (construido con un `Dockerfile` en dos etapas), un servicio `db-test` con `postgres:16-alpine` (perfil `test`) carga `db/schema.sql` al arrancar y permite ejecutar `npm test` de forma aislada y repetible.

La forma definitiva de levantar todo el proyecto es **`docker compose up`**: un solo comando trae la API de M9, el frontend React, el Keycloak compartido de la cohorte, RabbitMQ y Redis; con `--profile test` se suma la base de pruebas y con `docker-compose.otel.yml` el stack de observabilidad de DevOps. Todo se configura con variables de entorno, así que la misma composición corre en otra máquina o en la nube sin cambiar una línea de código (**RNF-18**). El backend llegó a publicarse en Render en la primera entrega, pero se dejó de usar: la demo y la entrega se hacen en local, y para la nube solo cambian variables.

Complementamos con *`swagger-ui-express`* + *`yaml`* para publicar el contrato OpenAPI en `/docs`, lo que durante el aprendizaje permitió probar cada endpoint desde el navegador sin depender de la terminal o del frontend.

## Frontend: React con Vite, TypeScript y Leaflet

La interfaz es obligatoria para la tercera entrega (**RNF-15**), pero armamos una primera versión funcional con *React* + *Vite* + *TypeScript* para mantener el mismo lenguaje tipado en todo el repositorio. Vite nos dio estructura rápida y recarga instantánea; el cliente se conecta al backend con `VITE_API_URL` y tiene un modo simulado opcional (`VITE_USE_MOCK`) que facilitó las demostraciones en clase.

Para las ubicaciones incorporamos un mapa con *`leaflet`* + *`react-leaflet`* (`frontend/src/components/MapaSelector.tsx`) apoyado en servicios gratuitos de *OpenStreetMap*: *Photon* para buscar direcciones por texto, *Nominatim* para nombrar el punto tocado en el mapa y *OSRM* para trazar la ruta (con cálculo en línea recta por Haversine como respaldo sin conexión). No piden clave de API ni tarjeta de crédito, así que todo el grupo pudo probar el mapa sin configuraciones extra.

## ¿Por qué no hay recordatorio para el conductor?

El **RF-9.8** pide notificaciones previas "para cliente y, cuando corresponda, conductor". En M9 ese "cuando corresponda" nunca se da, y no es un olvido sino una consecuencia del diseño:

- **Al momento del recordatorio todavía no existe conductor.** El recordatorio sale 60 minutos antes del viaje (`RECORDATORIO_ANTICIPACION_MIN=60`), mientras que la activación —el momento en que M5 busca y asigna— ocurre 30 minutos antes (`ACTIVACION_ANTICIPACION_MIN=30`): recordar a "un conductor" sería notificar a un actor inexistente.
- **M9 no es dueño de los datos de conductores.** Por la propiedad de datos (**RNF-05**) y los límites del módulo (**RNF-02**), M9 no consulta a M3 ni guarda información de conductores; saber quién terminó asignado exige preguntarle a M5 después del despacho, una dependencia síncrona nueva solo para un aviso.
- **El conductor ya recibe sus avisos por otro camino.** Oferta, asignación y llegada son hitos que manejan M5 y M6 con M8; duplicarlos haría que la misma persona reciba dos notificaciones de fuentes distintas.
- **El contrato de eventos lo refleja.** Los eventos de M9 (`backend/src/eventos/eventosReserva.ts`) llevan `destinatarios` con rol `CLIENTE` únicamente.

Si en una etapa futura el consorcio decide recordar también al conductor, el cambio natural es que M8 lo genere a partir del evento de asignación de M5, no desde M9.

## Conclusión

La mayoría de nuestras decisiones siguió el mismo criterio: recomendaciones de estudiantes que ya cursaron la materia, simplicidad para adaptarnos y abundancia de documentación, tanto para resolver problemas por nuestra cuenta como para aprovechar mejor las herramientas de inteligencia artificial. Las incorporaciones de esta etapa (Keycloak compartido, RabbitMQ, Redis y el cliente HTTP con reintentos) siguieron el mismo camino: cada una responde a un requerimiento puntual del consorcio y está configurada para degradar con gracia cuando la dependencia no está disponible.
