import type { QueryClient } from '@tanstack/react-query'

import {
  appliquerAuPool,
  appliquerAuSavoir,
  oublierDesCodes,
  oublierEmetteur,
} from '#/lib/facturation/connaissance.ts'
import type { SavoirEmetteur } from '#/lib/facturation/connaissance.ts'
import { mergeIssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Patchs OPTIMISTES des caches après un tampon (`learn_document_v2`) ou son
 * annulation (`learned_docs_forget`), sans relecture. Chaque patch reprend la
 * règle de la base (miroirs purs dans `connaissance.ts` et `nuagesEmetteur.ts`),
 * si bien qu'apprendre puis oublier redonne les caches de départ. Un cache pas
 * encore lu n'est jamais créé (il serait faux : une seule facture dedans).
 */

/** Ce qui a été appris : le document envoyé, et l'émetteur (vide : aucun). */
export interface Apprentissage {
  doc: DocumentAppris
  /** Clé de l'émetteur appris ('' : émetteur non mémorisé). */
  emetteur: string
  /** Nom lisible de l'émetteur (dictionnaire). */
  display: string
}

/** Mots courants et voix : calculés par la base sur tous les fournisseurs, donc
 *  RELUS après chaque écriture (une seule lecture) plutôt que recalculés ici. */
export function relireSavoirGlobal(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: facturationKeys.savoirGlobal() })
}

export function patcherApresTampon(
  qc: QueryClient,
  a: Apprentissage,
  entree: JournalEntry,
): void {
  const { doc, emetteur, display } = a
  // Dépenses (galaxie) : totaux calculés par la base, relus au besoin.
  void qc.invalidateQueries({ queryKey: facturationKeys.depensesToutes() })
  relireSavoirGlobal(qc)
  // Nuage global : mêmes apports que la base (lignes claires, facture à une
  // imputation à moitié, rien pour plusieurs imputations sans ligne). Pas
  // encore lu : rien posé (il serait faux, une seule facture dedans).
  qc.setQueryData<WordPool>(facturationKeys.clouds(), (old) =>
    old ? appliquerAuPool(old, doc, 1) : old,
  )
  if (emetteur) {
    qc.setQueryData<Issuer[]>(facturationKeys.issuers(), (old) => {
      const list = old ? [...old] : []
      const i = list.findIndex((x) => x.name === emetteur)
      if (i >= 0) list[i] = { ...list[i], display, count: list[i].count + 1 }
      else list.push({ name: emetteur, display, count: 1 })
      return list
    })
    qc.setQueryData<IssuerCodes>(facturationKeys.issuerCodes(), (old) =>
      mergeIssuerCodes(old ?? { perIssuer: {} }, {
        perIssuer: {
          [emetteur]: Object.fromEntries(doc.codes.map((c) => [c, 1])),
        },
      }),
    )
    qc.setQueryData<SavoirEmetteur>(
      facturationKeys.savoirEmetteur(emetteur),
      (old) => (old ? appliquerAuSavoir(old, emetteur, doc, 1) : old),
    )
    // Ses lignes cliquées (mémoire du rangement) : relues, une lecture bornée.
    void qc.invalidateQueries({
      queryKey: facturationKeys.savoirEmetteur(emetteur),
    })
  }
  qc.setQueryData<{ entries: JournalEntry[] }>(
    facturationKeys.journal(),
    // Journal pas encore lu : ne rien poser, sinon l'historique ne
    // montrerait que cette facture (il sera lu à son ouverture).
    (old) => (old ? { entries: [...old.entries, entree] } : old),
  )
}

export function patcherApresOubli(
  qc: QueryClient,
  a: Apprentissage,
  hash: string,
): void {
  const { doc, emetteur } = a
  void qc.invalidateQueries({ queryKey: facturationKeys.depensesToutes() })
  relireSavoirGlobal(qc)
  qc.setQueryData<WordPool>(facturationKeys.clouds(), (old) =>
    old ? appliquerAuPool(old, doc, -1) : old,
  )
  if (emetteur) {
    qc.setQueryData<Issuer[]>(facturationKeys.issuers(), (old) =>
      old ? oublierEmetteur(old, emetteur) : old,
    )
    qc.setQueryData<IssuerCodes>(facturationKeys.issuerCodes(), (old) =>
      old ? oublierDesCodes(old, emetteur, doc.codes) : old,
    )
    qc.setQueryData<SavoirEmetteur>(
      facturationKeys.savoirEmetteur(emetteur),
      (old) => (old ? appliquerAuSavoir(old, emetteur, doc, -1) : old),
    )
    // Ses lignes cliquées (mémoire du rangement) : relues, une lecture bornée.
    void qc.invalidateQueries({
      queryKey: facturationKeys.savoirEmetteur(emetteur),
    })
  }
  qc.setQueryData<{ entries: JournalEntry[] }>(
    facturationKeys.journal(),
    (old) =>
      old ? { entries: old.entries.filter((e) => e.hash !== hash) } : old,
  )
}

/**
 * L'entrée du journal correspond-elle encore à l'instantané du tampon ? Une
 * correction ou un regroupement depuis l'historique change ses codes ou son
 * émetteur : le serveur oublie alors l'état CORRIGÉ, et soustraire l'instantané
 * fausserait les caches. Sans entrée (journal pas lu), on ne peut pas le savoir.
 */
export function instantaneAJour(
  entree: JournalEntry | undefined,
  doc: DocumentAppris,
): boolean {
  if (!entree) return false
  if ((entree.issuerKey ?? null) !== (doc.emetteur ?? null)) return false
  const a = [...new Set(entree.codes)].sort()
  const b = [...new Set(doc.codes)].sort()
  return a.length === b.length && a.every((c, i) => c === b[i])
}

/** Le serveur fait foi : relire nuages globaux et par émetteur (rangés sous
 *  `clouds()`), émetteurs, codes, mémoire et journal. */
export function relireApprentissage(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: facturationKeys.clouds() })
  relireSavoirGlobal(qc)
  void qc.invalidateQueries({ queryKey: facturationKeys.depensesToutes() })
  void qc.invalidateQueries({ queryKey: facturationKeys.issuers() })
  void qc.invalidateQueries({ queryKey: facturationKeys.issuerCodes() })
  void qc.invalidateQueries({ queryKey: facturationKeys.issuerMemory() })
  void qc.invalidateQueries({ queryKey: facturationKeys.journal() })
}

/** Après un oubli qu'on ne sait pas rejouer : l'entrée quitte le journal en
 *  cache, puis tout est relu. */
export function relireApresOubli(qc: QueryClient, hash: string): void {
  qc.setQueryData<{ entries: JournalEntry[] }>(
    facturationKeys.journal(),
    (old) =>
      old ? { entries: old.entries.filter((e) => e.hash !== hash) } : old,
  )
  relireApprentissage(qc)
}
