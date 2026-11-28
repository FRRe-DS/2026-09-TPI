
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/env', () => ({
config: {
    activacionAnticipacionMin: 30,
    intervaloTareasSeg: 30,
},
}));

vi.mock('../src/db/pool', () => ({
    pool: {},
}));

vi.mock('../src/repositories/reserva.repository', () => ({
    listarReservasConfirmadasParaActivar: vi
    .fn()
    .mockResolvedValue([]),
}));

vi.mock('../src/services/activarReserva.service', () => ({
    activarReserva: vi.fn(),
}));

import { listarReservasConfirmadasParaActivar } from '../src/repositories/reserva.repository';
import { iniciarActivacionAutomatica } from '../src/tareas/activacionAutomatica';

describe('Inicio de activación automática', () => {
it('ejecuta la tarea al iniciar y cada 30 segundos', async () => {
    vi.useFakeTimers();

    let temporizador: NodeJS.Timeout | undefined;

    try {
    temporizador = iniciarActivacionAutomatica();

    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);

    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledTimes(2);
    } finally {
    if (temporizador) {
        clearInterval(temporizador);
    }

        vi.useRealTimers();
    }
});
});
