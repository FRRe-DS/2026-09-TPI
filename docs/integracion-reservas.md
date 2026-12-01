# Integración de M9 Reservas con los otros módulos

Qué usa M9 de cada módulo, con qué grupo se acordó y qué falta. Se actualiza cada vez que se cierra un acuerdo.

## Cómo se configura (RNF-06 y RNF-18)

- La dirección de cada módulo no está en el código ni en el repositorio. Va en el `.env` de cada integrante, que no se sube:
  `M2_URL`, `M4_URL`, `M5_URL`, `M7_URL` y `M8_URL` (las rutas de cada contrato ya están en el código).
- Todos los llamados pasan por `backend/src/integraciones/httpCliente.ts`: espera como máximo `TIMEOUT_MODULOS_MS`
  (3000 ms por defecto) y reintenta hasta 2 veces solo los GET y los pedidos con `Idempotency-Key`. Si el módulo no
  responde, M9 contesta 503 `SERVICIO_NO_DISPONIBLE` con `detalle.modulo` (RNF-13).
- Cada llamado lleva el token de servicio del client `grupo-09` (client_credentials) y el `X-Request-Id` del pedido (RNF-14).
- En las pruebas automáticas los otros módulos se simulan en `backend/tests/modulosSimulados.ts` y
  `backend/tests/m4Simulado.ts`. En el backend ya no hay simulaciones: siempre se llama al módulo real.

## Identidad (Keycloak compartido, rol de M1)

- Repositorio: github.com/lucasbarbagallo/2026-TPI-M1 (carpeta `keycloak/`). Imagen:
  `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest`. Realm `ds-2026-realm`.
- Hace falta un solo Keycloak para todos: cada instancia firma los tokens con claves distintas, y M2 no acepta tokens
  de otra instancia.
- El client `grupo-09` ya trae por defecto `m2-token` y `clientes.estado:read`, y su cuenta de servicio tiene el rol
  `SERVICIO`.
