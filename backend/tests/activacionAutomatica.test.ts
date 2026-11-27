
import { beforeEach, afterAll, describe, expect, it } from 'vitest';
import { config } from '../src/config/env';
import { pool } from '../src/db/pool';
import { listarReservasConfirmadasParaActivar } from '../src/repositories/reserva.repository';
import { ejecutarActivacionAutomatica } from '../src/tareas/activacionAutomatica';
import {
solicitudesDeReserva,
reiniciarStubM5,
} from '../src/stubs/m5Despacho.stub';
import {
    limpiarBase,
    crearReservaDePrueba,
    cerrarBase,
} from './helpers';

beforeEach(async () => {
    await limpiarBase();
    reiniciarStubM5();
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

  // Intentamos ejecutar la tarea dos veces al mismo tiempo.
await Promise.all([
    ejecutarActivacionAutomatica(),
    ejecutarActivacionAutomatica(),
]);

const { rows } = await pool.query(
    'SELECT estado FROM reserva WHERE id = $1',
    [reserva.id],
);

  // La reserva debe quedar activada.
expect(rows[0].estado.trim()).toBe('A');

  // M5 debe haber recibido una sola solicitud.
expect(solicitudesDeReserva(reserva.id)).toHaveLength(1);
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
    expect(solicitudesDeReserva(reserva.id)).toHaveLength(1);
});
});
