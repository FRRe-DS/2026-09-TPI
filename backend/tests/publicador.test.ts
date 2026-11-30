import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as amqp from 'amqplib';
import type { EventoReserva } from '../src/eventos/eventosReserva';
import {
    obtenerRoutingKey,
    publicarEventoReserva,
} from '../src/eventos/publicador';

vi.mock('amqplib', () => ({
connect: vi.fn(),
}));

vi.mock('../src/config/env', () => ({
config: {
    rabbitmqUrl: 'amqp://localhost:5672',
},
}));

const canal = {
    assertExchange: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockReturnValue(true),
    waitForConfirms: vi.fn().mockResolvedValue(undefined),
};

const conexion = {
    createConfirmChannel: vi.fn().mockResolvedValue(canal),
    close: vi.fn().mockResolvedValue(undefined),
};

const evento: EventoReserva = {
    eventoId: '550e8400-e29b-41d4-a716-446655440000',
    tipo: 'RESERVA_CREADA',
    origen: 'M9',
    ocurridoEn: '2026-11-27T20:00:00.000Z',
    reservaId: '550e8400-e29b-41d4-a716-446655440001',
    destinatarios: [
    {
        usuarioId: '550e8400-e29b-41d4-a716-446655440002',
        rol: 'CLIENTE',
    },
],
detalle: {
    origen: 'Origen de prueba',
    destino: 'Destino de prueba',
    fechaProgramada: '2026-11-28T20:00:00.000Z',
    zonaHoraria: 'America/Argentina/Buenos_Aires',
    tipoVehiculo: 'AUTO',
},
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(amqp.connect).mockReset();
    vi.mocked(amqp.connect).mockResolvedValue(conexion as never);
});

describe('Publicador RabbitMQ', () => {
it('genera la routing key que espera M8', () => {
    expect(obtenerRoutingKey(evento)).toBe('reserva.creada');

    expect(
        obtenerRoutingKey({
        ...evento,
        tipo: 'RESERVA_RECORDATORIO',
    }),
    ).toBe('reserva.recordatorio');
});
it('no intenta conectarse si el exchange está vacío', async () => {
const log = vi.spyOn(console, 'error').mockImplementation(() => {});

try {
    await expect(
        publicarEventoReserva(evento, ''),
    ).resolves.toBeUndefined();

    // No debe intentar conectarse a RabbitMQ.
    expect(amqp.connect).not.toHaveBeenCalled();

    // Debe registrar qué reserva no pudo publicarse.
    expect(log).toHaveBeenCalledWith(
    expect.stringContaining(evento.reservaId),
    );
} finally {
    log.mockRestore();
}
});
it('publica el evento con el formato correcto', async () => {
    await publicarEventoReserva(evento, 'movilidad.eventos');

    expect(canal.assertExchange).toHaveBeenCalledWith(
        'movilidad.eventos',
        'topic',
        { durable: true },
    );

    expect(canal.publish).toHaveBeenCalledWith(
        'movilidad.eventos',
        'reserva.creada',
        expect.any(Buffer),
        expect.objectContaining({
        persistent: true,
        contentType: 'application/json',
        messageId: evento.eventoId,
        appId: 'M9',
    }),
    );

    const mensaje = canal.publish.mock.calls[0][2] as Buffer;

    expect(JSON.parse(mensaje.toString('utf8'))).toEqual(evento);
    expect(canal.waitForConfirms).toHaveBeenCalledOnce();
});

it('no lanza errores si RabbitMQ está caído', async () => {
    vi.mocked(amqp.connect).mockRejectedValue(
        new Error('Conexión rechazada'),
    );

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
        await expect(
        publicarEventoReserva(evento, 'movilidad.eventos'),
    ).resolves.toBeUndefined();

      // Un intento inicial y tres reintentos.
    expect(amqp.connect).toHaveBeenCalledTimes(4);

    expect(log).toHaveBeenCalledWith(
        expect.stringContaining(evento.reservaId),
    );
    } finally {
        log.mockRestore();
    }
});
});