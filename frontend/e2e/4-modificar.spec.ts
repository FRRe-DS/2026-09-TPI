import { expect, test } from '@playwright/test';
import { crearReserva, filaDeReserva, ingresar } from './ayudas';

test('modificar una reserva', async ({ page }) => {
  await ingresar(page);
  const fecha = await crearReserva(page);

  await filaDeReserva(page, fecha).click();
  await expect(page.getByRole('heading', { name: 'Detalle de la reserva' })).toBeVisible();
  await page.getByRole('button', { name: 'Modificar o reprogramar' }).click();

  // Se cambia el tipo de vehículo (la reserva se creó en AUTO)
  const formulario = page.locator('form', { has: page.getByRole('heading', { name: 'Modificar o reprogramar' }) });
  await formulario.getByLabel('Tipo de vehículo').selectOption('MOTO');
  await formulario.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByText('Nueva tarifa estimada')).toBeVisible();
  await expect(page.getByText('Vehículo: MOTO')).toBeVisible();
  await expect(page.getByText('Vehículo: AUTO → MOTO')).toBeVisible();
});
