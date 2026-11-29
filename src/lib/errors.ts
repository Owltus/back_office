/*
 * Messages d'erreur affichables. Un seul module pour tous les domaines.
 *
 * 1. `errorMessage` : texte brut d'une erreur, sans action ni règle de code.
 *    `String(err)` ne convient pas : Supabase ne lève pas des `Error`. Un échec
 *    PostgREST arrive sous la forme d'un objet ORDINAIRE — `{ message, code,
 *    details, hint }` — sur lequel `String()` répond « [object Object] », jetant
 *    la seule information utile.
 *
 * 2. `messageErreur(err, action, regle)` : phrase courte pour l'utilisateur,
 *    « <action> : … ». Jamais le message brut d'une erreur de la base (tables,
 *    contraintes, colonnes : audit de sécurité du 2026-09-28). Chaque domaine
 *    fournit sa `RegleErreur` : la phrase de refus de droits (42501) et, si
 *    besoin, ses messages propres par code (`parCode`), lus avant les familles
 *    communes (23505, 23xx / 22xx, autres codes, erreur du navigateur).
 */

/** Texte brut : le message d'une erreur, quelle que soit sa forme. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  if (err !== null && typeof err === 'object' && 'message' in err) {
    const message = (err as { message: unknown }).message
    if (typeof message === 'string' && message) return message
  }
  return 'erreur inconnue'
}

/** Règles d'un domaine pour `messageErreur`. */
export interface RegleErreur {
  /** Phrase d'un refus de droits de la base (code 42501). */
  droits: (action: string) => string
  /**
   * Messages propres au domaine, testés après le refus de droits et avant les
   * familles communes. Rend `null` pour laisser la règle commune s'appliquer.
   */
  parCode?: (err: unknown, action: string) => string | null
}

/** Code SQLSTATE ou PostgREST d'une erreur objet, sinon `undefined`. */
export function codeErreurBase(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null
    ? (err as { code?: string }).code
    : undefined
}

/**
 * Phrase courte pour l'utilisateur. `action` décrit ce qui a échoué
 * (« Création impossible », « Suppression impossible »…).
 */
export function messageErreur(
  err: unknown,
  action: string,
  regle: RegleErreur,
): string {
  const code = codeErreurBase(err)
  if (code === '42501') return regle.droits(action)
  const propre = regle.parCode ? regle.parCode(err, action) : null
  if (propre !== null) return propre
  // Erreur de la BASE (code SQLSTATE ou PostgREST) : une phrase par famille.
  if (typeof code === 'string' && code !== '') {
    if (code === '23505') return `${action} : cet élément existe déjà.`
    if (code.startsWith('23') || code.startsWith('22')) {
      return `${action} : la base a refusé ces données.`
    }
    return `${action}. Réessayez dans un instant.`
  }
  // Erreur du navigateur (réseau, conversion d'image…) : son message est
  // le nôtre ou celui du navigateur, sans détail de la base.
  const detail = err instanceof Error ? err.message : null
  return detail ? `${action} : ${detail}` : `${action}.`
}
