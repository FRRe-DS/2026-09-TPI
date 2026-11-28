
import {
    beforeEach,
    afterAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

// Simulamos RabbitMQ para probar sin depender del broker.
vi.mock('../src/eventos/publicador', () => ({
    publicarEventoReserva: vi.fn().mockResolvedValue(undefined),
}));

import { config } from '../src/config/env';
import { pool } from '../src/db/pool';
import { publicarEventoReserva } from '../src/eventos/publicador';
import { ejecutarRecordatorios } from '../src/tareas/recordatorios';
import { listarHistorial } from '../src/repositories/historial.repository';
import {
    limpiarBase,
    crearReservaDePrueba,
    cerrarBase,
} from './helpers';

beforeEach(async () => {
    await limpiarBase();
    vi.clearAllMocks();
});

afterAll(cerrarBase);

describe('Recordatorios automáticos', () => {
it('registra y publica un recordatorio para una reserva próxima', async () => {
    const reserva = await crearReservaDePrueba(
        'CONFIRMADA',
        config.recordatorioAnticipacionMin / 120,
    );

    await ejecutarRecordatorios();

    // Verificamos que se haya registrado el tipo R.
    const { rows } = await pool.query(
      `SELECT * FROM historial_reserva
        WHERE reserva_id = $1 AND tipo_cambio = 'R'`,
        [reserva.id],
    );

    expect(rows).toHaveLength(1);
// Verificamos que el historial traduzca R a RECORDATORIO.
const historial = await listarHistorial(pool, reserva.id);

expect(historial).toHaveLength(1);
expect(historial[0].tipoCambio).toBe('RECORDATORIO');

    // La publicación ocurre después del COMMIT.
    await vi.waitFor(() => {
        expect(publicarEventoReserva).toHaveBeenCalledWith(
        expect.objectContaining({
            tipo: 'RESERVA_RECORDATORIO',
            reservaId: reserva.id,
        }),
        expect.any(String),
    );
    });
});

it('no genera recordatorios duplicados', async () => {
    const reserva = await crearReservaDePrueba(
        'CONFIRMADA',
        config.recordatorioAnticipacionMin / 120,
    );

    // Ejecutamos dos veces la tarea.
    await ejecutarRecordatorios();
    await ejecutarRecordatorios();

    const { rows } = await pool.query(
      `SELECT * FROM historial_reserva
        WHERE reserva_id = $1 AND tipo_cambio = 'R'`,
        [reserva.id],
    );

    // Debe existir un solo recordatorio.
    expect(rows).toHaveLength(1);

    await vi.waitFor(() => {
        expect(publicarEventoReserva).toHaveBeenCalledTimes(1);
    });
});

it('no genera recordatorios para reservas pendientes', async () => {
    const reserva = await crearReservaDePrueba(
        'PENDIENTE',
        config.recordatorioAnticipacionMin / 120,
    );

    await ejecutarRecordatorios();

    const { rows } = await pool.query(
      `SELECT * FROM historial_reserva
        WHERE reserva_id = $1 AND tipo_cambio = 'R'`,
        [reserva.id],
    );

    expect(rows).toHaveLength(0);
    expect(publicarEventoReserva).not.toHaveBeenCalled();
});

it('no genera recordatorios para viajes lejanos', async () => {
    const reserva = await crearReservaDePrueba(
        'CONFIRMADA',
        (config.recordatorioAnticipacionMin + 60) / 60,
    );

    await ejecutarRecordatorios();

    const { rows } = await pool.query(
      `SELECT * FROM historial_reserva
        WHERE reserva_id = $1 AND tipo_cambio = 'R'`,
        [reserva.id],
    );

    expect(rows).toHaveLength(0);
});
});
