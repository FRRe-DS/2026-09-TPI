import { describe, it, expect } from 'vitest';
import { crearEventoReserva } from '../src/eventos/eventosReserva';
import type { Reserva } from '../src/models/reserva';
// Creamos una reserva ficticia para las pruebas.
const reservaPrueba: Reserva = {
    id: 'reserva-001',
    clienteId: 'cliente-001',
    origen: {
    direccion: 'UTN Resistencia',
    latitud: -27.45,
    longitud: -58.98,
},
destino: {
    direccion: 'Plaza 25 de Mayo',
    latitud: -27.46,
    longitud: -58.99,
},
    tipoVehiculo: 'AUTO',
    fechaHora: new Date('2026-12-05T15:00:00Z'),
    zonaHoraria: 'America/Argentina/Buenos_Aires',
    estado: 'CONFIRMADA',
    tarifaEstimada: 4500,
    motivoCancelacion: null,
    solicitudDespachoId: null,
    claveIdempotencia: null,
    creadaEn: new Date('2026-12-01T10:00:00Z'),
    modificadaEn: new Date('2026-12-01T10:00:00Z'),
};

describe('Eventos de reservas M9', () => {
it('debe generar un evento RESERVA_CREADA', () => {
    const evento = crearEventoReserva(
    'RESERVA_CREADA',
    reservaPrueba
    );

    expect(evento.tipo).toBe('RESERVA_CREADA');
    expect(evento.origen).toBe('M9');
    expect(evento.reservaId).toBe('reserva-001');
    expect(evento.eventoId).toBeDefined();
    expect(evento.ocurridoEn).toBeDefined();
});

it('debe identificar correctamente al destinatario', () => {
    const evento = crearEventoReserva(
    'RESERVA_CONFIRMADA',
    reservaPrueba
    );

    expect(evento.destinatarios).toEqual([
    {
        usuarioId: 'cliente-001',
        rol: 'CLIENTE',
    },
    ]);
});

it('debe generar un ID diferente para cada evento', () => {
    const evento1 = crearEventoReserva(
    'RESERVA_CREADA',
    reservaPrueba
    );

    const evento2 = crearEventoReserva(
    'RESERVA_CREADA',
    reservaPrueba
    );

    expect(evento1.eventoId).not.toBe(evento2.eventoId);
});
});