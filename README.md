# M9 — Reservas de Viajes

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9**

## Descripción

El Módulo 9 (M9) forma parte de una plataforma de movilidad urbana y se encarga de gestionar reservas anticipadas de viajes en auto o moto.

Permite programar viajes para una fecha y hora determinadas, administrar las reservas y coordinar su activación con el módulo de despacho.

El sistema cuenta con una API REST, una base de datos propia, tareas automáticas (activación, recordatorios y vencimiento), publicación de eventos en RabbitMQ y mecanismos de integración con los demás módulos de la plataforma.

## Integrantes — Grupo 9

- Marco Maiocchi
- Ramiro Escobar
- Valentina Maciel
- Mariano Del Valle González
- Irina Medera
- Bianca Gómez Báez
- Valentino Cabás
- Oriana Aguilar
- Lara Wolman

## Estado final de los requerimientos

### Requerimientos funcionales (RF-9)

| Requerimiento | Descripción | Estado |
|---|---|---|
| RF-9.1 | Crear reservas indicando origen, destino, tipo de vehículo, fecha, hora y zona horaria. | Lista |
| RF-9.2 | Validar la anticipación mínima y máxima permitida. | Lista (60 min a 30 días, configurable por entorno) |
| RF-9.3 | Validar los datos de la reserva y la habilitación del cliente. | Lista (habilitación con M2; cobertura y geocodificación con M4) |
| RF-9.4 | Estimación de tarifa y condiciones de confirmación, modificación y cancelación. | Lista (estimación con M7; condiciones devueltas al crear) |
| RF-9.5 | Gestionar la confirmación de reservas. | Lista (confirmación automática; si falla, la reserva queda PENDIENTE y se reintenta) |
| RF-9.6 | Modificar y reprogramar reservas según las condiciones permitidas. | Lista (rechaza cambios fuera de la ventana temporal con 422) |
| RF-9.7 | Cancelar reservas y registrar el motivo. | Lista (motivo obligatorio; cargo en M7 si la reserva está CONFIRMADA y faltan menos de 60 min) |
| RF-9.8 | Recordatorios previos configurables. | Lista (cliente, 60 min antes del viaje, un único envío; al conductor no aplica, decisión documentada en [docs/decisiones.md](docs/decisiones.md)) |
| RF-9.9 | Activar reservas mediante el servicio de despacho. | Lista (automática 30 min antes y manual con `POST /reservas/{id}/activar`) |
| RF-9.10 | Evitar activaciones duplicadas mediante controles de concurrencia e idempotencia. | Lista (UPDATE condicional por estado + UNIQUE en `solicitud_despacho_id` + idempotencia en M5) |
| RF-9.11 | Registrar vencimiento y falta de disponibilidad. | Lista (tarea de vencimiento y callback de M5 `POST /reservas/{id}/despacho` con `VENCIDA`) |
| RF-9.12 | Mantener un historial de cambios y transiciones de estado. | Lista (CREACION, CONFIRMACION, MODIFICACION, CANCELACION, ACTIVACION, VENCIMIENTO y RECORDATORIO) |

### Requerimientos no funcionales (RNF)

