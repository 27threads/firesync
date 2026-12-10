import { defineConfig, devices } from '@playwright/test';

// O front sobe à parte (FRONTEND_URL). Na esteira, o job e2e sobe o front antes de rodar as jornadas.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.FRONTEND_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    // O service worker do site (passo 9) responderia no lugar das rotas simuladas com page.route; só a jornada
    // sem sinal (semSinal.spec.ts) o liga.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'] } }, // o jurado pode abrir no celular
  ],
});
