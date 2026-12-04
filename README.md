# M9 — Reservas de Viajes

**Trabajo Práctico Integrador — Desarrollo de Software 2026**  
**Grupo 9**

## Descripción

El Módulo 9 (M9) forma parte de una plataforma de movilidad urbana y se encarga de gestionar reservas anticipadas de viajes en auto o moto.

Permite programar viajes para una fecha y hora determinadas, administrar las reservas y coordinar su activación con el módulo de despacho.

El sistema cuenta con una API REST, una base de datos propia y mecanismos de integración con los demás módulos de la plataforma.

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

## Funcionalidades

| Requerimiento | Descripción |
|---|---|
| RF-9.1 | Crear reservas indicando origen, destino, tipo de vehículo, fecha, hora y zona horaria. |
| RF-9.2 | Validar la anticipación mínima y máxima permitida. |
| RF-9.3 | Validar los datos de la reserva, la habilitación del cliente (M2) y las ubicaciones (M4). |
| RF-9.4 | Informar la tarifa estimada (M7) y las condiciones de la reserva. |
| RF-9.5 | Gestionar la confirmación de reservas. |
| RF-9.6 | Modificar y reprogramar reservas según las condiciones permitidas. |
| RF-9.7 | Cancelar reservas, registrar el motivo y solicitar el cargo por cancelación a M7 cuando corresponde. |
| RF-9.8 | Registrar y notificar recordatorios antes del viaje. |
| RF-9.9 | Activar reservas mediante el servicio de despacho (M5). |
| RF-9.10 | Evitar activaciones duplicadas mediante controles de concurrencia e idempotencia. |
| RF-9.11 | Vencer las reservas que no se activaron a tiempo o que M5 informa como vencidas. |
| RF-9.12 | Mantener un historial de cambios y transiciones de estado. |

## Tecnologías

| Tecnología | Uso |
|---|---|
| Node.js y TypeScript | Desarrollo del backend |
| Express | API REST |
| React y Vite | Frontend |
| Leaflet | Mapa para elegir origen y destino en el frontend |
| PostgreSQL | Base de datos |
| Supabase | Servicio de base de datos |
| Keycloak (compartido, M1) | Autenticación y autorización con tokens JWT |
| RabbitMQ | Publicación de eventos de reservas para M8 |
| Redis | Caché de las estimaciones de ruta de M4 |
| Docker y Docker Compose | Ejecución en contenedores |
| Vitest y Supertest | Pruebas automatizadas del backend |
| Playwright | Pruebas End-to-End del frontend |
| k6 | Prueba de carga |
| OpenTelemetry y Grafana | Métricas y observabilidad |
| GitHub Actions y Semgrep | Integración continua y análisis de seguridad |
| OpenAPI | Documentación de la API |
| Git y GitHub | Control de versiones |

## Arquitectura

El backend se organiza en capas para separar las responsabilidades del sistema:

- **Rutas y middlewares:** recepción de solicitudes HTTP, manejo de errores y trazabilidad mediante `X-Request-Id`.
- **Controladores:** procesamiento de solicitudes y generación de respuestas.
- **Servicios:** validaciones y reglas de negocio.
- **Integraciones:** comunicación con M2, M4, M5 y M7 por HTTP (con tiempo máximo y reintentos), caché en Redis y publicación de eventos en RabbitMQ.
- **Repositorios:** acceso y persistencia de datos en PostgreSQL, en transacciones cortas.

Además, tareas automáticas periódicas activan las reservas próximas, envían recordatorios y vencen las reservas que no se activaron.

### Integración con otros módulos

| Módulo | Integración |
|---|---|
| M1 — Identidad y Acceso | Autenticación y autorización mediante el Keycloak compartido, y token de servicio para llamar a otros módulos. |
| M2 — Clientes | Validación de la existencia y habilitación del cliente. |
| M4 — Ubicación y Disponibilidad | Validación de ubicaciones, distancia y tiempo estimado. |
| M5 — Solicitud y Despacho | Activación de reservas y solicitud de vehículos; M5 informa el resultado en `POST /reservas/{id}/despacho`. |
| M7 — Tarifas, Pagos y Liquidaciones | Consulta de tarifas estimadas y registro del cargo por cancelación. |
| M8 — Notificaciones, Documentos y Soporte | Eventos de reservas publicados en RabbitMQ (exchange `movilidad.eventos`). |

Las integraciones utilizan solicitudes HTTP y eventos asíncronos, según la operación. El detalle se encuentra en [docs/integracion-reservas.md](docs/integracion-reservas.md).

## Base de datos

El módulo utiliza PostgreSQL y dispone de dos tablas principales:

- **`reserva`:** almacena los datos del viaje programado, el cliente, las ubicaciones, la fecha y hora, el tipo de vehículo y el estado.
- **`historial_reserva`:** registra las modificaciones y transiciones de estado, incluyendo el tipo de cambio, los valores modificados, el actor y la fecha.

Las ubicaciones de origen y destino se almacenan en formato `JSONB`. El modelo contempla identificadores UUID, restricciones de integridad y claves de idempotencia.

## Estructura del proyecto

```text
2026-09-TPI/
├── .github/workflows/          # CI: pruebas, análisis de seguridad y publicación de la imagen
├── api/                        # Contrato OpenAPI
├── backend/                    # API REST (Node.js, Express, TypeScript)
├── db/                         # Esquema y datos iniciales
├── docs/                       # Documentación técnica
├── exposicion-clean-architecture/
├── frontend/                   # Interfaz web (React, Vite) y pruebas E2E
├── k6/                         # Prueba de carga
├── observability/              # Tablero de métricas
├── presentacion-m9/            # Presentación del módulo
├── .env.example
├── bitacora.md                 # Bitácora DevOps
├── docker-compose.yml          # Entorno local completo
├── docker-compose.k6.yml       # Entorno para la prueba de carga
├── docker-compose.otel.yml     # Entorno con OpenTelemetry y Grafana
└── README.md
```