| Requerimiento | Cómo lo cumple M9 | Estado |
|---|---|---|
| RNF-01 | Node.js 24, Express y TypeScript, justificados en [docs/decisiones.md](docs/decisiones.md). | Lista |
| RNF-02 | Arquitectura modular: nueve servicios con límites y responsabilidades explícitos; M9 es un proceso único organizado en capas (rutas, controladores, servicios, repositorios). | Lista |
| RNF-03 | Contrato OpenAPI (`api/openapi.yaml`, publicado en `/docs`), catálogo de eventos sincronizado y errores uniformes `{ codigo, mensaje, detalle }`. | Lista |
| RNF-04 | Imágenes OCI: `backend/Dockerfile` multi-etapa y stack completo en `docker-compose.yml`. | Lista |
| RNF-05 | PostgreSQL propio (tablas `reserva` e `historial_reserva`); nunca consulta tablas de otros módulos. | Lista |
| RNF-06 | Configuración y secretos por variables de entorno (`.env.example` como plantilla; `.env` fuera del repositorio). | Lista |
| RNF-07 | 35 archivos de prueba, 238 pruebas y 93,3 % de cobertura de líneas (92,25 % de sentencias); el CI exige un mínimo de 90 %. | Lista |
| RNF-08 | Activación única ante concurrencia (prueba con 10 activaciones simultáneas). | Lista |
| RNF-09 | Idempotencia de creación (`clave_idempotencia`) e identificación de eventos para deduplicación (`messageId = eventoId`). | Lista |
| RNF-10 | Eventos hacia M8 por RabbitMQ, exchange `movilidad.eventos`, claves `reserva.*`. | Lista |
| RNF-11 | Redis como caché de estimaciones de ruta (TTL 300 s) con degradación silenciosa. | Lista |
| RNF-12 | Keycloak: JWT de usuario (cliente `m9-front` con PKCE) y token de servicio (`grupo-09`, client_credentials). | Lista |
| RNF-13 | Presupuesto de 3 s por llamada a otros módulos, hasta 2 reintentos solo en operaciones idempotentes, `503` explícito. | Lista |
| RNF-14 | `X-Request-Id` en cada pedido, logs estructurados y correlación con OpenTelemetry. | Lista |
| RNF-15 | Frontend React con estados de espera, error y éxito; pruebas E2E con Playwright (`frontend/e2e/`). | Lista |
| RNF-16 | Meta: p95 < 2 s con 100 usuarios. DevOps (Grupo 03) midió p95 = 490 ms con 100 usuarios y 0 % de errores (con los otros módulos simulados); con 500 usuarios el p95 fue de 3,2 s, punto de saturación del entorno local. | Lista |
| RNF-17 | GitHub Actions: pruebas y cobertura (`pruebas.yml`), SAST con Semgrep y build de frontend (`ci-sast.yml`), publicación de imagen en GHCR (`docker-publish.yml`). | Lista |
| RNF-18 | Entorno local con `docker compose up` y configuración de dependencias mediante variables de entorno. | Lista |
| RNF-19 | Sin datos sensibles en logs ni URLs; historial no destructivo y auditable. | Lista |
| RNF-20 | README, diagramas, contratos y decisiones mantenidos junto con el código. | Lista |

## Tecnologías

| Tecnología | Uso |
|---|---|
| Node.js y TypeScript | Desarrollo del backend |
| Express | API REST |
| React y Vite | Frontend |
| Leaflet | Mapa para elegir origen y destino en el frontend |
| PostgreSQL | Base de datos |
| Supabase | Servicio de base de datos |
| Keycloak | Identidad y acceso (realm compartido de la cohorte) |
| RabbitMQ | Mensajería asíncrona de eventos hacia M8 |
| Redis | Caché de estimaciones de ruta de M4 |
| Docker y Docker Compose | Ejecución en contenedores |
| Vitest y Supertest | Pruebas automatizadas del backend |
| Playwright | Pruebas End-to-End del frontend |
| k6 | Pruebas de carga (equipo DevOps) |
| OpenTelemetry y Grafana | Métricas y observabilidad (equipo DevOps) |
| GitHub Actions y Semgrep | Integración continua y análisis de seguridad |
| OpenAPI | Documentación de la API |
| Git y GitHub | Control de versiones |

## Arquitectura

El backend se organiza en capas para separar las responsabilidades del sistema:

- **Rutas y middlewares:** recepción de solicitudes HTTP, manejo de errores, autenticación JWT y trazabilidad mediante `X-Request-Id`.
- **Controladores:** procesamiento de solicitudes y generación de respuestas.
- **Servicios:** validaciones, reglas de negocio y comunicación con otros módulos.
- **Integraciones:** clientes HTTP por módulo (M2, M4, M5, M7) con token de servicio, timeouts y reintentos (`backend/src/integraciones/`), y caché de rutas en Redis.
- **Eventos:** construcción y publicación post-commit de los eventos hacia M8 (`backend/src/eventos/`).
- **Tareas automáticas:** activación, recordatorios y vencimiento (`backend/src/tareas/`).
- **Repositorios:** acceso y persistencia de datos en PostgreSQL.

Los diagramas de contexto, capas y secuencia están en [docs/arquitectura/arquitectura.md](docs/arquitectura/arquitectura.md).

### Integración con otros módulos

| Módulo | Integración |
|---|---|
| M1 — Identidad y Acceso | Autenticación JWT y token de servicio (Keycloak compartido). |
| M2 — Clientes | Validación de la existencia y habilitación del cliente. |
| M4 — Ubicación y Disponibilidad | Geocodificación (texto a coordenadas) y estimación de ruta, con caché en Redis. |
| M5 — Solicitud y Despacho | M9 pide la solicitud de despacho al activar; M5 avisa el resultado en `POST /reservas/{id}/despacho`. |
| M7 — Tarifas, Pagos y Liquidaciones | Tarifa estimada y cargo por cancelación tardía. |
| M8 — Notificaciones, Documentos y Soporte | Eventos de la reserva por RabbitMQ (exchange `movilidad.eventos`). |

