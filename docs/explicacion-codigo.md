# Explicación del código — cómo M9 cumple lo que dice la documentación

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9 — Módulo 9: Reservas de Viajes**

Este archivo reúne los fragmentos del código que más nos costaron (y de los que estamos más orgullosos), con una explicación de por qué están escritos así. La idea es que se pueda verificar directo en el repositorio que lo que declara el README y `docs/decisiones.md` realmente está implementado, sin tener que leerse todo el backend. Cada sección nombra el archivo real, muestra el trozo importante y dice en qué prueba se verifica.

## 1. Un solo cliente HTTP para todos los módulos, con presupuesto de 3 segundos (RNF-13)

`backend/src/integraciones/httpCliente.ts`

Al principio cada integración hacía su propio `fetch` y, si un módulo tardaba mucho, el pedido del cliente quedaba colgado sin control. Lo resolvimos con un cliente común: **todo** llamado a otro módulo pasa por `llamarModulo`, que impone un presupuesto total de tiempo (`TIMEOUT_MODULOS_MS`, 3000 ms por defecto en `config/env.ts`) y hasta 2 reintentos, pero solo cuando es seguro:

```ts
export const MAX_REINTENTOS = 2;

// Reintenta solo si la operación es idempotente: GET o con clave de idempotencia.
const sePuedeReintentar = metodo === 'GET' || Boolean(claveIdempotencia);
const intentos = sePuedeReintentar ? 1 + MAX_REINTENTOS : 1;

const limite = Date.now() + config.timeoutModulosMs;

for (let intento = 1; intento <= intentos; intento++) {
  const restante = limite - Date.now();
  if (restante <= 0) {
    throw noDisponible(modulo, `${modulo} no respondió en ${config.timeoutModulosMs} ms`);
  }
  const respuesta = await fetch(url, {
    method: metodo,
    headers: encabezados,
    signal: AbortSignal.timeout(restante),   // cada reintento usa solo el tiempo que queda
  });
  if (respuesta.status < 500) {
    return { status: respuesta.status, datos: (await leerCuerpo(respuesta)) as T };
  }
  // 5xx o error de red: se agota el presupuesto y termina en 503.
}
```

Tres decisiones clave que se ven en el fragmento:

- **El presupuesto incluye los reintentos.** No son 3 segundos por intento: cada reintento arranca con el tiempo que queda del presupuesto total, así que el pedido nunca puede durar más de 3 s por módulo.
- **Un 4xx no se reintenta.** Si M2 contestó `422`, ya nos respondió: reintentar sería repetir el mismo error. Por eso solo se reintenta con error de red o `5xx`, y el `5xx` termina en `503 SERVICIO_NO_DISPONIBLE` para quien llamó.
- **El timeout es por pedido, no global**, con `AbortSignal.timeout(restante)`: también cubre el caso (que nos pasó en pruebas) de que la conexión se corte a mitad de la respuesta.

Además, el mismo cliente agrega en cada pedido el `Authorization` con el token de servicio, el `X-Request-Id` del pedido original (lo toma de `AsyncLocalStorage`, sin pasar la variable a mano por todas las capas) y el `Idempotency-Key` si la operación lo lleva. Está probado en `tests/httpCliente.test.ts`.

## 2. Token de servicio contra el Keycloak compartido (RNF-12)

`backend/src/integraciones/tokenServicio.ts`

M9 no manda el token del usuario final a los otros módulos: se autentica él mismo con el flujo `client_credentials` usando el cliente `grupo-09` del realm `ds-2026-realm` compartido por la cohorte. Pedir un token en cada llamada sería lento e innecesario, así que lo guardamos en memoria y lo renovamos 30 segundos antes de que venza:

```ts
const MARGEN_RENOVACION_MS = 30_000;
let tokenGuardado: { token: string; venceEn: number } | null = null;
let pedidoEnCurso: Promise<string> | null = null;

export async function obtenerTokenServicio(): Promise<string> {
  if (tokenGuardado && Date.now() < tokenGuardado.venceEn - MARGEN_RENOVACION_MS) {
    return tokenGuardado.token;
  }
  // Si llegan varios pedidos juntos, se hace un solo pedido a Keycloak.
  if (!pedidoEnCurso) {
    pedidoEnCurso = pedirToken().finally(() => { pedidoEnCurso = null; });
  }
  return pedidoEnCurso;
}
```

El detalle del `pedidoEnCurso` lo agregamos después de ver en las pruebas de carga que diez pedidos simultáneos, con el token recién vencido, disparaban diez pedidos de login a Keycloak a la vez. Como todos comparten la misma promesa, solo sale uno. Si Keycloak no responde, el error es `503 SERVICIO_NO_DISPONIBLE` con `modulo: 'KEYCLOAK'`, coherente con el resto de las integraciones. Está probado en `tests/tokenServicio.test.ts`.

## 3. Geocodificación y rutas con M4, con caché en Redis (RNF-11)

`backend/src/integraciones/m4Ubicacion.ts`

La geocodificación (dirección de texto a coordenadas) no es nuestra: es de M4, con su contrato oficial. Si no encuentra la dirección, para nosotros es "fuera de cobertura" y se lo decimos al usuario como regla incumplida:

```ts
const { status, datos } = await llamarModulo<{ coincidencias?: Coordenadas[] }>({
  modulo: 'M4',
  metodo: 'POST',
  url: urlM4('geocodificaciones'),
  cuerpo: { direccion: direccion.trim(), localidad, pais: 'AR' },
});
if (datos.coincidencias.length === 0) {
  throw errores.reglaIncumplida('La dirección está fuera de la zona de cobertura',
    { regla: 'FUERA_DE_COBERTURA' });
}
```

La estimación de ruta (`GET /api/v1/rutas/estimacion`) es el llamado que más se repite (crear y modificar consultan siempre), así que la cacheamos en Redis. La clave es un hash SHA-256 de los parámetros y cada entrada vive 300 segundos:

```ts
const clave = `m9:m4:ruta:${createHash('sha256').update(parametros.toString()).digest('hex')}`;
const guardada = await obtener(clave);
if (guardada !== null) { /* devolver la estimación guardada */ }
// ...si no estaba, se consulta a M4 y se guarda con TTL 300 s:
await guardar(clave, JSON.stringify(estimacion), TTL_RUTA_SEGUNDOS);
```

Lo más importante de la caché está en `cache.ts` (**RNF-11**): si `REDIS_URL` no está configurada o Redis no responde en 500 ms, la caché **se degrada en silencio** y la consulta sigue normal contra M4. La caché acelera, pero jamás bloquea una reserva. Está probado en `tests/cache.test.ts` y `tests/m4Ubicacion.test.ts`.

## 4. Activación única: el "cartel" de la base (RF-9.10 y RNF-08)

`backend/src/repositories/reserva.repository.ts` y `backend/src/services/activarReserva.service.ts`

El riesgo más grave del módulo es activar dos veces la misma reserva y mandar dos vehículos al mismo cliente. En vez de resolverlo con locks en el código, dejamos que PostgreSQL haga de árbitro: la reserva solo puede pasar de `CONFIRMADA` a `ACTIVADA` si sigue en `CONFIRMADA` al momento del `UPDATE`:

```ts
export async function tomarReservaParaActivar(db: Ejecutor, id: string): Promise<Reserva | null> {
  // UPDATE reserva SET estado = 'A' WHERE id = $1 AND estado = 'C' RETURNING *
}
```

Con dos pedidos simultáneos, el motor serializa la fila: el primero recibe 1 fila (ganó el cartel) y el segundo recibe cero. En el servicio, quien pierde **no llama a M5** y responde `409 Conflict`; quien gana llama una sola vez y guarda el `solicitud_despacho_id`, que además tiene restricción `UNIQUE` en la tabla. El servicio completo, con el comentario que le pusimos, quedó así:

