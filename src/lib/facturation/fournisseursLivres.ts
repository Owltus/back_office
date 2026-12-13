import { allRules } from '#/lib/facturation/detect.ts'
import type {
  DocumentAppris,
  LigneNuage,
} from '#/lib/facturation/nuagesEmetteur.ts'
import { normalize } from '#/lib/facturation/text.ts'

/*
 * Fournisseurs de la liste livrée (`SEED_RULES` : Expedia, Booking, Coriolis, KPMG…)
 * — logique PURE. L'app les reconnaît à leur nom : leurs factures n'ont rien à
 * apprendre de leurs mots, et celles des sites de réservation portent des NOMS DE
 * CLIENTS. Décision utilisateur du 2026-12-13 (D2) : aucun mot retenu, pour toute la
 * liste (plan `facturation-mots-pertinents-2026-12-13`, étape 5).
 *
 * Reconnu au NOM du fournisseur, jamais au texte de la facture : une facture d'un
 * autre fournisseur peut citer « booking » ou « amex ».
 */

/** Un mot-clé livré = un ou plusieurs mots ENTIERS et voisins du nom
 *  (« OTA Insight » pour `otainsight`, jamais « Pharmadyen » pour `adyen`). */
export function estFournisseurLivre(
  nom: string | null | undefined,
  mots: readonly string[] = allRules().flatMap((r) => r.keywords),
): boolean {
  const t = normalize(nom ?? '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  return t.some((_, i) => {
    let colle = ''
    return t.slice(i, i + 3).some((m) => mots.includes((colle += m)))
  })
}

/**
 * Le document sans AUCUN mot ; imputations, montants, refus et lignes restent.
 * `deltas` part avec les mots des lignes : sans ligne claire, la règle des apports
 * apprendrait la facture entière (pire que les lignes).
 */
export function sansMots<
  TLigne extends LigneNuage,
  TDoc extends Pick<DocumentAppris, 'deltas'> & { lignes: TLigne[] | null },
>(doc: TDoc): TDoc {
  return {
    ...doc,
    deltas: {},
    lignes: doc.lignes && doc.lignes.map((l) => ({ ...l, mots: {} })),
  }
}
