/*
 * Message affichable d'une écriture de la Facturation (correction de
 * l'historique). Jamais le message brut de la base : les RPC refusent par
 * « not authorized » (P0001) hors gestion, une facture absente par P0002, une
 * correction sans imputation par 22023.
 */

import {
  codeErreurBase,
  messageErreur as messageErreurCommun,
} from '#/lib/errors.ts'
import type { RegleErreur } from '#/lib/errors.ts'

const REGLE: RegleErreur = {
  droits: (action) =>
    `${action} : il faut le droit de gestion de la facturation.`,
  parCode: (err, action) => {
    const code = codeErreurBase(err)
    if (code === 'P0002')
      return `${action} : cette facture n’est plus dans l’historique.`
    if (code === '22023')
      return `${action} : choisissez au moins une imputation.`
    if (code === 'P0001')
      return `${action} : il faut le droit de gestion de la facturation.`
    return null
  },
}

export function messageErreur(err: unknown, action: string): string {
  return messageErreurCommun(err, action, REGLE)
}
