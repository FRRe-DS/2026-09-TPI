import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/db/pool';
import { reservasActivacionesCounter } from '../src/telemetry/metrics';
import { limpiarBase, crearReservaDePrueba, cerrarBase } from './helpers';

const contador = vi.spyOn(reservasActivacionesCounter, 'add');

beforeEach(async () => {
  await limpiarBase();
  contador.mockClear();
});
afterEach(() => vi.clearAllMocks());
afterAll(cerrarBase);

function aviso(cambios: Record<string, unknown> = {}) {
  return { solicitud_id: 'sol-123', resultado: 'VENCIDA', fecha: new Date().toISOString(), ...cambios };
}

async function reservaActivada() {
  const reserva = await crearReservaDePrueba('ACTIVADA');
  await pool.query('UPDATE reserva SET solicitud_despacho_id = $2 WHERE id = $1', [reserva.id, 'sol-123']);
  return reserva;
}

async function estadoDe(id: string): Promise<string> {
  const { rows } = await pool.query('SELECT estado FROM reserva WHERE id = $1', [id]);
  return String(rows[0].estado).trim();
}

async function filasDeVencimiento(id: string) {
  const { rows } = await pool.query(
    `SELECT valor_anterior, valor_nuevo, rol_actor, motivo FROM historial_reserva
     WHERE reserva_id = $1 AND tipo_cambio = 'V'`,
    [id],
  );
  return rows;
}

describe('POST /reservas/:id/despacho', () => {
  it('VENCIDA: la reserva pasa a VENCIDA y queda en el historial con el motivo', async () => {
    const reserva = await reservaActivada();
    const res = await request(app).post(`/reservas/${reserva.id}/despacho`).send(aviso());

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('VENCIDA');
    expect(await estadoDe(reserva.id)).toBe('V');

    const filas = await filasDeVencimiento(reserva.id);
    expect(filas).toHaveLength(1);
    expect(filas[0].valor_anterior).toBe('ACTIVADA');
    expect(filas[0].valor_nuevo).toBe('VENCIDA');
    expect(String(filas[0].rol_actor).trim()).toBe('S');
    expect(filas[0].motivo).toContain('sol-123');
    expect(contador).toHaveBeenCalledTimes(1);
    expect(contador).toHaveBeenCalledWith(1, { resultado: 'vencida' });
  });

  it('VENCIDA repetido: responde 200, no cambia nada ni suma a la métrica', async () => {
    const reserva = await reservaActivada();
    await request(app).post(`/reservas/${reserva.id}/despacho`).send(aviso());
    const repetido = await request(app).post(`/reservas/${reserva.id}/despacho`).send(aviso());

    expect(repetido.status).toBe(200);
    expect(repetido.body.estado).toBe('VENCIDA');
    expect(await filasDeVencimiento(reserva.id)).toHaveLength(1);
    expect(contador).toHaveBeenCalledTimes(1);
  });

  it('VENCIDA llegando 5 veces a la vez: un solo cambio y una sola fila de historial', async () => {
    const reserva = await reservaActivada();
    const servidor = app.listen(0);
    await request(servidor).get('/health');

    const respuestas = await Promise.all(
      Array.from({ length: 5 }, () => request(servidor).post(`/reservas/${reserva.id}/despacho`).send(aviso())),
    );
    servidor.close();

    expect(respuestas.every((r) => r.status === 200)).toBe(true);
    expect(await filasDeVencimiento(reserva.id)).toHaveLength(1);
    expect(contador).toHaveBeenCalledTimes(1);
  });

  it('CONFIRMADA: la reserva sigue ACTIVADA y suma "asignada"', async () => {
    const reserva = await reservaActivada();
    const res = await request(app).post(`/reservas/${reserva.id}/despacho`).send(aviso({ resultado: 'CONFIRMADA' }));

    expect(res.status).toBe(200);
    expect(await estadoDe(reserva.id)).toBe('A');
    expect(await filasDeVencimiento(reserva.id)).toHaveLength(0);
    expect(contador).toHaveBeenCalledWith(1, { resultado: 'asignada' });
  });

  it.each([
    ['sin resultado', { resultado: undefined }],
    ['resultado desconocido', { resultado: 'SIN_CONDUCTOR' }],
    ['sin solicitud_id', { solicitud_id: '' }],
    ['fecha inválida', { fecha: 'ayer' }],
  ])('datos mal enviados (%s): responde 400 y no cambia nada', async (_nombre, cambios) => {
    const reserva = await reservaActivada();
    const res = await request(app).post(`/reservas/${reserva.id}/despacho`).send(aviso(cambios));

    expect(res.status).toBe(400);
    expect(await estadoDe(reserva.id)).toBe('A');
    expect(contador).not.toHaveBeenCalled();
  });

  it('responde 404 si la reserva no existe o el id no es válido', async () => {
    const inexistente = await request(app)
      .post('/reservas/00000000-0000-0000-0000-000000000000/despacho')
      .send(aviso());
    const malFormado = await request(app).post('/reservas/abc/despacho').send(aviso());

    expect(inexistente.status).toBe(404);
    expect(malFormado.status).toBe(404);
  });

  it('responde 409 si el solicitud_id no es el de la reserva', async () => {
    const reserva = await reservaActivada();
    const res = await request(app)
      .post(`/reservas/${reserva.id}/despacho`)
      .send(aviso({ solicitud_id: 'otra-solicitud' }));

    expect(res.status).toBe(409);
    expect(await estadoDe(reserva.id)).toBe('A');
    expect(contador).not.toHaveBeenCalled();
  });

    it('responde 409 si la reserva no está ACTIVADA (CONFIRMADA o CANCELADA)', async () => {
    for (const estado of ['CONFIRMADA', 'CANCELADA'] as const) {
      const solicitud = `sol-${estado}`;
      const reserva = await crearReservaDePrueba(estado);
      await pool.query('UPDATE reserva SET solicitud_despacho_id = $2 WHERE id = $1', [reserva.id, solicitud]);

      const vencida = await request(app)
        .post(`/reservas/${reserva.id}/despacho`)
        .send(aviso({ solicitud_id: solicitud }));
      const confirmada = await request(app)
        .post(`/reservas/${reserva.id}/despacho`)
        .send(aviso({ solicitud_id: solicitud, resultado: 'CONFIRMADA' }));

      expect(vencida.status).toBe(409);
      expect(confirmada.status).toBe(409);
    }
    expect(contador).not.toHaveBeenCalled();
  });
});