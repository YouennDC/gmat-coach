import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// Tests LOCAUX (hors CI) avec les données privées de import/ : npm run test:local
export default defineConfig({
  ...base,
  testDir: 'e2e-local',
  retries: 0,
  projects: [{ name: 'android-pixel7', use: { ...devices['Pixel 7'] } }],
});
