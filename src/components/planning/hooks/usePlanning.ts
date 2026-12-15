/*
 * Données et écritures de la page Planning (TanStack Query). Les clés
 * `planning` ne vont jamais sur disque (`lib/queryPersist.ts`).
 *
 * Droits (plan planning-portage D4) : lecture = voir ; écriture = faire le
 * planning ; gestion = paramétrer et verrouiller. Miroir des RLS : la base
 * reste l'autorité, l'écran ne fait que griser.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuth } from '#/components/auth/AuthContext.tsx'
import { avecHistorique, fusionnerSemaines } from '#/lib/planning/annulation.ts'
import { codeErreur, messageErreur } from '#/lib/planning/erreurs.ts'
import { fenetreFeries, motifReposDefaut } from '#/lib/planning/feries.ts'
import { planningKeys } from '#/lib/planning/keys.ts'
import { lireRegles } from '#/lib/planning/reglesEtablissement.ts'
import {
  aJoursFixes,
  analyser,
  aPoserFixes,
  preparerGeneration,
  reposAProposer,
} from '#/lib/planning/semaine.ts'
import type {
  DonneesSemaine,
  OptionsGeneration,
  SemaineOut,
} from '#/lib/planning/semaine.ts'
import {
  appliquerGeneration,
  fetchEtatSemaine,
  fetchReferentiel,
  fetchSemaine,
  fetchSemainePourGeneration,
} from '#/lib/planning/service.ts'
import type { DonneesShifts } from '#/lib/planning/service.ts'
import { CalculArrete, resoudre } from '#/lib/planning/solveur.ts'
import { ajouterJours, aujourdhuiParis, lundiDe } from '#/lib/planning/temps.ts'
import type { Referentiel, Salarie } from '#/lib/planning/types.ts'
import { useRelireAuRetour } from '#/components/planning/hooks/auRetour.ts'

export interface DroitsPlanning {
  /** Droits lus (tant que non, tout est grisé). */
  pret: boolean
  lire: boolean
  /** Faire le planning : shifts, absences, valider, compléter, vider. */
  ecrire: boolean
  /** Paramétrer l'équipe et l'hôtel, verrouiller, importer. */
  gerer: boolean
}

export function useDroitsPlanning(): DroitsPlanning {
  const { can, permsResolved } = useAuth()
  const pret = permsResolved
  return {
    pret,
    lire: pret && can('planning', 'lecture'),
    ecrire: pret && can('planning', 'ecriture'),
    gerer: pret && can('planning', 'gestion'),
  }
}

/** La date du jour à Paris, suivie au passage de minuit et au retour d'onglet. */
export function useAujourdhui(): string {
  const [jour, setJour] = useState(() => aujourdhuiParis())
  useEffect(() => {
    const maj = () => setJour(aujourdhuiParis())
    const t = window.setInterval(maj, 60_000)
    document.addEventListener('visibilitychange', maj)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', maj)
    }
  }, [])
  return jour
}

export function useReferentiel() {
  // Relu au retour sur l'onglet (au plus toutes les 2 s, voir auRetour.ts).
  useRelireAuRetour()
  return useQuery({
    queryKey: planningKeys.referentiel(),
    queryFn: fetchReferentiel,
    // Même seuil que les autres lectures de l'app (lib/query.ts).
    staleTime: 60_000,
  })
}

export function useShiftsSemaine(lundi: string) {
  useRelireAuRetour()
  const qc = useQueryClient()
  return useQuery({
    queryKey: planningKeys.semaine(lundi),
    queryFn: () =>
      fetchSemaine(
        lundi,
        fenetreFeries(qc.getQueryData<Referentiel>(planningKeys.referentiel())),
      ),
    staleTime: 30_000,
  })
}

