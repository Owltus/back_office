/*
 * Relecture du planning au retour sur l'onglet (prototype `occupation.ts`,
 * `useAuRetour`) : les données ont pu changer ailleurs (autre onglet, autre
 * poste). Le réglage de l'app (`lib/query.ts`, `refetchOnWindowFocus:
 * false`) reste celui des autres pages.
 *
 * Règle (plan `prouver-allegement-lectures`, étape 7) : seules les lectures
 * `planning` ACTIVES et PÉRIMÉES (dernière réponse vieille de plus de 60 s)
 * sont relues. Une donnée lue il y a moins d'une minute n'est pas relue au
 * retour : les écrans la gardent fraîche par leurs propres invalidations
 * (écriture = `invalidateQueries(planningKeys.all)`), et une relecture à
 * chaque retour d'onglet repayait tout le réseau pour rien. Une lecture à
 * `staleTime` 0 (fiche, horaires) reste relue à l'affichage par TanStack.
 * Au plus une relecture toutes les deux secondes par client (visibilitychange
 * et focus arrivent ensemble).
 */

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { planningKeys } from '#/lib/planning/keys.ts'

/** Écart minimal entre deux relectures au retour. */
export const ECART_RETOUR_MS = 2000
/** Âge à partir duquel une donnée lue est relue au retour. */
export const AGE_PERIME_MS = 60_000

const derniers = new WeakMap<QueryClient, number>()

/** Relit les lectures `planning` actives et périmées (plus de 60 s), au plus
 * une fois toutes les 2 s. Rend vrai si une relecture part. */
export function relirePlanningAuRetour(
  qc: QueryClient,
  maintenant = Date.now(),
): boolean {
  const dernier = derniers.get(qc)
  if (dernier !== undefined && maintenant - dernier < ECART_RETOUR_MS)
    return false
  derniers.set(qc, maintenant)
  // Une lecture déjà en cours n'est pas annulée : elle sert de relecture.
  void qc.refetchQueries(
    {
      queryKey: planningKeys.all,
      type: 'active',
      predicate: (q) =>
        q.state.data !== undefined &&
        maintenant - q.state.dataUpdatedAt >= AGE_PERIME_MS,
    },
    { cancelRefetch: false },
  )
  return true
}

/** À poser dans chaque hook de lecture du planning. */
export function useRelireAuRetour() {
  const qc = useQueryClient()
  useEffect(() => {
    const retour = () => {
      if (document.visibilityState !== 'visible') return
      relirePlanningAuRetour(qc)
    }
    document.addEventListener('visibilitychange', retour)
    window.addEventListener('focus', retour)
    return () => {
      document.removeEventListener('visibilitychange', retour)
      window.removeEventListener('focus', retour)
    }
  }, [qc])
}
