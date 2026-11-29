
import { describe, expect, it, vi } from 'vitest';

// Simulamos el servidor para no abrir un puerto real.
vi.mock('../src/app', () => ({
app: {
    listen: vi.fn((_puerto: number, callback: () => void) => {
        callback();
    }),
},
}));

// Evitamos iniciar OpenTelemetry durante esta prueba.
vi.mock('../src/telemetry/sdk', () => ({}));

// Simulamos las otras dos tareas automáticas.
vi.mock('../src/tareas/recordatorios', () => ({
    iniciarRecordatorios: vi.fn(),
}));

vi.mock('../src/tareas/vencimiento', () => ({
    iniciarTareaVencimiento: vi.fn(),
}));

vi.mock('../src/config/env', () => ({
config: {
    port: 3000,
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
import { app } from '../src/app';
import { iniciarRecordatorios } from '../src/tareas/recordatorios';
import { iniciarTareaVencimiento } from '../src/tareas/vencimiento';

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

it('inicia las tres tareas automáticas al arrancar el servidor', async () => {
vi.useFakeTimers();

try {
    vi.clearAllMocks();

    // Simulamos el arranque del backend.
    await import('../src/index');

    // Comprobamos que arranque el servidor.
    expect(app.listen).toHaveBeenCalledWith(
        3000,
        expect.any(Function),
    );

    // Comprueba el inicio de los recordatorios.
    expect(iniciarRecordatorios).toHaveBeenCalledOnce();

    // Comprueba el inicio de la activación automática.
    expect(
        listarReservasConfirmadasParaActivar,
    ).toHaveBeenCalledOnce();

    // Comprueba el inicio del vencimiento de Bianca.
    expect(iniciarTareaVencimiento).toHaveBeenCalledOnce();
} finally {
    vi.clearAllTimers();
    vi.useRealTimers();
}
});

});
