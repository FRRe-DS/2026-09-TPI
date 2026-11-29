import { defineConfig, devices } from '@playwright/test';

// Pruebas E2E (RNF-07). No van en el CI: se corren contra el sistema levantado con docker compose up.
// La URL a probar se pasa en E2E_URL, por ejemplo: E2E_URL=http://localhost:5173 npm run e2e
const url = process.env.E2E_URL;
if (!url) {
  throw new Error('Falta la variable E2E_URL con la dirección del front a probar');
}

export default defineConfig({
  testDir: './e2e',
  // Los recorridos usan el mismo usuario y la misma base: se corren de a uno
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // El mapa consulta servicios públicos que a veces tardan: se deja margen
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: url,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