Las integraciones utilizan solicitudes HTTP y eventos asíncronos, según la operación. El detalle de configuración e integración está en [docs/integracion-reservas.md](docs/integracion-reservas.md); los endpoints, payloads y routing keys se describen en [docs/catalogo_eventos.md](docs/catalogo_eventos.md).

## Base de datos

El módulo utiliza PostgreSQL y dispone de dos tablas principales:

- **`reserva`:** almacena los datos del viaje programado, el cliente, las ubicaciones, la fecha y hora, el tipo de vehículo y el estado (`P` pendiente, `C` confirmada, `A` activada, `X` cancelada, `V` vencida).
- **`historial_reserva`:** registra las modificaciones y transiciones de estado, incluyendo el tipo de cambio, los valores modificados, el actor y la fecha.

Las ubicaciones de origen y destino se almacenan en formato `JSONB`. El modelo contempla identificadores UUID, restricciones de integridad y claves de idempotencia. Ver [docs/base-de-datos.md](docs/base-de-datos.md).

## Estructura del proyecto

```text
2026-09-TPI/
├── .github/workflows/        # CI: pruebas, SAST, build de frontend, imagen GHCR
├── api/                      # Contrato OpenAPI (openapi.yaml)
├── backend/
│   ├── src/
│   │   ├── config/           # Variables de entorno
│   │   ├── controllers/      # Capa HTTP
│   │   ├── db/               # Pool PostgreSQL y publicación post-commit
│   │   ├── docs/             # Swagger UI (/docs)
│   │   ├── errors/           # Errores de dominio (AppError)
│   │   ├── eventos/          # Tipos de evento y publicador RabbitMQ
│   │   ├── integraciones/    # Clientes M2, M4, M5, M7, cache, httpCliente, tokenServicio
│   │   ├── middlewares/      # requestId, autenticación, errores
│   │   ├── models/           # Dominio de reserva
│   │   ├── repositories/     # SQL (reserva, historial)
│   │   ├── routes/           # reservas, health
│   │   ├── services/         # Casos de uso
│   │   ├── tareas/           # Activación, recordatorios, vencimiento
│   │   ├── telemetry/        # OpenTelemetry (métricas y SDK)
│   │   └── utils/            # actor, logger
│   └── tests/                # Pruebas automatizadas
├── db/                       # schema.sql, seed.sql, migrations/
├── docs/                     # decisiones, catálogo de eventos, arquitectura, demo
├── exposicion-clean-architecture/
├── frontend/                 # React + Vite + Leaflet + E2E Playwright
├── k6/                       # Script de pruebas de carga
├── observability/            # Dashboard Grafana
├── presentacion-m9/          # Presentación del módulo
├── bitacora.md               # Bitácora del equipo de DevOps
├── .env.example
├── docker-compose.yml        # Entorno local M9
├── docker-compose.k6.yml      # Entorno para pruebas de carga
├── docker-compose.otel.yml    # Entorno con OpenTelemetry y Grafana
└── README.md
```

## Instalación y ejecución

### Requisitos

- Docker y Docker Compose (recomendado).
- Node.js y npm (para desarrollo sin Docker).
- PostgreSQL y los datos de conexión correspondientes.

### Configuración

Crear un archivo `.env` a partir de `.env.example` y completar las variables de entorno necesarias.

El archivo `.env` no debe incorporarse al repositorio.

### Ejecutar el backend sin Docker

Desde la raíz del proyecto:

```bash
cd backend
npm install
npm run dev
```

El backend utiliza el puerto `3000` por defecto.

### Ejecutar el frontend sin Docker

Desde la raíz del proyecto:

```bash
cd frontend
npm install
npm run dev
```

El frontend utiliza el puerto `5173` por defecto.

### Ejecutar con Docker

Desde la raíz del proyecto:

```bash
docker compose up --build
```

Esto levanta el entorno local de M9 en un solo comando. Para los flujos integrados se requiere configurar PostgreSQL y los servicios de otros módulos correspondientes.

| Servicio | Puerto(s) | Descripción |
|---|---|---|
| `api` | `3000` | Backend M9 |
| `frontend` | `5173` | Frontend React + Vite |
| `keycloak` | `8080` | Identidad y acceso (imagen compartida `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest`, realm `ds-2026-realm`, client público `m9-front` con PKCE) |
| `rabbitmq` | `5672`, `15672` | Mensajería AMQP y consola de administración (`guest` / `guest`) |
| `redis` | `6379` | Caché para estimaciones de ruta |

#### Usuarios de prueba de Keycloak (realm compartido)

