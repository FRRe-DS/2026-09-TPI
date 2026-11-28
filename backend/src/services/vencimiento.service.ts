import { transaccion } from '../db/pool';
import { registrarHistorial } from '../repositories/historial.repository';
import { marcarReservasVencidas } from '../repositories/reserva.repository';

// Pasa a VENCIDA las reservas cuya hora ya pasó y deja el historial en la misma transacción.
// Devuelve cuántas venció.
export async function vencerReservasPasadas(): Promise<number> {
  return transaccion(async (db) => {
    const vencidas = await marcarReservasVencidas(db);
    for (const { reserva, estadoAnterior } of vencidas) {
      await registrarHistorial(db, {
        reservaId: reserva.id,
        tipoCambio: 'VENCIMIENTO',
        campoModificado: 'estado',
        valorAnterior: estadoAnterior,
        valorNuevo: 'VENCIDA',
        actorId: 'cron_sistema',
        rolActor: 'SISTEMA',
        motivo: 'La fecha y hora de la reserva pasó sin activarse',
      });
    }
    return vencidas.length;
  });
}