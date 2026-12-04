# Guion de la demo — M9 Reservas de Viajes

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9**

Guion de la demostración final, en el orden acordado por el grupo (11 pasos); el paso 4 (modificar el destino) lo muestra Ramiro. Toda la demo se corre **en local con `docker compose up`** (**RNF-18**): no dependemos de publicaciones en la nube ni de los módulos de otros grupos, porque los llamados salientes se degradan con `503` controlado si no están disponibles.

## Datos de la demo

| Elemento | Valor |
|---|---|
| Levantar todo | `docker compose up --build` |
| Frontend | `http://localhost:5173` |
| Swagger UI | `http://localhost:3000/docs` |
| Consola RabbitMQ | `http://localhost:15672` (`guest` / `guest`) |
| Keycloak | Realm compartido de la cohorte `ds-2026-realm` (URL por `VITE_KEYCLOAK_URL` / `KEYCLOAK_URL` en el `.env`) |
| Salud del servicio | `http://localhost:3000/health` |
| Usuarios | `cliente2` (crear, modificar y cancelar), `cliente4` (rechazo de cliente bloqueado) y `operador1` (activar) — usuarios del realm compartido, sin contraseñas en este documento |
| Datos precargados | `db/seed.sql`: 20 reservas (10 por cada uno de los dos clientes del seed, 2 por estado) |
| Duración total | 12 minutos aprox. |

## Checklist previo (5 minutos antes)

- [ ] `docker compose up -d` levantó sin errores y `GET /health` responde `estado: "OK"` (PostgreSQL, RabbitMQ y Redis `UP`).
- [ ] Con M2 levantado, correr `node scripts/precargar-clientes.mjs` en el repo de M2 (deja `cliente2` y `cliente3` ACTIVO y `cliente4` BLOQUEADO, que es el que usa el paso 6).
- [ ] El frontend abre y el login de Keycloak muestra el realm `ds-2026-realm`.
- [ ] RabbitMQ: verificar en la consola que existe el exchange `movilidad.eventos` (topic).
- [ ] Swagger UI `/docs` carga el contrato de la API.
- [ ] Tener a mano dos terminales (o dos pestañas de Postman) para el paso de activación concurrente.

## Desarrollo de la demo

### Paso 1 — Ingreso con Keycloak (1 min)

**Qué mostrar:** abrir el frontend, iniciar sesión como `cliente2` y destacar que es el **Keycloak compartido de la cohorte** (realm `ds-2026-realm`, el mismo que usa toda la plataforma): un solo login para todos los módulos, con el rol dentro del token.

**Qué decir:** "El front es un cliente público con PKCE; el backend valida cada JWT contra el emisor del realm y, para hablar con los otros módulos, usa su propio token de servicio."

**Resultado esperado:** pantalla de reservas con las reservas precargadas del seed para `cliente2` (`db/seed.sql`).

### Paso 2 — Crear una reserva desde el mapa (2 min)

**Qué mostrar:** completar el formulario eligiendo origen y destino sobre el mapa (Leaflet + OpenStreetMap), tipo de vehículo `AUTO`, fecha con 2 días de anticipación, y enviar. Mostrar en la respuesta la **tarifa estimada** y las **condiciones** de confirmación, modificación y cancelación (**RF-9.4**). Como extra, repetir el mismo `POST /reservas` con la misma `claveIdempotencia`: se devuelve la misma reserva y no se duplica (**RF-9.1** / **RNF-09**).

**Qué decir:** "Al crear, M9 valida la ventana de anticipación (RF-9.2), pide a M2 la habilitación del cliente, a M4 la geocodificación y la distancia (con caché en Redis), y a M7 la tarifa; la reserva se guarda PENDIENTE y se confirma automáticamente en una segunda transacción."

**Resultado esperado:** reserva `CONFIRMADA` en la lista; el reintento con la misma clave no crea una segunda fila.

