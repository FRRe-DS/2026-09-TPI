import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { pool } from '../src/db/pool';
import { vencerReservasPasadas } from '../src/services/vencimiento.service';
import { limpiarBase, crearReservaDePrueba, cerrarBase } from './helpers';

beforeEach(limpiarBase);
afterAll(cerrarBase);

async function estadoDe(id: string): Promise<string> {
  const { rows } = await pool.query('SELECT estado FROM reserva WHERE id = $1', [id]);
  return String(rows[0].estado).trim();
}

async function filasDeVencimiento(id: string) {
  const { rows } = await pool.query(
    `SELECT valor_anterior, valor_nuevo, rol_actor FROM historial_reserva
     WHERE reserva_id = $1 AND tipo_cambio = 'V'`,
    [id],
  );
  return rows;
}

describe('vencimiento de reservas', () => {
  it('vence las PENDIENTES y CONFIRMADAS cuya hora ya pasó y registra el historial', async () => {
    const pendiente = await crearReservaDePrueba('PENDIENTE', -2);
    const confirmada = await crearReservaDePrueba('CONFIRMADA', -2);

    expect(await vencerReservasPasadas()).toBe(2);

    expect(await estadoDe(pendiente.id)).toBe('V');
    expect(await estadoDe(confirmada.id)).toBe('V');
    const filaP = await filasDeVencimiento(pendiente.id);
    const filaC = await filasDeVencimiento(confirmada.id);
    expect(filaP).toHaveLength(1);
    expect(filaP[0].valor_anterior).toBe('PENDIENTE');
    expect(filaP[0].valor_nuevo).toBe('VENCIDA');
    expect(String(filaP[0].rol_actor).trim()).toBe('S');
    expect(filaC[0].valor_anterior).toBe('CONFIRMADA');
  });

  it('no toca reservas activadas, canceladas ni las que todavía no llegaron a su hora', async () => {
    const activada = await crearReservaDePrueba('ACTIVADA', -2);
    const cancelada = await crearReservaDePrueba('CANCELADA', -2);
    const futura = await crearReservaDePrueba('CONFIRMADA', 5);

    expect(await vencerReservasPasadas()).toBe(0);

    expect(await estadoDe(activada.id)).toBe('A');
    expect(await estadoDe(cancelada.id)).toBe('X');
    expect(await estadoDe(futura.id)).toBe('C');
  });

  it('una segunda corrida no vuelve a vencer ni duplica el historial', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA', -2);
    expect(await vencerReservasPasadas()).toBe(1);
    expect(await vencerReservasPasadas()).toBe(0);
    expect(await filasDeVencimiento(reserva.id)).toHaveLength(1);
  });

  it('dos corridas simultáneas vencen la reserva una sola vez', async () => {
    const reserva = await crearReservaDePrueba('CONFIRMADA', -2);
    const [a, b] = await Promise.all([vencerReservasPasadas(), vencerReservasPasadas()]);
    expect(a + b).toBe(1);
    expect(await filasDeVencimiento(reserva.id)).toHaveLength(1);
  });
});