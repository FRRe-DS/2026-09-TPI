
import { describe, it, expect } from 'vitest';
import type { Reserva } from '../src/models/reserva';
import {
    crearEventoReserva,
    TIPOS_EVENTO_RESERVA,
} from '../src/eventos/eventosReserva';

// Creamos una reserva ficticia para las pruebas.
const reservaPrueba: Reserva = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    clienteId: '550e8400-e29b-41d4-a716-446655440001',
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

    // Prueba 1: generar un evento RESERVA_CREADA.
    it('debe generar un evento RESERVA_CREADA', () => {
        const evento = crearEventoReserva(
            'RESERVA_CREADA',
            reservaPrueba
        );

        expect(evento.tipo).toBe('RESERVA_CREADA');
        expect(evento.origen).toBe('M9');
        expect(evento.reservaId).toBe(reservaPrueba.id);
        expect(evento.eventoId).toBeDefined();
        expect(evento.ocurridoEn).toBeDefined();
    });

    // Pruebas 2 a 8: verificar los siete tipos de eventos.
    it.each(TIPOS_EVENTO_RESERVA)(
        'debe generar el evento %s con el formato de M8',
        (tipo) => {
            const evento = crearEventoReserva(
                tipo,
                reservaPrueba
            );

            expect(evento.tipo).toBe(tipo);
            expect(evento.origen).toBe('M9');
            expect(evento.reservaId).toBe(reservaPrueba.id);

            // Comprobamos el destinatario.
            expect(evento.destinatarios).toEqual([
                {
                    usuarioId: reservaPrueba.clienteId,
                    rol: 'CLIENTE',
                },
            ]);

            // Comprobamos los datos del viaje.
            expect(evento.detalle).toEqual({
                origen: reservaPrueba.origen.direccion,
                destino: reservaPrueba.destino.direccion,
                fechaProgramada: reservaPrueba.fechaHora.toISOString(),
                zonaHoraria: reservaPrueba.zonaHoraria,
                tipoVehiculo: reservaPrueba.tipoVehiculo,
                importe: {
                    monto: reservaPrueba.tarifaEstimada,
                    moneda: 'ARS',
                },
            });

            // Verificamos que eventoId sea un UUID v4.
            expect(evento.eventoId).toMatch(
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            );

            // Comprobamos la fecha del evento.
            expect(
                new Date(evento.ocurridoEn).toISOString()
            ).toBe(evento.ocurridoEn);
        }
    );

    // Prueba 9: identificar correctamente al destinatario.
    it('debe identificar correctamente al destinatario', () => {
        const evento = crearEventoReserva(
            'RESERVA_CONFIRMADA',
            reservaPrueba
        );

        expect(evento.destinatarios).toEqual([
            {
                usuarioId: reservaPrueba.clienteId,
                rol: 'CLIENTE',
            },
        ]);
    });

    // Prueba 10: cada evento debe tener un ID único.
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
