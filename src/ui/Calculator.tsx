import { useState } from 'preact/hooks';
import { initialCalc, press } from '../domain/calculator';

const KEYS = ['AC', 'CE', '←', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '='];
const LABEL: Record<string, string> = { AC: 'Tout effacer', CE: 'Effacer la saisie', '←': 'Effacer le dernier chiffre', '±': 'Changer le signe' };

/** Calculatrice de base, affichée seulement en Data Insights. */
export function Calculator() {
  const [s, setS] = useState(initialCalc);
  return (
    <div class="calc" data-testid="calculator">
      <output class="calc-display" aria-live="polite">
        {s.error ? 'Erreur' : s.display}
      </output>
      <div class="calc-keys">
        {KEYS.map((k) => (
          <button
            key={k}
            class={`calc-key ${'÷×−+='.includes(k) ? 'op' : ''} ${k === 'AC' || k === 'CE' ? 'clear' : ''}`}
            aria-label={LABEL[k]}
            onClick={() => setS((x) => press(x, k))}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}
