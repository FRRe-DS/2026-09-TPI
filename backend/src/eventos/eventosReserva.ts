
import { randomUUID } from 'node:crypto';
import type { Reserva } from '../models/reserva';

// Los siete eventos de M9 que reconoce M8.
export const TIPOS_EVENTO_RESERVA = [
    'RESERVA_CONFIRMADA',
    'RESERVA_MODIFICADA',
    'RESERVA_CANCELADA',
    'RESERVA_RECORDATORIO',
    'RESERVA_ACTIVADA',
    'RESERVA_VENCIDA',
    'RESERVA_CREADA',
] as const;

export type TipoEventoReserva =
    (typeof TIPOS_EVENTO_RESERVA)[number];

// Estructura del mensaje que recibirá M8.
export interface EventoReserva {
    eventoId: string;
    tipo: TipoEventoReserva;
    origen: 'M9';
    ocurridoEn: string;
    reservaId: string;

    destinatarios: {
        usuarioId: string;
        rol: 'CLIENTE';
    }[];

    detalle: {
        origen: string;
        destino: string;
        fechaProgramada: string;
        zonaHoraria: string;
        tipoVehiculo: 'AUTO' | 'MOTO';
        motivo?: string;
        importe?: {
            monto: number;
            moneda: 'ARS';
        };
    };
}

// Construye un evento a partir de una reserva.
export function crearEventoReserva(
    tipo: TipoEventoReserva,
    reserva: Reserva,
    motivo?: string,
): EventoReserva {
return {
    eventoId: randomUUID(),
    tipo,
    origen: 'M9',
    ocurridoEn: new Date().toISOString(),
    reservaId: reserva.id,

    destinatarios: [
    {
    usuarioId: reserva.clienteId,
    rol: 'CLIENTE',
},
],
    detalle: {
        origen: reserva.origen.direccion,
        destino: reserva.destino.direccion,
        fechaProgramada: reserva.fechaHora.toISOString(),
        zonaHoraria: reserva.zonaHoraria,
        tipoVehiculo: reserva.tipoVehiculo,
        ...(motivo ? { motivo } : {}),
        ...(reserva.tarifaEstimada !== null
        ? {
            importe: {
            monto: reserva.tarifaEstimada,
            moneda: 'ARS',
            },
        }
        : {}),
    },
};
}