### Paso 3 — Reserva fuera de la ventana de anticipación (1 min)

**Qué mostrar (dos casos rápidos):**

1. Reservar para **dentro de 10 minutos** → error `422 REGLA_INCUMPLIDA` con `ANTICIPACION_INSUFICIENTE`.
2. Reservar a **más de 30 días** → `422` con `ANTICIPACION_EXCEDIDA`.

**Qué decir:** "Los errores son uniformes `{ codigo, mensaje, detalle }` (RNF-03) y el `detalle.regla` dice qué regla falló. La ventana (60 min a 30 días) sale del `.env`, sin tocar código."

### Paso 4 — Modificar el destino (RF-9.6) — lo muestra Ramiro (1,5 min)

**Qué mostrar:** cambiar el destino de la reserva del paso 2 marcando el nuevo punto en el mapa y guardar. M9 vuelve a validar la ventana de anticipación, re-consulta la ruta a M4, re-estima la tarifa con M7 y el frontend refleja el nuevo valor. Intentar modificar una reserva `CANCELADA` → `409 Conflict`.

**Qué decir:** "La modificación usa `PATCH /reservas/{id}`; rechaza los cambios fuera de la ventana temporal con `422` y deja constancia del cambio en el historial (RF-9.12)."

**Resultado esperado:** la lista muestra la reserva con el destino actualizado y la nueva tarifa.

### Paso 5 — Cancelación con motivo y cargo (1,5 min)

**Qué mostrar:** con `cliente2`, cancelar la reserva con un motivo. Explicar la regla: si la reserva estaba `CONFIRMADA` y faltan **menos de 60 minutos**, M9 informa primero el cargo a M7 (con `Idempotency-Key = reservaId`); si falta más, no hay cargo. Mostrar en el detalle el motivo registrado.

**Resultado esperado:** estado `CANCELADA`, evento `reserva.cancelada` publicado.

### Paso 6 — Rechazo de cliente bloqueado (0,5 min)

**Qué mostrar:** cerrar sesión, entrar como `cliente4` (bloqueado en M2) e intentar reservar → `422` con `CLIENTE_NO_HABILITADO`.

**Qué decir:** "M9 pregunta la habilitación a M2 antes de confirmar (RF-9.3); la decisión de bloquear la toma M2, que es el dueño de los clientes."

### Paso 7 — Activación y concurrencia (2 min)

**Qué mostrar:** con `operador1` (vista de operador), activar la reserva precargada `CONFIRMADA` más próxima (`POST /reservas/{id}/activar` desde Swagger o el frontend) y, **en dos terminales al mismo tiempo**, lanzar dos activaciones de la misma reserva:

- Una responde `200 OK` con `solicitud_despacho_id`.
- La otra responde `409 Conflict` **sin llamar a M5**.

**Qué decir:** "El `UPDATE ... WHERE estado = 'C'` es el cartel de la bicicleta: la base deja pasar a uno solo (RF-9.10 / RNF-08). El ganador llama a M5 con idempotencia por `reserva_id`; si M5 fallara, la transacción se revierte y la reserva vuelve a CONFIRMADA."

### Paso 8 — Eventos hacia M8 en vivo (1,5 min)

**Qué mostrar:** la consola de RabbitMQ (`localhost:15672`): el exchange `movilidad.eventos`, las claves de ruteo `reserva.creada`, `reserva.confirmada`, `reserva.modificada`, `reserva.cancelada`, `reserva.recordatorio`, `reserva.activada` y `reserva.vencida`, y los mensajes persistentes que llegaron durante la demo.

**Qué decir:** "La publicación es post-commit: si la transacción se revierte, el evento nunca sale. M8 consume con el patrón `reserva.*` y deduplica por `eventoId`."

### Paso 9 — Historial auditable (RF-9.12) (0,5 min)

