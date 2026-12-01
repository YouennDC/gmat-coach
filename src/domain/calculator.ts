// Calculatrice de base (Data Insights) : quatre opérations, évaluation de gauche à droite comme
// une calculatrice de poche, pas de priorité des opérateurs (comportement de l'écran GMAT : à vérifier).

export interface CalcState {
  display: string;
  acc: number | null;
  op: '+' | '−' | '×' | '÷' | null;
  fresh: boolean;
  error: boolean;
}

export const initialCalc: CalcState = { display: '0', acc: null, op: null, fresh: true, error: false };

const MAX_DIGITS = 12;

function apply(a: number, op: NonNullable<CalcState['op']>, b: number): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

export function format(x: number): string {
  if (!Number.isFinite(x)) return 'Erreur';
  const r = Number.parseFloat(x.toPrecision(MAX_DIGITS));
  return String(r);
}

export function press(s: CalcState, key: string): CalcState {
  // AC : tout effacer (résultat, opération en attente, saisie). « C » reste accepté comme alias.
  if (key === 'AC' || key === 'C') return initialCalc;
  // CE : effacer seulement la saisie en cours ; l'opération en attente est conservée.
  if (key === 'CE') return s.error ? initialCalc : { ...s, display: '0', fresh: true };
  if (s.error) return key >= '0' && key <= '9' ? press(initialCalc, key) : s;
  if (/^[0-9]$/.test(key)) {
    if (s.fresh) return { ...s, display: key, fresh: false };
    if (s.display.replace(/[-.]/g, '').length >= MAX_DIGITS) return s;
    return { ...s, display: s.display === '0' ? key : s.display + key };
  }
  if (key === '.') {
    if (s.fresh) return { ...s, display: '0.', fresh: false };
    return s.display.includes('.') ? s : { ...s, display: s.display + '.' };
  }
  if (key === '±') return { ...s, display: s.display.startsWith('-') ? s.display.slice(1) : s.display === '0' ? '0' : `-${s.display}` };
  if (key === '←') {
    if (s.fresh) return s;
    const d = s.display.slice(0, -1);
    return { ...s, display: d === '' || d === '-' ? '0' : d };
  }
  const cur = Number(s.display);
  if (key === '=') {
    if (s.op === null || s.acc === null) return { ...s, fresh: true };
    const r = apply(s.acc, s.op, cur);
    return { display: format(r), acc: null, op: null, fresh: true, error: !Number.isFinite(r) };
  }
  if (key === '+' || key === '−' || key === '×' || key === '÷') {
    if (s.op !== null && s.acc !== null && !s.fresh) {
      const r = apply(s.acc, s.op, cur);
      return { display: format(r), acc: r, op: key, fresh: true, error: !Number.isFinite(r) };
    }
    return { ...s, acc: cur, op: key, fresh: true };
  }
  return s;
}
