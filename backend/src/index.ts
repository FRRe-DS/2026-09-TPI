
import './telemetry/sdk';
import { app } from './app';
import { config } from './config/env';

import { iniciarActivacionAutomatica } from './tareas/activacionAutomatica';
import { iniciarRecordatorios } from './tareas/recordatorios';
import { iniciarTareaVencimiento } from './tareas/vencimiento';

app.listen(config.port, () => {
  console.log(`M9 Reservas escuchando en http://localhost:${config.port}`);
  console.log(`Salud: http://localhost:${config.port}/health`);
  console.log(`Docs:  http://localhost:${config.port}/docs`);

  // Iniciamos las tareas automáticas de Persona 4.
  iniciarRecordatorios();
  iniciarActivacionAutomatica();
  iniciarTareaVencimiento();
});
