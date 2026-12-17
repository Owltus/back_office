/*
 * Vue mois du planning (prototype `pages/planning/VueMois.tsx`, spec §3).
 * Vue d'ensemble de toutes les semaines qui couvrent le mois, retouchable :
 * clic sur un jour pour l'éditeur complet du shift (horaire, poste,
 * absence, école…, celui de la semaine), clic droit pour le menu rapide
 * (horaire, validation, journée étoile), glisser pour déplacer, et les
 * actions du mois (compléter, valider, effacer, cadenas).
 *
 * Périmètres (anomalie 9 de la spec) : compteur de validation et total
 * d'heures = jours du mois ; grille (jours du mois voisin grisés), jauge,
 * bouclier, points d'attention et actions = semaines ENTIÈRES. Les actions ne touchent que les semaines OUVERTES (ni passées,
 * ni verrouillées, ni avant le dernier planning réalisé) ; libellés et menu
 * le disent.
 *
 * Droits : lecture = tout voir, un clic ouvre la semaine ; écriture = faire
 * le planning ; gestion = en plus, le cadenas du mois.
 */

import { lireRegles } from '#/lib/planning/reglesEtablissement.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as EvenementSouris } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'

import { GARDER, useNotifier } from '#/components/planning/Messages.tsx'
import {
  GardeDemarrage,
  useConfirmationGeneration,
  usePretAGenerer,
} from '#/components/planning/PretAGenerer.tsx'
import { FicheSalarie } from '#/components/planning/parametres/FicheSalarie.tsx'
import {
  MSG_ACTION,
  MSG_CALCUL,
  MSG_CHARGEMENT,
  MSG_ENREGISTREMENT,
  MSG_FIXES,
  donneesSemaine,
  invaliderApresEcriture,
  useAujourdhui,
  useDroitsPlanning,
  useEcriture,
  useEcritureGrille,
  useGenerer,
  useOccupation,
  validationAttendue,
} from '#/components/planning/hooks/usePlanning.ts'
import { CalculArrete, arreterCalcul } from '#/lib/planning/solveur.ts'
import { PageHeader } from '#/components/shared/PageHeader.tsx'
import { Button } from '#/components/ui/button.tsx'
import { ConfirmDialog } from '#/components/shared/ConfirmDialog.tsx'
import { FormePlanningMois } from '#/components/shared/skeleton/PageShapes.tsx'
import {
  dateCourte,
  messageGeneration,
  resumeEquite,
  numeroSemaine,
} from '#/lib/planning/affichage.ts'
import {
  jourFige,
  messageErreur,
  MSG_JOUR_PASSE,
} from '#/lib/planning/erreurs.ts'
import { planningKeys } from '#/lib/planning/keys.ts'
import { analyser, refusAbsenceSurReposFixe } from '#/lib/planning/semaine.ts'
import type { SemaineOut, ShiftOut } from '#/lib/planning/semaine.ts'
import {
  ajouterShift,
  deplacerStatut,
  fetchReferentiel,
  modifierShift,
  poserAbsences,
  supprimerShift,
  valider,
  validerPeriode,
  verrouiller,
  vider,
} from '#/lib/planning/service.ts'
import type { DonneesShifts, ShiftSaisi } from '#/lib/planning/service.ts'
import type { Horaire, Referentiel } from '#/lib/planning/types.ts'
import { BarreMois } from '#/components/planning/mois/BarreMois.tsx'
import type { ActionMois } from '#/components/planning/mois/BarreMois.tsx'
import {
  GrilleMois,
  dateLongue,
} from '#/components/planning/mois/GrilleMois.tsx'
import type { Depot } from '#/components/planning/mois/GrilleMois.tsx'
import { MenuJour } from '#/components/planning/mois/MenuJour.tsx'
import { DialogHoraireSpecifique } from '#/components/planning/HoraireSpecifique.tsx'
import type { OuvertureSpecifique } from '#/components/planning/HoraireSpecifique.tsx'
import type { OuvertureMenu } from '#/components/planning/mois/MenuJour.tsx'
import {
  caseDe,
  compter,
  validationDeCase,
  dansLesOuvertes,
  etatSemaine,
  listeSemaines,
  moisDecale,
  placesAPourvoir,
  pluriel,
  presentsDuMois,
  reperer,
} from '#/components/planning/mois/mois.ts'
import type { EtatSemaine } from '#/components/planning/mois/mois.ts'
import {
  nombreInfractions,
  joursPassesVides,
  noteJoursPasses,
  pointsAttention,
  porteeMois,
} from '#/components/planning/attention.ts'
import { PanneauAlertes } from '#/components/planning/semaine/PanneauAlertes.tsx'
import {
  absenceDe,
  reposAValider,
  reposDe,
  poserCopie,
  poserHoraire as poserHoraireCase,
  poserSpecifique as poserSpecifiqueCase,
} from '#/components/planning/semaine/edition.ts'
import { MenuNomFlottant } from '#/components/planning/MenuNom.tsx'
import type { OuvertureMenuNom } from '#/components/planning/MenuNom.tsx'
import { IndicateurCopie } from '#/components/planning/IndicateurCopie.tsx'
import { useCopieCtrl } from '#/components/planning/hooks/useCopieCtrl.ts'
import {
  clicDeCopie,
  copieDe,
  memeShift,
  shiftsAChanger,
} from '#/components/planning/saisieRapide.ts'
import type { ShiftCopie } from '#/components/planning/saisieRapide.ts'
import { TEXTE_RAISON } from '#/lib/planning/eligibilite.ts'
import { estEcole } from '#/lib/planning/semaine.ts'
import { avecHistorique } from '#/lib/planning/annulation.ts'
import { useAnnulerRetablir } from '#/components/planning/hooks/useAnnulerRetablir.ts'
import { EditeurShift } from '#/components/planning/semaine/EditeurShift.tsx'
import type { Edition } from '#/components/planning/semaine/EditeurShift.tsx'
import { ajouterJours } from '#/lib/planning/temps.ts'
import { FenetreCalcul } from '#/components/planning/FenetreCalcul.tsx'
import { carteCalcul } from '#/components/planning/carteCalcul.ts'
import {
  useMois,
  usePoserFixesMois,
} from '#/components/planning/mois/useMois.ts'

const NOM_MOIS = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const MOIS_SEUL = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  timeZone: 'UTC',
})

const MSG_VERROU =
  'Semaine verrouillée : planning réalisé. Le cadenas permet de la rouvrir.'
const MSG_HORS =
  'Hors de son contrat ce jour-là (arrivée ou fin de contrat) : voir sa fiche.'
/** Équité (D15) : sur quoi le moteur partage, dit après le résumé du mois. */
const PARTAGE_4_SEMAINES =
  'Le planning automatique partage les week-ends, les soirs et les matins tôt sur les 4 dernières semaines.'
const MSG_DOUBLON =
  'Cette personne a déjà un shift ce jour-là : un seul par jour.'

type Confirmation = 'effacer' | 'remettre' | 'verrou' | null

const AUCUN_VERROU: string[] = []

