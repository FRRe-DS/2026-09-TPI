# Arquitectura y Diseño del Módulo 9 (Reservas de Viajes)

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9 — Módulo 9: Reservas de Viajes**

En este documento se presenta el diseño arquitectónico del Módulo 9 tanto en su relación con los demás servicios de la plataforma (diagrama de contexto) como en su organización interna por capas y el comportamiento detallado de sus operaciones principales mediante diagramas de secuencia.

Los diagramas de este documento están escritos en **Mermaid** para que GitHub los renderice directamente en el repositorio. Además, la carpeta `docs/arquitectura/` conserva las imágenes `.png` exportadas (diagrama de contexto, de capas y las tres secuencias) y el archivo editable `diagramas_arquitectura_m9.drawio.xml` con los cinco diagramas en pestañas separadas, listos para abrir y editar en [draw.io / diagrams.net](https://app.diagrams.net/).

## 1. Diagrama de Contexto e Integración entre Módulos

El Módulo 9 actúa como el servicio encargado de administrar las reservas programadas para fechas y horarios futuros. Para cumplir con la separación de responsabilidades (**RNF-02**) y la propiedad exclusiva de los datos (**RNF-05**), nuestro módulo guarda únicamente la información de las reservas y su historial, colaborando con los demás módulos a través de dos mecanismos bien diferenciados:

- **Comunicación síncrona mediante API REST** cuando necesita un dato indispensable para continuar con una operación: validar quién realiza la petición (Keycloak, realm compartido de la cohorte), verificar que el cliente esté habilitado (M2), comprobar cobertura y obtener distancia y ETA (M4, con caché Redis), pedir la tarifa estimada (M7) y ordenar la creación de la solicitud de viaje (M5) al activar la reserva.
- **Comunicación asíncrona mediante eventos** cuando solo necesita informar un suceso: publica los siete hitos de la reserva en el exchange `movilidad.eventos` (claves `reserva.*`) para que M8 notifique al cliente, sin bloquear la operación.

La entrega se ejecuta **completamente en local con Docker Compose** (**RNF-18**); para publicar la misma solución en la nube solo cambian las variables de entorno.

```mermaid
flowchart LR
    Cliente["Cliente / Operador"]
    Front["Frontend React + Leaflet<br/>client m9-front (PKCE)"]
    API["Backend M9 — Reservas<br/>Node.js + TypeScript + Express"]

    subgraph Plataforma["Plataforma de movilidad (módulos de otros grupos)"]
        M1["Keycloak<br/>realm ds-2026-realm compartido<br/>(2026-TPI-M1)"]
        M2["M2 — Clientes<br/>estado de cuenta"]
        M4["M4 — Ubicación y Disponibilidad<br/>geocodificación, cobertura, ETA"]
        M5["M5 — Solicitud y Despacho<br/>solicitudes desde reserva"]
        M7["M7 — Tarifas y Pagos<br/>estimaciones y cargos"]
        M8["M8 — Notificaciones y Soporte<br/>consumidor de reserva.*"]
    end

    subgraph Infraestructura["Infraestructura local (Docker Compose)"]
        Rabbit["RabbitMQ<br/>exchange movilidad.eventos"]
        Redis["Redis<br/>caché de rutas TTL 300 s"]
    end

    DB[("PostgreSQL<br/>Supabase<br/>reserva + historial_reserva")]

    Cliente -->|HTTPS| Front
    Front -->|"JWT del usuario"| API
    API -->|"valida JWT (iss)"| M1
    API -->|"token de servicio grupo-09"| M2
    API --> M4
    API -->|"POST solicitudes/desde-reserva"| M5
    API --> M7
    API -->|SQL| DB
    M4 -.->|"estimaciones cacheadas"| Redis
    API -->|"publica reserva.* post-commit"| Rabbit
    Rabbit -->|entrega eventos| M8
    M5 -.->|"POST /reservas/id/despacho<br/>CONFIRMADA / VENCIDA"| API
    M8 -.->|"GET /reservas/id (soporte)"| API
```

## 2. Diagrama de Capas del Servicio (Backend M9)

Hacia el interior del servicio, el código del backend (`backend/src/`) sigue la arquitectura en capas vista en clase para separar las responsabilidades y facilitar el mantenimiento.

En el nivel superior, las *Rutas y Middlewares* (`src/routes/` y `src/middlewares/`: `requestId.ts`, `autenticacion.ts` y `errores.ts`) reciben las peticiones del frontend en React con Leaflet, de Swagger UI (`/docs`) o de otros módulos, validan el JWT contra Keycloak, asignan el identificador de correlación `X-Request-Id` (**RNF-14**) y devuelven siempre el formato de error uniforme (`{ codigo, mensaje, detalle }`). Los *Controladores* (`src/controllers/`: `crearConsultar.controller.ts`, `modificarCancelar.controller.ts`, `activar.controller.ts` y `despacho.controller.ts`) extraen los datos de la petición y delegan a la capa correspondiente, sin lógica de negocio ni SQL.

En el centro, la *Capa de Servicios* (`src/services/`) concentra las reglas de negocio organizadas por caso de uso: creación e idempotencia (`crearReserva.service.ts`), confirmación (`confirmarReserva.service.ts`), reprogramación, cancelación e historial (`modificarCancelar.service.ts`), activación única y resultado de M5 (`activarReserva.service.ts`), vencimiento (`vencimiento.service.ts`) y reglas compartidas (`reserva.validaciones.ts`: ventana de anticipación, habilitación, ubicaciones y tarifa). Para hablar con el resto de la plataforma apoya en los *clientes de integración* (`src/integraciones/`): `m2Clientes`, `m4Ubicacion`, `m7Tarifas`, `m5Despacho`, el cliente HTTP común (`httpCliente.ts`), el token de servicio (`tokenServicio.ts`) y la caché Redis (`cache.ts`). Las tareas automáticas (`src/tareas/`) completan el ciclo de vida sin intervención humana: activación 30 minutos antes (`activacionAutomatica.ts`), recordatorio 60 minutos antes (`recordatorios.ts`) y vencimiento (`vencimiento.ts`).

Finalmente, la *Capa de Repositorios* (`src/repositories/`: `reserva.repository.ts` e `historial.repository.ts`) concentra todo el SQL y el manejo de transacciones con `pg`, contra PostgreSQL en Supabase (o el contenedor `db-test` en las pruebas automatizadas). La publicación de eventos queda encapsulada en `src/eventos/` y en `pool.ts`: cada transacción encola sus eventos y los publica recién después del `COMMIT`.

```mermaid
flowchart TD
    HTTP["Rutas y middlewares<br/>autenticación JWT · X-Request-Id · errores { codigo, mensaje, detalle }"]
    CTRL["Controladores<br/>crearConsultar · modificarCancelar · activar · despacho"]
    SERV["Servicios<br/>crearReserva · confirmarReserva · modificarCancelar · activarReserva · vencimiento · reserva.validaciones"]
    INT["Integraciones<br/>m2Clientes · m4Ubicacion · m7Tarifas · m5Despacho · httpCliente · tokenServicio · cache"]
    TAREAS["Tareas automáticas<br/>activacionAutomatica · recordatorios · vencimiento"]
    REPO["Repositorios<br/>reserva.repository · historial.repository"]
    EVENTOS["Eventos<br/>eventosReserva · publicador (post-commit)"]
    DB[("PostgreSQL")]
    RABBIT[("RabbitMQ movilidad.eventos")]
    M(["M2 · M4 · M5 · M7 · Keycloak"])

    HTTP --> CTRL --> SERV
    SERV --> INT --> M
    SERV --> REPO --> DB
    REPO --> EVENTOS --> RABBIT
    TAREAS --> SERV
```

## 3. Diagramas de Secuencia de los Flujos Principales

### 3.1. Crear y Confirmar una Reserva (`POST /reservas`)

Cuando un cliente solicita programar un viaje futuro (**RF-9.1**), envía los datos del traslado junto con una `claveIdempotencia` en formato UUID. El servicio `crearReserva.service.ts` verifica primero en la base de datos si esa clave ya fue procesada previamente: si existe con los mismos datos devuelve la reserva ya creada (`200 OK`), y si fue usada con datos distintos rechaza el pedido (`409 Conflict`).

Si es una solicitud nueva, el servicio comprueba mediante `reserva.validaciones.ts` que la fecha solicitada sea futura y se encuentre dentro de la ventana de anticipación configurada en el archivo `.env` (entre 60 minutos y 30 días, según **RF-9.2**). Superado ese control, valida con *M2* que el cliente esté habilitado (**RF-9.3**), resuelve las coordenadas con la geocodificación de *M4* si el origen o el destino fueron enviados como texto (y consulta a *M4* que ambos puntos sean distintos y estén dentro de la zona de cobertura, obteniendo distancia y duración estimada, con caché Redis de 300 s), y le pide a *M7* el cálculo de la tarifa estimada (**RF-9.4**).

Con toda la información validada, ejecuta una primera transacción SQL donde inserta la reserva en estado `PENDIENTE` y registra el evento de creación (`CREACION`) en `historial_reserva`; al confirmarse esa transacción se publica `reserva.creada`. A continuación, invoca a `confirmarReserva.service.ts`, que en una segunda transacción actualiza el estado a `CONFIRMADA` de forma condicional (**RF-9.5**) e inserta el registro de confirmación en `historial_reserva` (**RF-9.12**); al confirmarse se publica `reserva.confirmada`. Si la confirmación falla por algún inconveniente transitorio, la reserva igualmente se conserva en estado `PENDIENTE` y la respuesta lo informa.

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente
    participant F as Frontend React
    participant A as API M9
    participant DB as PostgreSQL
    participant M2 as M2 Clientes
    participant M4 as M4 Ubicación
    participant M7 as M7 Tarifas
    participant R as RabbitMQ (movilidad.eventos)

    C->>F: completa el formulario y envía
    F->>A: POST /reservas (JWT + claveIdempotencia)
    A->>A: valida JWT y formato del cuerpo (400 si es inválido)
    A->>DB: buscarReservaPorClave(claveIdempotencia)
    alt la clave ya existe
        A-->>F: mismos datos → 200 con la reserva existente<br/>datos distintos → 409 CONFLICTO_IDEMPOTENCIA
    else clave nueva
        A->>A: validarVentana (entre 60 min y 30 días → 422 si no)
        A->>M2: GET /clientes/{id}/estado-cuenta
        M2-->>A: ACTIVO (o 422 CLIENTE_NO_HABILITADO)
        A->>M4: geocodificación (si viene texto) + estimación de ruta
        M4-->>A: distanciaKm y duracionMin (caché Redis 300 s)
        A->>M7: POST /tarifas/estimaciones
        M7-->>A: tarifa estimada (desglose.total)
        A->>DB: TX1: INSERT reserva PENDIENTE + historial CREACION → COMMIT
        A->>R: publica reserva.creada (post-commit)
        A->>DB: TX2: UPDATE condicional PENDIENTE→CONFIRMADA + historial CONFIRMACION → COMMIT
        A->>R: publica reserva.confirmada (post-commit)
        A-->>F: 201 Created + tarifa y condiciones
    end
    Note over A,DB: si TX2 falla, la reserva queda PENDIENTE y se informa en la respuesta (no se pierde)
```

### 3.2. Cancelar una Reserva (`POST /reservas/{id}/cancelar`)

Para cancelar una reserva (**RF-9.7**), el cliente o un operador autorizado envía la solicitud indicando un `motivo` obligatorio de al menos 3 caracteres. El servicio `modificarCancelar.service.ts` lee primero la reserva sin bloquearla para decidir si es editable (`PENDIENTE` o `CONFIRMADA`); si ya está `ACTIVADA`, `CANCELADA` o `VENCIDA`, responde `409 Conflict`, cumpliendo la regla de negocio que impide cancelar un viaje que ya pasó a despacho o que finalizó su ciclo.

Si la reserva estaba `CONFIRMADA` y faltan menos de 60 minutos para el viaje, antes de cancelar le informa el cargo a *M7* (`POST cargos-cancelacion`, con `Idempotency-Key = reservaId` para que un reintento no cobre dos veces); si M7 no responde, la cancelación no se ejecuta (`503`) y se puede reintentar. Después, una transacción corta cancela con un `UPDATE` condicionado por el estado, guarda el motivo en `motivo_cancelacion` e inserta en la misma transacción el registro inmutable en `historial_reserva` (**RF-9.12**). Confirmada la transacción, se publica `reserva.cancelada` hacia *M8* y se responde `200 OK`.

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente / Operador
    participant F as Frontend React
    participant A as API M9
    participant M7 as M7 Tarifas
    participant DB as PostgreSQL
    participant R as RabbitMQ (movilidad.eventos)

    C->>F: botón "Cancelar" + motivo
    F->>A: POST /reservas/{id}/cancelar { motivo }
    A->>A: motivo obligatorio (≥ 3 caracteres → 400 si falta)
    A->>DB: lee la reserva SIN bloquear
    alt estado ACTIVADA / CANCELADA / VENCIDA
        A-->>F: 409 Conflict (no se puede cancelar)
    else estado PENDIENTE / CONFIRMADA
        opt CONFIRMADA y faltan menos de 60 min para el viaje
            A->>M7: POST /cargos-cancelacion (Idempotency-Key = reservaId)
            M7-->>A: 201 cargo nuevo · 200/409/422 ya gestionado (sin error)
            Note over A,M7: si M7 no responde → 503 y la cancelación no se ejecuta
        end
        A->>DB: TX: UPDATE condicional → CANCELADA + motivo + historial CANCELACION → COMMIT
        A->>R: publica reserva.cancelada (post-commit)
        A-->>F: 200 OK con la reserva cancelada
    end
```

### 3.3. Activar una Reserva y Protección ante Concurrencia (`POST /reservas/{id}/activar`)

Al llegar el momento programado para el viaje, el Módulo 9 debe activar la reserva y pedirle a *M5 (Solicitud y Despacho)* que busque un conductor (**RF-9.9**). La activación se dispara de forma automática 30 minutos antes (`activacionAutomatica.ts`) o manualmente por el endpoint. Aquí surge el riesgo de que dos procesos o un reintento automático disparen la activación de la misma reserva al mismo tiempo, lo que podría enviar dos vehículos al mismo cliente.

Para garantizar que una reserva origine como máximo una solicitud de despacho (**RF-9.10** y **RNF-08**), `activarReserva.service.ts` ejecuta dentro de una transacción la operación atómica `tomarReservaParaActivar`: `UPDATE reserva SET estado = 'A' WHERE id = $1 AND estado = 'C' RETURNING *`. Con dos peticiones simultáneas, el motor serializa la fila: el **Proceso 1** encuentra la reserva en `CONFIRMADA`, la cambia a `ACTIVADA` y continúa para llamar una sola vez a *M5* (`crearSolicitudDespacho`, idempotente por `reserva_id`); cuando PostgreSQL evalúa el `UPDATE` del **Proceso 2**, la condición `WHERE estado = 'C'` ya no se cumple, así que recibe cero filas, no llama a M5 y responde `409 Conflict`. El ganador guarda el `solicitud_despacho_id` (protegido además por una restricción `UNIQUE`), registra el cambio en `historial_reserva` (**RF-9.12**), confirma la transacción y responde `200 OK`. Si M5 falla, la transacción se deshace completa: la reserva vuelve a `CONFIRMADA` y se responde `503`, reintentable.

Luego, M5 informa el resultado de la búsqueda por el callback `POST /reservas/{id}/despacho`: con `CONFIRMADA` la reserva continúa `ACTIVADA` (conductor asignado); con `VENCIDA` (**RF-9.11**) un `UPDATE` condicionado la marca como `VENCIDA`, deja el historial con actor `M5` y se publica `reserva.vencida` para que M8 avise al cliente. Un aviso repetido se detecta por el estado y no cambia nada.

```mermaid
sequenceDiagram
    autonumber
    participant P1 as Proceso 1 (ganador)
    participant P2 as Proceso 2 (perdedor)
    participant A as API M9
    participant DB as PostgreSQL
    participant M5 as M5 Despacho
    participant R as RabbitMQ (movilidad.eventos)

    par petición concurrente 1
        P1->>A: POST /reservas/{id}/activar
        A->>DB: TX: UPDATE ... WHERE estado='C' → ACTIVADA
        DB-->>A: 1 fila (ganó el "cartel")
        A->>M5: POST /solicitudes/desde-reserva (idempotente por reserva_id)
        M5-->>A: solicitud_id
        A->>DB: guarda solicitud_despacho_id (UNIQUE) + historial ACTIVACION → COMMIT
        A->>R: publica reserva.activada (post-commit)
        A-->>P1: 200 OK
    and petición concurrente 2
        P2->>A: POST /reservas/{id}/activar
        A->>DB: TX: UPDATE ... WHERE estado='C' → 0 filas
        DB-->>A: null (la reserva ya está ACTIVADA)
        A-->>P2: 409 Conflict (sin llamar a M5)
    end

    alt M5 no pudo crear la solicitud
        A->>DB: ROLLBACK (vuelve a CONFIRMADA)
        A-->>P1: 503 SERVICIO_NO_DISPONIBLE (reintentable)
    end

    Note over A,R: más tarde, M5 informa el resultado de la búsqueda
    M5->>A: POST /reservas/{id}/despacho { solicitud_id, resultado, fecha }
    alt resultado VENCIDA (sin conductores)
        A->>DB: TX: UPDATE condicional ACTIVADA→VENCIDA + historial VENCIMIENTO (actor M5) → COMMIT
        A->>R: publica reserva.vencida (post-commit)
    else resultado CONFIRMADA
        Note over A: la reserva sigue ACTIVADA con el conductor asignado
    end
    A-->>M5: 200 OK
```
