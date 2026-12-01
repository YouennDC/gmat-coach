import { defineConfig } from 'vitest/config';

// Config séparée de vite.config.ts : les tests unitaires n'ont besoin ni de Preact ni du plugin PWA.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
});
