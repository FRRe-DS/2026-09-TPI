import { Router } from 'express';
import {
  crearReservaCtrl,
  consultarReservaCtrl,
  listarReservasCtrl,
} from '../controllers/crearConsultar.controller';
import {
  modificarReservaCtrl,
  cancelarReservaCtrl,
  historialReservaCtrl,
} from '../controllers/modificarCancelar.controller';
import { activarReservaCtrl } from '../controllers/activar.controller';
import { despachoReservaCtrl } from '../controllers/despacho.controller';
export const reservasRouter = Router();

reservasRouter.post('/', crearReservaCtrl); // Oriana
reservasRouter.get('/', listarReservasCtrl); // Oriana (?clienteId=...)
reservasRouter.get('/:id', consultarReservaCtrl); // Oriana
reservasRouter.patch('/:id', modificarReservaCtrl);
reservasRouter.post('/:id/cancelar', cancelarReservaCtrl);
reservasRouter.get('/:id/historial', historialReservaCtrl);
reservasRouter.post('/:id/activar', activarReservaCtrl); // Bianca
reservasRouter.post('/:id/despacho', despachoReservaCtrl); // Bianca (lo llama M5)