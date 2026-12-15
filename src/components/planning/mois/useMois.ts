/*
 * Données de la vue mois : UNE lecture (shifts de toutes les semaines
 * affichées, plus la semaine d'avant et celle d'après pour le repos de 11 h,
 * et les jours d'absence sur la même étendue), puis chaque semaine analysée
 * par le vérificateur en direct (`analyser`), mémoïsée.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import {
  donneesSemaine,
  invaliderApresEcriture,
  signatureFixes,
  useGenerer,
  useAujourdhui,
  useReferentiel,
} from '#/components/planning/hooks/usePlanning.ts'
import { useRelireAuRetour } from '#/components/planning/hooks/auRetour.ts'
import { codeErreur, messageErreur } from '#/lib/planning/erreurs.ts'
import { planningKeys } from '#/lib/planning/keys.ts'
import { analyser, aPoserFixes } from '#/lib/planning/semaine.ts'
import type { DonneesSemaine, SemaineOut } from '#/lib/planning/semaine.ts'
import type { Referentiel } from '#/lib/planning/types.ts'
import { fenetreFeries, premierLundiLu } from '#/lib/planning/feries.ts'
import { fetchReferentiel, fetchShifts } from '#/lib/planning/service.ts'
import { ajouterJours, lundiDe } from '#/lib/planning/temps.ts'
import {
  etatSemaine,
  joursAffiches,
  lundisDe,
} from '#/components/planning/mois/mois.ts'

export function useMois(mois: string) {
  // Semaines entières, jours du mois voisin compris (2026-11-04).
  const jours = useMemo(() => joursAffiches(mois), [mois])
  const lundis = useMemo(() => lundisDe(jours), [jours])
  const premier = lundis[0]
  const dernier = lundis[lundis.length - 1]
  const ref = useReferentiel()
  // Jours passés : aucun repos déduit sur un jour passé vide (2026-11-03).
  const aujourdhui = useAujourdhui()
  // Relu au retour sur l'onglet (au plus toutes les 2 s, voir auRetour.ts).
  useRelireAuRetour()
  const shifts = useQuery({
    queryKey: planningKeys.mois(premier, lundis.length),
    queryFn: () => {
      // Semaines d'avant jusqu'à `premierLundiLu` : repos de 35 h et jours
      // fériés à rattraper (R-FERIE-RATTRAPE), absences sur la même étendue.
      const debut = premierLundiLu(premier, fenetreFeries(ref.data))
      const avant: string[] = []
      for (let l = debut; l < premier; l = ajouterJours(l, 7)) avant.push(l)
      return fetchShifts(
        [...avant, ...lundis, ajouterJours(dernier, 7)],
        debut,
        ajouterJours(dernier, 13),
      )
    },
    // Même seuil que la semaine (usePlanning.useShiftsSemaine).
    staleTime: 30_000,
  })
  const donnees = useMemo(() => {
    const m = new Map<string, DonneesSemaine>()
    if (!ref.data || !shifts.data) return m
    for (const l of lundis) m.set(l, donneesSemaine(l, ref.data, shifts.data))
    return m
  }, [lundis, ref.data, shifts.data])
  const semaines = useMemo(() => {
    const m = new Map<string, SemaineOut>()
    for (const [l, d] of donnees) m.set(l, analyser(d, aujourdhui))
    return m
  }, [donnees, aujourdhui])
  return {
    jours,
    lundis,
    referentiel: ref.data ?? null,
    donnees,
    semaines,
    charge: !!ref.data && !!shifts.data,
    isPending: ref.isPending || shifts.isPending,
    isError: ref.isError || shifts.isError,
    refetch: () => Promise.all([ref.refetch(), shifts.refetch()]),
  }
}

/**
 * Horaires fixes toujours posés (prototype `semaineAvecFixes`, appelé pour
 * chaque semaine du mois) : à l'ouverture du mois, avec le droit d'écriture,
 * chaque semaine à venir non verrouillée reçoit, DANS L'ORDRE, les horaires
 * fixes du personnel qui n'y a encore rien, sans rien retirer. Comme le
 * prototype (`poser_fixes`), une semaine d'avant le dernier planning réalisé
 * n'est pas sautée : seuls le passé et le verrou arrêtent la pose. Une
 * tentative par semaine ET par état des fiches concernées (`signatureFixes`).
 */
export function usePoserFixesMois(args: {
  donnees: Map<string, DonneesSemaine>
  verrous: string[]
  ecrire: boolean
  aujourdhui: string
  pendant: <T>(action: () => Promise<T>) => Promise<T>
  surMessage: (texte: string) => void
}) {
  const { donnees, verrous, ecrire, aujourdhui, pendant, surMessage } = args
  const generer = useGenerer()
  const qc = useQueryClient()
  const tentees = useRef(new Map<string, string>())
  useEffect(() => {
    if (!ecrire) return
    const aFaire: Array<{ lundi: string; seulement: Set<number> }> = []
    for (const [lundi, d] of donnees) {
      const signature = signatureFixes(d.referentiel.salaries)
      if (tentees.current.get(lundi) === signature) continue
      if (lundi < lundiDe(aujourdhui)) continue
      if (etatSemaine(lundi, verrous, aujourdhui).verrouillee) continue
      const seulement = aPoserFixes(d, aujourdhui)
      if (!seulement.size) continue
      tentees.current.set(lundi, signature)
      aFaire.push({ lundi, seulement })
    }
    if (!aFaire.length) return
    void pendant(async () => {
      // Le référentiel se lit UNE fois pour toute la boucle, et le cache
      // n'est invalidé qu'une fois à la fin (chaque semaine le faisait avant).
      // Échec de la lecture : chaque semaine le relit (repli de `generer`,
      // qui signale l'erreur à sa façon).
      const referentiel: Referentiel | undefined = await qc
        .fetchQuery({
          queryKey: planningKeys.referentiel(),
          queryFn: () => fetchReferentiel(),
          staleTime: 0,
        })
        .catch(() => undefined)
      try {
        for (const { lundi, seulement } of aFaire) {
          // Un geste fait pendant la pose la fait refuser (PL409, le
          // planning a changé) : elle est réessayée une fois, `generer`
          // relisant la base (les gestes ne sont plus bloqués, 2026-12-15).
          const poser = () =>
            generer(lundi, {
              seulement,
              sansEffacer: true,
              titulairesSeulement: true,
              aujourdhui,
              referentiel,
              sansInvalider: true,
            })
          try {
            await poser().catch((err: unknown) => {
              if (codeErreur(err) !== 'PL409') throw err
              return poser()
            })
          } catch (err) {
            surMessage(messageErreur(err, 'Horaires fixes non posés'))
            return
          }
        }
      } finally {
        await invaliderApresEcriture(qc, aFaire[0].lundi)
      }
    })
  }, [donnees, verrous, ecrire, aujourdhui, generer, pendant, surMessage, qc])
  /** Après un effacement (« Effacer les propositions du mois ») : les
   * horaires fixes, posés en proposition, sont partis avec le reste. Oublier
   * la tentative de ces semaines les fait reposer dès la relecture, comme au
   * rechargement de la page (défaut trouvé par l'utilisateur le 2026-11-02 :
   * il fallait rafraîchir pour que tout se remette d'équerre). */
  return useCallback((lundis: readonly string[]) => {
    for (const l of lundis) tentees.current.delete(l)
  }, [])
}
