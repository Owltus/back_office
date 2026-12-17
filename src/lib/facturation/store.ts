import { Store } from '@tanstack/store'

import { accorderAuxCodes } from '#/lib/facturation/imputations.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import { surOubliSession } from '#/lib/auth/oubliSession.ts'

/*
 * Store module-level de l'atelier Facturation : les factures chargées et la
 * sélection SURVIVENT à la navigation (le board peut se démonter/remonter sans
 * rien perdre). En mémoire de session uniquement — remis à zéro à un rechargement
 * complet de la page (les `File` et les aperçus dataURL ne sont pas sérialisés).
 * Calqué sur src/lib/afficheStore.ts : singleton Store + actions exportées.
 *
 * Cycle de vie : `addInvoices` (naissance) → `patchInvoice` (lecture, imputation,
 * position, échelle) → `removeInvoice` (retrait d'une facture) → `clearFacturation`
 * (fin de session, tout est libéré).
 */

export interface FacturationState {
  records: InvoiceRecord[]
  selectedId: string | null
}

export const facturationStore = new Store<FacturationState>({
  records: [],
  selectedId: null,
})

/** Ajoute des factures en tête et sélectionne la première ajoutée. */
export function addInvoices(records: InvoiceRecord[]) {
  if (!records.length) return
  facturationStore.setState((s) => ({
    records: [...records, ...s.records],
    selectedId: records[0].id,
  }))
}

/** Met à jour un ou plusieurs champs d'une facture (par id). Un changement des
 *  codes ou des montants cliqués remet la facture d'accord avec ses codes
 *  (couleurs, plus rien d'une imputation retirée : voir `accorderAuxCodes`). */
export function patchInvoice(id: string, next: Partial<InvoiceRecord>) {
  const accorder = 'codes' in next || 'choixMontants' in next
  facturationStore.setState((s) => ({
    ...s,
    records: s.records.map((r) => {
      if (r.id !== id) return r
      const suivant = { ...r, ...next }
      return accorder ? { ...suivant, ...accorderAuxCodes(suivant) } : suivant
    }),
  }))
}

/** Ce que perd une facture dont l'apprentissage est annulé : elle redevient à
 *  tamponner (plus de « Validé », plus de PDF tamponné gardé). */
export const ETAT_DESAPPRIS: Partial<InvoiceRecord> = {
  stamped: false,
  pdfTamponne: undefined,
  learned: false,
  duplicate: false,
  learnedCodes: undefined,
  learnedIssuer: null,
  learnedRefus: undefined,
  learnedDoc: undefined,
}

/** Une facture désapprise AILLEURS (historique, contrôle des imputations) : les
 *  factures ouvertes de ce PDF redeviennent à tamponner, comme par « Annuler
 *  l'apprentissage ». */
export function rouvrirFacturesDuHash(hash: string) {
  facturationStore.setState((s) => ({
    ...s,
    records: s.records.map((r) =>
      r.hash === hash ? { ...r, ...ETAT_DESAPPRIS } : r,
    ),
  }))
}

/** Retire une facture ; re-sélectionne la première restante si c'était l'active. */
export function removeInvoice(id: string) {
  facturationStore.setState((s) => {
    const records = s.records.filter((r) => r.id !== id)
    return {
      records,
      selectedId: s.selectedId === id ? (records[0]?.id ?? null) : s.selectedId,
    }
  })
}

/** Change la facture sélectionnée. */
export function selectInvoice(id: string | null) {
  facturationStore.setState((s) => ({ ...s, selectedId: id }))
}

/** Fin de session : vide tout (factures + sélection). */
export function clearFacturation() {
  facturationStore.setState(() => ({ records: [], selectedId: null }))
}

// Poste partagé : les factures d'un compte ne survivent pas à sa session
// (audit du 2026-11-18). Inscrit au chargement du module.
surOubliSession(clearFacturation)
