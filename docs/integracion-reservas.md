# Integración de reservas

Resumen operativo de cómo se integra M9 con el resto de la plataforma. Los nombres de transporte
y eventos son los de la entrega final: **exchange `movilidad.eventos`** y **claves `reserva.*`**
(las versiones viejas `urban_mobility_events` / `reservation.created` quedaron obsoletas cuando
se publicaron los contratos oficiales de la cátedra; el catálogo completo está en
[docs/catalogo_eventos.md](catalogo_eventos.md)).

## Configuración y acuerdos entre grupos

Las direcciones se configuran en `.env` (no versionado): `M2_URL`, `M4_URL`, `M5_URL`, `M7_URL` y `M8_URL`. Para la mensajería de la demo se utiliza `DOCKER_RABBITMQ_URL`.

| Módulo | Grupo | Dirección local | Estado |
|---|---|---|---|
| M2 Clientes | 17 | `http://localhost:8082` | Acordado |
| M4 Ubicación | 3 | `http://localhost:8000` | Acordado |
| M5 Despacho | 4 | `http://localhost:3001/api/v1` | Acordado; probado con simulación |
| M7 Tarifas | 6 y 11 | `http://localhost:8001` | Acordado |
| M8 Notificaciones | 7 | RabbitMQ de M8 | Acordado |

### Identidad (M1)

Repositorio compartido: https://github.com/lucasbarbagallo/2026-TPI-M1 (`keycloak/`). Imagen `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest`, realm `ds-2026-realm`. Se requiere una instancia compartida porque las claves de firma difieren entre instancias.

El client `grupo-09` incluye `m2-token`, `clientes.estado:read` y rol `SERVICIO`. El client público `m9-front` y los scopes `tarifas:read`, `pagos:read` y `pagos:write` se incorporaron mediante el PR #7 del repositorio compartido. `KC_HOSTNAME_URL=http://localhost:8080` fija el emisor `http://localhost:8080/realms/ds-2026-realm`, incluso cuando el backend solicita tokens por `http://keycloak:8080`. Es el emisor esperado por M2, M4 y M7.

### M2 Clientes (Grupo 17)

- Rol `SERVICIO`, scope `clientes.estado:read` y audiencia `m2-clientes`, confirmados el 27/11 y 30/11.
- `ACTIVO`: continúa; `BLOQUEADO`: 422 `CLIENTE_NO_HABILITADO`; 400 o 404: 422 `CLIENTE_INEXISTENTE`; otras respuestas: 503.
- Sin URL pública. El 01/12 se confirmó que el `sub` coincide con `clienteId`. Precargar M2 mediante `node scripts/precargar-clientes.mjs` (ver `docs/probar-m2.md` en su repo). `cliente2` y `cliente3` activos; `cliente4` bloqueado; `cliente1` sin perfil intencionalmente.

### M4 Ubicación (Grupo 3)

- Geocodificación y estimación de distancia y duración para M7. Sin coincidencias: 422 `FUERA_DE_COBERTURA`.
- Respuestas 400, 422 o 429: `SOLICITUD_RECHAZADA_POR_M4` con el mismo código; indisponibilidad: 503.
- Acuerdo del 30/11: puerto 8000, sin publicación en nube; dentro de Docker se usa el nombre del servicio. Valida Keycloak compartido y acepta el rol `reservas-be` de `grupo-09` para estimación.

### M5 Despacho (Grupo 4)

- Acuerdo del 30/11: la solicitud de despacho requiere token con rol `SERVICIO`.
- Contrato revisado el 01/12: `docs/openapi-m5-actualizado-v1.5.3.yml` del Grupo 4. `M5_URL` termina en `/api/v1`, sin barra final. Payload: `reserva_id` y `cliente_id` UUID, `tipo_vehiculo` AUTO o MOTO, `tarifa_estimada` opcional. Respuestas: 201, 200 si ya estaba activada, 400, 409, 422 y 503.
- M5 llama al callback de M9 con su token de servicio; configura `M9_URL=http://localhost:3000` para ejecución local. Su backend usa el puerto 3001.

### M7 Tarifas (Grupos 6 y 11)

- Estimación: `tipo_vehiculo` (auto o moto), `distancia_km`, `duracion_estimada_min`, `fecha_hora`; M9 guarda `desglose.total`.
- Acuerdo del 01/12: cargo únicamente para reserva CONFIRMADA cancelada a menos de 60 minutos, método `tarjeta`, `Idempotency-Key` igual al ID de reserva. Grupo 8 usa la misma regla. Grupo 11 (Francisco) confirmó que la ventana la define M9 y que no se acepta efectivo.
- Scopes `tarifas:read` y `pagos:write`, exigidos por Grupo 6 e incluidos por defecto en PR #7. `pagos:read` no es necesario porque M9 no consulta pagos.
- Grupo 6 usa puerto 8000 por defecto; en la demo se cambia a 8001 para evitar conflicto con M4 (`M7_URL=http://host.docker.internal:8001` desde Docker).

