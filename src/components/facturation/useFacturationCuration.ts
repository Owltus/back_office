import { useQueryClient } from '@tanstack/react-query'

import { codesPurs } from '#/lib/facturation/cles.ts'
import { rouvrirFacturesDuHash } from '#/lib/facturation/store.ts'
import {
  addIssuerDeny,
  addRegleEmetteur,
  removeRegleEmetteur,
  setMotsCles,
  corrigerLearnedDoc,
  regrouperEmetteurs,
  viderMots,
  marquerSansMots,
  forgetCloudCode,
  forgetIssuerCode as forgetIssuerCodeApi,
  forgetLearnedDoc,
  removeIssuerDeny,
} from '#/lib/facturation/cloudService.ts'
import {
  removeIssuerCode,
  type IssuerCodes,
} from '#/lib/facturation/issuerCodes.ts'
import {
  mergeDenylist,
  removeDeny,
  type IssuerDenylist,
} from '#/lib/facturation/issuerDenylist.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'
import type { MotsCles } from '#/lib/facturation/motsCles.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import {
  estFournisseurLivre,
  sansMotsRetenus,
} from '#/lib/facturation/fournisseursLivres.ts'
import { log } from '#/lib/log.ts'
import { relireSavoirGlobal } from '#/components/facturation/apprentissageCaches.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'

/*
 * Actions de CURATION du modèle facturation, partagées par l'atelier (InvoicePanel) et le
 * modal « Contrôle des imputations ». Chaque action écrit côté serveur (RPC SECURITY DEFINER)
 * puis synchronise le cache TanStack Query (patch optimiste). Best-effort : une erreur (droits
 * insuffisants, table absente, réseau) est PROPAGÉE à l'appelant pour affichage.
 *   - banIssuerCode / unbanIssuerCode : interdiction émetteur↔code (denylist) et son undo.
 *   - forgetIssuerCode : oubli COMPLET d'une association émetteur→code apprise (le prior).
 *   - resetCodeCloud : réinitialise tout le vocabulaire appris d'un code (le nuage de mots).
 */
