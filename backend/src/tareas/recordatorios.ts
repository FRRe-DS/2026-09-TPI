
import { config } from '../config/env';
import { pool, transaccion } from '../db/pool';
import {
    existeRecordatorio,
    registrarHistorial,
} from '../repositories/historial.repository';
import {
    buscarReservaPorId,
    listarReservasConfirmadasParaActivar,
} from '../repositories/reserva.repository';

// Evita ejecuciones superpuestas dentro de este proceso.
let enEjecucion = false;

export async function ejecutarRecordatorios(): Promise<void> {
if (enEjecucion) return;

enEjecucion = true;

try {
    // Reutilizamos la consulta de reservas CONFIRMADAS próximas.
    const reservas = await listarReservasConfirmadasParaActivar(
        pool,
        config.recordatorioAnticipacionMin,
    );

    for (const candidata of reservas) {
    try {
        await transaccion(async (db) => {
          // Bloqueamos la reserva para evitar recordatorios duplicados.
        const reserva = await buscarReservaPorId(
            db,
            candidata.id,
            true,
        );

          // La reserva pudo cambiar de estado.
        if (!reserva || reserva.estado !== 'CONFIRMADA') {
            return;
        }

          // Comprobamos nuevamente la ventana de tiempo.
        const tiempoRestante =
            reserva.fechaHora.getTime() - Date.now();

        const anticipacionMs =
            config.recordatorioAnticipacionMin * 60_000;

        if (
            tiempoRestante < 0 ||
            tiempoRestante > anticipacionMs
        ) {
            return;
        }

          // Si ya se registró, no enviamos otro.
        const yaEnviado = await existeRecordatorio(
            db,
            reserva.id,
        );

        if (yaEnviado) return;

          // Se registra en historial con tipo R.
          // El evento queda pendiente para publicarse
          // después del COMMIT.
        await registrarHistorial(db, {
            reservaId: reserva.id,
            tipoCambio: 'RECORDATORIO',
            rolActor: 'SISTEMA',
            motivo: 'Recordatorio automático previo al viaje',
        });
        });
    } catch (error) {
        console.error(
            `Error al generar recordatorio de reserva ${candidata.id}:`,
            error,
        );
    }
    }
} catch (error) {
    console.error(
        'Error al consultar reservas para recordatorios:',
        error,
    );
} finally {
    enEjecucion = false;
}
}

export function iniciarRecordatorios(): NodeJS.Timeout {
  // Primera ejecución al iniciar la tarea.
void ejecutarRecordatorios();

  // Ejecuciones periódicas.
return setInterval(() => {
    void ejecutarRecordatorios();
  }, config.intervaloTareasSeg * 1000);
}