```ts
export async function activarReserva(id: string): Promise<Reserva> {
  return transaccion(async (db) => {
    // 1. El "cartel": solo un pedido logra pasar de CONFIRMADA a ACTIVADA.
    const activada = await tomarReservaParaActivar(db, id);
    if (!activada) {
      // Perdió: averiguamos por qué para responder bien.
      const actual = await buscarReservaPorId(db, id);
      if (!actual) throw errores.noEncontrada(id);
      throw errores.conflicto(`La reserva está ${actual.estado} y no se puede activar`, ...);
    }
    // 2. Solo el ganador llega hasta acá: llama a M5 una vez.
    const { solicitudId } = await crearSolicitudDespacho(activada);
    // 3. Guarda el id de la solicitud y 4. deja la 'A' en el historial, en la misma transacción.
    //    Si algo falla antes del COMMIT, se deshace todo junto.
  });
}
```

Si M5 falla, la transacción se revierte completa: la reserva vuelve a `CONFIRMADA` y se responde `503` reintentable. La prueba de `tests/activacion.test.ts` lanza **10 activaciones simultáneas con `Promise.all`** y verifica que una sola gane y una sola solicitud se cree.

## 5. Idempotencia en la creación (RF-9.1 y RNF-09)

`backend/src/services/crearReserva.service.ts`

Si el frontend se corta la conexión después de crear la reserva y reintenta, no tiene que aparecer una reserva duplicada. Por eso el cliente manda una `claveIdempotencia` (UUID) y el servicio la consulta antes de insertar: misma clave con los mismos datos devuelve la reserva ya creada, y misma clave con datos distintos es un conflicto:

```ts
throw new AppError(409, 'CONFLICTO_IDEMPOTENCIA',
  'La clave de idempotencia ya fue utilizada con datos diferentes');
```

Hay además un caso de carrera que cubrimos en `tests/idempotencia.test.ts`: dos creaciones con la misma clave y el mismo cuerpo al mismo tiempo. La base tiene la clave con restricción única, el segundo `INSERT` explota, y el servicio rescata la reserva ganadora y la devuelve como si nada (el código de arriba hace el `buscarReservaPorClave` final).

## 6. Eventos hacia M8: post-commit, persistentes y deduplicables (RNF-10 y RNF-09)

`backend/src/db/pool.ts`, `backend/src/eventos/eventosReserva.ts` y `backend/src/eventos/publicador.ts`

Los siete hitos de la reserva (`RESERVA_CREADA`, `RESERVA_CONFIRMADA`, `RESERVA_MODIFICADA`, `RESERVA_CANCELADA`, `RESERVA_RECORDATORIO`, `RESERVA_ACTIVADA`, `RESERVA_VENCIDA`) salen por RabbitMQ hacia M8 en el exchange `movilidad.eventos` (topic, duradero), con el formato camelCase acordado en su catálogo: `eventoId`, `tipo`, `origen: 'M9'`, `destinatarios` con rol `CLIENTE` y `detalle` con origen, destino, fecha, zona horaria, tipo de vehículo, motivo e importe (`eventosReserva.ts`).

La decisión clave es **cuándo** se publica: al principio publicábamos dentro de la transacción, hasta que vimos que podíamos avisar "reserva confirmada" y después hacer `ROLLBACK` —el cliente recibía un aviso de algo que nunca existió—. Ahora cada transacción encola sus eventos y se publican recién después del `COMMIT`:

```ts
await cliente.query('COMMIT');
confirmada = true;
// ...
} finally {
  cliente.release();
  // Si hubo ROLLBACK, no se publica nada.
  if (confirmada && pendientes.size > 0) {
    setImmediate(() => {           // después del COMMIT y sin bloquear la respuesta HTTP
      for (const evento of eventos) void publicarEventoReserva(evento, EXCHANGE_M8)...
    });
  }
}
```