**Qué mostrar:** `GET /reservas/{id}/historial` de la reserva trabajada: `CREACION`, `CONFIRMACION`, `MODIFICACION`, `CANCELACION` o `ACTIVACION`, con actor, rol, motivo y marca temporal.

### Paso 10 — Tareas automáticas y vencimiento (1 min)

**Qué mostrar:** las reservas precargadas `VENCIDA` del seed y explicar las tres tareas (`backend/src/tareas/`): activación automática 30 minutos antes, recordatorio 60 minutos antes (un solo envío, marcado en el historial) y vencimiento de reservas cuya fecha pasó. Mencionar el callback de M5: `POST /reservas/{id}/despacho` con `VENCIDA` marca la reserva y dispara `reserva.vencida`.

### Paso 11 — Observabilidad y carga (DevOps) (1 min)

**Qué mostrar:** el dashboard de Grafana (`docker-compose.otel.yml`) con las métricas de negocio (`reservas_creadas_total`, `reservas_activaciones_total`, duración de activación, cancelaciones) y la traza correlacionada por `X-Request-Id`. Cerrar con el resultado de k6: **meta p95 < 2 s con 100 usuarios; medido 490 ms con 0 % de errores** (con los demás módulos simulados; ver `docs/decisiones.md`).

> [!NOTE]
> Si el stack de observabilidad no está levantado, este paso se muestra con la captura correspondiente y se sigue con el cierre.

## Plan B (si algo falla en vivo)

| Problema | Plan |
|---|---|
| Un módulo externo no responde | Mostrar el `503 SERVICIO_NO_DISPONIBLE` controlado y el `/health` en `DEGRADADO`: es comportamiento esperado (**RNF-13**). |
| Reserva "atascada" tras un fallo | Reintentar la operación; la idempotencia evita duplicados. |
| RabbitMQ caído | Las operaciones siguen funcionando; `/health` muestra la dependencia `DOWN`. |
| Frontend lento por mapa externo | Marcar origen y destino tocando el mapa (no depende del buscador ni de M4) o usar las coordenadas del seed. |
| Falta el entorno | Mostrar el registro de las E2E (5 pruebas en verde, ver captura más abajo) y las capturas de cada paso. |

## Capturas

Carpeta destino: `docs/assets/capturas/`. Cada captura se inserta en el paso correspondiente con `![descripción](assets/capturas/<archivo>)`.

| Archivo | Paso | Responsable | Contenido | Estado |
|---|---|---|---|---|
| `docker-corriendo.png` | Checklist | Valentina | Stack completo levantado con `docker compose up` y `/health` en `OK`. | Recibida por el chat (sumar el archivo a la carpeta). |
| `e2e-5-pruebas.png` | Respaldo | Valentina | Reporte de Playwright con las 5 pruebas E2E en verde. | **Recibida** (incluida en `docs/assets/capturas/`). |
| `02-crear-reserva-mapa.png` | 2 | Lara | Formulario con mapa y respuesta de creación con tarifa estimada. | Pendiente |
| `04-modificar-destino.png` | 4 | Valentina | Reserva con el destino y la tarifa actualizados tras la modificación. | Pendiente (llega tras las E2E) |
| `detalle-reserva.png` | 2 / 4 | Valentina | Detalle de la reserva con tarifa, condiciones e historial. | Pendiente (llega tras las E2E) |
| `07-vista-operador.png` | 7 | Lara | Vista de operador con la activación y el `solicitud_despacho_id`. | Pendiente |

Captura recibida — reporte de las pruebas E2E (Playwright, 5 aprobadas):

![Reporte E2E de Playwright: 5 pruebas aprobadas (ingreso, creación, fuera de ventana, modificación y cancelación)](assets/capturas/e2e-5-pruebas.png)

> [!TIP]
> Recomendación para las capturas: 1920 px de ancho, recortar solo la ventana relevante y dejar visible la barra del navegador con la URL local (`localhost`) para que se vea que la demo corre en local.