/** Assemble ce que lit l'analyse d'une semaine. */
export function donneesSemaine(
  lundi: string,
  referentiel: Referentiel,
  shifts: DonneesShifts,
): DonneesSemaine {
  const avant = ajouterJours(lundi, -7)
  const apres = ajouterJours(lundi, 7)
  const avantAvant = ajouterJours(lundi, -14)
  return {
    lundi,
    referentiel,
    absences: shifts.absences,
    affectations: shifts.affectations.filter((a) => a.lundi === lundi),
    avant: shifts.affectations.filter((a) => a.lundi === avant),
    apres: shifts.affectations.filter((a) => a.lundi === apres),
    avantAvant: shifts.affectations.filter((a) => a.lundi === avantAvant),
    // Jours fériés à rattraper (R-FERIE-RATTRAPE) : toutes les semaines
    // d'avant lues (`premierLundiLu`).
    anterieures: shifts.affectations.filter((a) => a.lundi < lundi),
  }
}

/** Semaines du partage à lire pour une génération : le réglage de
 * l'établissement, ou le plus long possible (12) sans référentiel. */
const semainesALire = (r: Referentiel | undefined) =>
  r ? lireRegles(r).equite.semaines : 12

/** Pour une génération : la semaine et l'historique d'équité (les
 * `equite.semaines` semaines d'avant réglées par l'établissement, lues par
 * `fetchSemainePourGeneration`). */
export function donneesGeneration(
  lundi: string,
  referentiel: Referentiel,
  shifts: DonneesShifts,
): DonneesSemaine {
  const fenetre = new Set(
    Array.from({ length: lireRegles(referentiel).equite.semaines }, (_, k) =>
      ajouterJours(lundi, -7 * (k + 1)),
    ),
  )
  return {
    ...donneesSemaine(lundi, referentiel, shifts),
    historique: shifts.affectations.filter((a) => fenetre.has(a.lundi)),
  }
}

/** La semaine analysée (vérificateur en direct). */
export function useSemaine(lundi: string) {
  const ref = useReferentiel()
  // Jours passés : aucun repos déduit sur un jour passé vide (2026-11-03).
  const aujourdhui = useAujourdhui()
  const shifts = useShiftsSemaine(lundi)
  const donnees = useMemo(
    () =>
      ref.data && shifts.data
        ? donneesSemaine(lundi, ref.data, shifts.data)
        : null,
    [lundi, ref.data, shifts.data],
  )
  const semaine = useMemo<SemaineOut | null>(
    () => (donnees ? analyser(donnees, aujourdhui) : null),
    [donnees, aujourdhui],
  )
  return {
    referentiel: ref.data ?? null,
    donnees,
    semaine,
    isPending: ref.isPending || shifts.isPending,
    isError: ref.isError || shifts.isError,
    refetch: () => Promise.all([ref.refetch(), shifts.refetch()]),
  }
}

/** Compteur d'actions en cours : `occupe` grise, `estOccupe()` refuse un
 * second clic trop rapide (prototype `useOccupation`). */
export function useOccupation() {
  const compteur = useRef(0)
  const [occupe, setOccupe] = useState(false)
  const pendant = useCallback(
    async <T>(action: () => Promise<T>): Promise<T> => {
      compteur.current++
      setOccupe(true)
      try {
        return await action()
      } finally {
        compteur.current--
        if (compteur.current === 0) setOccupe(false)
      }
    },
    [],
  )
  return { occupe, estOccupe: () => compteur.current > 0, pendant }
}

export interface ResultatEcriture {
  ok: boolean
  message?: string
}

/** Une écriture : exécutée, puis tout le planning relu ; l'erreur devient un
 * message lisible (jamais le texte brut de la base). */
export function useEcriture() {
  const qc = useQueryClient()
  return useCallback(
    async (
      action: () => Promise<unknown>,
      echec = 'Action impossible',
    ): Promise<ResultatEcriture> => {
      try {
        await action()
        await qc.invalidateQueries({ queryKey: planningKeys.all })
        return { ok: true }
      } catch (err) {
        await qc.invalidateQueries({ queryKey: planningKeys.all })
        return { ok: false, message: messageErreur(err, echec) }
      }
    },
    [qc],
  )
}

/** Pourquoi un geste doit attendre : le mot « calcul » est réservé au vrai
 * calcul (demande utilisateur du 2026-12-15 : un double-clic ne calcule
 * rien). */
export const MSG_CALCUL = 'Calcul en cours : réessayez dans un instant.'
export const MSG_ACTION = 'Action en cours : réessayez dans un instant.'
export const MSG_FIXES =
  'Horaires fixes en cours de pose : réessayez dans un instant.'
