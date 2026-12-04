# Catálogo de eventos — M9 Reservas de Viajes

> [!IMPORTANT]
> **Versión sincronizada con el contrato vigente de M8 y con el código**; reemplaza el borrador anterior (eventos en PascalCase con carga `datos` y estado `SIN_CONDUCTOR`, que ya no existen). Los tipos, las claves de ruteo y la estructura del mensaje corresponden exactamente a `backend/src/eventos/` (`eventosReserva.ts`, `publicador.ts`) y a `backend/src/db/pool.ts`.

M9 publica los eventos del ciclo de vida de las reservas en RabbitMQ para que **M8 (Notificaciones, Documentos y Soporte)** envíe los avisos al cliente (**RF-8.2**, **RF-8.8**, **RF-9.8** y **RF-9.11**). La publicación es **asíncrona y post-commit**: ningún aviso se emite dentro de la transacción de PostgreSQL, y si la transacción se revierte, el evento no llega a existir.

## 1. Exchange y transporte

| Propiedad | Valor |
|---|---|
| Broker | RabbitMQ 3.13 (`RABBITMQ_URL`) |
| Exchange | `movilidad.eventos` |
| Tipo | `topic`, `durable: true` (el editor lo declara antes de publicar) |
| Editor | M9 (`appId: 'M9'`) |
| Consumidor principal | M8 (suscripción recomendada: `reserva.*`) |
| Formato | JSON UTF-8 (`contentType: application/json`) |
| Entrega | Mensajes persistentes (`persistent: true`) con confirmación del broker (`ConfirmChannel` + `waitForConfirms`) |
| Idempotencia | `messageId = eventoId` (UUID): el consumidor puede descartar duplicados (**RNF-09**) |
| Reintentos del editor | 3 reintentos con espera exponencial (200 → 400 → 800 ms); timeout de conexión 3 s |
| Comportamiento sin broker | Si `RABBITMQ_URL` no está configurada o el broker no responde, la operación de reservas **no se ve afectada**: el evento queda registrado en el log y `/health` reporta la dependencia `DOWN` (`estado: DEGRADADO`) |

## 2. Publicación post-commit

Los eventos no se publican "al vuelo": `registrarHistorial` (que ya escribe la auditoría **RF-9.12**) encola el evento asociado en memoria, asociado a la transacción actual, y `transaccion` lo publica recién **después del `COMMIT`**:

1. Cada fila de `historial_reserva` determina un tipo de evento (tabla de la sección 3). El mensaje se construye con el estado de la reserva ya actualizado.
2. Dentro de una misma transacción se deduplica por `reservaId` + tipo de evento: una modificación que escribe varias filas de historial genera **un único** `RESERVA_MODIFICADA`.
3. Tras el `COMMIT`, la publicación se dispara con `setImmediate` (sin bloquear la respuesta HTTP al cliente ni esperar a RabbitMQ).
4. Si la transacción termina en `ROLLBACK`, los eventos encolados se descartan: nunca se notifica un estado que no existió.

## 3. Eventos publicados por M9 (routing keys `reserva.*`)

La clave de ruteo se deriva del tipo de evento en minúsculas, reemplazando `_` por `.` (`obtenerRoutingKey`). Las siete claves quedan bajo el prefijo `reserva.`, de modo que M8 consume con el patrón `reserva.*`.

| Tipo de evento | Routing key | Momento de emisión | Dato destacado en `detalle` |
|---|---|---|---|
| `RESERVA_CREADA` | `reserva.creada` | Se guarda la reserva en estado `PENDIENTE` (`POST /reservas`). | Tarifa estimada informada por M7. |
| `RESERVA_CONFIRMADA` | `reserva.confirmada` | La reserva pasa de `PENDIENTE` a `CONFIRMADA` (**RF-9.5**). | Tarifa estimada definitiva. |
| `RESERVA_MODIFICADA` | `reserva.modificada` | Se modifica o reprograma la reserva (`PATCH /reservas/{id}`, **RF-9.6**). | Nueva tarifa si cambió origen, destino o vehículo. |
| `RESERVA_CANCELADA` | `reserva.cancelada` | Cliente u operador cancela (`POST /reservas/{id}/cancelar`, **RF-9.7**). | `motivo` de la cancelación. |
| `RESERVA_RECORDATORIO` | `reserva.recordatorio` | Tarea automática, 60 min antes del viaje (`RECORDATORIO_ANTICIPACION_MIN`, **RF-9.8**). | Solo se genera una vez por reserva (queda marcado en el historial). |
| `RESERVA_ACTIVADA` | `reserva.activada` | La reserva pasa a `ACTIVADA` y M5 creó la solicitud de despacho (**RF-9.9**). | `solicitudDespachoId` en el historial y en `GET /reservas/{id}`. |
| `RESERVA_VENCIDA` | `reserva.vencida` | M5 informa que no hubo conductor, o la tarea automática vence reservas `PENDIENTE`/`CONFIRMADA` vencidas (**RF-9.11**). | Motivo en el historial (`VENCIMIENTO`, actor `M5` o `SISTEMA`). |

