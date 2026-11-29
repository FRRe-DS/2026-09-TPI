import { expect, test } from '@playwright/test';
import { fechaLocal, formularioNuevaReserva, ingresar, marcarOrigenYDestino } from './ayudas';

test('reservar con fecha fuera de la ventana y ver el rechazo', async ({ page }) => {
  await ingresar(page);
  const formulario = formularioNuevaReserva(page);
  await marcarOrigenYDestino(page);

  // Menos de 60 minutos de anticipación: el backend la rechaza (RF-9.2)
  await formulario.locator('input[type="datetime-local"]').fill(fechaLocal(20));
  await formulario.getByRole('button', { name: 'Reservar' }).click();

  await expect(formulario.getByRole('alert')).toContainText('60 minutos');
  await expect(formulario.getByText('Reserva creada')).toHaveCount(0);
});
