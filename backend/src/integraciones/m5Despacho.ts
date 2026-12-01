import { config } from '../config/env';
import { errores } from '../errors/AppError';
import { Reserva } from '../models/reserva';
import { llamarModulo } from './httpCliente';

// Le pide a M5 (Grupo 4) que cree la solicitud de despacho de una reserva.
// El reserva_id funciona como clave de idempotencia: si M5 ya lo tenía, contesta 200
// con el mismo solicitud_id y eso NO es un error.
export async function crearSolicitudDespacho(reserva: Reserva): Promise<{ solicitudId: string }> {
  if (!config.m5Url) {
    throw errores.servicioNoDisponible('M5_URL no está configurada');
  }

  const cuerpo: Record<string, unknown> = {
    reserva_id: reserva.id,
    cliente_id: reserva.clienteId,
    origen_latitud: reserva.origen.latitud,
    origen_longitud: reserva.origen.longitud,
    destino_latitud: reserva.destino.latitud,
    destino_longitud: reserva.destino.longitud,
    tipo_vehiculo: reserva.tipoVehiculo,
  };
  if (reserva.tarifaEstimada !== null) {
    cuerpo.tarifa_estimada = { moneda: 'ARS', total_estimado: Number(reserva.tarifaEstimada) };
  }

  const { status, datos } = await llamarModulo<{ solicitud_id?: unknown }>({
    modulo: 'M5',
    metodo: 'POST',
    url: `${config.m5Url.replace(/\/+$/, '')}/solicitudes/desde-reserva`,
    cuerpo,
  });

  if (status === 200 || status === 201) {
    const solicitudId = datos?.solicitud_id;
    if (typeof solicitudId !== 'string' || solicitudId === '') {
      throw errores.servicioNoDisponible('M5 respondió sin solicitud_id');
    }
    return { solicitudId };
  }

  if (status === 409) {
    // M5 ya tiene una solicitud para esta reserva con otro cliente u otro trayecto.
    // Reintentar no lo arregla: los datos no coinciden.
    throw errores.conflicto('M5 ya tiene una solicitud para esta reserva con otros datos', {
      modulo: 'M5',
      status,
      respuesta: datos,
    });
  }

  if (status === 422) {
    throw errores.reglaIncumplida('M5 rechazó la activación: la cuenta del cliente no está habilitada', {
      modulo: 'M5',
      status,
      respuesta: datos,
    });
  }

  if (status === 400) {
    throw errores.reglaIncumplida('M5 rechazó los datos de la solicitud de despacho', {
      modulo: 'M5',
      status,
      respuesta: datos,
    });
  }

  // Cualquier otra respuesta (401, 403, 404...) no es un problema de los datos:
  // se trata como "M5 no disponible", la reserva queda CONFIRMADA y se puede reintentar.
  throw errores.servicioNoDisponible(`M5 respondió con un estado inesperado (${status})`);
}