**Destinatarios:** todos los eventos se dirigen al cliente titular de la reserva: `destinatarios: [{ usuarioId: <clienteId>, rol: 'CLIENTE' }]`. M9 no emite recordatorios dirigidos al conductor; la justificación completa está en `docs/decisiones.md` (el conductor solo existe a partir de la asignación de M5, posterior al momento del recordatorio).

## 4. Estructura del mensaje (`EventoReserva`)

Un único sobre común para los siete eventos:

| Campo | Tipo | Descripción |
|---|---|---|
| `eventoId` | UUID | Identificador único de la publicación; viaja también como `messageId` de RabbitMQ para deduplicar en M8. |
| `tipo` | string | Uno de los siete tipos de la sección 3 (p. ej. `RESERVA_CONFIRMADA`). |
| `origen` | string | Constante `"M9"`. |
| `ocurridoEn` | string ISO 8601 | Momento de la publicación (`new Date().toISOString()`). |
| `reservaId` | UUID | Identificador de la reserva en M9. |
| `destinatarios` | array | Lista de `{ usuarioId, rol }`. Hoy siempre un elemento con `rol: 'CLIENTE'`. |

### Objeto `detalle`

| Campo | Tipo | Valores / Descripción |
|---|---|---|
| `origen` | string | Dirección textual del punto de partida. |
| `destino` | string | Dirección textual del punto de llegada. |
| `fechaProgramada` | string ISO 8601 | Fecha y hora programadas del viaje. |
| `zonaHoraria` | string | Zona horaria IANA de la reserva (p. ej. `America/Argentina/Buenos_Aires`). |
| `tipoVehiculo` | string | `AUTO` / `MOTO`. |
| `motivo` | string (opcional) | Solo en `RESERVA_CANCELADA`: motivo registrado por el actor. |
| `importe` | object (opcional) | Presente cuando la reserva tiene tarifa estimada: `{ monto: number, moneda: 'ARS' }`. |

### Ejemplo de carga útil — `RESERVA_CONFIRMADA`

```json
{
  "eventoId": "01936d3a-7f2e-7e33-9c1a-4d1e6b8f2a04",
  "tipo": "RESERVA_CONFIRMADA",
  "origen": "M9",
  "ocurridoEn": "2026-11-20T14:03:21.512Z",
  "reservaId": "01936d3a-84f1-7b2c-b8d3-9f02c6a1e77b",
  "destinatarios": [
    { "usuarioId": "c1e00000-0000-4000-8000-000000000002", "rol": "CLIENTE" }
  ],
  "detalle": {
    "origen": "Av. 9 de Julio 1200, Resistencia, Chaco",
    "destino": "Aeropuerto Internacional Resistencia",
    "fechaProgramada": "2026-11-23T19:00:00.000Z",
    "zonaHoraria": "America/Argentina/Buenos_Aires",
    "tipoVehiculo": "AUTO",
    "importe": { "monto": 4750, "moneda": "ARS" }
  }
}
```

## 5. Aviso de M5 hacia M9 (callback HTTP, no evento)

Cuando una reserva activada termina su búsqueda en M5, M9 lo recibe por una **llamada HTTP síncrona** y no por una cola:

`POST /reservas/{id}/despacho` con cuerpo `{ solicitud_id, resultado, fecha }`, donde `resultado` es:

| Valor | Efecto en M9 |
|---|---|
| `CONFIRMADA` | M5 asignó conductor: la reserva queda `ACTIVADA` y no cambia de estado. |
| `VENCIDA` | No hubo disponibilidad (**RF-5.8** y **RF-9.11**): la reserva pasa de `ACTIVADA` a `VENCIDA`, se registra el historial (`tipo_cambio = 'VENCIMIENTO'`, `actor_id = 'M5'`, `rol_actor = 'SISTEMA'`) y se publica `reserva.vencida` hacia M8. |

