import { expect, test } from '@playwright/test';
import { crearReserva, filaDeReserva, formularioNuevaReserva, ingresar } from './ayudas';

test('crear una reserva y ver su tarifa y condiciones', async ({ page }) => {
  await ingresar(page);
  const fecha = await crearReserva(page);

  const confirmacion = formularioNuevaReserva(page).locator('.confirmacion');
  await expect(confirmacion).toContainText('Tarifa estimada');
  await expect(confirmacion).toContainText('Confirmación');
  await expect(confirmacion).toContainText('Modificación');
  await expect(confirmacion).toContainText('Cancelación');

  // La reserva nueva aparece en la lista
  await expect(filaDeReserva(page, fecha)).toBeVisible();
});
