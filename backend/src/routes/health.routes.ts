import { Router } from 'express';
import amqplib from 'amqplib';
import Redis from 'ioredis';
import { pool } from '../db/pool';

export const TIMEOUT_CHEQUEO_MS = 1500;

export type EstadoDependencia = 'UP' | 'DOWN';

export const healthRouter = Router();

export async function verificarPostgres(
  timeoutMs: number = TIMEOUT_CHEQUEO_MS,
): Promise<EstadoDependencia> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ok = await Promise.race([
      pool.query('SELECT 1').then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return ok ? 'UP' : 'DOWN';
  } catch {
    return 'DOWN';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function verificarRedis(
  url: string | undefined = process.env.REDIS_URL,
  timeoutMs: number = TIMEOUT_CHEQUEO_MS,
): Promise<EstadoDependencia> {
  if (!url || url.trim() === '') {
    return 'DOWN';
  }

  const cliente = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    connectTimeout: timeoutMs,
    retryStrategy: () => null,
  });
  cliente.on('error', () => {});

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const respuesta = await Promise.race([
      cliente.connect().then(() => cliente.ping()),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return respuesta === 'PONG' ? 'UP' : 'DOWN';
  } catch {
    return 'DOWN';
  } finally {
    if (timer) clearTimeout(timer);
    cliente.disconnect();
  }
}

export async function verificarRabbitMQ(
  url: string | undefined = process.env.RABBITMQ_URL,
  timeoutMs: number = TIMEOUT_CHEQUEO_MS,
): Promise<EstadoDependencia> {
  if (!url || url.trim() === '') {
    return 'DOWN';
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let vencio = false;
  let conexion: Awaited<ReturnType<typeof amqplib.connect>> | null = null;

  try {
    const conectar = amqplib
      .connect(url, { timeout: timeoutMs })
      .then(async (conn) => {
        conn.on('error', () => {});
        if (vencio) {
          await conn.close().catch(() => {});
          return null;
        }
        conexion = conn;
        return conn;
      })
      .catch(() => null);

    const resultado = await Promise.race([
      conectar,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          vencio = true;
          resolve(null);
        }, timeoutMs);
      }),
    ]);

    return resultado ? 'UP' : 'DOWN';
  } catch {
    return 'DOWN';
  } finally {
    if (timer) clearTimeout(timer);
    if (conexion) {
      await (conexion as Awaited<ReturnType<typeof amqplib.connect>>).close().catch(() => {});
    }
  }
}

healthRouter.get('/health', async (_req, res) => {
  const [postgresql, rabbitmq, redis] = await Promise.all([
    verificarPostgres(),
    verificarRabbitMQ(),
    verificarRedis(),
  ]);

  const dependencias = { postgresql, rabbitmq, redis };
  const fecha = new Date().toISOString();

  if (postgresql === 'DOWN') {
    return res.status(503).json({
      estado: 'ERROR',
      servicio: 'M9 Reservas',
      baseDeDatos: 'sin conexión',
      dependencias,
      fecha,
    });
  }

  const estado = rabbitmq === 'UP' && redis === 'UP' ? 'OK' : 'DEGRADADO';
  return res.status(200).json({
    estado,
    servicio: 'M9 Reservas',
    baseDeDatos: 'conectada',
    dependencias,
    fecha,
  });
});