El aviso es idempotente por diseño: el `solicitud_id` debe coincidir con el guardado en la reserva y el `UPDATE` condicionado por estado (`marcarVencidaSiActivada`) hace que un aviso repetido no cambie nada ni vuelva a emitir el evento. Este callback reemplaza al borrador anterior que anunciaba un evento `SIN_CONDUCTOR`.

## 6. Consultas síncronas a otros módulos (API REST)

Las integraciones con M1, M2, M4, M5 (al activar) y M7 se realizan mediante solicitudes HTTP síncronas porque M9 necesita la respuesta en el momento para validar o completar la operación. No se utilizan eventos para estos intercambios; todas viajan con el token de servicio de Keycloak y el `X-Request-Id` original:

* **M1 — Identidad y Acceso (Keycloak):** el frontend envía el JWT del usuario (`m9-front`, PKCE) y el backend lo valida contra el emisor del realm `ds-2026-realm`; para llamar a otros módulos, M9 obtiene su propio token de servicio con `client_credentials` (cliente `grupo-09`).
* **M2 — Clientes (`RF-9.3`):** `GET {M2_URL}/api/v1/clientes/{clienteId}/estado-cuenta` antes de confirmar una reserva. Responde `estado: ACTIVO | BLOQUEADO`; un cliente inexistente o bloqueado rechaza con `422 REGLA_INCUMPLIDA`.
* **M4 — Ubicación y Disponibilidad (`RF-9.3` y `RF-9.6`):** `POST {M4_URL}/api/v1/geocodificaciones` para resolver direcciones en texto y `GET {M4_URL}/api/v1/rutas/estimacion` para validar cobertura y obtener `distancia_estimada_km` y `eta_minutos`. Las estimaciones se cachean en Redis con TTL de 300 s.
* **M7 — Tarifas, Pagos y Liquidaciones (`RF-9.4`, `RF-9.6` y `RF-9.7`):** `POST {M7_URL}/api/v1/tarifas/estimaciones` al crear o al cambiar origen/destino/vehículo; `POST {M7_URL}/api/v1/cargos-cancelacion` (con `Idempotency-Key = reservaId`) cuando se cancela una reserva `CONFIRMADA` a menos de 60 minutos del viaje.
* **M5 — Solicitud y Despacho (`RF-9.9` y **RF-9.10**):** `POST {M5_URL}/solicitudes/desde-reserva` al activar, con `reserva_id` como clave de idempotencia: si M5 ya tenía la solicitud, responde `200` con el mismo `solicitud_id` y M9 continúa con normalidad.
* **M8 — Notificaciones, Documentos y Soporte (`RF-8.7`):** cuando un ticket de soporte necesita datos vigentes, M8 consulta `GET /reservas/{id}` de M9. Las notificaciones propiamente dichas siempre llegan por los eventos de este catálogo.

## 7. Resumen de comunicaciones del Módulo 9

| Relación | Propósito | Mecanismo |
|---|---|---|
| **M1 → M9** | Autenticar al usuario (JWT de `m9-front`) y emitir el token de servicio de M9 (`grupo-09`). | Keycloak, realm `ds-2026-realm` compartido de la cohorte |
| **M9 ↔ M2** | Verificar existencia y habilitación de la cuenta del cliente. | HTTP síncrono |
| **M9 ↔ M4** | Geocodificar direcciones, validar cobertura y obtener distancia y ETA (con caché Redis 300 s). | HTTP síncrono |
| **M9 → M5** | Activar una reserva confirmada y crear una única solicitud de despacho. | HTTP POST síncrono, idempotente por `reserva_id` |
| **M5 → M9** | Informar el resultado de la búsqueda: `CONFIRMADA` (conductor asignado) o `VENCIDA` (sin disponibilidad). | Callback HTTP `POST /reservas/{id}/despacho` |
| **M9 ↔ M7** | Estimar la tarifa al crear o modificar; registrar el cargo de cancelación cuando corresponde. | HTTP síncrono con `Idempotency-Key` |
| **M9 → M8** | Notificar los siete hitos del ciclo de vida de la reserva al cliente. | Eventos RabbitMQ, exchange `movilidad.eventos`, claves `reserva.*` |
| **M8 → M9** | Consultar el detalle de una reserva para un ticket de soporte. | HTTP GET síncrono (`GET /reservas/{id}`) |
