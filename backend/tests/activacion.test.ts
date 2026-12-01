// Pruebas de la activación sin duplicados contra M5 (fetch simulado).
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';

vi.mock('../src/integraciones/tokenServicio', () => ({
  obtenerTokenServicio: vi.fn().mockResolvedValue('token-de-prueba'),
}));

import { app } from '../src/app';
import { config } from '../src/config/env';
import { pool } from '../src/db/pool';
import { limpiarBase, crearReservaDePrueba, cerrarBase } from './helpers';

const fetchSimulado = vi.fn();
const m5UrlOriginal = config.m5Url;

function responderM5(status: number, cuerpo: unknown = { solicitud_id: 'sol-123' }) {
  fetchSimulado.mockImplementation(
    async () =>
      new Response(JSON.stringify(cuerpo), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
}

async function leerReserva(id: string) {
  const { rows } = await pool.query(
    'SELECT estado, solicitud_despacho_id FROM reserva WHERE id = $1',
    [id],
  );
  return { estado: String(rows[0].estado).trim(), solicitud: rows[0].solicitud_despacho_id };
}

async function filasDeActivacion(id: string): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS cantidad FROM historial_reserva
     WHERE reserva_id = $1 AND tipo_cambio = 'A'`,
    [id],
  );
  return rows[0].cantidad;
}

beforeEach(async () => {
  await limpiarBase();
  fetchSimulado.mockReset();
  responderM5(201);
  vi.stubGlobal('fetch', fetchSimulado);
  config.m5Url = 'http://m5.test';
});
afterEach(() => {
  vi.unstubAllGlobals();
  config.m5Url = m5UrlOriginal;
});
afterAll(cerrarBase);

describe('POST /reservas/:id/activar', () => {
  it('activa una reserva CONFIRMADA y manda a M5 los datos acordados', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('ACTIVADA');
    expect(res.body.solicitudDespachoId).toBe('sol-123');

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSimulado.mock.calls[0];
    expect(url).toBe('http://m5.test/solicitudes/desde-reserva');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      reserva_id: reserva.id,
      cliente_id: 'cli-test',
      origen_latitud: -27.4512,
      origen_longitud: -58.9866,
      destino_latitud: -27.4601,
      destino_longitud: -58.9735,
      tipo_vehiculo: 'AUTO',
      tarifa_estimada: { moneda: 'ARS', total_estimado: 4750 },
    });
  });

  it('si M5 contesta 200 (el pedido ya existía) activa igual y guarda el solicitud_id', async () => {
    responderM5(200, { solicitud_id: 'sol-existente' });
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(200);
    expect(res.body.solicitudDespachoId).toBe('sol-existente');
  });

  it('la segunda activación responde 409 y no vuelve a llamar a M5', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    await request(app).post(`/reservas/${reserva.id}/activar`);
    const segunda = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(segunda.status).toBe(409);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  it('CONCURRENCIA: 10 activaciones al mismo tiempo hacen UN solo llamado a M5', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');

    // Un único servidor encendido y "precalentado", para que los 10 pedidos
    // lleguen de verdad al mismo tiempo (si no, el primero se adelanta).
    const servidor = app.listen(0);
    await request(servidor).get('/health');

    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () => request(servidor).post(`/reservas/${reserva.id}/activar`)),
    );
    servidor.close();

    expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
    expect(respuestas.filter((r) => r.status === 409)).toHaveLength(9);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(await filasDeActivacion(reserva.id)).toBe(1);
  });

  it('no activa una reserva CANCELADA (409) y no llama a M5', async () => {
    const reserva = await crearReservaDePrueba('CANCELADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(409);
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  it('responde 404 si la reserva no existe y no llama a M5', async () => {
    const res = await request(app).post('/reservas/00000000-0000-0000-0000-000000000000/activar');

    expect(res.status).toBe(404);
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});

describe('POST /reservas/:id/activar cuando M5 falla', () => {
  it.each([400, 422])('si M5 rechaza con %i: la activación falla con 422 y la reserva sigue CONFIRMADA', async (status) => {
    responderM5(status, { mensaje: 'datos inválidos' });
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(422);
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
    expect(await filasDeActivacion(reserva.id)).toBe(0);
  });

  it('si M5 responde 5xx: 503 y la reserva queda CONFIRMADA para reintentar', async () => {
    responderM5(503, { mensaje: 'caído' });
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(503);
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
    expect(await filasDeActivacion(reserva.id)).toBe(0);
  });

  it('si M5 está caído (sin respuesta): 503 y la reserva queda CONFIRMADA', async () => {
    fetchSimulado.mockRejectedValue(new TypeError('fetch failed'));
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(503);
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
  });

  it('después de una falla de M5 se puede volver a activar', async () => {
    responderM5(503);
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    await request(app).post(`/reservas/${reserva.id}/activar`);

    responderM5(201);
    const reintento = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(reintento.status).toBe(200);
    expect(reintento.body.estado).toBe('ACTIVADA');
  });

  it.each([401, 404])('si M5 responde %i (no definido en el contrato): 503 y queda CONFIRMADA', async (status) => {
    responderM5(status);
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(503);
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
  });

  it('si M5 responde bien pero sin solicitud_id: 503 y queda CONFIRMADA', async () => {
    responderM5(201, { estado: 'PENDIENTE' });
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(503);
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
  });

  it('si M5_URL no está configurada: 503, no se llama a nadie y queda CONFIRMADA', async () => {
    config.m5Url = '';
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(503);
    expect(fetchSimulado).not.toHaveBeenCalled();
    expect(await leerReserva(reserva.id)).toEqual({ estado: 'C', solicitud: null });
  });

  it('si la reserva no tiene tarifa, igual se activa y no se manda tarifa_estimada', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA');
    await pool.query('UPDATE reserva SET tarifa_estimada = NULL WHERE id = $1', [reserva.id]);
    const res = await request(app).post(`/reservas/${reserva.id}/activar`);

    expect(res.status).toBe(200);
    const [, init] = fetchSimulado.mock.calls[0];
    expect(JSON.parse(init.body)).not.toHaveProperty('tarifa_estimada');
  });
  
});