### M8 Notificaciones (Grupo 7)

- Exchange topic duradero `movilidad.eventos`, catálogo común también utilizado por M6 y M7. M8 escucha `reserva.#` y recibe `EventoEntrada` en camelCase.
- M9 no almacena email ni teléfono; envía `destinatarios = [{ usuarioId: clienteId, rol: CLIENTE }]`.
- En la demo se utiliza el RabbitMQ del Grupo 7. `urban_mobility_events` y `reservation.*` corresponden al Grupo 10, no a esta integración.

### Contrato compartido con Grupo 8

El 30/11 se acordó utilizar el mismo `api/openapi.yaml`, con decisiones a cargo del Grupo 9 y aviso de cambios al Grupo 8. Versión 0.2.0: se eliminó Render y referencias a módulos simulados, se incorporaron 401, 403 y 503; `/despacho` y `/health` describen el comportamiento externo sin imponer detalles internos diferentes. Se avisó al Grupo 8; destino del contrato de cátedra: `contratos/m9_reservas/openapi.yml`.

## Servicios (`backend/src/services/`)

- `crearReserva.service.ts`: crear (POST) y consultar (GET por id y lista por cliente). Valida,
  guarda la reserva PENDIENTE junto con su CREACION en el historial y después llama a
  `confirmarReserva`. Si la confirmación falla, la reserva queda PENDIENTE (no se pierde).
- `confirmarReserva.service.ts`: `confirmarReserva(id, tarifaYaEstimada?)` pasa de PENDIENTE a
  CONFIRMADA con un UPDATE condicionado por estado. Al crear, la tarifa ya estimada se reutiliza
  y no se repiten las llamadas a M2, M4 ni M7.
- `modificarCancelar.service.ts`: modificar (una fila de MODIFICACION por campo cambiado),
  cancelar (con cargo previo en M7 únicamente para reservas CONFIRMADAS si faltan menos de 60 minutos) y consultar historial.
- `activarReserva.service.ts`: activa una sola vez (UPDATE condicional + llamada a M5 + historial
  en la misma transacción) y registra el callback de resultado de M5 (`despacho.controller`).
- `vencimiento.service.ts`: vence en lote las reservas P/C cuya fecha pasó (`SKIP LOCKED`).
- `reserva.validaciones.ts`: reglas compartidas por crear, confirmar y modificar: ventana de
  anticipación, cliente habilitado, origen/destino (texto u objeto con coordenadas), cobertura,
  distancia y tarifa.

## Integraciones reales (`backend/src/integraciones/`)

Todo el tráfico saliente pasa por `httpCliente.ts` (`llamarModulo`): presupuesto total de
`TIMEOUT_MODULOS_MS` (3000 ms), hasta 2 reintentos solo si la operación es segura (GET o con
`Idempotency-Key`), `Authorization` con token de servicio y `X-Request-Id` heredado.

| Módulo | Archivo | Llamada | Uso |
|---|---|---|---|
| M2 Clientes | `m2Clientes.ts` | `GET /api/v1/clientes/{id}/estado-cuenta` | Habilitación del cliente al crear/confirmar (RF-9.3); 404 → `CLIENTE_INEXISTENTE` |
| M4 Ubicación | `m4Ubicacion.ts` | `POST /api/v1/geocodificaciones` | Texto a coordenadas; sin coincidencias → `FUERA_DE_COBERTURA` |
| M4 Ubicación | `m4Ubicacion.ts` | `GET /api/v1/rutas/estimacion` | Distancia (km) y ETA; única consulta con caché Redis (TTL 300 s, degradación silenciosa) |
| M5 Despacho | `m5Despacho.ts` | `POST /solicitudes/desde-reserva` | Crear la solicitud al activar; `reserva_id` actúa como clave de idempotencia del lado de M5 |
| M7 Tarifas | `m7Tarifas.ts` | `POST /api/v1/tarifas/estimaciones` | Tarifa estimada en ARS guardada con la reserva (RF-9.4) |
| M7 Tarifas | `m7Tarifas.ts` | `POST /api/v1/cargos-cancelacion` | Cargo por cancelación tardía con `Idempotency-Key = reservaId` (RF-9.7) |

El token de servicio sale de `tokenServicio.ts` (client_credentials con el client `grupo-09`,
cacheado y renovado 30 segundos antes de vencer). La integración con M5 quedó **implementada y
probada con módulo simulado**; en la corrida final de integración del 01/12 no se verificó contra
el M5 real porque su prueba era opcional en la guía. M2, M4, M7 y M8 sí participaron de esa
corrida con sus módulos reales.

## Callback de M5 (`POST /reservas/{id}/despacho`)

