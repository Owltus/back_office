/*
 * Message affichable d'une écriture du Planning. Comme le Classeur : jamais
 * le message brut d'une erreur de la base (tables, contraintes), SAUF pour
 * nos codes propres PL400 / PL409 / PL423, dont le message est écrit en
 * clair par la migration 20261027110000 pour être montré tel quel.
 *
 * Le moteur commun est dans `#/lib/errors.ts` ; ce domaine ajoute ses codes
 * propres, ses messages de doublon et le suffixe des écritures partielles.
 */

import {
  codeErreurBase,
  messageErreur as messageErreurCommun,
  type RegleErreur,
} from '#/lib/errors.ts'

interface ErreurPostgres {
  code?: string
  message?: string
}

const CODES_EN_CLAIR = new Set(['PL400', 'PL409', 'PL423'])

export function codeErreur(err: unknown): string | undefined {
  return codeErreurBase(err)
}

/** L'indice joint par la base à un refus (`hint`), qui dit ce que l'écran
 * peut proposer (« passer_en_manuel » : suppression d'un horaire réalisé). */
export function indiceErreur(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null
    ? ((err as { hint?: string }).hint ?? undefined)
    : undefined
}

/** Une écriture en plusieurs temps qui a échoué APRÈS un premier temps
 * réussi (relecture du 2026-11-06) : le message le dit. */
export function partielle(err: unknown): unknown {
  return typeof err === 'object' && err !== null
    ? Object.assign(err, { partielle: true })
    : Object.assign(new Error(String(err)), { partielle: true })
}

const PARTIELLE =
  ' Une partie a pu être enregistrée : votre saisie est gardée, vérifiez puis enregistrez à nouveau.'

/** Messages propres au Planning, lus après le refus de droits. */
function parCodePlanning(err: unknown, action: string): string | null {
  const code = codeErreur(err)
  if (code && CODES_EN_CLAIR.has(code)) {
    const message = (err as ErreurPostgres).message
    if (message) return message
  }
  if (code === '23505') {
    // Le nom de la règle refusée dit laquelle (audit RH du 2026-11-01 : un
    // horaire en double ne parle pas d'une personne).
    const brut = `${(err as ErreurPostgres).message ?? ''} ${(err as { details?: string }).details ?? ''}`
    if (brut.includes('horaires_heures'))
      return `${action} : un horaire aux mêmes heures existe déjà.`
    if (brut.includes('nom_unique'))
      return `${action} : un autre élément porte déjà ce nom. Pour échanger deux noms, donnez d'abord un autre nom à l'un d'eux.`
    if (brut.includes('un_par_jour') || !brut.trim())
      return `${action} : cette personne a déjà un shift ce jour-là, un seul par jour.`
    return `${action} : cet élément existe déjà.`
  }
  return null
}

const REGLE_PLANNING: RegleErreur = {
  droits: (action) =>
    `${action} : vos droits sur la page Planning ne le permettent pas.`,
  parCode: parCodePlanning,
}

export function messageErreur(
  err: unknown,
  action = 'Opération impossible',
): string {
  const m = messageErreurCommun(err, action, REGLE_PLANNING)
  return typeof err === 'object' &&
    err !== null &&
    (err as { partielle?: boolean }).partielle
    ? `${m}${PARTIELLE}`
    : m
}

/** Refus de la base levé pour une écriture qui n'a touché aucune ligne
 * (RLS : un update ou un delete refusé rend 0 ligne SANS erreur). */
export function refusDroits(): Error & { code: string } {
  return Object.assign(new Error('refus'), { code: '42501' })
}

/** Message d'un jour passé, le même que celui de la base (PL409, migration
 * 20261118160000) : l'écran le dit avant d'essayer d'écrire. */
export const MSG_JOUR_PASSE =
  'On ne touche pas au passé : ce jour est terminé. Seule la gestion du planning peut le corriger.'

/** Un jour passé est figé pour l'écriture et reste libre pour la gestion
 * (décision utilisateur du 2026-11-18). Dates au format AAAA-MM-JJ, à Paris. */
export function jourFige(
  date: string,
  aujourdhui: string,
  gerer: boolean,
): boolean {
  return !gerer && date < aujourdhui
}
