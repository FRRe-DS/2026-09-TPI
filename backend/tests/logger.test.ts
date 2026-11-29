import { describe, it, expect, vi, afterEach } from 'vitest';
import express, { Request, Response } from 'express';
import request from 'supertest';

vi.mock('../src/integraciones/tokenServicio', () => ({
  obtenerTokenServicio: vi.fn(async () => 'token-de-prueba'),
}));

import { extraerReservaId, logger, registrarLog } from '../src/utils/logger';
import { requestId } from '../src/middlewares/requestId';
import { manejadorDeErrores } from '../src/middlewares/errores';
import { errores } from '../src/errors/AppError';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('utils/logger', () => {
  it('extrae reservaId desde locals, params o path', () => {
    expect(extraerReservaId({ params: { id: 'p-1' } }, { locals: { reservaId: 'l-1' } })).toBe('l-1');
    expect(extraerReservaId({ params: { id: 'p-1' }, path: '/reservas/r-1' }, { locals: {} })).toBe('p-1');
    expect(extraerReservaId({ path: '/reservas/abc-123/cancelar' })).toBe('abc-123');
    expect(extraerReservaId({ path: '/reservas' })).toBeNull();
    expect(extraerReservaId({ path: '/health' })).toBeNull();
  });

  it('emite logs JSON estructurados para INFO, WARN y ERROR', () => {
    const spyLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spyError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const info = logger.info('Operación OK', { requestId: 'req-1', reservaId: 'res-1', status: 200 });
    const warn = logger.warn('Advertencia', { requestId: 'req-2' });
    const err = registrarLog('ERROR', 'Falla', { codigo: 'ERROR_INTERNO', status: 500 });

    expect(info.nivel).toBe('INFO');
    expect(warn.reservaId).toBeNull();
    expect(err.requestId).toBeNull();

    const parsedInfo = JSON.parse(spyLog.mock.calls[0][0] as string);
    const parsedWarn = JSON.parse(spyWarn.mock.calls[0][0] as string);
    const parsedError = JSON.parse(spyError.mock.calls[0][0] as string);

    expect(parsedInfo).toMatchObject({
      nivel: 'INFO',
      mensaje: 'Operación OK',
      requestId: 'req-1',
      reservaId: 'res-1',
      status: 200,
    });
    expect(typeof parsedInfo.timestamp).toBe('string');
    expect(parsedWarn).toMatchObject({ nivel: 'WARN', requestId: 'req-2', reservaId: null });
    expect(parsedError).toMatchObject({
      nivel: 'ERROR',
      codigo: 'ERROR_INTERNO',
      status: 500,
      requestId: null,
      reservaId: null,
    });
  });
});

describe('middleware requestId con logger JSON', () => {
  function crearApp() {
    const app = express();
    app.use(express.json());
    app.use(requestId);
    app.get('/reservas/:id', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.get('/rechazo', (_req, res) => {
      res.status(422).json({ codigo: 'REGLA_INCUMPLIDA' });
    });
    app.get('/falla', (_req, res) => {
      res.status(500).json({ codigo: 'ERROR_INTERNO' });
    });
    return app;
  }

  it('registra pedido finalizado sin filtrar tokens, query ni datos personales', async () => {
    const spyLog = vi.spyOn(console, 'log').mockImplementation(() => {});

    const res = await request(crearApp())
      .get('/reservas/res-999?token=secreto-super&direccion=CalleFalsa123')
      .set('X-Request-Id', 'req-xyz')
      .set('Authorization', 'Bearer token-privado-123');

    expect(res.status).toBe(200);
    expect(spyLog).toHaveBeenCalledTimes(1);
    const crudo = spyLog.mock.calls[0][0] as string;
    expect(crudo).not.toContain('token-privado-123');
    expect(crudo).not.toContain('secreto-super');
    expect(crudo).not.toContain('CalleFalsa123');

    const log = JSON.parse(crudo);
    expect(log).toMatchObject({
      nivel: 'INFO',
      requestId: 'req-xyz',
      reservaId: 'res-999',
      metodo: 'GET',
      ruta: '/reservas/res-999',
      status: 200,
    });
    expect(typeof log.duracionMs).toBe('number');
  });

  it('usa WARN para 4xx y ERROR para 5xx', async () => {
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spyError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await request(crearApp()).get('/rechazo').expect(422);
    await request(crearApp()).get('/falla').expect(500);

    expect(JSON.parse(spyWarn.mock.calls[0][0] as string).nivel).toBe('WARN');
    expect(JSON.parse(spyError.mock.calls[0][0] as string).nivel).toBe('ERROR');
  });
});

describe('manejadorDeErrores con logger JSON', () => {
  function mockRes(locals: Record<string, unknown> = {}) {
    const res = { locals, status: vi.fn(), json: vi.fn() } as unknown as Response;
    (res.status as ReturnType<typeof vi.fn>).mockReturnValue(res);
    (res.json as ReturnType<typeof vi.fn>).mockReturnValue(res);
    return res;
  }

  it('loguea AppError 4xx como WARN y 503 como ERROR con requestId y reservaId', () => {
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spyError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const req = { params: { id: 'res-42' }, path: '/reservas/res-42' } as unknown as Request;
    manejadorDeErrores(errores.noEncontrada('res-42'), req, mockRes({ requestId: 'req-404' }), vi.fn());
    manejadorDeErrores(errores.servicioNoDisponible('M2 caído'), req, mockRes({ requestId: 'req-503' }), vi.fn());

    expect(JSON.parse(spyWarn.mock.calls[0][0] as string)).toMatchObject({
      nivel: 'WARN',
      requestId: 'req-404',
      reservaId: 'res-42',
      codigo: 'NO_ENCONTRADA',
      status: 404,
    });
    expect(JSON.parse(spyError.mock.calls[0][0] as string)).toMatchObject({
      nivel: 'ERROR',
      requestId: 'req-503',
      reservaId: 'res-42',
      codigo: 'SERVICIO_NO_DISPONIBLE',
      status: 503,
    });
  });

  it('loguea error inesperado como ERROR JSON sin exponer detalles sensibles', () => {
    const spyError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = { path: '/reservas' } as unknown as Request;

    manejadorDeErrores(new Error('secreto interno de postgres'), req, mockRes({ requestId: 'req-500' }), vi.fn());

    const crudo = spyError.mock.calls[0][0] as string;
    expect(crudo).not.toContain('secreto interno de postgres');
    expect(JSON.parse(crudo)).toMatchObject({
      nivel: 'ERROR',
      requestId: 'req-500',
      reservaId: null,
      codigo: 'ERROR_INTERNO',
      status: 500,
      detalle: 'Error',
    });
  });
});
