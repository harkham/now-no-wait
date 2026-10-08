// Calcul du butin d'une manche.
import { SCORE, VALUABLE_COUNT } from './constants';
import { CONTRACT_LABEL } from './crew';
import { FEAT_BONUS, FEATS } from './rules';
import type { HeistResult, ScoreLine } from './protocol';

export const ARREST_FEE = 50_000;
/** Mode Expert : majoration du butin. */
export const EXPERT_BONUS = 0.5;
/** Gros coup (bâtiment avec une mise) : majoration du butin d'un casse réussi. */
export const STAKE_BONUS = 0.5;
/** Gros coups : mise de chaque cambrioleur pour tenter ces bâtiments de la campagne (clé du bâtiment). */
export const STAKES: Record<string, number> = {
  ambassade: 300_000,
  reserve: 500_000,
  forteresse: 800_000,
};

export function fmtTime(s: number): string {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Nombre entier à la française : « 1 500 ». */
export function fmtNum(n: number): string {
  const sign = n < 0 ? '−' : '';
  return sign + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

export function fmtMoney(n: number): string {
  return fmtNum(n) + '\u00a0€';
}

/** Butin d'une manche, ligne par ligne ; `stake` : la mise du bâtiment (gros coup), le total peut alors être négatif. */
export function scoreHeist(h: HeistResult | null, duration: number, targetValidated: boolean, stake = 0): { lines: ScoreLine[]; total: number } {
  const lines: ScoreLine[] = [];
  if (!h) return { lines, total: 0 };
  if (h.diamond) {
    lines.push({ label: 'Le diamant', amount: SCORE.diamond, detail: 'dans le van' });
    const rem = Math.max(0, Math.floor(duration - h.time));
    if (rem > 0) lines.push({ label: 'Bonus de rapidité', amount: rem * SCORE.perSecond, detail: `${fmtTime(rem)} d’avance` });
  } else if (!targetValidated) {
    // Plan adverse jamais réussi : la compensation remplace les crédits partiels,
    // pour que ramener le diamant reste toujours plus rentable.
    lines.push({ label: 'Plan adverse non validé', amount: SCORE.diamond, detail: 'compensation' });
  } else {
    if (h.vaultOpened) lines.push({ label: 'Coffre percé', amount: SCORE.vaultOpened });
    if (h.diamondTouched) lines.push({ label: 'Diamant effleuré', amount: SCORE.diamondTouched });
  }
  if (h.valuables > 0)
    lines.push({ label: 'Objets de valeur', amount: h.valuables * SCORE.valuable, detail: `${h.valuables} / ${VALUABLE_COUNT}` });
  for (const c of h.contracts ?? []) lines.push({ label: `Contrat ${CONTRACT_LABEL[c]}`, amount: SCORE.contract, detail: 'rempli' });
  for (const f of h.feats ?? []) lines.push({ label: `Défi ${FEATS[f].icon} ${FEATS[f].name}`, amount: FEAT_BONUS, detail: 'réussi' });
  if (h.left)
    lines.push({ label: 'Complices abandonnés', amount: -h.left * ARREST_FEE, detail: `${h.left} resté${h.left > 1 ? 's' : ''} dans le bâtiment` });
  // Le Bon avocat (marché noir) prend à sa charge une arrestation de ceux qui l'ont pris.
  const fees = h.arrests - (h.lawyered ?? 0);
  if (fees > 0) lines.push({ label: 'Frais d’avocat', amount: -fees * ARREST_FEE, detail: `${fees} arrestation${fees > 1 ? 's' : ''}` });
  const sum = lines.reduce((a, l) => a + l.amount, 0);
  if (h.expert && sum > 0) lines.push({ label: 'Mode Expert', amount: Math.round(sum * EXPERT_BONUS), detail: `+${EXPERT_BONUS * 100} % du butin` });
  let total = Math.max(0, lines.reduce((a, l) => a + l.amount, 0));
  // Gros coup : la mise est payée quoi qu'il arrive ; réussi, le butin est majoré.
  if (stake > 0) {
    if (h.success && total > 0) {
      const bonus = Math.round(total * STAKE_BONUS);
      lines.push({ label: 'Gros coup', amount: bonus, detail: `+${STAKE_BONUS * 100} % : la mise a payé` });
      total += bonus;
    }
    lines.push({ label: 'Mise', amount: -stake, detail: h.success ? 'investie' : 'perdue' });
    total -= stake;
  }
  return { lines, total };
}
