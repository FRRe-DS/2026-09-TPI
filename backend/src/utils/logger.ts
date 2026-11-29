// Logger estructurado en JSON para trazabilidad sin exponer datos sensibles (RNF-14, RNF-19).
// Usa console.log / console.warn / console.error para que OpenTelemetry (sdk.ts) exporte los logs a Loki.

export type NivelLog = 'INFO' | 'WARN' | 'ERROR';

export interface ContextoLog {
  requestId?: string | null;
  reservaId?: string | null;
  metodo?: string;
  ruta?: string;
  status?: number;
  duracionMs?: number;
  codigo?: string;
  detalle?: string;
}

export interface EntradaLog {
  timestamp: string;
  nivel: NivelLog;
  mensaje: string;
  requestId: string | null;
  reservaId: string | null;
  metodo?: string;
  ruta?: string;
  status?: number;
  duracionMs?: number;
  codigo?: string;
  detalle?: string;
}

interface RequestBasico {
  params?: Record<string, string | string[] | undefined>;
  baseUrl?: string;
  path?: string;
  originalUrl?: string;
}

interface ResponseBasico {
  locals?: Record<string, unknown>;
}

const PATRON_RESERVA_EN_RUTA = /^\/reservas\/([^/?#]+)/;

function textoNoVacio(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

/**
 * Extrae el identificador de reserva sin leer cuerpo, query ni encabezados sensibles.
 */
export function extraerReservaId(req?: RequestBasico, res?: ResponseBasico): string | null {
  const desdeLocals = textoNoVacio(res?.locals?.reservaId);
  if (desdeLocals) return desdeLocals;

  const desdeParams = textoNoVacio(req?.params?.id);
  if (desdeParams) return desdeParams;

  const rutaCombinada =
    typeof req?.path === 'string' ? `${req.baseUrl ?? ''}${req.path}` : undefined;
  const ruta = textoNoVacio(rutaCombinada) ?? textoNoVacio(req?.originalUrl);
  if (!ruta) return null;

  const coincidencia = PATRON_RESERVA_EN_RUTA.exec(ruta);
  return coincidencia?.[1] ?? null;
}

/**
 * Construye una entrada JSON acotada a campos seguros y la emite por consola.
 */
export function registrarLog(
  nivel: NivelLog,
  mensaje: string,
  contexto: ContextoLog = {},
): EntradaLog {
  const entrada: EntradaLog = {
    timestamp: new Date().toISOString(),
    nivel,
    mensaje,
    requestId: textoNoVacio(contexto.requestId),
    reservaId: textoNoVacio(contexto.reservaId),
  };

  if (typeof contexto.metodo === 'string' && contexto.metodo !== '') {
    entrada.metodo = contexto.metodo;
  }
  if (typeof contexto.ruta === 'string' && contexto.ruta !== '') {
    entrada.ruta = contexto.ruta;
  }
  if (typeof contexto.status === 'number') {
    entrada.status = contexto.status;
  }
  if (typeof contexto.duracionMs === 'number') {
    entrada.duracionMs = contexto.duracionMs;
  }
  if (typeof contexto.codigo === 'string' && contexto.codigo !== '') {
    entrada.codigo = contexto.codigo;
  }
  if (typeof contexto.detalle === 'string' && contexto.detalle !== '') {
    entrada.detalle = contexto.detalle;
  }

  const serializado = JSON.stringify(entrada);
  switch (nivel) {
    case 'ERROR':
      console.error(serializado);
      break;
    case 'WARN':
      console.warn(serializado);
      break;
    case 'INFO':
      console.log(serializado);
      break;
  }

  return entrada;
}

export const logger = {
  info: (mensaje: string, contexto?: ContextoLog): EntradaLog =>
    registrarLog('INFO', mensaje, contexto),
  warn: (mensaje: string, contexto?: ContextoLog): EntradaLog =>
    registrarLog('WARN', mensaje, contexto),
  error: (mensaje: string, contexto?: ContextoLog): EntradaLog =>
    registrarLog('ERROR', mensaje, contexto),
};
