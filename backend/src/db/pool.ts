import { Pool, PoolClient } from 'pg';
import { config } from '../config/env';
import type { EventoReserva } from '../eventos/eventosReserva';
import { publicarEventoReserva } from '../eventos/publicador';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

export type Ejecutor = Pool | PoolClient;

// Exchange propuesto en el catálogo oficial de M8.
// Confirmar con Ramiro antes de integrar el PR.
const EXCHANGE_M8 = 'movilidad.eventos';

// Cada conexión tiene sus propios eventos pendientes.
const eventosPendientes = new WeakMap<
  PoolClient,
  Map<string, EventoReserva>
>();

export function agregarEventoPendiente(
  db: Ejecutor,
  evento: EventoReserva,
): void {
  const pendientes = eventosPendientes.get(db as PoolClient);

  // Solo se encolan eventos de transacciones administradas aquí.
  if (!pendientes) return;

  // Una modificación puede registrar varios campos en historial,
  // pero debe generar un único evento por reserva y tipo.
  const clave = `${evento.reservaId}:${evento.tipo}`;
  pendientes.set(clave, evento);
}

export async function transaccion<T>(
  trabajo: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const cliente = await pool.connect();
  const pendientes = new Map<string, EventoReserva>();

  eventosPendientes.set(cliente, pendientes);

  let confirmada = false;

  try {
    await cliente.query('BEGIN');

    const resultado = await trabajo(cliente);

    await cliente.query('COMMIT');
    confirmada = true;

    return resultado;
  } catch (error) {
    try {
      await cliente.query('ROLLBACK');
    } catch (errorRollback) {
      console.error('Error al revertir la transacción:', errorRollback);
    }

    throw error;
  } finally {
    eventosPendientes.delete(cliente);
    cliente.release();

    // Si hubo ROLLBACK, no se publica nada.
    if (confirmada && pendientes.size > 0) {
      const eventos = [...pendientes.values()];

      // Se inicia después del COMMIT y sin esperar a RabbitMQ.
      setImmediate(() => {
        for (const evento of eventos) {
          void publicarEventoReserva(evento, EXCHANGE_M8).catch(
            (error) => {
              console.error(
                `Error al publicar evento de reserva ${evento.reservaId}:`,
                error,
              );
            },
          );
        }
      });
    }
  }
}