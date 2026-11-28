import { transaccion } from '../db/pool';
import { AppError, errores } from '../errors/AppError';
import { crearSolicitudDespacho } from '../integraciones/m5Despacho';
import { Reserva } from '../models/reserva';
import { registrarHistorial } from '../repositories/historial.repository';
import {
  buscarReservaPorId,
  guardarSolicitudDespacho,
  marcarVencidaSiActivada,
  tomarReservaParaActivar,
} from '../repositories/reserva.repository';
import {
  reservasActivacionDuracionHistogram,
  reservasActivacionesCounter,
} from '../telemetry/metrics';

// Activa una reserva CONFIRMADA y le pide a M5 UNA sola solicitud de despacho.
export async function activarReserva(id: string): Promise<Reserva> {
  return transaccion(async (db) => {
    // 1. El "cartel": solo un pedido logra pasar de CONFIRMADA a ACTIVADA.
    const activada = await tomarReservaParaActivar(db, id);

    if (!activada) {
      // Perdió: averiguamos por qué para responder bien.
      const actual = await buscarReservaPorId(db, id);
      if (!actual) throw errores.noEncontrada(id);
      throw errores.conflicto(`La reserva está ${actual.estado} y no se puede activar`, {
        estado: actual.estado,
      });
    }

    // 2. Solo el ganador llega hasta acá: llama a M5 una vez.
    const inicioActivacion = Date.now();
    let solicitudId: string;
    try {
      ({ solicitudId } = await crearSolicitudDespacho(activada));
      reservasActivacionesCounter.add(1, { resultado: 'confirmada' });
      reservasActivacionDuracionHistogram.record(Date.now() - inicioActivacion, { resultado: 'confirmada' });
        } catch (error) {
      reservasActivacionesCounter.add(1, { resultado: 'error' });
      reservasActivacionDuracionHistogram.record(Date.now() - inicioActivacion, { resultado: 'error' });
      // Al fallar, la transacción se deshace y la reserva vuelve a CONFIRMADA.
      // Si M5 rechazó los datos (422) o no está disponible (503), el error se informa tal cual.
      if (error instanceof AppError) throw error;
      throw errores.servicioNoDisponible(
        'M5 no pudo crear la solicitud de despacho. La reserva sigue CONFIRMADA y se puede reintentar.',
      );
    }

    // 3. Guarda el id de la solicitud en la reserva.
    const final = await guardarSolicitudDespacho(db, id, solicitudId);

    // 4. RF-9.12: deja la 'A' en el historial, en la misma transacción.
    //    Si algo falla antes del COMMIT, se deshace todo junto (estado, solicitud e historial).
    await registrarHistorial(db, {
      reservaId: id, tipoCambio: 'ACTIVACION', campoModificado: 'estado',
      valorAnterior: 'CONFIRMADA', valorNuevo: 'ACTIVADA', rolActor: 'SISTEMA',
      motivo: `Solicitud de despacho ${solicitudId}`,
    });
    return final ?? activada;
  });
}
export type ResultadoDespacho = 'CONFIRMADA' | 'VENCIDA';

export interface AvisoDespacho {
  solicitudId: string;
  resultado: ResultadoDespacho;
  fecha: Date;
}

// M5 avisa cómo terminó la búsqueda de conductor (POST /reservas/{id}/despacho).
// - CONFIRMADA: asignó conductor; la reserva sigue ACTIVADA.
// - VENCIDA: no hubo disponibilidad; la reserva pasa a VENCIDA con su historial.
// Un aviso repetido se detecta por el estado y no cambia nada ni suma a la métrica.
export async function registrarResultadoDespacho(
  id: string,
  aviso: AvisoDespacho,
): Promise<{ reserva: Reserva; repetido: boolean }> {
  const resultado = await transaccion(async (db) => {
    const reserva = await buscarReservaPorId(db, id);
    if (!reserva) throw errores.noEncontrada(id);

    if (reserva.solicitudDespachoId !== aviso.solicitudId) {
      throw errores.conflicto('El solicitud_id no corresponde a esta reserva', {
        solicitudId: aviso.solicitudId,
      });
    }

    if (aviso.resultado === 'CONFIRMADA') {
      if (reserva.estado !== 'ACTIVADA') {
        throw errores.conflicto(`La reserva está ${reserva.estado} y no puede quedar confirmada por M5`, {
          estado: reserva.estado,
        });
      }
      return { reserva, repetido: false };
    }

    // VENCIDA: el UPDATE condicionado hace que solo el primer aviso cambie algo.
    const vencida = await marcarVencidaSiActivada(db, id);
    if (vencida) {
      await registrarHistorial(db, {
        reservaId: id,
        tipoCambio: 'VENCIMIENTO',
        campoModificado: 'estado',
        valorAnterior: 'ACTIVADA',
        valorNuevo: 'VENCIDA',
        actorId: 'M5',
        rolActor: 'SISTEMA',
        motivo: `M5 informó que no hubo conductores disponibles (solicitud ${aviso.solicitudId}, ${aviso.fecha.toISOString()})`,
      });
      return { reserva: vencida, repetido: false };
    }

    // No se pudo vencer: o el aviso ya había llegado, o la reserva está en otro estado.
    const actual = await buscarReservaPorId(db, id);
    if (actual?.estado === 'VENCIDA') return { reserva: actual, repetido: true };
    throw errores.conflicto(`La reserva está ${actual?.estado ?? 'inexistente'} y no puede vencer por aviso de M5`, {
      estado: actual?.estado,
    });
  });

  if (!resultado.repetido) {
    reservasActivacionesCounter.add(1, {
      resultado: aviso.resultado === 'CONFIRMADA' ? 'asignada' : 'vencida',
    });
  }
  return resultado;
}