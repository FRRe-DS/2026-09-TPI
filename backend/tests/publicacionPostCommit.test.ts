
import {
    beforeEach,
    afterAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

vi.mock('../src/eventos/publicador', () => ({
    publicarEventoReserva: vi.fn().mockResolvedValue(undefined),
}));

import { publicarEventoReserva } from '../src/eventos/publicador';
import { transaccion } from '../src/db/pool';
import { registrarHistorial } from '../src/repositories/historial.repository';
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

describe('Publicación de eventos después del COMMIT', () => {
it('publica después del COMMIT, nunca antes', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');

    await transaccion(async (db) => {
        await registrarHistorial(db, {
        reservaId: reserva.id,
        tipoCambio: 'MODIFICACION',
        campoModificado: 'fechaHora',
        rolActor: 'SISTEMA',
    });

    expect(publicarEventoReserva).not.toHaveBeenCalled();
    });

    await vi.waitFor(() => {
        expect(publicarEventoReserva).toHaveBeenCalledTimes(1);
    });

    expect(publicarEventoReserva).toHaveBeenCalledWith(
        expect.objectContaining({
        tipo: 'RESERVA_MODIFICADA',
        reservaId: reserva.id,
    }),
        'movilidad.eventos',
    );
});

it('no publica eventos si ocurre un ROLLBACK', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');

    await expect(
    transaccion(async (db) => {
        await registrarHistorial(db, {
            reservaId: reserva.id,
            tipoCambio: 'CANCELACION',
            campoModificado: 'estado',
            motivo: 'Cancelación de prueba',
            rolActor: 'SISTEMA',
        });

        throw new Error('Fallo de prueba');
    }),
    ).rejects.toThrow('Fallo de prueba');

    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(publicarEventoReserva).not.toHaveBeenCalled();
});

it('publica un solo evento si se modifican varios campos', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');

    await transaccion(async (db) => {
        await registrarHistorial(db, {
        reservaId: reserva.id,
        tipoCambio: 'MODIFICACION',
        campoModificado: 'origen',
        rolActor: 'SISTEMA',
    });

    await registrarHistorial(db, {
        reservaId: reserva.id,
        tipoCambio: 'MODIFICACION',
        campoModificado: 'destino',
        rolActor: 'SISTEMA',
    });
    });

    await vi.waitFor(() => {
        expect(publicarEventoReserva).toHaveBeenCalledTimes(1);
    });
});
});
