/*
 * Attention portée au planning du parking : quelqu'un s'en sert-il en ce moment ?
 *
 * Le temps réel (postgres_changes) fait sonder la base en continu tant qu'un
 * poste est abonné, même si personne ne regarde. On ne le garde donc que
 * lorsque la page est UTILISÉE : onglet affiché ET un geste récent. Sinon la
 * page passe en veille : plus de canal, une relecture périodique à la place.
 */

/** Sans geste pendant ce temps, la page n'est plus considérée comme utilisée. */
export const ATTENTION_DELAI_MS = 5 * 60_000

/** En veille (onglet affiché, personne dessus) : une relecture à ce rythme. */
export const VEILLE_RELECTURE_MS = 30_000

/** À quel rythme on vérifie que le dernier geste n'est pas trop ancien. */
export const ATTENTION_CONTROLE_MS = 15_000

export type EtatAttention = {
  /** L'onglet est affiché (pas en arrière-plan, pas réduit). */
  visible: boolean
  /** Horodatage du dernier geste (souris, clavier, doigt, molette). */
  dernierGeste: number
  maintenant: number
  delai?: number
}

/** Vrai quand la page est affichée et qu'un geste date de moins de `delai`. */
export function estAttentif({
  visible,
  dernierGeste,
  maintenant,
  delai = ATTENTION_DELAI_MS,
}: EtatAttention): boolean {
  if (!visible) return false
  return maintenant - dernierGeste < delai
}
