import { expect, test } from '@playwright/test';
import { crearReserva, filaDeReserva, ingresar } from './ayudas';

test('cancelar una reserva y verla CANCELADA en el historial', async ({ page }) => {
  await ingresar(page);
  const fecha = await crearReserva(page);
  const fila = filaDeReserva(page, fecha);

  await fila.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByPlaceholder('Motivo de la cancelación').fill('Prueba E2E de cancelación');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(fila).toContainText('CANCELADA');

  // En el detalle: estado CANCELADA y la cancelación registrada en el historial
  await fila.click();
  await expect(page.getByRole('heading', { name: 'Detalle de la reserva' })).toBeVisible();
  await expect(page.getByText('Estado: CANCELADA')).toBeVisible();
  const historial = page.locator('.tabla');
  await expect(historial).toContainText('Cancelación');
  await expect(historial).toContainText('CONFIRMADA → CANCELADA');
  await expect(historial).toContainText('Motivo: Prueba E2E de cancelación');
});
