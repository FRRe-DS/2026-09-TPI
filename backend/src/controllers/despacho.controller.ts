import { NextFunction, Request, Response } from 'express';
import { errores } from '../errors/AppError';
import { registrarResultadoDespacho, ResultadoDespacho } from '../services/activarReserva.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESULTADOS: string[] = ['CONFIRMADA', 'VENCIDA'];

// POST /reservas/:id/despacho: lo llama M5 con { solicitud_id, resultado, fecha }.
export async function despachoReservaCtrl(req: Request, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    if (!UUID.test(id)) throw errores.noEncontrada(id);

    const cuerpo = (req.body ?? {}) as Record<string, unknown>;
    const problemas: string[] = [];
    if (typeof cuerpo.solicitud_id !== 'string' || cuerpo.solicitud_id.trim() === '') {
      problemas.push('solicitud_id es obligatorio');
    }
    if (typeof cuerpo.resultado !== 'string' || !RESULTADOS.includes(cuerpo.resultado)) {
      problemas.push('resultado debe ser CONFIRMADA o VENCIDA');
    }
    const fecha = typeof cuerpo.fecha === 'string' ? new Date(cuerpo.fecha) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) {
      problemas.push('fecha debe ser una fecha ISO 8601 válida');
    }
    if (problemas.length > 0) throw errores.datosInvalidos(problemas);

    const { reserva } = await registrarResultadoDespacho(id, {
      solicitudId: cuerpo.solicitud_id as string,
      resultado: cuerpo.resultado as ResultadoDespacho,
      fecha: fecha as Date,
    });
    res.status(200).json(reserva);
  } catch (error) {
    next(error);
  }
}