## Instalación y ejecución

### Requisitos

- Node.js y npm.
- Docker y Docker Compose.
- PostgreSQL y los datos de conexión correspondientes.

### Configuración

Crear un archivo `.env` a partir de `.env.example` y completar las variables de entorno necesarias.

El archivo `.env` no debe incorporarse al repositorio.

### Ejecutar el backend

Desde la raíz del proyecto:

```bash
cd backend
npm install
npm run dev
```

El backend utiliza el puerto `3000` por defecto.

### Ejecutar el frontend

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

Esto levanta todo el entorno local en un solo comando:

| Servicio | Puerto(s) | Descripción |
|---|---|---|
| `api` | `3000` | Backend M9 |
| `frontend` | `5173` | Frontend React + Vite |
| `keycloak` | `8080` | Identidad y acceso (imagen compartida `ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest`, realm `ds-2026-realm`, client público `m9-front` con PKCE) |
| `rabbitmq` | `5672`, `15672` | Mensajería AMQP y consola de administración (`guest` / `guest`) |
| `redis` | `6379` | Caché para estimaciones de ruta |

#### Usuarios de prueba de Keycloak (realm compartido)

Definidos en `keycloak/realm-config/ds-2026-realm.json` del repositorio `lucasbarbagallo/2026-TPI-M1` y referenciados en `db/seed.sql` (ver [docs/base-de-datos.md](docs/base-de-datos.md)):

| Usuario | Rol | `sub` | Estado en M2 / Uso |
|---|---|---|---|
| `cliente2` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000002` | `ACTIVO` — usuario principal y datos en `db/seed.sql` |
| `cliente3` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000003` | `ACTIVO` — usuario adicional y datos en `db/seed.sql` |
| `cliente4` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000004` | `BLOQUEADO` — pruebas de rechazo en M2 |
| `operador1` | `OPERADOR` | `0be00000-0000-4000-8000-000000000001` | Acceso de operador para consultar, cancelar y activar |

Las contraseñas de desarrollo no se documentan aquí (RNF-19): se consultan directamente en el realm del repositorio `lucasbarbagallo/2026-TPI-M1`. `cliente1` queda sin perfil en M2 (`404`) a propósito y no se usa en `db/seed.sql`.

En Docker Compose, el servicio `api` toma por defecto los nombres de red internos (`redis://redis:6379`, `amqp://rabbitmq:5672`, `http://keycloak:8080` con `KEYCLOAK_ISSUER=http://localhost:8080/realms/ds-2026-realm` y `FRONT_URL=http://localhost:5173`), y `frontend` inicia con `VITE_USE_MOCK=false`, todo configurable mediante variables de entorno.

Consola de administración de Keycloak: `http://localhost:8080` (por defecto `admin` / `admin`, configurable con `KEYCLOAK_ADMIN` y `KEYCLOAK_ADMIN_PASSWORD`).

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
| GET | `/reservas/{id}/historial` | Consultar el historial de una reserva. |
| POST | `/reservas/{id}/despacho` | Recibir el resultado de la activación informado por M5. |
| GET | `/health` | Consultar el estado del servicio. |

La especificación de parámetros, esquemas, respuestas y códigos de error se encuentra en `api/openapi.yaml`.

## Pruebas

El backend utiliza Vitest y Supertest para las pruebas automatizadas. La cobertura mínima exigida es del 90 % de las líneas.

Para ejecutarlas:

```bash
cd backend
npm test
```

Las pruebas requieren la configuración del entorno y de los servicios correspondientes.

Las pruebas End-to-End del frontend utilizan Playwright y recorren el ingreso, la creación, el rechazo fuera de ventana, la modificación y la cancelación de una reserva:

```bash
cd frontend
npm run e2e
```

La prueba de carga con k6 se ejecuta con `docker compose -f docker-compose.k6.yml --profile run run --rm k6` (ver `bitacora.md`). Para ver métricas en Grafana se usa `docker compose -f docker-compose.otel.yml up` (Grafana en `http://localhost:3005`).

### Integración continua

GitHub Actions ejecuta tres flujos:

- **Pruebas** (`pruebas.yml`), en cada pull request y en cada push a `main`: pruebas del backend con PostgreSQL y control de cobertura.
- **Análisis y frontend** (`ci-sast.yml`), en los pull requests a `main`: análisis de seguridad con Semgrep, lint y build del frontend.
- **Imagen Docker** (`docker-publish.yml`), al hacer push a `main`: publicación de la imagen en GitHub Container Registry.

## Documentación

| Archivo | Contenido |
|---|---|
| `docs/decisiones.md` | Justificación de las tecnologías seleccionadas. |
| `docs/arquitectura/` | Diagramas de contexto, capas y secuencia. |
| `api/openapi.yaml` | Contrato de la API REST. |
| `docs/catalogo_eventos.md` | Eventos publicados para otros módulos. |
| `docs/integracion-reservas.md` | Configuración e integración con M1, M2, M4, M5, M7 y M8. |
| `docs/base-de-datos.md` | Modelo de datos y datos iniciales. |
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

**Integrantes:**
- Mariano Del Valle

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

**Integrante:**
- Lara Wolman
- Valentina Maciel

**Responsabilidades:**
- Desarrollo de la interfaz web con React.
- Implementación del formulario de reservas.
- Visualización y gestión de las reservas.
- Conexión de la interfaz con los endpoints del backend.