- El client público `m9-front` (ingreso del front) y los scopes `tarifas:read`, `pagos:read` y `pagos:write` del
  client `grupo-09` ya están en el Keycloak compartido (PR #7 del repo de Lucas, mergeado).
- En nuestro `docker-compose.yml`, `KC_HOSTNAME_URL=http://localhost:8080` hace que el emisor (`iss`) de todos los
  tokens sea `http://localhost:8080/realms/ds-2026-realm`, aunque el backend pida el token por `http://keycloak:8080`.
  Es el emisor que esperan M2, M4 y M7.

## Por módulo

| Módulo | Grupo | Dirección para probar | Qué usa M9 | Estado |
|---|---|---|---|---|
| M2 Clientes | 17 | `http://localhost:8082` (su Docker; sin URL pública) | `GET /api/v1/clientes/{id}/estado-cuenta` | Acordado |
| M4 Ubicación | 3 | `http://localhost:8000` (su Docker; sin URL pública) | `POST /api/v1/geocodificaciones` y `GET /api/v1/rutas/estimacion` | Acordado |
| M5 Despacho | 4 | `http://localhost:3001/api/v1` (puerto de su README y su Dockerfile) | `POST /solicitudes/desde-reserva`; M5 llama a `POST /reservas/{id}/despacho` | Acordado |
| M7 Tarifas | 6 y 11 | `http://localhost:8001` (Grupo 6; su README dice 8000, se cambia porque M4 usa el 8000) | `POST /api/v1/tarifas/estimaciones` y `POST /api/v1/cargos-cancelacion` | Acordado (scopes en el PR #7 del repo de Lucas) |
| M8 Notificaciones | 7 | RabbitMQ (su Docker; sin URL pública) | Eventos en el exchange `movilidad.eventos` | Acordado |

### M2 Clientes (Grupo 17)

- Exige el rol `SERVICIO`, el scope `clientes.estado:read` y la audiencia `m2-clientes`. Con el client `grupo-09` del
  Keycloak compartido vienen por defecto (confirmado el 27/11 y el 30/11).
- Estado `ACTIVO`: la reserva sigue. `BLOQUEADO`: 422 con regla `CLIENTE_NO_HABILITADO`. 404 o 400: 422 con regla
  `CLIENTE_INEXISTENTE`. Cualquier otra respuesta: 503.
- Todavía no tienen URL pública: se prueba con su Docker en `localhost:8082`.
- 01/12: el Keycloak compartido tiene los mismos usuarios e id que M2, así que el `sub` del token es el `clienteId`.
  La base de M2 arranca vacía: antes de probar, con M2 levantado, se corre `node scripts/precargar-clientes.mjs`
  (en el repo de M2; ver su `docs/probar-m2.md`). Después: `cliente2` y `cliente3` ACTIVO, `cliente4` BLOQUEADO
  (sirve para mostrar `CLIENTE_NO_HABILITADO`) y `cliente1` sin perfil a propósito (M2 responde 404 y M9,
  `CLIENTE_INEXISTENTE`). Para crear reservas se usa `cliente2` o `cliente3`.

### M4 Ubicación

- Geocodificación cuando el origen o el destino llegan como texto. Si no hay coincidencias: 422 `FUERA_DE_COBERTURA`.
- Distancia (km) y tiempo estimado (min) entre origen y destino, que M9 le pasa a M7.
- Si M4 rechaza el pedido (400, 422 o 429), M9 responde `SOLICITUD_RECHAZADA_POR_M4` con el mismo código. Si falla: 503.
- 30/11, Grupo 3: levantan la API en el puerto 8000 (`http://localhost:8000`; dentro de una misma red de Docker
  Compose, el nombre de su servicio y el puerto 8000). No está publicada en la nube. Validan el token contra el
  Keycloak compartido; la estimación de ruta acepta el rol `reservas-be` de `grupo-09`.

### M5 Solicitud y Despacho (Grupo 4)

- Al activar una reserva, M9 pide la solicitud de despacho con un token de rol `SERVICIO`.
- M5 avisa el resultado con `POST /reservas/{id}/despacho` (`solicitud_id`, `resultado`, `fecha`), con un token de rol
  `SERVICIO`. `CONFIRMADA`: la reserva sigue `ACTIVADA`. `VENCIDA`: pasa a `VENCIDA`. Un aviso repetido no cambia nada.
- Confirmado el 30/11: activar requiere el rol `SERVICIO`.
- 01/12, revisado contra su contrato (`docs/openapi-m5-actualizado-v1.5.3.yml` del repo del Grupo 4) y su código:
  su base es `/api/v1`, así que `M5_URL` termina en `/api/v1`, sin barra al final. Los datos que manda
  M9 coinciden (`reserva_id` y `cliente_id` UUID, `tipo_vehiculo` AUTO o MOTO, `tarifa_estimada` opcional) y también
  las respuestas (201, 200 si ya estaba activada, 400, 409, 422 y 503). Su código ya llama a
  `POST /reservas/{id}/despacho` con `solicitud_id`, `resultado` (solo `CONFIRMADA` o `VENCIDA`) y `fecha`, con su
  token de servicio; la dirección de M9 la toman de su variable `M9_URL` (la nuestra: `http://localhost:3000`).
- Según su README y su Dockerfile, su backend corre en el puerto 3001: `M5_URL=http://localhost:3001/api/v1`.

### M7 Tarifas, Pagos y Liquidaciones

- Estimación: `tipo_vehiculo` (auto o moto), `distancia_km`, `duracion_estimada_min` y `fecha_hora`; M9 guarda
  `desglose.total` como tarifa estimada.
- Cargo de cancelación (confirmado por M7 el 01/12): solo si se cancela una reserva
  `CONFIRMADA` a menos de 60 minutos del viaje, con método `tarjeta` y `Idempotency-Key` igual al id de la reserva.
  El Grupo 8 (el otro M9) usa la misma regla.
- Scopes que pide el contrato de M7 para lo que usa M9: `tarifas:read` (estimación) y `pagos:write` (cargo de
  cancelación). El Grupo 6 los exige en el token. Ya están en el Keycloak compartido como scopes por defecto del
  client `grupo-09` (PR #7 del repo de Lucas).
- 01/12, Grupo 11 (Francisco): confirmaron la estimación tal cual la usa M9, que la ventana de 60 minutos la define
  M9 y que el método `tarjeta` es correcto (los cargos de cancelación no aceptan efectivo). Confirmaron los scopes
  `tarifas:read` y `pagos:write`; `pagos:read` solo haría falta para consultar pagos, y M9 no consulta pagos.
- Grupo 6: según su README, la API corre en el puerto 8000. M4 también usa el 8000, así que en la compu de la demo
  M7 se levanta en el 8001 (`M7_URL=http://host.docker.internal:8001`).

### M8 Notificaciones (Grupo 7)

- Vía acordada: RabbitMQ, exchange `movilidad.eventos` (topic, duradero), según el catálogo común de eventos que
  propuso el Grupo 7 y que también usan M6 y M7.
- Routing keys: `reserva.creada`, `reserva.confirmada`, `reserva.modificada`, `reserva.cancelada`,
  `reserva.recordatorio`, `reserva.activada` y `reserva.vencida`. M8 escucha `reserva.#`.
- Formato: `EventoEntrada` (eventoId, tipo, origen, ocurridoEn, reservaId, destinatarios, detalle), en camelCase.
- Contactos: M9 no guarda email ni teléfono; manda `destinatarios = [{ usuarioId: clienteId, rol: CLIENTE }]`.
- En la demo, M9 publica en el RabbitMQ del Docker de M8 (`DOCKER_RABBITMQ_URL` en el `.env`).
- `urban_mobility_events` y las routing keys `reservation.*` son del Grupo 10, la otra implementación de M8. M9 se
  integra con el Grupo 7.

## Contrato de M9 con el Grupo 8

- 30/11: los dos grupos usan el mismo `api/openapi.yaml`. El Grupo 8 dejó las decisiones del contrato en manos del
  Grupo 9, con aviso de cada cambio.
- 30/11: versión 0.2.0. Se sacó Render, se agregaron 401, 403 y 503, y se quitaron las menciones a módulos
  simulados. `/despacho` y `/health` describen lo que ve quien los llama, sin fijar detalles que hoy difieren entre
  las dos implementaciones, así ningún grupo tiene que cambiar código. Se avisó al Grupo 8 y se sube a
  `contratos/m9_reservas/openapi.yml` del repositorio de la cátedra.

## Pruebas con los otros módulos

| Fecha | Prueba | Módulos | Resultado | Falla y qué se hizo |
|---|---|---|---|---|
| | Pruebas E2E (ingresar, crear, fuera de ventana, modificar, cancelar) | Keycloak compartido | Pendiente | |