Definidos en `keycloak/realm-config/ds-2026-realm.json` del repositorio compartido de la cohorte (`lucasbarbagallo/2026-TPI-M1`) y referenciados en `db/seed.sql` (ver [docs/base-de-datos.md](docs/base-de-datos.md)):

| Usuario | Rol | `sub` | Estado en M2 / Uso |
|---|---|---|---|
| `cliente2` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000002` | `ACTIVO` — usuario principal y datos en `db/seed.sql` |
| `cliente3` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000003` | `ACTIVO` — usuario adicional y datos en `db/seed.sql` |
| `cliente4` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000004` | `BLOQUEADO` — pruebas de rechazo en M2 |
| `operador1` | `OPERADOR` | `0be00000-0000-4000-8000-000000000001` | Consultar, cancelar y activar cualquier reserva |

Las contraseñas de desarrollo no se documentan acá (RNF-19): se consultan directamente en el realm del repositorio `lucasbarbagallo/2026-TPI-M1`. `cliente1` queda sin perfil en M2 (`404`) a propósito y no se usa en `db/seed.sql`.

En Docker Compose, el servicio `api` toma por defecto los nombres de red internos (`redis://redis:6379`, `amqp://rabbitmq:5672`, `http://keycloak:8080` con `KEYCLOAK_ISSUER=http://localhost:8080/realms/ds-2026-realm` y `FRONT_URL=http://localhost:5173`), y `frontend` inicia con `VITE_USE_MOCK=false`, todo configurable mediante variables de entorno.

Consola de administración de Keycloak: `http://localhost:8080` (credenciales locales configurables con `KEYCLOAK_ADMIN` y `KEYCLOAK_ADMIN_PASSWORD`).

## API REST

Las rutas contempladas para la gestión de reservas son (todas las de `/reservas` requieren un token del Keycloak compartido):

| Método | Endpoint | Descripción |
|---|---|---|
| POST | `/reservas` | Crear una reserva. |
| GET | `/reservas/{id}` | Consultar una reserva por su identificador. |
| GET | `/reservas?clienteId={clienteId}` | Consultar las reservas de un cliente. |
| PATCH | `/reservas/{id}` | Modificar o reprogramar una reserva. |
| POST | `/reservas/{id}/cancelar` | Cancelar una reserva. |
| POST | `/reservas/{id}/activar` | Activar una reserva. |
| POST | `/reservas/{id}/despacho` | Aviso de M5 con el resultado del despacho (`CONFIRMADA` / `VENCIDA`). |
| GET | `/reservas/{id}/historial` | Consultar el historial de una reserva. |
| GET | `/health` | Estado del servicio y de sus dependencias. |

`GET /health` verifica PostgreSQL, RabbitMQ y Redis (máximo 1,5 s por chequeo): responde `200` con `estado: "OK"` si las tres están `UP`, `200` con `estado: "DEGRADADO"` si PostgreSQL está `UP` pero cae RabbitMQ o Redis, y `503` con `estado: "ERROR"` si cae PostgreSQL.

La especificación de parámetros, esquemas, respuestas y códigos de error se encuentra en [api/openapi.yaml](api/openapi.yaml) y en Swagger UI (`http://localhost:3000/docs`).

## Pruebas

El backend utiliza Vitest y Supertest para las pruebas automatizadas. Según los resultados de la entrega final, la suite tiene 35 archivos de prueba, 238 pruebas y un 93,3 % de cobertura de líneas (92,25 % de sentencias); el CI exige un mínimo de 90 %.

Para ejecutarlas:

```bash
docker compose --profile test up -d db-test
cd backend
npm test
```

Para generar el informe de cobertura, desde `backend/`:

```bash
npm run test:cov
```

Las pruebas requieren la configuración del entorno y de los servicios correspondientes.

El frontend incluye pruebas End-to-End con Playwright (`frontend/e2e/`): ingreso, creación, reserva fuera de ventana, modificación y cancelación. Las 5 pruebas pasaron en la corrida final reportada del 01/12, con el backend conectado a los módulos reales de M2, M4, M7 y M8; los servicios de mapas externos (Nominatim, Photon y OSRM) se responden con datos de prueba dentro de las E2E, y el usuario y la clave de prueba se pasan por variables de entorno (`E2E_USUARIO` / `E2E_CLAVE`). Ver [docs/demo.md](docs/demo.md).

Desde la raíz del proyecto, con el entorno configurado:

```bash
cd frontend
npm run e2e
```

