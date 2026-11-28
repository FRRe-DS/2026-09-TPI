import { config } from '../config/env';
import { vencerReservasPasadas } from '../services/vencimiento.service';

// Corre el vencimiento cada INTERVALO_TAREAS_SEG. La arranca index.ts (Persona 4).
// Devuelve una función para detenerla.
export function iniciarTareaVencimiento(): () => void {
  let enCurso = false;
  const timer = setInterval(async () => {
    if (enCurso) return; // no empieza otra corrida si la anterior no terminó
    enCurso = true;
    try {
      await vencerReservasPasadas();
    } catch (error) {
      console.error('Error en la tarea de vencimiento:', error);
    } finally {
      enCurso = false;
    }
  }, config.intervaloTareasSeg * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}