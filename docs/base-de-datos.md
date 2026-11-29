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

## Clientes de prueba (provisorios)

> **Estado actual:** Mientras se termina de coordinar el repositorio/servicio definitivo de M2 Clientes y Keycloak compartido, `db/seed.sql` utiliza los `sub` (UUID) provisorios definidos en `keycloak/realm-config/ds-2026-realm.json` para el entorno local.

| Usuario Keycloak | Rol | `sub` (`cliente_id` en M9) | Uso en `db/seed.sql` |
|---|---|---|---|
| `cliente1` | `CLIENTE` | `11111111-1111-4111-8111-111111111111` | 10 reservas de ejemplo (2 en cada estado: `P`, `C`, `A`, `X`, `V`) |
| `cliente2` | `CLIENTE` | `22222222-2222-4222-8222-222222222222` | 10 reservas de ejemplo (2 en cada estado: `P`, `C`, `A`, `X`, `V`) |
| `operador1` | `OPERADOR` | `33333333-3333-4333-8333-333333333333` | Acceso de operador para consultar y cancelar reservas (sin filas propias en `seed.sql`) |

*Nota de seguridad (RNF-19):* Las credenciales locales de desarrollo no se documentan en este archivo; se configuran en el realm local de Keycloak (`keycloak/realm-config/ds-2026-realm.json`) o en variables de entorno locales que no se suben al repositorio.

### Cómo actualizar cuando M2 confirme los clientes definitivos

Cuando M2 confirme los UUID reales (o se carguen clientes de prueba con estado `ACTIVO` y `BLOQUEADO` en M2), solo hace falta actualizar estos tres archivos:

1. `keycloak/realm-config/ds-2026-realm.json` (ajustar o agregar los `id`/`sub` reales).
2. `db/seed.sql` (reemplazar los `cliente_id` por los nuevos `sub`).
3. `docs/base-de-datos.md` (actualizar la tabla de clientes de prueba).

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
