
import * as amqp from 'amqplib';
import { config } from '../config/env';
import type { EventoReserva } from './eventosReserva';

const MAX_REINTENTOS = 3;
const ESPERA_INICIAL_MS = 200;

// M8 utiliza el tipo de evento en minúsculas,
// reemplazando los guiones bajos por puntos.
export function obtenerRoutingKey(evento: EventoReserva): string {
return evento.tipo.toLowerCase().replace(/_/g, '.');
}

export async function publicarEventoReserva(
    evento: EventoReserva,
    exchange: string,
): Promise<void> {
if (!config.rabbitmqUrl || !exchange.trim()) {
    console.error(
    `No se pudo publicar la reserva ${evento.reservaId}: falta configuración de RabbitMQ`,
    );
    return;
}

  // Se conserva el mismo mensaje y eventoId en todos los intentos.
const mensaje = Buffer.from(JSON.stringify(evento), 'utf8');
const routingKey = obtenerRoutingKey(evento);

for (let intento = 0; intento <= MAX_REINTENTOS; intento++) {
    let conexion: Awaited<ReturnType<typeof amqp.connect>> | undefined;

    try {
        conexion = await amqp.connect(config.rabbitmqUrl, {
        timeout: 3000,
    });

    const canal = await conexion.createConfirmChannel();

    await canal.assertExchange(exchange, 'topic', {
        durable: true,
    });

    canal.publish(exchange, routingKey, mensaje, {
        persistent: true,
        contentType: 'application/json',
        messageId: evento.eventoId,
        appId: 'M9',
    });

      // Espera la confirmación del broker, no la entrega a M8.
    await canal.waitForConfirms();

    return;
    } catch {
    if (intento === MAX_REINTENTOS) {
        console.error(
        `RabbitMQ: no se pudo publicar el evento ${evento.tipo} de la reserva ${evento.reservaId} después de ${MAX_REINTENTOS} reintentos`,
        );
    } else {
        const esperaMs = ESPERA_INICIAL_MS * 2 ** intento;

        await new Promise<void>((resolve) => {
            setTimeout(resolve, esperaMs);
        });
    }
    } finally {
    if (conexion) {
        try {
            await conexion.close();
        } catch {
          // La conexión puede haberse cerrado por el fallo.
        }
    }
    }
}
}