export function VueMois({
  mois,
  onMois,
  onSemaine,
}: {
  mois: string
  onMois: (mois: string) => void
  onSemaine: (lundi: string) => void
}) {
  const notifier = useNotifier()
  const droits = useDroitsPlanning()
  const aujourdhui = useAujourdhui()
  // `occupe` : une action longue sur le mois (calcul, effacer, valider,
  // cadenas). Les gestes sur une case n'y entrent pas : ils s'enchaînent en
  // file (`grille`). La pose des horaires fixes a son propre compteur : elle
  // ne bloque pas les gestes (2026-12-15).
  const { occupe, estOccupe, pendant } = useOccupation()
  const fixes = useOccupation()
  const ecriture = useEcriture()
  const generer = useGenerer()
  const qc = useQueryClient()
  const m = useMois(mois)
  const { jours, lundis, semaines, referentiel, charge } = m
  const grille = useEcritureGrille(
    lundis,
    planningKeys.mois(lundis[0], lundis.length),
  )
  // Réglages avant de générer (étape 7 du plan planning-coherence).
  const pretGen = usePretAGenerer(referentiel)
  const confirmGen = useConfirmationGeneration(pretGen)

  const [progression, setProgression] = useState<{
    libelle: string
    i: number
    n: number
    lundi: string
    lundis: readonly string[]
  } | null>(null)
  /** Semaines déjà calculées par « Compléter le mois » en cours : la
   * fenêtre du calcul les montre aussitôt (le cache n'est relu qu'à la fin). */
  const [calculees, setCalculees] = useState<ReadonlyMap<string, SemaineOut>>(
    new Map(),
  )
  const [menu, setMenu] = useState<OuvertureMenu | null>(null)
  // Clic droit sur un nom (2026-11-18) : valider ou invalider son mois.
  const [menuNom, setMenuNom] = useState<{
    ouverture: OuvertureMenuNom
    x: number
    y: number
  } | null>(null)
  // « Compléter le mois » en cours : un second clic l'arrête (2026-11-02).
  const arret = useRef<AbortController | null>(null)
  const [enCompletion, setEnCompletion] = useState(false)
  // Cadenas d'une semaine : confirmé avant d'agir (décision U7 du 2026-11-01).
  const [verrouSemaine, setVerrouSemaine] = useState<string | null>(null)
  // Éditeur complet d'un jour : la semaine (lundi de la date cliquée) que
  // visent ses écritures.
  const [edition, setEdition] = useState<{
    lundi: string
    edition: Edition
  } | null>(null)
  const [alertesOuvertes, setAlertesOuvertes] = useState(false)
  const [infractionsOuvertes, setInfractionsOuvertes] = useState(false)
  const [fiche, setFiche] = useState<number | null>(null)
  // Un seul tiroir à la fois : l'éditeur d'un jour (ou son menu) ferme les
  // panneaux d'alertes (« Placer quelqu'un » les laissait derrière lui).
  useEffect(() => {
    if (!edition && !menu) return
    setAlertesOuvertes(false)
    setInfractionsOuvertes(false)
  }, [edition, menu])
  const [confirmation, setConfirmation] = useState<Confirmation>(null)

  const verrous = referentiel?.verrous ?? AUCUN_VERROU
  const etats = useMemo(() => {
    const e = new Map<string, EtatSemaine>()
    for (const l of lundis) e.set(l, etatSemaine(l, verrous, aujourdhui))
    return e
  }, [lundis, verrous, aujourdhui])
  const ouvertes = lundis.filter((l) => etats.get(l)?.ouverte)
  const liste = lundis
    .map((l) => semaines.get(l))
    .filter((s): s is SemaineOut => !!s)
  const compteurs = charge ? compter(mois, liste) : null
  const touchables = dansLesOuvertes(liste, ouvertes)
  const presents = useMemo(
    () =>
      referentiel ? presentsDuMois(referentiel.salaries, jours, liste) : [],
    // `liste` suit `semaines` : la dépendance suffit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [referentiel, jours, semaines],
  )

  const surMessage = useCallback(
    (t: string) => notifier(t, 'danger'),
    [notifier],
  )
  const oublierFixes = usePoserFixesMois({
    donnees: m.donnees,
    verrous,
    ecrire: droits.ecrire,
    aujourdhui,
    pendant: fixes.pendant,
    surMessage,
  })

  useEffect(() => {
    if (m.isError) notifier('Le mois ne se charge pas.', 'danger')
  }, [m.isError, notifier])

  // ------------------------------------------------------------ écritures

  /** Lecture fraîche d'une semaine (après une écriture, la relecture est faite). */
  const semaineFraiche = (lundi: string): SemaineOut | null => {
    const ref = qc.getQueryData<Referentiel>(planningKeys.referentiel())
    const shifts = qc.getQueryData<DonneesShifts>(
      planningKeys.mois(lundis[0], lundis.length),
    )
    return ref && shifts
      ? analyser(donneesSemaine(lundi, ref, shifts), aujourdhui)
      : null
  }

  /** Une écriture sur une semaine ; signale les règles touchées sur la case. */
  const executer = (
    lundi: string,
    action: () => Promise<unknown>,
    echec: string,
    touche?: { salarieId: number; jour: number },
    optimiste?: (d: DonneesShifts) => DonneesShifts,
    referentielAussi = false,
  ) =>
    // Toute écriture de la grille est annulable (Ctrl+Z, 2026-11-18) : les
    // semaines du mois affiché sont relues avant et après, et cette lecture
    // d'après met l'écran à jour (rien d'autre n'est relu, 2026-12-15).
    grille
      .ecrire(action, echec, { optimiste, referentiel: referentielAussi })
      .then((r) => {
        if (!r.ok) {
          notifier(r.message ?? echec, 'danger')
          return
        }
        if (!touche) return
        const alertes = (semaineFraiche(lundi)?.affectations ?? [])
          .filter(
            (a) => a.salarie_id === touche.salarieId && a.jour === touche.jour,
          )
          .flatMap((a) => a.alertes)
        const loi = alertes.find((a) => a.nature === 'loi')
        if (loi) {
          notifier(
            <span>
              <strong>Règle HCR :</strong> {loi.message}
            </span>,
            'danger',
          )
        } else if (alertes[0]) notifier(alertes[0].message, 'attention')
      })

  /** Ce qui occupe le mois, dit par son nom (le mot « calcul » est réservé
   * au calcul). */
  const occupation = (): string | null =>
    arret.current ? MSG_CALCUL : estOccupe() ? MSG_ACTION : null
  /** Un geste sur une case : refusé pendant une action sur le mois ou tant
   * que rien n'est chargé ; pendant un autre geste, il attend son tour. */
  const pasMaintenant = () => {
    const raison = !charge || !droits.pret ? MSG_CHARGEMENT : occupation()
    if (!raison) return false
    notifier(raison, 'attention')
    return true
  }
  /** Une action sur tout le mois : elle attend aussi la fin des gestes en
   * cours et de la pose des horaires fixes (elle relit puis réécrit). */
  const pasMaintenantMois = () => {
    if (pasMaintenant()) return true
    const raison = fixes.estOccupe()
      ? MSG_FIXES
      : grille.enCours()
        ? MSG_ENREGISTREMENT
        : null
    if (!raison) return false
    notifier(raison, 'attention')
    return true
  }

  /** Une action sur des semaines, une à une, dans l'ordre ; arrêt à la
   * première erreur, ce qui est fait reste fait. */
  const parSemaine = async (
    libelle: string,
    visees: string[],
    action: (l: string) => Promise<unknown>,
    /** Après un arrêt ou une erreur à la semaine `l` (la `i`-ième) : ce
     * qu'il reste à faire, et la phrase qui le dit (vide : rien). */
    apresEchec?: (l: string, i: number) => Promise<string>,
  ): Promise<boolean> => {
    try {
      for (let i = 0; i < visees.length; i++) {
        const l = visees[i]
        setProgression({
          libelle,
          i: i + 1,
          n: visees.length,
          lundi: l,
          lundis: visees,
        })
        try {
          await action(l)
        } catch (err) {
          const note = apresEchec ? await apresEchec(l, i) : ''
          if (err instanceof CalculArrete) {
            // Arrêt demandé : la semaine en cours n'est pas écrite.
            notifier(
              `${libelle} : arrêté à la semaine S${numeroSemaine(l)}. ` +
                (i
                  ? `${i > 1 ? `Les ${i} semaines d'avant sont faites` : "La semaine d'avant est faite"}, en proposition.`
                  : "Rien n'a changé.") +
                note,
            )
            return false
          }
          // L'arrêt est toujours situé, même quand la base écrit son propre
          // message (PL400, PL409, PL423) : il vient après.
          notifier(
            `${libelle} : arrêt à la semaine S${numeroSemaine(l)} (du ${dateCourte(l)}). ` +
              messageErreur(err, 'Semaine non traitée') +
              (i
                ? ` ${i > 1 ? `Les ${i} semaines d'avant sont faites.` : "La semaine d'avant est faite."}`
                : '') +
              note,
            'danger',
          )
          return false
        }
      }
      return true
    } finally {
      setProgression(null)
      // Les horaires fixes effacés avec les propositions reviennent dès la
      // relecture (sans effet quand rien ne manque).
      oublierFixes(visees)
      await qc.invalidateQueries({ queryKey: planningKeys.all })
    }
  }

  const nonTouchees = lundis.length - ouvertes.length
  const noteNonTouchees = nonTouchees
    ? ` ${pluriel(nonTouchees, 'semaine')} passée${nonTouchees > 1 ? 's' : ''} ou verrouillée${nonTouchees > 1 ? 's' : ''} : non touchée${nonTouchees > 1 ? 's' : ''}.`
    : ''

  const completerLeMois = () => {
    if (pasMaintenantMois()) return
    if (!ouvertes.length) {
      notifier(
        'Aucune semaine à compléter : ce mois est passé, verrouillé ou déjà réalisé.',
        'attention',
      )
      return
    }
    const visees = [...ouvertes]
    const avant = new Map(semaines)
    const ctrl = new AbortController()
    arret.current = ctrl
    setCalculees(new Map())
    setEnCompletion(true)
    void pendant(async () => {
      const faites = new Map<string, SemaineOut>()
      let proposes = 0
      // Le référentiel se lit UNE fois pour toutes les semaines ; le cache
      // n'est invalidé qu'une fois, à la fin (chaque semaine le faisait).
      // Échec de la lecture : chaque semaine le relit (repli de `generer`).
      const referentiel = await qc
        .fetchQuery({
          queryKey: planningKeys.referentiel(),
          queryFn: () => fetchReferentiel(),
          staleTime: 0,
        })
        .catch(() => undefined)
      // Dans l'ordre : chaque semaine voit la précédente (repos de 11 h).
      const ok = await avecHistorique(lundis, () =>
        parSemaine(
          'Compléter le mois',
          visees,
          async (l) => {
            if (ctrl.signal.aborted) throw new CalculArrete()
            // Horizon glissant : chaque semaine est calculée avec la suivante
            // esquissée ; celle-ci sera recalculée juste après si elle fait
            // partie des semaines visées (ses propositions ne comptent pas).
            const r = await generer(l, {
              aujourdhui,
              signal: ctrl.signal,
              horizon: {
                suivanteRecalculee: visees.includes(ajouterJours(l, 7)),
              },
              referentiel,
              sansInvalider: true,
            })
            faites.set(l, r.semaine)
            setCalculees(new Map(faites))
            proposes += r.poses
          },
          // Horizon glissant : la semaine d'avant a été calculée en comptant
          // sur le recalcul de celle-ci. Ses anciennes propositions ne tiennent
          // peut-être plus avec elle (repos de 11 h, jours d'affilée) : elles
          // sont retirées, le validé reste.
          async (l, i) => {
            if (!i || visees[i - 1] !== ajouterJours(l, -7)) return ''
            try {
              await vider(l, true)
              return ` Les propositions de la semaine S${numeroSemaine(l)} ont été retirées : elles ne tenaient plus avec la semaine d'avant.`
            } catch {
              return ` Recalculez la semaine S${numeroSemaine(l)} : ses propositions ne tiennent peut-être plus avec la semaine d'avant.`
            }
          },
        ),
      ).finally(() => {
        arret.current = null
        setEnCompletion(false)
      })
      await invaliderApresEcriture(qc, visees[0])
      if (!ok) return
      const trous = placesAPourvoir(
        mois,
        aujourdhui,
        lundis
          .map((l) => faites.get(l) ?? avant.get(l))
          .filter((s): s is SemaineOut => !!s),
      )
      const passes = noteJoursPasses(
        joursPassesVides(
          [...faites.values()],
          (d) => d.startsWith(mois) && d < aujourdhui,
        ),
      )
      // Équité (D15) : combien de week-ends chacun, sur les semaines faites.
      const equite = referentiel
        ? resumeEquite(
            [...faites.values()],
            referentiel.salaries,
            referentiel.postes,
            lireRegles(referentiel),
            referentiel.horaires,
          )
        : ''
      // Places vides ou équité à relire : le message reste jusqu'à ce
      // qu'on le ferme.
      notifier(
        messageGeneration(trous, 'Mois', proposes) +
          (passes ? ` ${passes}` : '') +
          (equite ? ` ${equite} ${PARTAGE_4_SEMAINES}` : '') +
          noteNonTouchees,
        trous ? 'attention' : 'info',
        trous || equite || passes ? GARDER : undefined,
      )
    })
  }

  // Ctrl+Z / Ctrl+Y (2026-11-18) : annuler ou rétablir la dernière action de
  // la grille. L'annulation elle-même ne s'inscrit pas dans l'historique.
  useAnnulerRetablir({
    actif: droits.ecrire && charge,
    refus: () =>
      occupation() ??
      (fixes.estOccupe()
        ? MSG_FIXES
        : grille.enCours()
          ? MSG_ENREGISTREMENT
          : null),
    executer: (action, echec) =>
      pendant(async () => {
        const r = await ecriture(action, echec)
        if (!r.ok) notifier(r.message ?? echec, 'danger')
        return r
      }),
    notifier: (t, ton) => notifier(t, ton),
  })

  const arreterCompletion = () => {
    arret.current?.abort()
    arreterCalcul()
  }

  const surLeMois = (
    libelle: string,
    action: (l: string) => Promise<unknown>,
    fait: string,
  ) => {
    if (pasMaintenantMois()) return
    const visees = [...ouvertes]
    void pendant(async () => {
      if (
        await avecHistorique(lundis, () => parSemaine(libelle, visees, action))
      )
        notifier(fait + noteNonTouchees)
    })
  }

  const moisVerrouille =
    lundis.length > 0 && lundis.every((l) => etats.get(l)?.verrouillee)
  // Semaines que le cadenas du mois changerait (les autres le sont déjà).
  const viseesVerrou = lundis.filter(
    (l) => !!etats.get(l)?.verrouillee === moisVerrouille,
  )
  const basculerMois = () => {
    if (pasMaintenantMois()) return
    const fermer = !moisVerrouille
    const visees = [...viseesVerrou]
    void pendant(async () => {
      const ok = await parSemaine(
        fermer ? 'Verrouillage du mois' : 'Déverrouillage du mois',
        visees,
        (l) => verrouiller(l, fermer),
      )
      if (ok)
        notifier(
          fermer
            ? 'Mois verrouillé'
            : 'Mois déverrouillé : il se modifie de nouveau',
        )
    })
  }

  // ------------------------------------------------------------ un jour

  const ouvrirJour = (
    salarieId: number,
    date: string,
    x: number,
    y: number,
    clicDroit: boolean,
    posteId?: number,
    horaireId?: number | null,
  ) => {
    const { lundi } = reperer(date)
    if (!droits.ecrire) {
      // Lecture : le détail se lit dans la semaine.
      if (!clicDroit) onSemaine(lundi)
      return
    }
    if (etats.get(lundi)?.verrouillee) return notifier(MSG_VERROU, 'attention')
    // Jour passé : figé pour l'écriture, libre pour la gestion (2026-11-18).
    if (jourFige(date, aujourdhui, droits.gerer))
      return notifier(MSG_JOUR_PASSE, 'attention')
    if (
      caseDe(semaines, referentiel?.motifs ?? [], salarieId, date)?.type ===
      'hors'
    ) {
      return notifier(MSG_HORS, 'attention')
    }
    if (pasMaintenant()) return
    if (clicDroit) return setMenu({ salarieId, date, x, y, posteId, horaireId })
    const { jour } = reperer(date)
    const shift = semaines
      .get(lundi)
      ?.affectations.find((a) => a.salarie_id === salarieId && a.jour === jour)
    setEdition({
      lundi,
      edition: shift
        ? { mode: 'modification', shift }
        : { mode: 'creation', salarie_id: salarieId, jour },
    })
  }

  /** Double-clic sur un shift ou un repos : validé ↔ proposition (demande
   * utilisateur du 2026-10-31), mêmes gardes qu'au clic. */
  const basculerValidation = (salarieId: number, date: string) => {
    const { lundi, jour } = reperer(date)
    if (!droits.ecrire) return
    if (etats.get(lundi)?.verrouillee) return notifier(MSG_VERROU, 'attention')
    if (pasMaintenant()) return
    const v = validationDeCase(
      caseDe(semaines, referentiel?.motifs ?? [], salarieId, date),
    )
    if (!v) return
    // Valider un jour passé reste permis ; le remettre en proposition, non.
    if (v.valide && jourFige(date, aujourdhui, droits.gerer))
      return notifier(MSG_JOUR_PASSE, 'attention')
    const epinglee = !v.valide
    void executer(
      lundi,
      () =>
        valider(
          lundi,
          salarieId,
          jour,
          epinglee,
          v.deduit && !v.valide ? [{ salarie_id: salarieId, jour }] : [],
        ),
      "La validation n'a pas été changée",
      undefined,
      // La case change tout de suite à l'écran ; un repos déduit n'existe
      // pas encore en base, il attend la relecture.
      v.deduit
        ? undefined
        : validationAttendue(lundi, salarieId, jour, epinglee),
    )
  }

  /** Écriture lancée depuis l'éditeur : mêmes gardes qu'à l'ouverture, la
   * semaine ayant pu être verrouillée entre-temps. */
  const depuisEditeur = (
    lundi: string,
    action: () => Promise<unknown>,
    echec: string,
    touche?: { salarieId: number; jour: number },
  ) => {
    setEdition(null)
    if (!droits.ecrire) return
    if (etats.get(lundi)?.verrouillee) return notifier(MSG_VERROU, 'attention')
    if (pasMaintenant()) return
    void executer(lundi, action, echec, touche)
  }
  const horsContrat = (lundi: string, salarieId: number, jour: number) =>
    caseDe(
      semaines,
      referentiel?.motifs ?? [],
      salarieId,
      ajouterJours(lundi, jour),
    )?.type === 'hors'
  const bilanDe = (lundi: string, salarieId: number) =>
    semaines.get(lundi)?.bilan.find((b) => b.salarie_id === salarieId)

  const fermerMenu = useCallback(() => setMenu(null), [])
  // La semaine d'une case et les shifts des semaines voisines : coupure de
  // repos avec le dimanche d'avant ou le lundi d'après. `useMois` lit
  // toujours la semaine d'avant le mois et celle d'après : les bords du mois
  // sont donc vérifiés comme le reste (`donnees.avant` / `donnees.apres`).
  const sourceDe = (lundi: string) => ({
    semaine: semaines.get(lundi),
    avant: m.donnees.get(lundi)?.avant ?? null,
    apres: m.donnees.get(lundi)?.apres ?? null,
  })

  const champs = (s: ShiftOut): ShiftSaisi => ({
    salarie_id: s.salarie_id,
    poste_id: s.poste_id,
    jour: s.jour,
    horaire_id: s.type_shift_id,
    debut: s.debut,
    fin: s.fin,
    pause: s.pause,
    epinglee: true,
  })

  // La fenêtre « Horaire spécifique » du clic droit (2026-11-03).
  const [specifique, setSpecifique] = useState<{
    salarieId: number
    date: string
    ouverture: OuvertureSpecifique
  } | null>(null)
  const poserLeSpecifique = (v: {
    debut: string
    fin: string
    pause: number
    poste_id: number
  }) => {
    if (!specifique) return
    const { salarieId, date } = specifique
    const { lundi, jour } = reperer(date)
    const c = caseDe(semaines, referentiel?.motifs ?? [], salarieId, date)
    void executer(
      lundi,
      poserSpecifiqueCase(
        lundi,
        { salarie_id: salarieId, jour },
        c?.type === 'shift' ? c.shift : undefined,
        c?.type === 'absence' ? { fixe: c.fixe, motif_id: c.motifId } : null,
        v,
        v.poste_id,
      ),
      "L'horaire spécifique n'a pas été posé",
      { salarieId, jour },
    )
  }

  const poserHoraire = (
    salarieId: number,
    date: string,
    h: Horaire,
    posteId: number,
  ) => {
    const { lundi, jour } = reperer(date)
    const c = caseDe(semaines, referentiel?.motifs ?? [], salarieId, date)
    // Même écriture que la semaine : une absence posée à la main est retirée
    // avant de planifier le jour, et remise si le shift est refusé.
    void executer(
      lundi,
      poserHoraireCase(
        lundi,
        { salarie_id: salarieId, jour },
        c?.type === 'shift' ? c.shift : undefined,
        c?.type === 'absence' ? { fixe: c.fixe, motif_id: c.motifId } : null,
        h,
        posteId,
      ),
      "L'horaire n'a pas été posé",
      { salarieId, jour },
    )
  }

  // ------------------------------------- valider le mois d'une personne

  /** Clic droit sur un nom : valider ou invalider tous ses shifts du mois
   * (ses contrats de la ligne), en une requête (2026-11-18). Les semaines
   * verrouillées sont sautées ; les jours du mois seulement. */
  const ouvrirNom = (contrats: number[], nom: string, x: number, y: number) => {
    if (!droits.ecrire || pasMaintenant()) return
    const duMois = jours.filter((d) => d.startsWith(mois))
    if (!duMois.length) return
    const periode = {
      salaries: contrats,
      du: duMois[0],
      au: duMois[duMois.length - 1],
    }
    const vues = lundis.map((l) => ({
      lundi: l,
      verrouillee: !!etats.get(l)?.verrouillee,
      affectations: semaines.get(l)?.affectations ?? [],
    }))
    const compte = (epinglee: boolean) =>
      shiftsAChanger(vues, periode, epinglee, aujourdhui, droits.gerer)
    setMenu(null)
    setMenuNom({
      x,
      y,
      ouverture: {
        nom,
        periode: `en ${MOIS_SEUL.format(new Date(`${mois}-01T00:00:00Z`))}`,
        aValider: compte(true),
        aInvalider: compte(false),
        onValider: (epinglee) => {
          if (pasMaintenant()) return
          void executer(
            lundis[0],
            () =>
              validerPeriode(
                periode.salaries,
                periode.du,
                periode.au,
                epinglee,
              ),
            epinglee
              ? "La validation n'a pas été changée"
              : "La remise en proposition n'a pas été faite",
          )
        },
      },
    })
  }
  const fermerMenuNom = useCallback(() => setMenuNom(null), [])

  // ------------------------------------------- copie au Ctrl (2026-11-18)

  const copie = useCopieCtrl(droits.ecrire && charge)
  // Les semaines relues au moment où le collage s'écrit (les collages sont en
  // file : le précédent a pu changer la case).
  const semainesRef = useRef(semaines)
  semainesRef.current = semaines

  const coller = (salarieId: number, date: string, c: ShiftCopie) => {
    const { lundi, jour } = reperer(date)
    if (etats.get(lundi)?.verrouillee) return notifier(MSG_VERROU, 'attention')
    if (arret.current) return notifier(MSG_CALCUL, 'attention')
    if (jourFige(date, aujourdhui, droits.gerer))
      return notifier(MSG_JOUR_PASSE, 'attention')
    const motifs = referentiel?.motifs ?? []
    const cible = caseDe(semaines, motifs, salarieId, date)
    if (cible?.type === 'hors') return notifier(MSG_HORS, 'attention')
    if (cible?.type === 'absence' && cible.fixe)
      return notifier(
        'Jour fixe de la semaine type : à changer dans la fiche.',
        'attention',
      )
    if (cible?.type === 'absence' && cible.motif && estEcole(cible.motif))
      return notifier(TEXTE_RAISON.ecole, 'attention')
    void copie.enFile(async () => {
      const c2 = caseDe(semainesRef.current, motifs, salarieId, date)
      const shift = c2?.type === 'shift' ? c2.shift : undefined
      if (shift && memeShift(shift, c)) return
      await executer(
        lundi,
        poserCopie(
          lundi,
          { salarie_id: salarieId, jour },
          shift,
          c2?.type === 'absence'
            ? { fixe: c2.fixe, motif_id: c2.motifId }
            : null,
          c,
        ),
        "Le shift n'a pas été collé",
        { salarieId, jour },
      )
    })
  }

  /** Clic touche du mode copie enfoncée : le premier retient le shift de la
   * case, les suivants le collent. Un clic sans la touche arrête le mode. */
  const surClicCopie = (e: EvenementSouris) => {
    if (!droits.ecrire) return
    if (!clicDeCopie(e, copie.touche)) {
      if (copie.memoire) copie.arreter()
      return
    }
    const el = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-case-mois]',
    )
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    const cle = el.dataset.caseMois ?? ''
    const [sid, date] = cle.split('|')
    const salarieId = Number(sid)
    if (!copie.memoire) {
      const c = caseDe(semaines, referentiel?.motifs ?? [], salarieId, date)
      if (c?.type === 'shift')
        copie.copier({ copie: copieDe(c.shift), source: cle })
      return
    }
    if (cle === copie.memoire.source) return
    coller(salarieId, date, copie.memoire.copie)
  }

  // ------------------------------------------------------------ glisser

  const deposer = ({ vol, salarieId, date, copie }: Depot) => {
    if (pasMaintenant()) return
    const cible = reperer(date)
    if (
      etats.get(cible.lundi)?.verrouillee ||
      etats.get(vol.lundi)?.verrouillee
    ) {
      return notifier(MSG_VERROU, 'attention')
    }
    if (
      jourFige(vol.date, aujourdhui, droits.gerer) ||
      jourFige(date, aujourdhui, droits.gerer)
    )
      return notifier(MSG_JOUR_PASSE, 'attention')
    const motifs = referentiel?.motifs ?? []
    const caseCible = caseDe(semaines, motifs, salarieId, date)
    if (caseCible?.type === 'hors') return notifier(MSG_HORS, 'attention')
    const occupant = semaines
      .get(cible.lundi)
      ?.affectations.find(
        (a) => a.salarie_id === salarieId && a.jour === cible.jour,
      )
    const versCase = { salarie_id: salarieId, jour: cible.jour }

    if (vol.type === 'statut') {
      if (vol.salarieId === salarieId && vol.date === date) return
      if (vol.lundi !== cible.lundi) {
        return notifier(
          "Un repos, une absence ou l'école se déplace dans sa semaine.",
          'attention',
        )
      }
      if (caseCible?.fixe)
        return notifier(
          'Jour fixe de la semaine type : à changer dans la fiche.',
          'attention',
        )
      if (vol.repos && vol.salarieId !== salarieId) {
        return notifier(
          "Un repos se déplace sur la même ligne : il s'échange avec un jour travaillé.",
          'attention',
        )
      }
      void executer(
        vol.lundi,
        () =>
          deplacerStatut({
            lundi: vol.lundi,
            salarieId: vol.salarieId,
            jour: vol.jour,
            versSalarieId: salarieId,
            versJour: cible.jour,
          }),
        "Le jour n'a pas été déplacé",
      )
      return
    }

    const s = vol.shift
    if (s.salarie_id === salarieId && vol.date === date) return
    const touche = { salarieId, jour: cible.jour }
    if (copie) {
      if (occupant) return notifier(MSG_DOUBLON, 'attention')
      void executer(
        cible.lundi,
        () => ajouterShift(cible.lundi, { ...champs(s), ...versCase }),
        "Le shift n'a pas été dupliqué",
        touche,
      )
    } else if (vol.lundi === cible.lundi) {
      // Même semaine : déplacement, ou échange avec le shift déjà posé.
      void executer(
        cible.lundi,
        () => modifierShift(s.id, versCase),
        "Le shift n'a pas été déplacé",
        touche,
      )
    } else {
      // Autre semaine : recréé dans la semaine cible, puis retiré de la sienne.
      if (occupant) return notifier(MSG_DOUBLON, 'attention')
      void executer(
        cible.lundi,
        async () => {
          await ajouterShift(cible.lundi, { ...champs(s), ...versCase })
          try {
            await supprimerShift(s.id)
          } catch (err) {
            notifier(
              `Le shift a été recopié en semaine ${numeroSemaine(cible.lundi)}, mais n'a pas pu être retiré ` +
                `de la semaine ${numeroSemaine(vol.lundi)} : il est en double, à supprimer à la main. ` +
                messageErreur(err, 'Retrait refusé'),
              'danger',
            )
          }
        },
        "Le shift n'a pas été déplacé",
        touche,
      )
    }
  }

  // ------------------------------------------------------------ barre

  const raisonEcriture = !droits.pret
    ? 'Chargement des droits…'
    : !droits.ecrire
      ? 'Lecture seule'
      : !charge
        ? 'Chargement du mois…'
        : enCompletion
          ? 'Calcul en cours…'
          : occupe
            ? 'Action en cours…'
            : fixes.occupe
              ? 'Horaires fixes en cours de pose…'
              : undefined
  // Dit avant et après un effacement (question de l'utilisateur du
  // 2026-12-15 : « pourquoi leurs plannings reviennent »).
  const noteFixes = referentiel?.salaries.some(
    (x) => x.actif && x.semaine_type.some((e) => e.mode === 'travail'),
  )
    ? ' Les horaires fixes de la semaine type sont reposés aussitôt, en proposition.'
    : ''
  const portee = ouvertes.length
    ? `Les actions du mois portent sur ${ouvertes.length > 1 ? 'les semaines' : 'la semaine'} ${listeSemaines(ouvertes, numeroSemaine)}, en entier (jours du mois voisin compris).${nonTouchees ? ' Les semaines passées ou verrouillées ne sont pas touchées.' : ''}`
    : 'Aucune semaine ouverte : ce mois est passé, verrouillé ou déjà réalisé.'
  const aucuneOuverte = ouvertes.length
    ? undefined
    : 'Aucune semaine ouverte : passée ou verrouillée'

  const groupes: Array<{ titre: string; actions: ActionMois[] }> = [
    {
      titre: 'Compléter',
      actions: [
        {
          libelle: 'Compléter le mois',
          aide: 'Propose le reste autour de ce qui est validé',
          inactif: aucuneOuverte ?? pretGen.blocage?.texte,
          onClick: () => confirmGen.demander(completerLeMois),
        },
      ],
    },
    {
      titre: 'Valider',
      actions: [
        {
          libelle: touchables.propositions
            ? `Valider les ${pluriel(touchables.propositions, 'proposition')}`
            : 'Valider les propositions',
          aide: 'Elles deviennent validées : les générations les gardent',
          inactif:
            aucuneOuverte ??
            (touchables.propositions
              ? undefined
              : 'Rien à valider : pas de proposition en attente'),
          onClick: () =>
            surLeMois(
              'Validation du mois',
              (l) =>
                valider(l, null, null, true, reposAValider(semaines.get(l))),
              'Propositions du mois validées',
            ),
        },
        {
          libelle: 'Tout remettre en proposition',
          aide: 'Plus rien de validé : la génération peut tout changer',
          inactif:
            aucuneOuverte ??
            (touchables.valides
              ? undefined
              : 'Rien de validé sur ces semaines'),
          onClick: () => setConfirmation('remettre'),
        },
      ],
    },
    {
      titre: 'Effacer',
      actions: [
        {
          libelle: 'Effacer les propositions du mois',
          aide: "Garde le validé ; dans la semaine en cours, à partir d'aujourd'hui",
          inactif:
            aucuneOuverte ??
            (touchables.propositions
              ? undefined
              : 'Aucune proposition à effacer'),
          danger: true,
          onClick: () => setConfirmation('effacer'),
        },
      ],
    },
  ]

  const verrou = {
    verrouille: moisVerrouille,
    inactif: !droits.pret
      ? 'Chargement des droits…'
      : !droits.gerer
        ? 'Gestion seule : verrouiller ou rouvrir des semaines'
        : !charge
          ? 'Chargement du mois…'
          : enCompletion
            ? 'Calcul en cours…'
            : occupe
              ? 'Action en cours…'
              : undefined,
    onClick: () => {
      if (!pasMaintenantMois()) setConfirmation('verrou')
    },
  }
  const plusieursVerrou = viseesVerrou.length > 1
  const semainesVerrou = `${plusieursVerrou ? 'Les semaines' : 'La semaine'} ${listeSemaines(viseesVerrou, numeroSemaine)}`

  const nomDuMois = NOM_MOIS.format(new Date(`${mois}-01T12:00:00Z`))
  const ceMois = aujourdhui.slice(0, 7)
  const nomSeul = MOIS_SEUL.format(new Date(`${mois}-01T12:00:00Z`))
  // Points d'attention : jours à venir des semaines du mois ; le bouton
  // compte ce que le panneau montre.
  const dansLeMois = porteeMois(mois, aujourdhui)
  const nbAlertes = referentiel
    ? pointsAttention(
        liste,
        referentiel.salaries,
        referentiel.postes,
        dansLeMois,
        lireRegles(referentiel),
      ).total
    : 0

  // Calcul : la fenêtre centrée le montre (FenetreCalcul) ; la pastille ne
  // sert plus qu'aux actions sans calcul (valider, effacer le mois).
  const enCours =
    progression && !enCompletion ? (
      <span
        className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs text-primary"
        role="status"
      >
        <Loader2 className="size-3.5 animate-spin" />
        {progression.libelle} · Semaine {progression.i} / {progression.n}
      </span>
    ) : null

  // ------------------------------------------------------------ rendu

  const personneMenu =
    menu && referentiel?.salaries.find((s) => s.id === menu.salarieId)
  const reperesMenu = menu ? reperer(menu.date) : null
  const semaineMenu = reperesMenu ? semaines.get(reperesMenu.lundi) : undefined
  const shiftMenu =
    menu && reperesMenu
      ? semaineMenu?.affectations.find(
          (a) => a.salarie_id === menu.salarieId && a.jour === reperesMenu.jour,
        )
      : undefined
  // Absence ou école du jour (la semaine type la rend fixe : pas d'ici).
  const caseMenu =
    menu && referentiel && !shiftMenu
      ? caseDe(semaines, referentiel.motifs, menu.salarieId, menu.date)
      : null
  const absenceMenu = caseMenu?.type === 'absence' ? caseMenu : null
  const reposMenu = caseMenu?.type === 'repos' ? caseMenu : null
  // Repos qui se valide comme un shift (2026-10-31) : déduit (proposition,
  // écrit en base à la validation) ou posé ; jamais un repos fixe.
  // Un jour férié rattrapé se valide de même (2026-11-02).
  const reposAValiderMenu =
    reposMenu && !reposMenu.fixe
      ? { valide: false, deduit: true, jfr: false }
      : absenceMenu && !absenceMenu.fixe && validationDeCase(absenceMenu)
        ? {
            valide: !absenceMenu.proposition,
            deduit: false,
            jfr: absenceMenu.motif?.nature !== 'repos',
          }
        : null
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <PageHeader
        title={nomDuMois.charAt(0).toUpperCase() + nomDuMois.slice(1)}
        actionsAlign="end"
        actions={
          <BarreMois
            compteurs={
              // Le bouclier compte ce que son panneau montre : les semaines du
              // mois, passé compris.
              compteurs && referentiel
                ? {
                    ...compteurs,
                    infractions: nombreInfractions(
                      pointsAttention(
                        liste,
                        referentiel.salaries,
                        referentiel.postes,
                        porteeMois(mois),
                        lireRegles(referentiel),
                      ),
                    ),
                  }
                : compteurs
            }
            onInfractions={() => setInfractionsOuvertes(true)}
            occupe={occupe || fixes.occupe}
            progression={enCours}
            nbAlertes={nbAlertes}
            onAlertes={() => setAlertesOuvertes(true)}
            verrou={verrou}
            completer={
              enCompletion
                ? { aide: '', enCalcul: true, onClick: arreterCompletion }
                : {
                    inactif:
                      raisonEcriture ?? aucuneOuverte ?? pretGen.blocage?.texte,
                    aide: `Compléter le mois : recalcule les propositions (nouveau tirage à chaque clic) ; le validé ne bouge pas.\n${portee}`,
                    onClick: () => confirmGen.demander(completerLeMois),
                  }
            }
            groupes={groupes}
            menuInactif={raisonEcriture}
            portee={portee}
            nomDuMois={nomDuMois}
            onPrecedent={() => onMois(moisDecale(mois, -1))}
            onSuivant={() => onMois(moisDecale(mois, 1))}
            date={mois === ceMois ? aujourdhui : `${mois}-01`}
            aujourdhui={aujourdhui}
            onDate={(d) => onMois(d.slice(0, 7))}
          />
        }
      />

      {m.isError && !charge ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
          <span>Le mois ne se charge pas.</span>
          <Button variant="outline" size="sm" onClick={() => void m.refetch()}>
            Réessayer
          </Button>
        </div>
      ) : !charge || !referentiel ? (
        <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
          <span className="sr-only">Chargement du mois…</span>
          <FormePlanningMois />
        </div>
      ) : (
        <GardeDemarrage
          etat={pretGen}
          vide={liste.every((s) => !s.affectations.length)}
          modifiable={droits.gerer}
        >
          <GrilleMois
            mois={mois}
            jours={jours}
            lundis={lundis}
            semaines={semaines}
            etats={etats}
            referentiel={referentiel}
            presents={presents}
            aujourdhui={aujourdhui}
            glisser={droits.ecrire && !occupe}
            onSemaine={onSemaine}
            onFiche={setFiche}
            onJour={ouvrirJour}
            onDouble={droits.ecrire ? basculerValidation : undefined}
            onVerrou={droits.gerer ? setVerrouSemaine : undefined}
            onDeposer={deposer}
            onNom={droits.ecrire ? ouvrirNom : undefined}
            copie={copie.enfonce}
            onClicCapture={surClicCopie}
          />
        </GardeDemarrage>
      )}

      <DialogHoraireSpecifique
        ouverture={specifique?.ouverture ?? null}
        onValider={poserLeSpecifique}
        onFermer={() => setSpecifique(null)}
      />
      <IndicateurCopie
        memoire={copie.memoire}
        touche={copie.touche}
        attribut="data-case-mois"
      />
      {menuNom && (
        <MenuNomFlottant
          ouverture={menuNom.ouverture}
          x={menuNom.x}
          y={menuNom.y}
          onFermer={fermerMenuNom}
        />
      )}
      {menu && personneMenu && referentiel && reperesMenu && (
        <MenuJour
          ouverture={menu}
          titre={`${personneMenu.prenom} ${personneMenu.nom} · ${dateLongue(menu.date)}`}
          personne={personneMenu}
          referentiel={referentiel}
          jour={reperesMenu.jour}
          source={sourceDe(reperesMenu.lundi)}
          shift={shiftMenu}
          repos={reposMenu && { fixe: reposMenu.fixe }}
          ecrire={droits.ecrire}
          onHoraire={(h, posteId) =>
            poserHoraire(menu.salarieId, menu.date, h, posteId)
          }
          onSpecifique={(ouverture) =>
            setSpecifique({
              salarieId: menu.salarieId,
              date: menu.date,
              ouverture,
            })
          }
          validation={
            shiftMenu
              ? {
                  active: shiftMenu.epinglee,
                  onBasculer: () =>
                    void executer(
                      reperesMenu.lundi,
                      () =>
                        valider(
                          reperesMenu.lundi,
                          shiftMenu.salarie_id,
                          shiftMenu.jour,
                          !shiftMenu.epinglee,
                        ),
                      "La validation n'a pas été changée",
                    ),
                }
              : reposAValiderMenu
                ? {
                    active: reposAValiderMenu.valide,
                    repos: true,
                    jfr: reposAValiderMenu.jfr,
                    onBasculer: () =>
                      void executer(
                        reperesMenu.lundi,
                        () =>
                          valider(
                            reperesMenu.lundi,
                            menu.salarieId,
                            reperesMenu.jour,
                            !reposAValiderMenu.valide,
                            reposAValiderMenu.deduit
                              ? [
                                  {
                                    salarie_id: menu.salarieId,
                                    jour: reperesMenu.jour,
                                  },
                                ]
                              : [],
                          ),
                        "La validation n'a pas été changée",
                      ),
                  }
                : undefined
          }
          onVider={
            shiftMenu
              ? () =>
                  void executer(
                    reperesMenu.lundi,
                    () => supprimerShift(shiftMenu.id),
                    'Suppression impossible',
                  )
              : absenceMenu && !absenceMenu.fixe
                ? () =>
                    void executer(
                      reperesMenu.lundi,
                      () => poserAbsences(menu.salarieId, [menu.date], null),
                      'Absence non retirée',
                    )
                : undefined
          }
          absences={
            absenceMenu?.fixe
              ? undefined
              : {
                  actuel: absenceMenu?.motifId ?? null,
                  onPoser: (motifId) => {
                    if (
                      horsContrat(
                        reperesMenu.lundi,
                        menu.salarieId,
                        reperesMenu.jour,
                      )
                    )
                      return notifier(MSG_HORS, 'attention')
                    // R1 : une absence sur un repos fixe est ignorée.
                    const repos = refusAbsenceSurReposFixe(
                      referentiel,
                      menu.salarieId,
                      menu.date,
                      motifId,
                    )
                    if (repos) return notifier(repos, 'attention')
                    void executer(
                      reperesMenu.lundi,
                      () => poserAbsences(menu.salarieId, [menu.date], motifId),
                      'Absence non posée',
                      { salarieId: menu.salarieId, jour: reperesMenu.jour },
                    )
                  },
                }
          }
          onSemaine={() => onSemaine(reperesMenu.lundi)}
          onFermer={fermerMenu}
        />
      )}

      {edition && referentiel && (
        <EditeurShift
          key={
            edition.edition.mode === 'modification'
              ? `m${edition.edition.shift.id}`
              : `c${edition.edition.salarie_id}:${edition.lundi}:${edition.edition.jour}`
          }
          edition={edition.edition}
          lundi={edition.lundi}
          referentiel={referentiel}
          source={sourceDe(edition.lundi)}
          dateEnLettres
          absence={
            edition.edition.mode === 'creation'
              ? absenceDe(
                  bilanDe(edition.lundi, edition.edition.salarie_id),
                  edition.edition.jour,
                )
              : null
          }
          repos={
            edition.edition.mode === 'creation'
              ? reposDe(
                  bilanDe(edition.lundi, edition.edition.salarie_id),
                  edition.edition.jour,
                )
              : null
          }
          onFermer={() => setEdition(null)}
          onCreer={(s) => {
            const { lundi } = edition
            if (horsContrat(lundi, s.salarie_id, s.jour)) {
              setEdition(null)
              return notifier(MSG_HORS, 'attention')
            }
            depuisEditeur(
              lundi,
              () => ajouterShift(lundi, s),
              'Ajout impossible',
              { salarieId: s.salarie_id, jour: s.jour },
            )
          }}
          onModifier={(id, v) => {
            const { lundi } = edition
            depuisEditeur(
              lundi,
              () => modifierShift(id, v),
              'Modification impossible',
              v.salarie_id !== undefined && v.jour !== undefined
                ? { salarieId: v.salarie_id, jour: v.jour }
                : undefined,
            )
          }}
          onSupprimer={(id) => {
            const { lundi } = edition
            depuisEditeur(
              lundi,
              () => supprimerShift(id),
              'Suppression impossible',
            )
          }}
          onPoserAbsence={(sid, jour, motifId) => {
            const { lundi } = edition
            if (horsContrat(lundi, sid, jour)) {
              setEdition(null)
              return notifier(MSG_HORS, 'attention')
            }
            const repos = refusAbsenceSurReposFixe(
              referentiel,
              sid,
              ajouterJours(lundi, jour),
              motifId,
            )
            if (repos) {
              setEdition(null)
              return notifier(repos, 'attention')
            }
            depuisEditeur(
              lundi,
              () => poserAbsences(sid, [ajouterJours(lundi, jour)], motifId),
              'Absence non posée',
            )
          }}
          onRetirerAbsence={(sid, jour) => {
            const { lundi } = edition
            depuisEditeur(
              lundi,
              () => poserAbsences(sid, [ajouterJours(lundi, jour)], null),
              'Absence non retirée',
            )
          }}
        />
      )}

      {referentiel && (
        <PanneauAlertes
          regles={lireRegles(referentiel)}
          ouvert={alertesOuvertes}
          onFermer={() => setAlertesOuvertes(false)}
          semaines={liste}
          salaries={referentiel.salaries}
          postes={referentiel.postes}
          periode={`En ${MOIS_SEUL.format(new Date(`${mois}-01T12:00:00Z`))}`}
          portee={dansLeMois}
          horaires={referentiel.horaires}
          // Étape 8 : « Placer quelqu'un » ouvre le menu du jour sur la case.
          onPlacer={
            droits.ecrire
              ? (d) =>
                  ouvrirJour(
                    d.salarieId,
                    d.date,
                    d.x,
                    d.y,
                    true,
                    d.posteId,
                    d.horaireId,
                  )
              : undefined
          }
        />
      )}

      {referentiel && (
        <PanneauAlertes
          regles={lireRegles(referentiel)}
          ouvert={infractionsOuvertes}
          onFermer={() => setInfractionsOuvertes(false)}
          semaines={liste}
          salaries={referentiel.salaries}
          postes={referentiel.postes}
          periode={`Semaines ${/^[aeiouy]/i.test(nomSeul) ? "d'" : 'de '}${nomSeul}`}
          portee={porteeMois(mois)}
          infractionsSeules
        />
      )}

      {confirmGen.dialogue}

      <FicheSalarie
        salarieId={fiche}
        ouvert={fiche !== null}
        onFermer={() => setFiche(null)}
        onOuvrirContrat={(s) => setFiche(s.id)}
      />

      <ConfirmDialog
        open={confirmation === 'effacer'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title="Effacer les propositions du mois ?"
        description={`${pluriel(touchables.propositions, 'proposition')} seront supprimées. Le validé est gardé.${noteFixes} ${portee}`}
        confirmLabel="Effacer"
        destructive
        onConfirm={() =>
          surLeMois(
            'Effacement du mois',
            (l) => vider(l, true),
            `Propositions du mois effacées.${noteFixes}`,
          )
        }
      />
      <ConfirmDialog
        open={confirmation === 'remettre'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title="Tout remettre en proposition ?"
        description={`${pluriel(touchables.valides, 'shift validé', 'shifts validés')} redeviendront des propositions : la prochaine génération pourra les changer. ${portee}`}
        confirmLabel="Remettre en proposition"
        onConfirm={() =>
          surLeMois(
            'Remise en proposition',
            (l) => valider(l, null, null, false),
            'Le mois est remis en proposition',
          )
        }
      />
      {verrouSemaine && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setVerrouSemaine(null)}
          title={
            etats.get(verrouSemaine)?.verrouillee
              ? `Déverrouiller la semaine ${numeroSemaine(verrouSemaine)} ?`
              : `Verrouiller la semaine ${numeroSemaine(verrouSemaine)} ?`
          }
          description={
            etats.get(verrouSemaine)?.verrouillee
              ? 'Elle redevient modifiable, et la génération peut de nouveau la changer.'
              : "Elle devient un planning réalisé : plus aucune modification ni génération, jusqu'à ce que la gestion la rouvre."
          }
          confirmLabel={
            etats.get(verrouSemaine)?.verrouillee
              ? 'Déverrouiller'
              : 'Verrouiller'
          }
          onConfirm={() => {
            const l = verrouSemaine
            const verrouillee = !!etats.get(l)?.verrouillee
            setVerrouSemaine(null)
            void executer(
              l,
              () => verrouiller(l, !verrouillee),
              "Le verrou n'a pas pu changer",
              undefined,
              undefined,
              // Le verrou vit dans les réglages : ils sont relus.
              true,
            )
          }}
        />
      )}
      <ConfirmDialog
        open={confirmation === 'verrou'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title={
          moisVerrouille ? 'Déverrouiller le mois ?' : 'Verrouiller le mois ?'
        }
        description={
          moisVerrouille
            ? `${semainesVerrou} ${plusieursVerrou ? 'redeviennent modifiables' : 'redevient modifiable'}, et la génération peut de nouveau ${plusieursVerrou ? 'les' : 'la'} changer.`
            : `${semainesVerrou} ${plusieursVerrou ? 'deviennent' : 'devient'} un planning réalisé : plus aucune modification ni génération, jusqu'à ce que la gestion ${plusieursVerrou ? 'les' : 'la'} rouvre.`
        }
        confirmLabel={moisVerrouille ? 'Déverrouiller' : 'Verrouiller'}
        onConfirm={basculerMois}
      />
      <FenetreCalcul
        carte={
          referentiel
            ? carteCalcul(
                new Map([...semaines, ...calculees]),
                lundis,
                referentiel,
              )
            : null
        }
        calcul={
          enCompletion && progression
            ? {
                titre: progression.libelle,
                i: progression.i,
                n: progression.n,
                lundi: progression.lundi,
                lundis: progression.lundis,
              }
            : null
        }
        onArreter={arreterCompletion}
      />
    </div>
  )
}
