import { describe, expect, it } from 'vitest';
import { DEFAULT_TAB, TABS, hashForTab, tabFromHash } from '../src/domain/tabs';

describe('onglets', () => {
  it('compte 5 onglets dans l’ordre demandé', () => {
    expect(TABS.map((t) => t.id)).toEqual(['aujourdhui', 'seance', 'erreurs', 'plan', 'plus']);
  });

  it('lit le fragment d’URL', () => {
    expect(tabFromHash('#/plan')).toBe('plan');
    expect(tabFromHash('#plus')).toBe('plus');
    expect(tabFromHash('#/seance/xyz')).toBe('seance');
    expect(tabFromHash('#/erreurs?j=3')).toBe('erreurs');
  });

  it('renvoie Aujourd’hui pour un fragment vide ou inconnu', () => {
    expect(tabFromHash('')).toBe(DEFAULT_TAB);
    expect(tabFromHash('#/inconnu')).toBe(DEFAULT_TAB);
    expect(DEFAULT_TAB).toBe('aujourdhui');
  });

  it('aller-retour hash ↔ onglet', () => {
    for (const t of TABS) expect(tabFromHash(hashForTab(t.id))).toBe(t.id);
  });
});
