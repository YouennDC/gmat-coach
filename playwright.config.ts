import { defineConfig, devices } from '@playwright/test';

// Les tests tournent sur le build de production (vite preview), car le service worker
// n'est généré qu'au build.
const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}/gmat-coach/`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    // Proche du téléphone Android (Chrome).
    { name: 'android-pixel7', use: { ...devices['Pixel 7'] } },
    // Proche de l'iPad (moteur WebKit ≠ Safari iPadOS réel : à revérifier sur l'appareil).
    { name: 'ipad-portrait', use: { ...devices['iPad (gen 11)'] } },
    { name: 'ipad-landscape', use: { ...devices['iPad (gen 11) landscape'] } },
  ],
  webServer: {
    command: `npm run preview`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
