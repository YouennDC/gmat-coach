// Onglets de l'application et routage par fragment d'URL (#/aujourdhui, …).
// Module pur (sans DOM) : testé dans tests/tabs.test.ts.

export const TABS = [
  { id: 'aujourdhui', label: 'Aujourd’hui' },
  { id: 'seance', label: 'Séance' },
  { id: 'erreurs', label: 'Erreurs' },
  { id: 'plan', label: 'Plan' },
  { id: 'plus', label: 'Plus' },
] as const;

export type TabId = (typeof TABS)[number]['id'];

export const DEFAULT_TAB: TabId = 'aujourdhui';

const IDS = new Set<string>(TABS.map((t) => t.id));

export function isTabId(value: string): value is TabId {
  return IDS.has(value);
}

/** « #/plan » → « plan ». Tout fragment inconnu ou vide renvoie l'onglet par défaut. */
export function tabFromHash(hash: string): TabId {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return isTabId(id) ? id : DEFAULT_TAB;
}

export function hashForTab(id: TabId): string {
  return `#/${id}`;
}