M5 avisa el resultado de la búsqueda con `{ solicitud_id, resultado, fecha }`, donde `resultado`
es `CONFIRMADA` (asignó conductor; la reserva sigue ACTIVADA) o `VENCIDA` (agotó la búsqueda sin
disponibilidad; UPDATE condicionado ACTIVADA→VENCIDA con historial de actor M5 y evento
`reserva.vencida` post-commit). Un aviso repetido se detecta por el estado y no cambia nada.

Autorización: el token debe traer el **rol `SERVICIO`** o ser la cuenta de servicio de M5
(**`grupo-04` con rol `solicitud-be`**). Es el primer chequeo del router de seguridad
(`middlewares/autenticacion.ts`), antes de la autorización de usuarios.

## Eventos hacia M8 (`backend/src/eventos/`)

`eventosReserva.ts` arma el sobre (eventoId, tipo `RESERVA_*`, origen M9, ocurridoEn, reservaId,
destinatarios, detalle) y `publicador.ts` lo envía al exchange topic **`movilidad.eventos`** con
routing keys **`reserva.creada`, `reserva.confirmada`, `reserva.modificada`,
`reserva.cancelada`, `reserva.recordatorio`, `reserva.activada` y `reserva.vencida`**. La
publicación es **post-commit**, con publisher confirms y hasta 3 reintentos con backoff
(200/400/800 ms); el `eventoId` viaja como `messageId` para permitir que M8 deduplique (RNF-09).

## Tareas automáticas (`backend/src/tareas/`)

`activacionAutomatica.ts` (activa 30 min antes reutilizando el mismo servicio que la API),
`recordatorios.ts` (60 min antes, un solo envío por reserva) y `vencimiento.ts` (fecha pasada).
Arrancan con `index.ts` cada `INTERVALO_TAREAS_SEG` y comparten las garantías de idempotencia
de los servicios.

## Historial (RF-9.12)

Lo escribe **el backend** con `registrarHistorial(...)` dentro de la misma transacción que el
cambio. La base ya no tiene el trigger `trg_reserva_historial_aut`.

| Evento | Código en la base | Lo registra |
|---|---|---|
| CREACION | C | POST /reservas (rol CLIENTE) |
| CONFIRMACION | Y | confirmarReserva (rol SISTEMA) |
| MODIFICACION | M | PATCH /reservas/:id (una fila por campo cambiado) |
| CANCELACION | X | POST /reservas/:id/cancelar |
| ACTIVACION | A | POST /reservas/:id/activar (rol SISTEMA) |
| VENCIMIENTO | V | tarea de vencimiento (cron_sistema) o callback de M5 |
| RECORDATORIO | R | tarea de recordatorios (RF-9.8) |

Migraciones para bases existentes: `db/migrations/001_historial_desde_backend.sql` (historial
desde el backend), `002_activada_puede_vencer.sql` (aviso de M5) y
`003_historial_recordatorio.sql` (código R).

## Errores (RNF-03)

Todos los endpoints responden `{ codigo, mensaje, detalle }`:

| HTTP | codigo | Cuándo |
|---|---|---|
| 400 | DATOS_INVALIDOS | Datos mal enviados (el detalle lista los campos) |
| 400 | ID_INVALIDO | Identificador malformado (error 22P02 del motor) |
| 404 | NO_ENCONTRADA | La reserva no existe |
| 409 | CONFLICTO | Cambio de estado inválido o duplicate key (23505); el trigger de transiciones (P0001) responde con su mensaje |
| 422 | REGLA_INCUMPLIDA | Regla de negocio. `detalle.regla`: FECHA_PASADA, ANTICIPACION_INSUFICIENTE, ANTICIPACION_EXCEDIDA, CLIENTE_NO_HABILITADO, FUERA_DE_COBERTURA o LIMITE_MODIFICACION_SUPERADO |
| 500 | ERROR_INTERNO | Error inesperado (queda en el log del servidor) |
| 503 | SERVICIO_NO_DISPONIBLE | Un módulo externo no responde o agotó su presupuesto de 3 s |

`GET /health` es la excepción: responde `{ estado, servicio, baseDeDatos, dependencias, fecha }` (503 con `estado: "ERROR"` si no llega a la base).

## Pruebas

Desde `backend`, `npm test` corre la suite completa (35 archivos, 238 pruebas) contra `db-test`:
`docker compose --profile test up -d db-test`. Los módulos externos se simulan a nivel de
`fetch` global, así el código real de integración (timeouts, reintentos y mapeo de errores) se
ejecuta completo. El frontend suma las 5 E2E de Playwright (`frontend/e2e/`), que en la corrida
final del 01/12 pasaron con el backend conectado a los módulos reales de M2, M4, M7 y M8.


| Fecha | Prueba | Módulos | Resultado |
|---|---|---|---|
| 01/12 | E2E: ingreso, creación, fuera de ventana, modificación y cancelación | Keycloak compartido, M2, M4, M7 y M8 reales | 5 pruebas exitosas, según registro de la corrida final |
| — | Integración de despacho | M5 simulado | Probada; pendiente verificación con M5 real |
