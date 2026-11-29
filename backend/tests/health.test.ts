// Prueba: el servicio responde y llega a la base, RabbitMQ y Redis.
import { describe, it, expect, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import amqplib from 'amqplib';
import Redis from 'ioredis';
import { app } from '../src/app';
import { pool } from '../src/db/pool';
import { verificarPostgres, verificarRabbitMQ, verificarRedis } from '../src/routes/health.routes';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => pool.end()); // cerramos la conexión al terminar

describe('GET /health', () => {
  it('responde 200 DEGRADADO cuando PostgreSQL está UP y faltan RabbitMQ o Redis', async () => {
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('RABBITMQ_URL', '');

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('DEGRADADO');
    expect(res.body.baseDeDatos).toBe('conectada');
    expect(res.body.dependencias).toEqual({
      postgresql: 'UP',
      rabbitmq: 'DOWN',
      redis: 'DOWN',
    });
  });

  it('responde 200 OK cuando PostgreSQL, RabbitMQ y Redis están UP', async () => {
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:6379');
    vi.stubEnv('RABBITMQ_URL', 'amqp://127.0.0.1:5672');

    const cerrarAmqp = vi.fn(async () => {});
    vi.spyOn(amqplib, 'connect').mockResolvedValue({
      on: vi.fn(),
      close: cerrarAmqp,
    } as unknown as Awaited<ReturnType<typeof amqplib.connect>>);
    vi.spyOn(Redis.prototype, 'connect').mockResolvedValue(undefined);
    vi.spyOn(Redis.prototype, 'ping').mockResolvedValue('PONG');
    vi.spyOn(Redis.prototype, 'disconnect').mockImplementation(() => {});

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('OK');
    expect(res.body.baseDeDatos).toBe('conectada');
    expect(res.body.dependencias).toEqual({
      postgresql: 'UP',
      rabbitmq: 'UP',
      redis: 'UP',
    });
    expect(cerrarAmqp).toHaveBeenCalledTimes(1);
  });

  it('responde 503 ERROR cuando PostgreSQL no responde', async () => {
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('RABBITMQ_URL', '');
    vi.spyOn(pool as unknown as { query: () => Promise<unknown> }, 'query').mockRejectedValueOnce(
      new Error('sin conexión'),
    );

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.estado).toBe('ERROR');
    expect(res.body.dependencias.postgresql).toBe('DOWN');
  });

  it('una ruta que no existe devuelve 404 con el formato de error común', async () => {
    const res = await request(app).get('/no-existe');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('codigo');
    expect(res.body).toHaveProperty('mensaje');
  });
});

describe('chequeos individuales de dependencias (/health)', () => {
  it('verificarPostgres devuelve DOWN si vence el timeout', async () => {
    vi.spyOn(pool as unknown as { query: () => Promise<unknown> }, 'query').mockImplementationOnce(
      () => new Promise(() => {}),
    );
    await expect(verificarPostgres(20)).resolves.toBe('DOWN');
  });

  it('verificarRedis devuelve DOWN sin URL, ante error o ante timeout', async () => {
    await expect(verificarRedis('')).resolves.toBe('DOWN');

    vi.spyOn(Redis.prototype, 'disconnect').mockImplementation(() => {});
    vi.spyOn(Redis.prototype, 'connect').mockRejectedValueOnce(new Error('redis caído'));
    await expect(verificarRedis('redis://127.0.0.1:6379', 50)).resolves.toBe('DOWN');

    vi.spyOn(Redis.prototype, 'connect').mockImplementationOnce(() => new Promise(() => {}));
    await expect(verificarRedis('redis://127.0.0.1:6379', 20)).resolves.toBe('DOWN');
  });

  it('verificarRabbitMQ devuelve DOWN sin URL, ante error o ante timeout (y cierra conexión tardía)', async () => {
    await expect(verificarRabbitMQ('')).resolves.toBe('DOWN');

    vi.spyOn(amqplib, 'connect').mockRejectedValueOnce(new Error('rabbit caído'));
    await expect(verificarRabbitMQ('amqp://127.0.0.1:5672', 50)).resolves.toBe('DOWN');

    const cerrarTardia = vi.fn(async () => {});
    vi.spyOn(amqplib, 'connect').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () =>
              resolve({
                on: vi.fn(),
                close: cerrarTardia,
              } as unknown as Awaited<ReturnType<typeof amqplib.connect>>),
            40,
          );
        }),
    );
    await expect(verificarRabbitMQ('amqp://127.0.0.1:5672', 15)).resolves.toBe('DOWN');
    await new Promise((r) => setTimeout(r, 60));
    expect(cerrarTardia).toHaveBeenCalledTimes(1);
  });
});

describe('X-Request-Id', () => {
  it('genera uno si el pedido no lo trae', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('devuelve el mismo que recibió', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'prueba-123');
    expect(res.headers['x-request-id']).toBe('prueba-123');
  });
});
