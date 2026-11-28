import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/services/vencimiento.service', () => ({ vencerReservasPasadas: vi.fn() }));

import { config } from '../src/config/env';
import { vencerReservasPasadas } from '../src/services/vencimiento.service';
import { iniciarTareaVencimiento } from '../src/tareas/vencimiento';

const intervaloMs = config.intervaloTareasSeg * 1000;
const vencer = vi.mocked(vencerReservasPasadas);

beforeEach(() => {
  vi.useFakeTimers();
  vencer.mockReset();
  vencer.mockResolvedValue(0);
});
afterEach(() => vi.useRealTimers());

describe('tarea de vencimiento', () => {
  it('ejecuta el vencimiento en cada intervalo', async () => {
    const detener = iniciarTareaVencimiento();
    await vi.advanceTimersByTimeAsync(intervaloMs);
    await vi.advanceTimersByTimeAsync(intervaloMs);
    expect(vencer).toHaveBeenCalledTimes(2);
    detener();
  });

  it('no empieza otra corrida mientras la anterior sigue en curso', async () => {
    let terminar!: () => void;
    vencer.mockReturnValueOnce(new Promise<number>((resolver) => { terminar = () => resolver(0); }));
    const detener = iniciarTareaVencimiento();
    await vi.advanceTimersByTimeAsync(intervaloMs * 2);
    expect(vencer).toHaveBeenCalledTimes(1);
    terminar();
    await vi.advanceTimersByTimeAsync(intervaloMs);
    expect(vencer).toHaveBeenCalledTimes(2);
    detener();
  });

  it('si una corrida falla, lo registra y sigue con la siguiente', async () => {
    const espia = vi.spyOn(console, 'error').mockImplementation(() => {});
    vencer.mockRejectedValueOnce(new Error('base caída'));
    const detener = iniciarTareaVencimiento();
    await vi.advanceTimersByTimeAsync(intervaloMs * 2);
    expect(espia).toHaveBeenCalledTimes(1);
    expect(vencer).toHaveBeenCalledTimes(2);
    detener();
    espia.mockRestore();
  });

  it('la función devuelta detiene la tarea', async () => {
    const detener = iniciarTareaVencimiento();
    detener();
    await vi.advanceTimersByTimeAsync(intervaloMs * 3);
    expect(vencer).not.toHaveBeenCalled();
  });
});