export function useFacturationCuration() {
  const queryClient = useQueryClient()

  /** Savoir PAR ÉMETTEUR (nuages, refus, montants : `savoirEmetteur(e)`, rangé
   *  sous `clouds()`) : toute curation qui touche un émetteur le relit. */
  function relireSavoirsEmetteurs(): void {
    void queryClient.invalidateQueries({
      queryKey: [...facturationKeys.clouds(), 'emetteur'],
    })
  }

  /** Interdit `code` pour `issuerKey` (denylist) puis purge sa co-occurrence positive. */
  async function banIssuerCode(issuerKey: string, code: string): Promise<void> {
    await addIssuerDeny(issuerKey, code)
    // Patch optimiste : le code est immédiatement exclu de la détection (la denylist fait
    // autorité, elle retire le code de TOUTES les sources — cf. detect.ts).
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.issuerDenylist(),
      (old) =>
        mergeDenylist(old ?? { perIssuer: {} }, {
          perIssuer: { [issuerKey]: new Set([code]) },
        }),
    )
    // Interdire retire la règle qui fixait cette imputation (comme la base).
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.reglesEmetteur(),
      (old) => (old ? removeDeny(old, issuerKey, code) : old),
    )
    relireSavoirsEmetteurs()
    // Oublier TOUTE la co-occurrence (pas un simple -1) : un couple banni ne doit plus peser
    // dans la maturité ni les anomalies, ni ressusciter avec son historique à l'unban. On ne
    // touche PAS au nuage du code (la denylist suffit à l'exclure ; le vocabulaire peut servir
    // à d'autres émetteurs). Best-effort : l'exclusion est déjà garantie par la denylist posée.
    try {
      await forgetIssuerCodeApi(issuerKey, code)
      queryClient.setQueryData<IssuerCodes>(
        facturationKeys.issuerCodes(),
        (old) => removeIssuerCode(old ?? { perIssuer: {} }, issuerKey, code),
      )
    } catch {
      // Ignoré volontairement.
    }
  }

  /** Oubli COMPLET d'une association émetteur→code apprise. Retire la co-occurrence, PUIS,
   *  si plus AUCUN émetteur n'utilise ce code (nuage devenu orphelin), réinitialise aussi son
   *  vocabulaire — sinon le code garderait des mots sans plus être rattaché à personne. Un
   *  code encore partagé par d'autres émetteurs conserve son nuage (nettoyage best-effort). */
  async function forgetIssuerCode(
    issuerKey: string,
    code: string,
  ): Promise<void> {
    await forgetIssuerCodeApi(issuerKey, code)
    relireSavoirsEmetteurs()
    const next = queryClient.setQueryData<IssuerCodes>(
      facturationKeys.issuerCodes(),
      (old) => removeIssuerCode(old ?? { perIssuer: {} }, issuerKey, code),
    )
    const stillUsed = next
      ? Object.values(next.perIssuer).some((cell) => (cell[code] ?? 0) > 0)
      : true
    if (!stillUsed) {
      // Nuage orphelin → on l'efface. Best-effort : l'association est déjà retirée, un échec
      // laisse juste un nuage nettoyable à la main (bouton « Réinitialiser »).
      try {
        await resetCodeCloud(code)
      } catch {
        // Ignoré volontairement.
      }
    }
  }

  /** Réinitialise le vocabulaire appris d'un code (efface tout son nuage de mots). */
  async function resetCodeCloud(code: string): Promise<void> {
    await forgetCloudCode(code)
    queryClient.setQueryData<WordPool>(facturationKeys.clouds(), (old) => {
      if (!old) return { perCode: {} }
      const perCode = { ...old.perCode }
      delete perCode[code]
      return { perCode }
    })
    relireSavoirGlobal(queryClient)
  }

  /** Lève une interdiction émetteur↔code (undo d'un ban) → le code redevient candidat. */
  async function unbanIssuerCode(
    issuerKey: string,
    code: string,
  ): Promise<void> {
    await removeIssuerDeny(issuerKey, code)
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.issuerDenylist(),
      (old) => removeDeny(old ?? { perIssuer: {} }, issuerKey, code),
    )
    relireSavoirsEmetteurs()
  }

  /** « Toujours cette imputation pour ce fournisseur » : sa règle passe avant tout
   *  ce qui est appris. Lève l'interdiction du même couple (comme la base). */
  async function fixerImputation(
    issuerKey: string,
    code: string,
  ): Promise<void> {
    await addRegleEmetteur(issuerKey, code)
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.reglesEmetteur(),
      (old) =>
        mergeDenylist(old ?? { perIssuer: {} }, {
          perIssuer: { [issuerKey]: new Set([code]) },
        }),
    )
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.issuerDenylist(),
      (old) => (old ? removeDeny(old, issuerKey, code) : old),
    )
  }

  /** Retire une imputation fixée : l'apprentissage décide à nouveau. */
  async function libererImputation(
    issuerKey: string,
    code: string,
  ): Promise<void> {
    await removeRegleEmetteur(issuerKey, code)
    queryClient.setQueryData<IssuerDenylist>(
      facturationKeys.reglesEmetteur(),
      (old) => removeDeny(old ?? { perIssuer: {} }, issuerKey, code),
    )
  }

  /** Remplace les mots-clés d'une imputation (liste vide : plus aucun). */
  async function enregistrerMotsCles(
    code: string,
    mots: string[],
  ): Promise<void> {
    await setMotsCles(code, mots)
    queryClient.setQueryData<MotsCles>(facturationKeys.motsCles(), (old) => {
      const suite = { ...(old ?? {}) }
      if (mots.length) suite[code] = [...mots]
      else delete suite[code]
      return suite
    })
  }

  /** Fournisseur connu sous cette clé (dictionnaire en cache). */
  const ficheDe = (cle: string | null | undefined): Issuer | undefined =>
    cle
      ? queryClient
          .getQueryData<Issuer[]>(facturationKeys.issuers())
          ?.find((i) => i.name === cle)
      : undefined

  /** Totaux de la galaxie, calculés par la base. */
  const relireDepenses = () =>
    void queryClient.invalidateQueries({
      queryKey: facturationKeys.depensesToutes(),
    })

  /** Désapprend EXACTEMENT une facture du journal (par hash) : le serveur rejoue ses deltas
   *  figés en soustraction puis retire l'entrée. Pas besoin de re-déposer le PDF.
   *  `clouds()` couvre aussi le savoir par émetteur (clé rangée dessous). */
  async function unlearnDocByHash(hash: string): Promise<void> {
    await forgetLearnedDoc(hash)
    rouvrirFacturesDuHash(hash)
    queryClient.setQueryData<{ entries: JournalEntry[] }>(
      facturationKeys.journal(),
      (old) => ({
        entries: (old?.entries ?? []).filter((e) => e.hash !== hash),
      }),
    )
    // Le serveur a décrémenté les compteurs partagés → resynchroniser.
    queryClient.invalidateQueries({ queryKey: facturationKeys.clouds() })
    relireSavoirGlobal(queryClient)
    relireDepenses()
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuers() })
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuerCodes() })
  }

  /** Corrige une facture du journal (émetteur et/ou imputations) sans le PDF : le serveur
   *  retire ce qu'elle avait appris puis la réapprend avec les mêmes mots. `issuer` = clé
   *  canonique (issuerKey), vide = sans émetteur ; `display` = nom lisible. */
  async function corrigerDoc(
    hash: string,
    correction: {
      issuer: string
      display: string
      codes: string[]
      comptes: Record<string, string>
    },
  ): Promise<void> {
    // Quitte ou rejoint un fournisseur sans mots (Expedia, Booking…) : les mots de
    // CETTE facture (noms de clients) partent AVANT la correction. Un échec arrête
    // tout : jamais une facture corrigée dont les mots restent sans qu'on le sache.
    const avant = ficheDe(
      queryClient
        .getQueryData<{ entries: JournalEntry[] }>(facturationKeys.journal())
        ?.entries.find((e) => e.hash === hash)?.issuerKey,
    )
    const nouveauSans =
      sansMotsRetenus(ficheDe(correction.issuer)) ||
      estFournisseurLivre(correction.display)
    const vider = nouveauSans || sansMotsRetenus(avant)
    if (vider) await viderMots({ hashes: [hash] })
    await corrigerLearnedDoc({ hash, ...correction })
    if (nouveauSans && correction.issuer)
      await marquerSansMots(correction.issuer).catch((err: unknown) =>
        log.warn('facturation', err),
      )
    queryClient.setQueryData<{ entries: JournalEntry[] }>(
      facturationKeys.journal(),
      (old) => ({
        entries: (old?.entries ?? []).map((e) =>
          e.hash === hash
            ? {
                ...e,
                issuerKey: correction.issuer || null,
                // Le journal garde les codes purs (voir cles.ts).
                codes: codesPurs(correction.codes),
                comptes: { ...correction.comptes },
                ...(vider ? { deltas: {} } : {}),
              }
            : e,
        ),
      }),
    )
    // Compteurs partagés recalculés côté serveur → resynchroniser.
    queryClient.invalidateQueries({ queryKey: facturationKeys.clouds() })
    relireSavoirGlobal(queryClient)
    relireDepenses()
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuers() })
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuerCodes() })
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuerMemory() })
  }

  /** Regroupe deux émetteurs (même fournisseur) : tout passe sous `cible`. */
  async function regrouper(source: string, cible: string): Promise<void> {
    // L'un des deux est « sans mots » : la cible le devient, AVANT d'en recevoir les
    // factures (leurs mots restent à portée de « Reconstruire l'apprentissage »).
    if (sansMotsRetenus(ficheDe(source)) || sansMotsRetenus(ficheDe(cible)))
      await marquerSansMots(cible)
    await regrouperEmetteurs(source, cible)
    queryClient.setQueryData<{ entries: JournalEntry[] }>(
      facturationKeys.journal(),
      (old) => ({
        entries: (old?.entries ?? []).map((e) =>
          e.issuerKey === source ? { ...e, issuerKey: cible } : e,
        ),
      }),
    )
    // Nuages, refus et montants de la source passent sous la cible.
    relireSavoirsEmetteurs()
    relireSavoirGlobal(queryClient)
    relireDepenses()
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuers() })
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuerCodes() })
    queryClient.invalidateQueries({ queryKey: facturationKeys.issuerMemory() })
    queryClient.invalidateQueries({
      queryKey: facturationKeys.issuerDenylist(),
    })
    queryClient.invalidateQueries({
      queryKey: facturationKeys.reglesEmetteur(),
    })
  }

  return {
    fixerImputation,
    libererImputation,
    enregistrerMotsCles,
    corrigerDoc,
    regrouper,
    banIssuerCode,
    forgetIssuerCode,
    resetCodeCloud,
    unbanIssuerCode,
    unlearnDocByHash,
  }
}
