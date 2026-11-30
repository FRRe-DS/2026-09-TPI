import { config } from '../config/env';
import { pool } from '../db/pool';
import { listarReservasConfirmadasParaActivar } from '../repositories/reserva.repository';
import { activarReserva } from '../services/activarReserva.service';

// Evita que dos ejecuciones de la tarea se superpongan
// dentro de la misma instancia del backend.
let enEjecucion = false;

export async function ejecutarActivacionAutomatica(): Promise<void> {
if (enEjecucion) return;

enEjecucion = true;

try {
    const reservas = await listarReservasConfirmadasParaActivar(
    pool,
    config.activacionAnticipacionMin,
    );

    for (const reserva of reservas) {
        try {
        // Reutilizamos el servicio existente.
        // No duplicamos la activación ni las métricas.
        await activarReserva(reserva.id);
    } catch (error) {
        console.error(
            `No se pudo activar automáticamente la reserva ${reserva.id}:`,
            error,
        );
    }
    }
} catch (error) {
    console.error(
    'Error al consultar reservas para activación automática:',
    error,
    );
} finally {
    enEjecucion = false;
}
}

export function iniciarActivacionAutomatica(): NodeJS.Timeout {
  // Primera ejecución al iniciar la tarea.
void ejecutarActivacionAutomatica();

  // Las siguientes ejecuciones son periódicas.
return setInterval(() => {
    void ejecutarActivacionAutomatica();
  }, config.intervaloTareasSeg * 1000);
}