La publicación en sí (`publicador.ts`) usa un canal de confirmación, mensajes persistentes y `messageId = eventoId` para que M8 pueda descartar duplicados, con 3 reintentos y espera exponencial si el broker no responde. Si RabbitMQ está caído, la reserva se guarda igual y el `/health` pasa a `DEGRADADO`. También deduplicamos del lado de M9: dentro de una transacción, la clave es `reservaId + tipo`, porque una modificación escribe varias filas de historial pero debe generar un único `RESERVA_MODIFICADA`. Las pruebas están en `tests/publicacionPostCommit.test.ts`, `tests/publicador.test.ts` y `tests/eventosReserva.test.ts`.

## 7. Callback del despacho: CONFIRMADA o VENCIDA (RF-9.11)

`backend/src/controllers/despacho.controller.ts` y `backend/src/services/activarReserva.service.ts`

M5 avisa el resultado de la búsqueda en `POST /reservas/{id}/despacho` con `{ solicitud_id, resultado, fecha }`, donde `resultado` solo puede ser `CONFIRMADA` (asignó conductor) o `VENCIDA` (terminó sin disponibilidad). El controller valida el cuerpo y delega:

```ts
const RESULTADOS: string[] = ['CONFIRMADA', 'VENCIDA'];
// resultado debe ser CONFIRMADA o VENCIDA (400 si no)
const { reserva } = await registrarResultadoDespacho(id, { solicitudId, resultado, fecha });
```

Con `VENCIDA`, el servicio hace un `UPDATE` condicionado al estado `ACTIVADA` (`marcarVencidaSiActivada`), deja el historial con tipo `VENCIMIENTO` y actor `M5`, y el evento `reserva.vencida` sale post-commit. Como el cambio está condicionado por el estado, un aviso repetido de M5 no cambia nada la segunda vez: detectamos el duplicado por el estado de la reserva en lugar de guardar una clave de idempotencia extra. Está probado en `tests/despacho.test.ts`.

## 8. Cargo por cancelación tardía con Idempotency-Key (RF-9.7)

`backend/src/integraciones/m7Tarifas.ts`

Si la reserva estaba `CONFIRMADA` y faltan menos de 60 minutos, cancelar informa primero el cargo a M7. El problema clásico es que un reintento cobre dos veces; lo resolvimos mandando el id de la reserva como `Idempotency-Key` y tratando como "todo bien" las cuatro respuestas que significan que el cargo quedó resuelto:

```ts
export async function registrarCargoCancelacion(datos: DatosCargo): Promise<void> {
  const { status } = await llamarModulo({
    modulo: 'M7', metodo: 'POST',
    url: `${config.m7Url}/api/v1/cargos-cancelacion`,
    claveIdempotencia: datos.reservaId,     // un reintento no cobra dos veces
    cuerpo: { reserva_id: datos.reservaId, cliente_id: ..., metodo: METODO_CARGO, ... },
  });
  // 201: cargo nuevo. 200: ya se había pedido con la misma clave.
  // 409: la reserva ya tiene un cargo. 422: la regla de M7 no tiene cargo.
  if (![200, 201, 409, 422].includes(status)) throw respuestaInesperada(status);
}
```

Fijamos el umbral en `MINUTOS_SIN_CARGO = 60` y el método `tarjeta` según la opción por defecto de la tabla de acuerdos, para que sean configurables en un solo lugar. Está probado en `tests/m7Tarifas.test.ts` y en el flujo completo de cancelación de `tests/reservas.test.ts`.

## 9. Middlewares: trazabilidad, JWT y errores uniformes (RNF-14, RNF-12 y RNF-03)

`backend/src/middlewares/`

Los tres middlewares cortos resuelven tres cosas que la consigna pide explícitamente:

- **`requestId.ts`**: si el pedido trae `X-Request-Id` lo usa, si no genera un UUID, lo devuelve en la respuesta y lo deja guardado para que `httpCliente` lo reenvíe a los otros módulos. Así un pedido se sigue de punta a punta en los logs de todos los módulos (acordado con M2). Al terminar, escribe un log estructurado con nivel según el código de estado y lo reporta a OpenTelemetry.
- **`autenticacion.ts`**: verifica el JWT del usuario con `jose` (`jwtVerify`) contra las claves públicas del realm `ds-2026-realm`, controlando el emisor con `KEYCLOAK_ISSUER` (que en Docker puede ser distinto de la URL interna). Deja en `res.locals.identidad` el `sub` y los roles (`CLIENTE`/`OPERADOR`); sin token o con token inválido responde `401 NO_AUTENTICADO`, y sin el rol necesario `403 SIN_PERMISO`. La ruta del despacho acepta el rol `SERVICIO` o, específicamente, la cuenta `grupo-04` con el rol `solicitud-be` de M5 (es el primer chequeo del router de seguridad, antes de la autorización de usuarios).
- **`errores.ts`**: captura cualquier excepción y responde **siempre** el mismo formato `{ codigo, mensaje, detalle }` (RNF-03), con `ERROR_INTERNO` y sin detalles internos del stack si algo se nos escapó (RNF-19: no filtramos datos sensibles).

Están probados en `tests/requestId.test.ts`, `tests/autenticacion.test.ts` y `tests/errores.test.ts`.

## 10. Tareas automáticas: activar, recordar y vencer (RF-9.9, RF-9.8 y RF-9.11)

`backend/src/tareas/`

El ciclo de vida no puede depender de que alguien toque un botón, así que `index.ts` arranca tres tareas con `setInterval` (frecuencia `INTERVALO_TAREAS_SEG`):

- **`activacionAutomatica.ts`**: activa las reservas `CONFIRMADA` que les falta poco para el viaje (`ACTIVACION_ANTICIPACION_MIN = 30`). Reusa el mismo `activarReserva.service`, así que las activaciones automáticas y las manuales tienen exactamente la misma protección contra duplicados.
- **`recordatorios.ts`**: genera el recordatorio del cliente 60 minutos antes (`RECORDATORIO_ANTICIPACION_MIN = 60`) y lo marca en el historial para no enviarlo dos veces.
- **`vencimiento.ts`**: marca `VENCIDA` las reservas cuya fecha programada pasó sin activarse.

Están probadas en `tests/activacionAutomatica.test.ts`, `tests/recordatorios.test.ts`, `tests/tareaVencimiento.test.ts` y `tests/inicioActivacionAutomatica.test.ts`.

## 11. Cómo se prueba todo esto

- **Backend**: 35 archivos de prueba en `backend/tests/` con **238 pruebas** y **93,3 % de cobertura de líneas (92,25 % de sentencias)**; el mínimo del 90 % está declarado en `vitest.config.mts` y el CI no mergea por debajo. Corren contra un PostgreSQL efímero (`db-test` en `docker-compose.yml` con perfil `test`) que carga `db/schema.sql` al arrancar.
- **Frontend**: 5 pruebas End-to-End con Playwright (`frontend/e2e/`): ingreso, creación, reserva fuera de ventana, modificación y cancelación. Las 5 pasaron en la corrida final del 01/12, con el backend conectado a los módulos reales de M2, M4, M7 y M8 (hay una captura del reporte en `docs/demo.md`). Dentro de las E2E, los servicios de mapas externos (Nominatim, Photon y OSRM) se interceptan con `page.route` y responden con datos de prueba —son servicios de terceros y las pruebas no deben depender de ellos—, y el usuario y la clave de prueba llegan por variables de entorno (`E2E_USUARIO` / `E2E_CLAVE`), nunca en el código.
- **Carga**: `k6/reservas-load.js` quedó a cargo de DevOps (Grupo 03); midieron p95 = 490 ms con 100 usuarios y 0 % de errores, contra la meta de 2 s del RNF-16.

La idea detrás de la cobertura no era "llegar al número": después de quedar al límite con la primera suite, acordamos que **ningún PR se mergea si baja del 90 %**, y cada módulo nuevo de integración (caché, publicador, token de servicio, despacho) entró con sus pruebas incluidas.