export const MSG_ENREGISTREMENT =
  'Enregistrement en cours : réessayez dans un instant.'
export const MSG_CHARGEMENT =
  'Le planning se charge : réessayez dans un instant.'

/** Ce que la case (personne, jour) montrera une fois validée ou remise en
 * proposition : son shift, ou son repos posé. */
export function validationAttendue(
  lundi: string,
  salarieId: number,
  jour: number,
  epinglee: boolean,
): (d: DonneesShifts) => DonneesShifts {
  const date = ajouterJours(lundi, jour)
  return (d) => ({
    affectations: d.affectations.map((a) =>
      a.lundi === lundi && a.salarie_id === salarieId && a.jour === jour
        ? { ...a, epinglee }
        : a,
    ),
    absences: d.absences.map((b) =>
      b.salarie_id === salarieId && b.jour === date ? { ...b, epinglee } : b,
    ),
  })
}

export interface OptionsEcritureGrille {
  /** L'écran montre le résultat attendu tout de suite ; la lecture d'après
   * l'écriture le confirme ou le défait. */
  optimiste?: (d: DonneesShifts) => DonneesShifts
  /** L'écriture change aussi les réglages (cadenas) : ils sont relus. */
  referentiel?: boolean
}

/**
 * Écriture d'une case de la grille (2026-12-15, « ce n'est pas fluide ») :
 *
 * - les gestes s'enchaînent en FILE au lieu d'être refusés pendant le
 *   précédent ;
 * - après l'écriture, seules les semaines `lundis` sont relues (la lecture
 *   qui sert déjà à Ctrl+Z) et posées dans le cache `cle` : ni les réglages
 *   ni les 26 semaines d'avant ne sont relus ;
 * - `optimiste` montre le résultat tout de suite.
 *
 * Les autres lectures du planning sont marquées périmées. Si la lecture
 * d'après manque, ou si le cache était en cours de relecture, il est relu en
 * entier comme avant.
 */
export function useEcritureGrille(
  lundis: readonly string[],
  cle: readonly unknown[],
) {
  const qc = useQueryClient()
  const cible = useRef({ lundis, cle })
  cible.current = { lundis, cle }
  const file = useRef<Promise<unknown>>(Promise.resolve())
  const attente = useRef(0)
  // Résultats attendus des gestes pas encore confirmés : rejoués après la
  // relecture d'un geste précédent, qui ne les contient pas encore.
  const attendus = useRef<Array<(d: DonneesShifts) => DonneesShifts>>([])
  const ecrire = useCallback(
    (
      action: () => Promise<unknown>,
      echec = 'Action impossible',
      options: OptionsEcritureGrille = {},
    ): Promise<ResultatEcriture> => {
      // La cible du geste est celle de l'écran au moment du geste.
      const { lundis: semaines, cle: cache } = cible.current
      const empreinte = JSON.stringify(cache)
      const { optimiste } = options
      attente.current++
      if (optimiste) {
        attendus.current.push(optimiste)
        qc.setQueryData<DonneesShifts>(cache, (d) => (d ? optimiste(d) : d))
      }
      const tour = file.current.then(async (): Promise<ResultatEcriture> => {
        let pose = false
        let r: ResultatEcriture = { ok: true }
        try {
          await avecHistorique(semaines, action, (frais) => {
            if (optimiste)
              attendus.current = attendus.current.filter((f) => f !== optimiste)
            // Une relecture du cache est en vol : son résultat écraserait
            // la fusion, il est relu en entier.
            if (!frais || qc.isFetching({ queryKey: cache, exact: true }))
              return
            qc.setQueryData<DonneesShifts>(cache, (d) =>
              d
                ? attendus.current.reduce(
                    (x, f) => f(x),
                    fusionnerSemaines(d, frais, semaines),
                  )
                : d,
            )
            pose = true
          })
        } catch (err) {
          r = { ok: false, message: messageErreur(err, echec) }
        }
        if (optimiste)
          attendus.current = attendus.current.filter((f) => f !== optimiste)
        await qc.invalidateQueries({
          queryKey: planningKeys.all,
          predicate: (q) => {
            if (q.queryKey[1] === 'referentiel') return !!options.referentiel
            return !(pose && JSON.stringify(q.queryKey) === empreinte)
          },
        })
        return r
      })
      const fini = tour.finally(() => {
        attente.current--
      })
      file.current = fini.catch(() => undefined)
      return fini
    },
    [qc],
  )
  return { ecrire, enCours: () => attente.current > 0 }
}

