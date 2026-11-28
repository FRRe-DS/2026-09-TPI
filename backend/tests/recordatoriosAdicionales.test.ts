
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Reserva } from '../src/models/reserva';

vi.mock('../src/config/env', () => ({
config: {
    recordatorioAnticipacionMin: 60,
    intervaloTareasSeg: 30,
},
}));

vi.mock('../src/db/pool', () => ({
    pool: {},
    transaccion: vi.fn(),
}));

vi.mock('../src/repositories/reserva.repository', () => ({
    listarReservasConfirmadasParaActivar: vi.fn(),
    buscarReservaPorId: vi.fn(),
}));

vi.mock('../src/repositories/historial.repository', () => ({
    existeRecordatorio: vi.fn(),
    registrarHistorial: vi.fn(),
}));

import { transaccion } from '../src/db/pool';
import { listarReservasConfirmadasParaActivar } from '../src/repositories/reserva.repository';
import {
    ejecutarRecordatorios,
    iniciarRecordatorios,
} from '../src/tareas/recordatorios';

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listarReservasConfirmadasParaActivar)
    .mockResolvedValue([]);
});

describe('Recordatorios: ejecución y errores', () => {
it('inicia la tarea y la repite cada 30 segundos', async () => {
    vi.useFakeTimers();

    let temporizador: NodeJS.Timeout | undefined;

    try {
        temporizador = iniciarRecordatorios();

    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);

    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledTimes(2);
    } finally {
        if (temporizador) clearInterval(temporizador);
        vi.useRealTimers();
    }
});

it('maneja un error al consultar las reservas', async () => {
    const error = new Error('Base de datos no disponible');

    vi.mocked(listarReservasConfirmadasParaActivar)
    .mockRejectedValueOnce(error);

    const log = vi.spyOn(console, 'error')
    .mockImplementation(() => {});

    try {
    await expect(
        ejecutarRecordatorios(),
    ).resolves.toBeUndefined();

    expect(log).toHaveBeenCalledWith(
        'Error al consultar reservas para recordatorios:',
        error,
    );
    } finally {
        log.mockRestore();
    }
});

it('maneja un error al procesar una reserva', async () => {
    const error = new Error('Falló la transacción');

    vi.mocked(listarReservasConfirmadasParaActivar)
    .mockResolvedValueOnce([
        { id: 'reserva-prueba' } as Reserva,
    ]);

    vi.mocked(transaccion).mockRejectedValueOnce(error);

    const log = vi.spyOn(console, 'error')
    .mockImplementation(() => {});

    try {
    await expect(
        ejecutarRecordatorios(),
    ).resolves.toBeUndefined();

        expect(log).toHaveBeenCalledWith(
        'Error al generar recordatorio de reserva reserva-prueba:',
        error,
    );
    } finally {
        log.mockRestore();
    }
});

it('evita ejecuciones simultáneas de la tarea', async () => {
    let liberarConsulta!: (reservas: Reserva[]) => void;

    vi.mocked(listarReservasConfirmadasParaActivar)
    .mockImplementationOnce(
        () => new Promise<Reserva[]>((resolve) => {
            liberarConsulta = resolve;
        }),
    );

    const primera = ejecutarRecordatorios();
    const segunda = ejecutarRecordatorios();

    await segunda;

    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledTimes(1);

    liberarConsulta([]);
    await primera;
});
});
