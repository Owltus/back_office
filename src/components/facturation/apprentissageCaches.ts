import type { QueryClient } from '@tanstack/react-query'

import {
  appliquerAuSavoir,
  oublierDesCodes,
  oublierDuPool,
  oublierEmetteur,
} from '#/lib/facturation/connaissance.ts'
import type { SavoirEmetteur } from '#/lib/facturation/connaissance.ts'
import { mergeIssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'
import { mergePools } from '#/lib/facturation/wordpool.ts'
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

export function patcherApresTampon(
  qc: QueryClient,
  a: Apprentissage,
  entree: JournalEntry,
): void {
  const { doc, emetteur, display } = a
  qc.setQueryData<WordPool>(facturationKeys.clouds(), (old) =>
    mergePools(old ?? { perCode: {} }, {
      perCode: Object.fromEntries(doc.codes.map((c) => [c, doc.deltas])),
    }),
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
  qc.setQueryData<WordPool>(facturationKeys.clouds(), (old) =>
    old ? oublierDuPool(old, doc.codes, doc.deltas) : old,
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
  }
  qc.setQueryData<{ entries: JournalEntry[] }>(
    facturationKeys.journal(),
    (old) =>
      old ? { entries: old.entries.filter((e) => e.hash !== hash) } : old,
  )
}
