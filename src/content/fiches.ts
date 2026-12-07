// Fiches méthode, intégrées au build depuis content/fiches-methode-quant.md (contenu original, publié : décision du 7/12).
import md from '../../content/fiches-methode-quant.md?raw';
import { parseFiches, type Fiche } from '../domain/fiches.ts';

export const FICHES: Fiche[] = parseFiches(md);