export interface BilanGeneration {
  poses: number
  dureeMs: number
  semaine: SemaineOut
}

/**
 * Après une génération : relit les lectures du planning SAUF le référentiel
 * (une génération n'écrit que des shifts et des absences, jamais les règles
 * ni l'équipe) et la semaine écrite, qui vient d'être posée par
 * `setQueryData`. Les autres semaines et le mois sont périmés et relus.
 */
export function invaliderApresEcriture(
  qc: ReturnType<typeof useQueryClient>,
  lundi: string,
) {
  return qc.invalidateQueries({
    queryKey: planningKeys.all,
    predicate: (q) => {
      const [, nature, cle] = q.queryKey as unknown[]
      if (nature === 'referentiel') return false
      if (nature === 'semaine' && cle === lundi) return false
      return true
    },
  })
}

/**
 * Générer (« Compléter », « Full auto », horaires fixes) : relit l'état de la
 * base, prépare le problème autour de ce qui reste, le résout dans le worker,
 * puis l'applique en UNE transaction (refusée si le planning a changé entre
 * la lecture et l'écriture).
 */
export function useGenerer() {
  const qc = useQueryClient()
  return useCallback(
    async (
      lundi: string,
      {
        signal,
        referentiel: referentielLu,
        sansInvalider,
        ...options
      }: Omit<OptionsGeneration, 'aujourdhui'> & {
        aujourdhui?: string
        /** Arrêt demandé : vérifié avant le calcul et avant l'écriture. */
        signal?: AbortSignal
        /** Référentiel déjà lu par l'appelant (une boucle sur plusieurs
         * semaines ne le relit pas à chaque tour). */
        referentiel?: Referentiel
        /** L'appelant invalide le cache lui-même, une fois, à la fin. */
        sansInvalider?: boolean
      },
    ): Promise<BilanGeneration> => {
      const siArrete = () => {
        if (signal?.aborted) throw new CalculArrete()
      }
      const debut = performance.now()
      const etat = await fetchEtatSemaine(lundi)
      const [referentiel, shifts] = await Promise.all([
        referentielLu ??
          qc.fetchQuery({
            queryKey: planningKeys.referentiel(),
            queryFn: fetchReferentiel,
            staleTime: 0,
          }),
        fetchSemainePourGeneration(
          lundi,
          fenetreFeries(
            qc.getQueryData<Referentiel>(planningKeys.referentiel()),
          ),
          // Le réglage du cache ; sans lui, le plus long possible (12).
          semainesALire(
            qc.getQueryData<Referentiel>(planningKeys.referentiel()),
          ),
        ),
      ])
      const d = donneesGeneration(lundi, referentiel, shifts)
      const aujourdhui = options.aujourdhui ?? aujourdhuiParis()
      const g = preparerGeneration(d, {
        ...options,
        aujourdhui,
        graine: options.graine ?? Math.floor(Math.random() * 1e9),
      })
      siArrete()
      const resultat = await resoudre(g.probleme)
      // Arrêté pendant le calcul : la semaine n'est pas écrite.
      siArrete()
      if (resultat.statut === 'inconnu') {
        throw new Error(
          "le calcul n'a pas abouti : réessayez, ou retirez un shift validé qui bloque",
        )
      }
      const nouvelles = g.traduire(resultat)
      const poses = await appliquerGeneration({
        lundi,
        etat,
        depuis: g.depuis,
        tout: !!options.tout,
        exclus: [...(options.exclus ?? [])],
        sansEffacer: !!options.sansEffacer,
        nouvelles,
        absences: g.absences(resultat),
      })
      let apres = await fetchSemaine(lundi, fenetreFeries(referentiel))
      // Une génération COMPLÈTE pose aussi ses repos, en proposition
      // (2026-11-03) : ceux que la semaine générée déduit, sur les jours
      // vides. Jamais pour la pose des horaires fixes (`seulement`).
      const motifRepos = options.seulement
        ? undefined
        : motifReposDefaut(referentiel.motifs)
      if (motifRepos) {
        const repos = reposAProposer(
          analyser(donneesSemaine(lundi, referentiel, apres), aujourdhui),
          g.depuis,
          motifRepos.id,
        )
        if (repos.length) {
          await appliquerGeneration({
            lundi,
            etat: await fetchEtatSemaine(lundi),
            depuis: g.depuis,
            tout: false,
            exclus: [],
            sansEffacer: true,
            nouvelles: [],
            absences: repos,
          })
          apres = await fetchSemaine(lundi, fenetreFeries(referentiel))
        }
      }
      qc.setQueryData(planningKeys.semaine(lundi), apres)
      if (!sansInvalider) await invaliderApresEcriture(qc, lundi)
      return {
        poses,
        dureeMs: Math.round(performance.now() - debut),
        semaine: analyser(
          donneesSemaine(lundi, referentiel, apres),
          aujourdhui,
        ),
      }
    },
    [qc],
  )
}

