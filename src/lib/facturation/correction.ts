import { clesDuJournal } from '#/lib/facturation/cles.ts'
import { sommesEnDouble } from '#/lib/facturation/imputations.ts'
import { memoireLignes, rangerLignes } from '#/lib/facturation/rangement.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

/*
 * CORRIGER UNE FACTURE DÉJÀ APPRISE (2026-12-17, demande utilisateur : « j'ai
 * mal imputé une facture… la rouvrir, modifier les imputations en surlignant
 * les zones, replacer un tampon, et remplacer l'apprentissage »). Logique PURE.
 *
 * Une facture redéposée et reconnue comme doublon (PDF d'origine, ou PDF
 * tamponné dont l'app a retiré le tampon, `sansTampon.ts`) se rouvre dans
 * l'état où elle avait été apprise : ses imputations, leurs comptes, ses lignes
 * cliquées à nouveau surlignées (retrouvées par leurs mots, comme le rangement
 * d'office) et, pour le reste, ses montants saisis. La personne corrige ce qui
 * est faux, tamponne, et l'ancien apprentissage est REMPLACÉ en une transaction
 * (`facturation_reapprendre_document`).
 */

/** Ce que le journal a gardé de la facture. */
export interface EntreeApprise {
  /** Clé du fournisseur appris avec la facture (null : sans fournisseur). */
  emetteur?: string | null
  codes: string[]
  comptes: Record<string, string>
  montants: Record<string, number>
  lignes: unknown[] | null
}

/** La facture rouverte dans l'état de son apprentissage, à corriger. */
export function preparerCorrection(
  r: Pick<InvoiceRecord, 'previews' | 'comptes'>,
  e: EntreeApprise,
): Partial<InvoiceRecord> {
  return { ...etatAppris(r, e), correction: true }
}

/** La facture telle qu'elle a été apprise (imputations, comptes, montants,
 *  lignes cliquées resurlignées), SANS l'ouvrir à la correction : c'est ainsi
 *  qu'un doublon s'affiche au dépôt (2026-12-17, demande utilisateur : « c'est
 *  un doublon, tu as toutes les informations pour le faire de la même
 *  manière »), tampon rempli. */
export function etatAppris(
  r: Pick<InvoiceRecord, 'previews' | 'comptes'>,
  e: EntreeApprise,
): Partial<InvoiceRecord> {
  const cles = clesDuJournal(e)
  const rangement = rangerLignes(r, cles, memoireLignes([e]), () => true, true)
  const codes = [...(rangement?.codes ?? [])]
  for (const c of cles) if (!codes.includes(c)) codes.push(c)
  // Montants : les lignes surlignées d'abord ; une imputation qui n'en a pas
  // reprend le montant appris (saisi à la main, ou ligne illisible aujourd'hui).
  const montants: Record<string, string> = { ...(rangement?.montants ?? {}) }
  const repris: string[] = []
  for (const c of codes)
    if (!montants[c] && Number.isFinite(e.montants[c])) {
      montants[c] = e.montants[c].toFixed(2).replace('.', ',')
      repris.push(c)
    }
  // Un montant repris qui compterait une ligne déjà surlignée ailleurs : retiré
  // (une somme, une imputation), la personne le saisit.
  for (const d of sommesEnDouble({
    codes,
    montants,
    previews: r.previews,
    choixMontants: rangement?.choixMontants ?? {},
  }))
    for (const c of d.codes) if (repris.includes(c)) delete montants[c]
  const comptes: Record<string, string> = {}
  for (const c of codes) {
    const compte = e.comptes[c] ?? r.comptes[c]
    if (compte) comptes[c] = compte
  }
  return {
    // Rouverte à la main : la séance ne la recalcule plus.
    userEdited: true,
    codes,
    comptes,
    montants,
    choixMontants: rangement?.choixMontants ?? {},
    rangees: {},
    aTrancher: {},
  }
}
