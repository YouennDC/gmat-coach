# GMAT Coach

PWA hors ligne pour piloter une révision GMAT Focus : plan, séances chronométrées, carnet d'erreurs.

## Contenu privé
Le dépôt ne contient **aucun** énoncé, option, explication ni corrigé des livres officiels.
Les corrigés et l'index forment un pack privé, importé localement sur chaque appareil (à partir de V1.1).
Le dossier `import/` est ignoré par git, et `npm run test:guard` vérifie que le build n'en contient rien.

## Commandes
| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement (sans service worker) |
| `npm run build` | vérification des types + build de production dans `dist/` |
| `npm run preview` | sert `dist/` sur http://localhost:4173/gmat-coach/ |
| `npm test` | tests unitaires (Vitest) |
| `npm run test:guard` | garde copyright sur `dist/` |
| `npm run test:e2e` | tests de bout en bout (Playwright : Pixel 7, iPad portrait/paysage) |
| `npm run check` | tout ce qui précède, dans l'ordre |
| `npm run icons` | régénère les icônes PNG de `public/` |

Première installation des navigateurs de test : `npx playwright install chromium webkit`.

## Versions retenues (relevées sur npm le 29/11/2026)
Vite 8.4.0 · TypeScript 6.0.3 · Preact 10.29.8 · @preact/preset-vite 2.10.6 · vite-plugin-pwa 2.0.0 ·
workbox-window 7.4.1 · Vitest 5.1.2 · @playwright/test 1.65.1 · Node ≥ 22 (testé avec 26.13).
