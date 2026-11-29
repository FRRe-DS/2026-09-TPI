
import { beforeEach, afterEach, afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/integraciones/tokenServicio', () => ({
  obtenerTokenServicio: vi.fn().mockResolvedValue('token-de-prueba'),
}));

import { config } from '../src/config/env';
import { pool } from '../src/db/pool';
import { listarReservasConfirmadasParaActivar } from '../src/repositories/reserva.repository';
import { ejecutarActivacionAutomatica } from '../src/tareas/activacionAutomatica';
import {
    limpiarBase,
    crearReservaDePrueba,
    cerrarBase,
} from './helpers';

// Simulamos las respuestas del M5 real.
const fetchSimulado = vi.fn();
const m5UrlOriginal = config.m5Url;

beforeEach(async () => {
await limpiarBase();

fetchSimulado.mockReset();
fetchSimulado.mockResolvedValue(
    new Response(
        JSON.stringify({ solicitud_id: 'sol-123' }),
    {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
    },
    ),
);

    vi.stubGlobal('fetch', fetchSimulado);
    config.m5Url = 'http://m5.test';
});

afterEach(() => {
    vi.unstubAllGlobals();
    config.m5Url = m5UrlOriginal;
});

afterAll(cerrarBase);

describe('Activación automática de reservas', () => {

it('selecciona solo las reservas CONFIRMADAS próximas', async () => {
    const minutos = config.activacionAnticipacionMin;

    const proxima = await crearReservaDePrueba(
        'CONFIRMADA',
        minutos / 120,
    );

    const lejana = await crearReservaDePrueba(
        'CONFIRMADA',
        (minutos + 60) / 60,
    );

    const pendiente = await crearReservaDePrueba(
        'PENDIENTE',
        minutos / 120,
    );

    const reservas = await listarReservasConfirmadasParaActivar(
        pool,
        minutos,
    );

    const ids = reservas.map((reserva) => reserva.id);

    expect(ids).toContain(proxima.id);
    expect(ids).not.toContain(lejana.id);
    expect(ids).not.toContain(pendiente.id);
});

it('no duplica activaciones si la tarea se ejecuta simultáneamente', async () => {
    const reserva = await crearReservaDePrueba(
        'CONFIRMADA',
        config.activacionAnticipacionMin / 120,
    );

    await Promise.all([
        ejecutarActivacionAutomatica(),
        ejecutarActivacionAutomatica(),
    ]);

    const { rows } = await pool.query(
        'SELECT estado FROM reserva WHERE id = $1',
        [reserva.id],
    );

    expect(rows[0].estado.trim()).toBe('A');

    // M5 debe haber recibido una sola solicitud.
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
});

it('activa una reserva una sola vez aunque la tarea se ejecute dos veces', async () => {
    const reserva = await crearReservaDePrueba(
        'CONFIRMADA',
        config.activacionAnticipacionMin / 120,
    );

    await ejecutarActivacionAutomatica();
    await ejecutarActivacionAutomatica();

    const { rows } = await pool.query(
        'SELECT estado FROM reserva WHERE id = $1',
        [reserva.id],
    );

    expect(rows[0].estado.trim()).toBe('A');

    // No debe enviar otra solicitud a M5.
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
});

});
