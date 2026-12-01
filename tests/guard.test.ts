import { describe, expect, it } from 'vitest';
import { scanBuild, keyMarkers, parseAtelierRows, KEY_WINDOW } from '../scripts/lib/guard.mjs';

// Données FACTICES (aucune vraie réponse du pack) : 40 questions avec une suite de réponses inventée.
const FAKE_KEYS = 'ABCDEEDCBAACEBDDBECAABBCCDDEEAACCEEBBDDA';
const fakeRows = FAKE_KEYS.split('').map((k, i) => ['og', 900 + i, 'CR', 'E', 'Notion', 'Fam', k, 1]);
const fakeHtml = `<script>\nconst D=${JSON.stringify({ Q: fakeRows, P: {}, errata: {} })};\nconst X=1;`;

describe('garde copyright', () => {
  it('lit le bloc const D= sans eval', () => {
    expect(parseAtelierRows(fakeHtml)).toHaveLength(40);
    expect(() => parseAtelierRows('<html></html>')).toThrow(/introuvable/);
  });

  it('découpe les bonnes réponses en suites de longueur fixe', () => {
    const m = keyMarkers(fakeRows);
    expect(m).toHaveLength(2);
    expect(m[0]).toBe(FAKE_KEYS.slice(0, KEY_WINDOW));
  });

  it('ignore les questions sans réponse (TPA)', () => {
    const rows = [...fakeRows, ['og', 999, 'TPA', 'E', 'n', 'f', '', 1]];
    expect(keyMarkers(rows)).toHaveLength(2);
  });

  it('accepte un build propre', () => {
    const files = [
      { path: 'index.html', content: '<html><body>GMAT Coach</body></html>' },
      { path: 'assets/index-abc.js', content: 'const TABS=["Aujourd’hui","Séance"];const KEYS="ABCDE";' },
    ];
    expect(scanBuild(files, keyMarkers(fakeRows))).toEqual([]);
  });

  it('refuse un fichier du pack copié dans le build', () => {
    expect(scanBuild([{ path: 'gmat-pack-prive.json', content: '{}' }])).toHaveLength(1);
    expect(scanBuild([{ path: 'assets/atelier-gmat.html', content: '' }])).toHaveLength(1);
  });

  it('refuse une ligne de corrigé au format de l’atelier', () => {
    const p = scanBuild([{ path: 'a.js', content: 'x=[["og",620,"CR","E"]]' }]);
    expect(p[0]).toMatch(/Ligne de corrigé/);
  });

  it('refuse une suite de bonnes réponses, collée ou séparée', () => {
    const seq = FAKE_KEYS.slice(0, KEY_WINDOW);
    const glued = scanBuild([{ path: 'a.js', content: `k="${seq}"` }], keyMarkers(fakeRows));
    const spaced = scanBuild(
      [{ path: 'b.js', content: `k=[${seq.split('').map((c) => `"${c}"`).join(',')}]` }],
      keyMarkers(fakeRows),
    );
    expect(glued).toHaveLength(1);
    expect(spaced).toHaveLength(1);
  });
});
