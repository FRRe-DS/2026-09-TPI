import { expect, test } from '@playwright/test';
import { ingresar } from './ayudas';

test('ingresar con usuario y contraseña', async ({ page }) => {
  await ingresar(page);
  await expect(page.getByRole('heading', { name: 'Nueva reserva' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mis reservas' })).toBeVisible();
});
