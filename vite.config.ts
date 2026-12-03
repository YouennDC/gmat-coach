import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages sert le site sous /gmat-coach/ (nom du dépôt, à confirmer à la création).
const BASE = '/gmat-coach/';

export default defineConfig({
  base: BASE,
  plugins: [
    preact(),
    VitePWA({
      // « prompt » : le nouveau service worker attend que l'utilisateur clique sur « Recharger ».
      registerType: 'prompt',
      injectRegister: false, // l'enregistrement est fait par useRegisterSW (UpdateBanner)
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: BASE,
        name: 'GMAT Coach',
        short_name: 'GMAT Coach',
        description: 'Plan de révision GMAT Focus, séances chronométrées et carnet d’erreurs, hors ligne.',
        lang: 'fr',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'any',
        background_color: '#f6f7f9',
        theme_color: '#1f3a5f',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Raccourcis d'icône (V2.2b) : appui long sur l'icône (Chrome Android ; non pris en charge sur iPadOS).
        shortcuts: [
          { name: 'Calcul 2 min', short_name: 'Calcul', url: `${BASE}#/minute/calc`, description: 'Mode Minute : calcul mental' },
          { name: 'Mes règles', short_name: 'Règles', url: `${BASE}#/minute/regles`, description: 'Mode Minute : cartes « Mes règles » dues' },
          { name: 'Une TA', short_name: 'Une TA', url: `${BASE}#/minute/ta`, description: 'Mode Minute : une question Table Analysis générée' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: `${BASE}index.html`,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