/**
 * Horaires fixes toujours posés (prototype `poser_fixes`) : à l'ouverture
 * d'une semaine à venir, avec le droit d'écriture, le personnel à jours fixes
 * qui n'y a encore rien est posé d'après sa fiche, sans rien retirer. Une
 * tentative par semaine ET par état des fiches concernées
 * (`signatureFixes`) : modifier une fiche relance la pose une fois, comme le
 * prototype qui la refaisait au rechargement du staff. `pendant` (de `useOccupation`)
 * marque la page occupée le temps du calcul : une saisie faite entre-temps
 * ferait refuser la pose (PL409, le planning a changé). Ce refus est réessayé
 * UNE fois, `generer` relisant l'état de la base avant de recalculer.
 */
export function usePoserFixes(
  lundi: string,
  donnees: DonneesSemaine | null,
  ecrire: boolean,
  aujourdhui: string,
  surMessage: (texte: string) => void,
  pendant?: <T>(action: () => Promise<T>) => Promise<T>,
) {
  const generer = useGenerer()
  const tentees = useRef(new Map<string, string>())
  useEffect(() => {
    if (!ecrire || !donnees) return
    const signature = signatureFixes(donnees.referentiel.salaries)
    if (tentees.current.get(lundi) === signature) return
    if (lundi < lundiDe(aujourdhui)) return
    const aPoser = aPoserFixes(donnees, aujourdhui)
    if (!aPoser.size) return
    tentees.current.set(lundi, signature)
    const poser = () =>
      generer(lundi, {
        seulement: aPoser,
        sansEffacer: true,
        titulairesSeulement: true,
        aujourdhui,
      })
    const travail = async () => {
      try {
        await poser().catch((err: unknown) => {
          if (codeErreur(err) !== 'PL409') throw err
          return poser()
        })
      } catch (err) {
        surMessage(messageErreur(err, 'Horaires fixes non posés'))
      }
    }
    void (pendant ? pendant(travail) : travail())
  }, [lundi, donnees, ecrire, aujourdhui, generer, surMessage, pendant])
  /** Après « Effacer les propositions » ou « Vider la semaine » : les
   * horaires fixes reviennent dès la relecture, comme au rechargement
   * (2026-11-02). */
  return useCallback(() => {
    tentees.current.delete(lundi)
  }, [lundi])
}

/**
 * Empreinte des fiches qui comptent pour les horaires fixes (personnel à
 * jours fixes : semaine type, contrat, postes, horaires permis, présence).
 * Elle change quand une de ces fiches change, ou quand une personne entre ou
 * sort de ce personnel ; le reste du staff n'y entre pas.
 */
export function signatureFixes(salaries: Salarie[]): string {
  return JSON.stringify(
    salaries
      .filter(aJoursFixes)
      .map((x) => [
        x.id,
        x.actif,
        x.semaine_type,
        x.type_contrat,
        x.heures_hebdo,
        x.forfait_jours,
        x.mineur,
        x.competences,
        x.shifts_autorises,
        x.date_entree,
        x.date_sortie,
      ]),
  )
}
