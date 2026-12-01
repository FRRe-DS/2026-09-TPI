# Base de datos — M9 Reservas de Viajes

Documentación del esquema PostgreSQL, migraciones, datos semilla y usuarios de prueba de M9.

## Tablas principales (`db/schema.sql`)

| Tabla | Descripción |
|---|---|
| `public.reserva` | Almacena las reservas programadas (`id`, `cliente_id`, `origen` y `destino` en `jsonb`, `tipo_vehiculo`, `fecha_hora`, `zona_horaria`, `estado`, `tarifa_estimada`, `motivo_cancelacion`, `solicitud_despacho_id`, `clave_idempotencia`, `creada_en`, `modificada_en`). |
| `public.historial_reserva` | Auditoría no destructiva de creación, confirmaciones, modificaciones, cancelaciones, activaciones, vencimientos y recordatorios (`tipo_cambio`, `campo_modificado`, `valor_anterior`, `valor_nuevo`, `actor_id`, `rol_actor`, `motivo`, `fecha_cambio`). |

### Códigos almacenados en la base

- **Estados de `reserva` (`chk_reserva_estado`):** `P` (PENDIENTE), `C` (CONFIRMADA), `A` (ACTIVADA), `X` (CANCELADA), `V` (VENCIDA).
- **Tipos de vehículo (`chk_reserva_tipo_vehiculo`):** `A` (AUTO), `M` (MOTO).
- **Tipos de cambio en `historial_reserva` (`chk_historial_tipo_cambio`):** `C` (CREACION), `Y` (CONFIRMACION), `M` (MODIFICACION), `X` (CANCELACION), `A` (ACTIVACION), `V` (VENCIMIENTO), `R` (RECORDATORIO).
- **Roles de actor (`chk_historial_rol_actor`):** `C` (CLIENTE), `O` (OPERADOR), `S` (SISTEMA).

## Migraciones (`db/migrations/`)

`db/schema.sql` contiene la definición completa para bases nuevas (incluyendo la utilizada por el CI). Para bases existentes (como Supabase), se aplican en orden:

1. `001_historial_desde_backend.sql`: elimina el trigger `trg_reserva_historial_aut` para evitar duplicar filas ahora que el backend registra el historial dentro de la misma transacción.
2. `002_activada_puede_vencer.sql`: actualiza `fn_validar_transiciones_reserva()` para habilitar la transición `A -> V` (ACTIVADA a VENCIDA).
3. `003_historial_recordatorio.sql`: actualiza `chk_historial_tipo_cambio` para habilitar el código `'R'` (recordatorio enviado, RF-9.8 / RF-9.12).

## Clientes de prueba (realm compartido)

> **Estado actual:** El entorno utiliza la imagen del Keycloak compartido (`ghcr.io/lucasbarbagallo/2026-tpi-m1/keycloak:latest`), cuyo realm está definido en `keycloak/realm-config/ds-2026-realm.json` del repositorio `lucasbarbagallo/2026-TPI-M1`.

| Usuario Keycloak | Rol | `sub` (`cliente_id` en M9) | Estado en M2 / Uso |
|---|---|---|---|
| `cliente2` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000002` | `ACTIVO` en M2 — 10 reservas de ejemplo en `db/seed.sql` (2 en cada estado: `P`, `C`, `A`, `X`, `V`) |
| `cliente3` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000003` | `ACTIVO` en M2 — 10 reservas de ejemplo en `db/seed.sql` (2 en cada estado: `P`, `C`, `A`, `X`, `V`) |
| `cliente4` | `CLIENTE` | `c1e00000-0000-4000-8000-000000000004` | `BLOQUEADO` en M2 — pruebas de rechazo por cliente bloqueado |
| `operador1` | `OPERADOR` | `0be00000-0000-4000-8000-000000000001` | Acceso de operador para consultar, cancelar y activar reservas (sin filas propias en `seed.sql`) |

- `cliente1` (`c1e00000-0000-4000-8000-000000000001`) queda intencionalmente sin perfil en M2 (`404`) y no se usa en `db/seed.sql`.
- Antes de probar contra M2 levantado, ejecutar `node scripts/precargar-clientes.mjs` en el repositorio de M2 (según `docs/probar-m2.md`).

*Nota de seguridad (RNF-19):* Las credenciales de desarrollo no se documentan en este repositorio; están definidas en `keycloak/realm-config/ds-2026-realm.json` del repositorio `lucasbarbagallo/2026-TPI-M1`.

## Comandos útiles (entorno local)

Levantar la base local de pruebas (puerto `5433`, sin tocar Supabase):

```bash
docker compose --profile test up -d db-test
```

Cargar esquema y datos de prueba sobre una base PostgreSQL vacía:

```bash
psql "$TEST_DATABASE_URL" -f db/schema.sql
psql "$TEST_DATABASE_URL" -f db/seed.sql
```
