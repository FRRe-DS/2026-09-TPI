import { expect, type Page } from '@playwright/test';

// El usuario y la clave de prueba no van en el código: se pasan en E2E_USUARIO y E2E_CLAVE
function variable(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable ${nombre} para las pruebas E2E`);
  return valor;
}

// Datos de prueba para los servicios externos de OpenStreetMap que usa el mapa.
// No son módulos de la plataforma: se responden desde la prueba para que el resultado
// no dependa de que esos servicios estén lentos, caídos o limiten los pedidos.
// La app, el backend, la base y Keycloak se usan de verdad.
const DIRECCIONES_DE_PRUEBA = [
  { road: 'French', house_number: '414', city: 'Resistencia' },
  { road: 'Avenida Sarmiento', house_number: '1500', city: 'Resistencia' },
];

export async function simularServiciosDelMapa(page: Page) {
  let consultas = 0;
  // Nominatim: punto tocado en el mapa -> dirección
  await page.route('https://nominatim.openstreetmap.org/**', (route) =>
    route.fulfill({ json: { address: DIRECCIONES_DE_PRUEBA[consultas++ % DIRECCIONES_DE_PRUEBA.length] } }),
  );
  // Photon: texto -> lugares (las pruebas marcan en el mapa, pero se responde igual por si se usa)
  await page.route('https://photon.komoot.io/**', (route) => route.fulfill({ json: { features: [] } }));
  // OSRM: ruta y distancia entre los dos puntos
  await page.route('https://router.project-osrm.org/**', (route) =>
    route.fulfill({
      json: {
        routes: [
          {
            distance: 2500,
            geometry: { coordinates: [[-58.9839, -27.4606], [-58.9700, -27.4500]] },
          },
        ],
      },
    }),
  );
  // Imágenes del mapa: no hacen falta para las pruebas
  await page.route('https://*.tile.openstreetmap.org/**', (route) => route.abort());
}

// Ingresa con Keycloak y espera a que aparezca la pantalla de reservas
export async function ingresar(page: Page) {
  await simularServiciosDelMapa(page);
  await page.goto('/');
  await page.locator('#username').fill(variable('E2E_USUARIO'));
  await page.locator('#password').fill(variable('E2E_CLAVE'));
  await page.locator('#kc-login').click();
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible();
}

// Fecha y hora local dentro de "minutos", en el formato del input datetime-local: "2026-11-30T15:30"
export function fechaLocal(minutos: number): string {
  const fecha = new Date(Date.now() + minutos * 60_000);
  return new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// Una fecha válida distinta en cada reserva, para poder encontrar su fila en la lista
export function fechaValidaAlAzar(): string {
  const dias = 2 + Math.floor(Math.random() * 20);
  const minutos = Math.floor(Math.random() * 24 * 60);
  return fechaLocal(dias * 24 * 60 + minutos);
}

// Cómo muestra la lista esa fecha (formato argentino de 24 h)
export function fechaComoEnLaLista(page: Page, fecha: string): Promise<string> {
  return page.evaluate(
    (valor) =>
      new Date(valor).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }),
    fecha,
  );
}

export function formularioNuevaReserva(page: Page) {
  return page.locator('form', { has: page.getByRole('heading', { name: 'Nueva reserva' }) });
}

// Marca origen y destino tocando el mapa (las direcciones salen de los datos de prueba)
export async function marcarOrigenYDestino(page: Page) {
  const formulario = formularioNuevaReserva(page);
  const mapa = formulario.locator('.mapa');
  const campos = formulario.locator('.buscador input');
  await expect(mapa).toBeVisible();
  const caja = await mapa.boundingBox();
  if (!caja) throw new Error('No se encontró el mapa');

  await page.mouse.click(caja.x + caja.width * 0.35, caja.y + caja.height * 0.4);
  await expect(campos.nth(0)).toHaveValue('French 414, Resistencia');
  await page.mouse.click(caja.x + caja.width * 0.65, caja.y + caja.height * 0.6);
  await expect(campos.nth(1)).toHaveValue('Avenida Sarmiento 1500, Resistencia');
}

// Crea una reserva desde el formulario y devuelve cómo aparece su fecha en la lista
export async function crearReserva(page: Page, fecha = fechaValidaAlAzar()): Promise<string> {
  const formulario = formularioNuevaReserva(page);
  await marcarOrigenYDestino(page);
  await formulario.locator('input[type="datetime-local"]').fill(fecha);
  await formulario.getByRole('button', { name: 'Reservar' }).click();
  await expect(formulario.getByText('Reserva creada')).toBeVisible();
  return fechaComoEnLaLista(page, fecha);
}

// La fila de la lista que corresponde a esa fecha
export function filaDeReserva(page: Page, fechaEnLista: string) {
  return page.locator('.tabla tbody tr', { hasText: fechaEnLista });
}
