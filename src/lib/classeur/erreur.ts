/*
 * Message d'erreur affichable d'une écriture Classeur.
 *
 * La base fait foi (RLS) : un compte sans le niveau requis obtient un refus
 * Postgres `42501` (insufficient_privilege) même si la garde UI a été
 * contournée. Ce refus doit s'afficher proprement, près de l'action, jamais
 * casser la page. Ton hôtelier : phrases courtes, pas de jargon SQL.
 *
 * Le moteur commun est dans `#/lib/errors.ts` ; ce domaine n'a que sa phrase
 * de refus de droits.
 */

import {
  codeErreurBase,
  messageErreur as messageErreurCommun,
  type RegleErreur,
} from '#/lib/errors.ts'

const CODE_DROITS = '42501'

const REGLE_CLASSEUR: RegleErreur = {
  droits: () =>
    'Modification refusée : vos droits sur la page Classeur ne le permettent pas.',
}

/** Vrai si l'erreur est un refus de droits de la base. */
export function estRefusDroits(err: unknown): boolean {
  return codeErreurBase(err) === CODE_DROITS
}

/**
 * Phrase courte pour l'utilisateur. `action` décrit ce qui a échoué
 * (« Création impossible », « Suppression impossible »…).
 */
export function messageErreur(
  err: unknown,
  action = 'Opération impossible',
): string {
  return messageErreurCommun(err, action, REGLE_CLASSEUR)
}
