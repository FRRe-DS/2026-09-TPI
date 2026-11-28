// Repositorio del historial: solo INSERT y SELECT. Nunca se borra ni se modifica (RF-9.12).
// En la base tipo_cambio y rol_actor son UNA letra: acá se traducen.
// Cada servicio registra sus eventos junto al cambio, dentro de la misma transacción.
// En bases anteriores debe aplicarse db/migrations/001_historial_desde_backend.sql.
import { type Ejecutor, agregarEventoPendiente } from '../db/pool';
import {
  crearEventoReserva,
  type TipoEventoReserva,
} from '../eventos/eventosReserva';
import { buscarReservaPorId } from './reserva.repository';
import {
  CODIGO_ROL_ACTOR,
  CODIGO_TIPO_CAMBIO,
  EntradaHistorial,
  ROL_ACTOR_DESDE_CODIGO,
  TIPO_CAMBIO_DESDE_CODIGO,
} from '../models/reserva';

export interface NuevaEntradaHistorial {
  reservaId: string;
  tipoCambio: string; // CREACION, CONFIRMACION, MODIFICACION, CANCELACION, ACTIVACION o VENCIMIENTO
  campoModificado?: string | null;
  valorAnterior?: string | null;
  valorNuevo?: string | null;
  actorId?: string | null;
  rolActor: string; // CLIENTE, OPERADOR o SISTEMA
  motivo?: string | null;
}
const EVENTO_POR_CAMBIO: Record<string, TipoEventoReserva> = {
  CREACION: 'RESERVA_CREADA',
  CONFIRMACION: 'RESERVA_CONFIRMADA',
  MODIFICACION: 'RESERVA_MODIFICADA',
  CANCELACION: 'RESERVA_CANCELADA',
  ACTIVACION: 'RESERVA_ACTIVADA',
  VENCIMIENTO: 'RESERVA_VENCIDA',
  RECORDATORIO: 'RESERVA_RECORDATORIO',
};

function aCodigo(mapa: Record<string, string>, palabra: string, nombre: string): string {
  const codigo = mapa[palabra.toUpperCase()];
  if (!codigo) throw new Error(`Valor no válido para ${nombre}: ${palabra}`);
  return codigo;
}


export async function registrarHistorial(
  db: Ejecutor,
  e: NuevaEntradaHistorial,
): Promise<void> {
  // 1. Guardamos el historial como siempre.
  await db.query(
    `INSERT INTO historial_reserva
        (reserva_id, tipo_cambio, campo_modificado,
        valor_anterior, valor_nuevo, actor_id, rol_actor,
        motivo, fecha_cambio)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, clock_timestamp())`,
    [
      e.reservaId,
      e.tipoCambio.toUpperCase() === 'RECORDATORIO'
        ? 'R'
        : aCodigo(CODIGO_TIPO_CAMBIO, e.tipoCambio, 'tipo de cambio'),
      e.campoModificado ?? null,
      e.valorAnterior ?? null,
      e.valorNuevo ?? null,
      e.actorId ?? null,
      aCodigo(CODIGO_ROL_ACTOR, e.rolActor, 'rol del actor'),
      e.motivo ?? null,
    ],
  );

  // 2. Identificamos qué evento corresponde.
  const tipoEvento = EVENTO_POR_CAMBIO[e.tipoCambio.toUpperCase()];

  if (!tipoEvento) return;

  // 3. Preparamos el evento, sin enviarlo todavía.
  try {
    const reserva = await buscarReservaPorId(db, e.reservaId);

    if (!reserva) {
      console.error(
        `No se pudo preparar el evento de la reserva ${e.reservaId}: reserva no encontrada`,
      );
      return;
    }

    const motivo =
      e.tipoCambio.toUpperCase() === 'CANCELACION'
        ? e.motivo ?? undefined
        : undefined;

    const evento = crearEventoReserva(
      tipoEvento,
      reserva,
      motivo,
    );

    agregarEventoPendiente(db, evento);
  } catch (error) {
    // Un problema preparando el aviso no debe romper la reserva.
    console.error(
      `No se pudo preparar el evento de la reserva ${e.reservaId}:`,
      error,
    );
  }
}

export async function existeRecordatorio(
  db: Ejecutor,
  reservaId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1
      FROM historial_reserva
      WHERE reserva_id = $1
      AND tipo_cambio = 'R'
      LIMIT 1`,
    [reservaId],
  );

  return rows.length > 0;
}

export async function listarHistorial(
  db: Ejecutor,
  reservaId: string,
): Promise<EntradaHistorial[]> {
  const { rows } = await db.query(
    'SELECT * FROM historial_reserva WHERE reserva_id = $1 ORDER BY fecha_cambio, id',
    [reservaId],
  );
  return rows.map((f: any) => ({
    id: f.id,
    reservaId: f.reserva_id,
    tipoCambio:
    String(f.tipo_cambio).trim() === 'R'
    ? 'RECORDATORIO'
    : (TIPO_CAMBIO_DESDE_CODIGO[String(f.tipo_cambio).trim()] ?? f.tipo_cambio),
    campoModificado: f.campo_modificado,
    valorAnterior: f.valor_anterior,
    valorNuevo: f.valor_nuevo,
    actorId: f.actor_id,
    rolActor: ROL_ACTOR_DESDE_CODIGO[String(f.rol_actor).trim()] ?? f.rol_actor,
    motivo: f.motivo,
    fechaCambio: f.fecha_cambio,
  }));
}
