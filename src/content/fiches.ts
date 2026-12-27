// Fiches méthode, intégrées au build depuis content/fiches-methode-quant.md (contenu original, publié : décision du 7/12).
import md from '../../content/fiches-methode-quant.md?raw';
import cours from '../../content/cartes-cours.md?raw';
import { parseFiches, type Fiche } from '../domain/fiches.ts';

/** Fiches méthode (F), puis cartes de cours reformulées à partir des trois livres (C). */
export const FICHES: Fiche[] = [...parseFiches(md), ...parseFiches(cours)];