Las pruebas de carga del recorrido crítico (`k6/reservas-load.js`) quedaron a cargo del equipo DevOps (Grupo 03) con la meta acordada (**RNF-16**): p95 < 2 s con 100 usuarios concurrentes. El resultado medido fue **p95 = 490 ms con 100 usuarios y 0 % de errores**, ejecutando M9 real con los demás módulos simulados; la corrida de 500 usuarios (p95 = 3,2 s) documentó el punto de saturación del entorno local.

```bash
docker compose -f docker-compose.k6.yml --profile run run --rm k6
```

Ver [bitacora.md](bitacora.md).

### Integración continua

GitHub Actions ejecuta tres flujos:

- **Pruebas** (`pruebas.yml`), en cada pull request y en cada push a `main`: pruebas del backend con PostgreSQL y control de cobertura.
- **Análisis y frontend** (`ci-sast.yml`), en los pull requests a `main`: análisis de seguridad con Semgrep, lint y build del frontend.
- **Imagen Docker** (`docker-publish.yml`), al hacer push a `main`: publicación de la imagen en GitHub Container Registry.

## Observabilidad

- Métricas de negocio: reservas creadas, activaciones (duración incluida), modificaciones y cancelaciones (`backend/src/telemetry/`).
- Trazas y logs correlacionados por `X-Request-Id` exportados por OTLP; dashboard versionado en `observability/m9-dashboard.json`.
- Stack local: `docker compose -f docker-compose.otel.yml up` (Grafana en `http://localhost:3005`).

## Documentación

| Archivo | Contenido |
|---|---|
| [Documentacion_M9_Grupo9.pdf](docs/Documentacion_M9_Grupo9.pdf) | Informe final del módulo M9. |
| `docs/decisiones.md` | Justificación de las tecnologías y decisiones (Keycloak compartido, RabbitMQ, Redis, timeouts, performance). |
| `docs/arquitectura/` | Diagramas de contexto, capas y secuencia. |
| `docs/catalogo_eventos.md` | Eventos `reserva.*`, transporte y contratos entre módulos. |
| `docs/demo.md` | Guion de la demo final. |
| `docs/base-de-datos.md` | Esquema, migraciones y datos de prueba. |
| `docs/integracion-reservas.md` | Configuración e integraciones con M1, M2, M4, M5, M7 y M8, callback de M5, eventos, tareas, historial y errores de la API. |
| `docs/explicacion-codigo.md` | Fragmentos del código comentados que evidencian los RNF y las decisiones. |
| `api/openapi.yaml` | Contrato de la API REST. |
| `db/` | Esquema y archivos de base de datos. |
| `bitacora.md` | Bitácora DevOps: CI, contenedores, carga y observabilidad. |
| `presentacion-m9/` | Presentación del módulo M9 ([ver en línea](https://m9-presentacion.vercel.app)). |

## Control de versiones

El proyecto utiliza Git y GitHub para el control de versiones y el trabajo colaborativo. El código se encuentra en el repositorio del Grupo 9 de la organización FRRe-DS.

## Organización del trabajo por bloques

Para organizar el desarrollo del Módulo 9, el equipo se dividió en cuatro bloques de trabajo, distribuyendo las responsabilidades entre los integrantes.

### Bloque 1 — Análisis y documentación inicial

**Integrantes:**
- Marco Maiocchi
- Ramiro Escobar

**Responsabilidades:**
- Análisis de los requerimientos del módulo.
- Definición de las funcionalidades de reservas anticipadas.
- Documentación general del proyecto y decisiones técnicas.
- Organización de los contratos e integraciones con otros módulos.

### Bloque 2 — Backend y lógica de negocio

**Integrante:**
- Mariano Del Valle González

**Responsabilidades:**
- Desarrollo de los servicios y endpoints de la API REST.
- Implementación de las validaciones y reglas de negocio.
- Gestión de los estados de las reservas.
- Comunicación entre el backend y la base de datos.

### Bloque 3 — Base de datos e integraciones

**Integrantes:**
- Irina Medera
- Bianca Gómez Báez
- Valentino Cabás
- Oriana Aguilar

**Responsabilidades:**
- Diseño y configuración de la base de datos.
- Persistencia de reservas e historial de cambios.
- Desarrollo de las integraciones y simulaciones de otros módulos.
- Pruebas de funcionamiento y manejo de errores.

### Bloque 4 — Frontend e interfaz de usuario

**Integrantes:**
- Lara Wolman
- Valentina Maciel

**Responsabilidades:**
- Desarrollo de la interfaz web con React.
- Implementación del formulario de reservas.
- Visualización y gestión de las reservas.
- Conexión de la interfaz con los endpoints del backend.
