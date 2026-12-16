// ============================================================
// Paliers d'un jeu — déblocage au chargement d'une sauvegarde. PURE.
// Chaque jeu plafonne `unlockedTier` à son dernier palier du moment.
// Le jour où l'on en ajoute, un enfant qui avait réussi l'ancien
// dernier palier garde l'ancien plafond : le nouveau resterait fermé.
// ============================================================

/** Étoiles qui ouvrent le palier suivant (règle commune à tous les jeux). */
const STARS_TO_OPEN = 2

export interface TierProgress {
  bestStars: Readonly<Record<number, number | undefined>>
  unlockedTier: number
}

/**
 * Rouvre les paliers gagnés d'une sauvegarde : le palier qui suit chaque
 * palier réussi (2 étoiles ou plus). Ne referme jamais un palier ouvert et
 * ne touche pas aux étoiles. À appeler au chargement, dans tout jeu dont la
 * liste de paliers s'est allongée.
 */
export function reopenTiers<P extends TierProgress>(saved: P, tierCount: number): P {
  let open = saved.unlockedTier
  for (let t = 0; t < tierCount - 1; t++) {
    if ((saved.bestStars[t] ?? 0) >= STARS_TO_OPEN) open = Math.max(open, t + 1)
  }
  return { ...saved, unlockedTier: Math.min(open, tierCount - 1) }
}
