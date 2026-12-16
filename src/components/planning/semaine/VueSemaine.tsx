/*
 * Vue semaine du planning (prototype `pages/PlanningPage.tsx`, spec §2) :
 * l'en-tête (navigation, indicateurs, actions), la grille éditable
 * (glisser-déposer, clic droit, éditeur en tiroir), le panneau des points
 * d'attention et la fiche d'une personne.
 *
 * Droits : lecture = tout voir, aucun geste ; écriture = faire le planning ;
 * gestion = en plus, le cadenas. Semaine verrouillée : plus rien ne bouge.
 * Toute écriture passe par `useEcriture` (relecture complète ensuite) ; une
 * erreur arrive en message lisible dans le fil.
 */

import { lireRegles } from '#/lib/planning/reglesEtablissement.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as EvenementSouris } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core'

import { ConfirmDialog } from '#/components/shared/ConfirmDialog.tsx'
import { Button } from '#/components/ui/button.tsx'
import {
  ContextMenu,
  ContextMenuTrigger,
} from '#/components/ui/context-menu.tsx'
import { FormePlanningSemaine } from '#/components/shared/skeleton/PageShapes.tsx'
import {
  MSG_ACTION,
  MSG_CALCUL,
  MSG_CHARGEMENT,
  MSG_ENREGISTREMENT,
  MSG_FIXES,
  useAujourdhui,
  useDroitsPlanning,
  useEcriture,
  useEcritureGrille,
  useGenerer,
  useOccupation,
  usePoserFixes,
  useSemaine,
  validationAttendue,
} from '#/components/planning/hooks/usePlanning.ts'
import { CalculArrete, arreterCalcul } from '#/lib/planning/solveur.ts'
import { FenetreCalcul } from '#/components/planning/FenetreCalcul.tsx'
import { carteCalcul } from '#/components/planning/carteCalcul.ts'
import { GARDER, useNotifier } from '#/components/planning/Messages.tsx'
import { FicheSalarie } from '#/components/planning/parametres/FicheSalarie.tsx'
import {
  messageGeneration,
  nomComplet,
  numeroSemaine,
  parGroupe,
  sousContrat,
} from '#/lib/planning/affichage.ts'
import {
  jourFige,
  messageErreur,
  MSG_JOUR_PASSE,
} from '#/lib/planning/erreurs.ts'
import { refusAbsenceSurReposFixe } from '#/lib/planning/semaine.ts'
import type { SemaineOut, ShiftOut } from '#/lib/planning/semaine.ts'
import * as service from '#/lib/planning/service.ts'
import { ajouterJours, heureAffichee, lundiDe } from '#/lib/planning/temps.ts'
import { JOURS } from '#/lib/planning/types.ts'
import type { Horaire, Referentiel, Salarie } from '#/lib/planning/types.ts'
import {
  CarteShift,
  CarteStatut,
} from '#/components/planning/semaine/Cartes.tsx'
import type { ContenuCarte } from '#/components/planning/semaine/Cartes.tsx'
import { EditeurShift } from '#/components/planning/semaine/EditeurShift.tsx'
import type { Edition } from '#/components/planning/semaine/EditeurShift.tsx'
import { EnTeteSemaine } from '#/components/planning/semaine/EnTeteSemaine.tsx'
import {
  GardeDemarrage,
  useConfirmationGeneration,
  usePretAGenerer,
} from '#/components/planning/PretAGenerer.tsx'
import { GrilleSemaine } from '#/components/planning/semaine/GrilleSemaine.tsx'
import type {
  DonneesLigne,
  RappelsGrille,
} from '#/components/planning/semaine/GrilleSemaine.tsx'
import { MenuCase } from '#/components/planning/semaine/MenuCase.tsx'
import type { OuvertureMenu } from '#/components/planning/semaine/MenuCase.tsx'
import {
  joursPassesVides,
  noteJoursPasses,
  pointsAttention,
  porteeSemaine,
} from '#/components/planning/attention.ts'
import { PanneauAlertes } from '#/components/planning/semaine/PanneauAlertes.tsx'
import {
  autresShifts,
  codesUniques,
  etoileDeLaCase,
  motifsDuJour,
  ouvertureSpecifique,
  rubriquesDeLaCase,
} from '#/components/planning/codesCase.ts'
import { DialogHoraireSpecifique } from '#/components/planning/HoraireSpecifique.tsx'
import type { OuvertureSpecifique } from '#/components/planning/HoraireSpecifique.tsx'
import {
  absenceDe,
  indiceDe,
  poserCopie,
  poserHoraire,
  poserSpecifique,
  reposAValider,
  reposDe,
  reposProposesParJour,
  shiftDe,
  statutDuJour,
  trous,
  validationRepos,
} from '#/components/planning/semaine/edition.ts'
import type {
  CaseJour,
  ContenuStatut,
  EnVol,
} from '#/components/planning/semaine/edition.ts'

import { MenuNomContexte } from '#/components/planning/MenuNom.tsx'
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
import { cn } from '#/lib/utils.ts'
import { avecHistorique } from '#/lib/planning/annulation.ts'
import { planningKeys } from '#/lib/planning/keys.ts'
import type { OptionsEcritureGrille } from '#/components/planning/hooks/usePlanning.ts'
import { useAnnulerRetablir } from '#/components/planning/hooks/useAnnulerRetablir.ts'

const MSG_VERROU =
  'Semaine verrouillée : planning réalisé. Le cadenas permet de la rouvrir.'
const MSG_HORS_CONTRAT =
  'Hors de son contrat ce jour-là (arrivée ou fin de contrat) : voir sa fiche.'
const MSG_FIXE = 'Jour fixe de la semaine type : à changer dans la fiche.'
const MSG_REPOS =
  "Un repos se déplace sur la même ligne : il s'échange avec un jour travaillé."
const MSG_DOUBLON =
  'Cette personne a déjà un shift ce jour-là : un seul par jour.'

type Confirmation = 'vider' | 'fullauto' | 'verrou' | null

/** Déplacement affiché avant la réponse de la base (prototype : optimiste). */
interface Deplacement {
  id: number
  vers: CaseJour
  depuis: CaseJour
  occupant: number | null
}

function avecDeplacement(
  semaine: SemaineOut,
  d: Deplacement | null,
): SemaineOut {
  if (!d) return semaine
  return {
    ...semaine,
    affectations: semaine.affectations.map((a) =>
      a.id === d.id
        ? { ...a, ...d.vers, epinglee: true, alertes: [] }
        : a.id === d.occupant
          ? { ...a, ...d.depuis, epinglee: true, alertes: [] }
          : a,
    ),
  }
}

function contenuCarte(
  a: ShiftOut,
  s: Salarie | undefined,
  ref: Referentiel,
): ContenuCarte {
  return {
    debut: a.debut,
    fin: a.fin,
    // Forfait jours (direction) : on compte des journées, pas des heures.
    duree: s?.forfait_jours ? undefined : a.duree,
    poste: ref.postes.find((p) => p.id === a.poste_id),
    horaire: a.type_shift_id
      ? ref.horaires.find((h) => h.id === a.type_shift_id)
      : undefined,
    demande:
      a.code_demande != null
        ? ref.horaires.find((h) => h.id === a.code_demande)
        : undefined,
    epinglee: a.epinglee,
    // Calculée par la semaine (contrat à journée étoile, horaire de moins de
    // 8 h) : rien n'est stocké depuis le 2026-11-02.
    etoile: a.etoile,
    role: a.role,
    alertes: a.alertes,
  }
}

const champs = (s: ShiftOut) => ({
  salarie_id: s.salarie_id,
  poste_id: s.poste_id,
  jour: s.jour,
  horaire_id: s.type_shift_id,
  debut: s.debut,
  fin: s.fin,
  pause: s.pause,
})

export function VueSemaine({
  lundi,
  onLundi,
  onMois,
}: {
  lundi: string
  onLundi: (lundi: string) => void
  onMois: (mois: string) => void
}) {
  const droits = useDroitsPlanning()
  const aujourdhui = useAujourdhui()
  const { semaine, referentiel, donnees, isError, refetch } = useSemaine(lundi)
  const notifier = useNotifier()
  const ecrire = useEcriture()
  const generer = useGenerer()
  // `occupe` : le calcul de la semaine. Les gestes sur une case s'enchaînent
  // en file (`grille`) ; la pose des horaires fixes a son compteur et ne les
  // bloque pas (2026-12-15).
  const { occupe, estOccupe, pendant } = useOccupation()
  const fixes = useOccupation()
  const grille = useEcritureGrille([lundi], planningKeys.semaine(lundi))
  const ecrireGrille = grille.ecrire
  // Réglages avant de générer (étape 7 du plan planning-coherence).
  const pretGen = usePretAGenerer(referentiel)
  const confirmGen = useConfirmationGeneration(pretGen)

  const lundiCourant = lundiDe(aujourdhui)
  const passee = lundi < lundiCourant
  const enCours = lundi === lundiCourant
  const pret =
    droits.pret && !!semaine && !!referentiel && semaine.lundi === lundi
  const verrou = !!semaine?.verrouillee
  // Gestes d'écriture sur la grille (glisser, +, clic, clic droit).
  const gestes = pret && droits.ecrire && !verrou
  const dates = useMemo(
    () => JOURS.map((_, j) => ajouterJours(lundi, j)),
    [lundi],
  )
  // Jours passés : figés pour l'écriture, libres pour la gestion (décision
  // du 2026-11-18, la base refuse aussi, PL409).
  const joursFiges = useMemo(
    () => dates.map((d) => jourFige(d, aujourdhui, droits.gerer)),
    [dates, aujourdhui, droits.gerer],
  )

  const [deplacement, setDeplacement] = useState<Deplacement | null>(null)
  const [enVol, setEnVol] = useState<EnVol | null>(null)
  const [edition, setEdition] = useState<Edition | null>(null)
  const [ficheId, setFicheId] = useState<number | null>(null)
  const [alertesOuvertes, setAlertesOuvertes] = useState(false)
  const [infractionsOuvertes, setInfractionsOuvertes] = useState(false)
  const [menu, setMenu] = useState<OuvertureMenu | null>(null)
  // Clic droit sur un nom (2026-11-18) : valider ou invalider sa semaine.
  const [menuNom, setMenuNom] = useState<OuvertureMenuNom | null>(null)
  // La fenêtre « Horaire spécifique » du clic droit (2026-11-03).
  const [specifique, setSpecifique] = useState<{
    o: CaseJour
    ouverture: OuvertureSpecifique
  } | null>(null)
  // Un seul tiroir à la fois : l'éditeur d'un shift ferme les panneaux
  // d'alertes (« Placer quelqu'un » les laissait derrière lui).
  useEffect(() => {
    if (!edition) return
    setAlertesOuvertes(false)
    setInfractionsOuvertes(false)
  }, [edition])
  const [confirmation, setConfirmation] = useState<Confirmation>(null)
  // Ce qui se calcule (« Compléter la semaine », « Tout recalculer »), ou
  // null : la fenêtre du calcul le montre.
  const [enGeneration, setEnGeneration] = useState<string | null>(null)
  // Un second clic sur Compléter arrête le calcul (2026-11-02).
  const arret = useRef<AbortController | null>(null)
  const [aVerifier, setAVerifier] = useState<(CaseJour & { n: number }) | null>(
    null,
  )

  // Horaires fixes toujours posés à l'ouverture d'une semaine à venir.
  const notifierDanger = useCallback(
    (t: string) => notifier(t, 'danger'),
    [notifier],
  )
  const oublierFixes = usePoserFixes(
    lundi,
    donnees,
    droits.ecrire && !!semaine && !verrou,
    aujourdhui,
    notifierDanger,
    fixes.pendant,
  )

  const affichee = useMemo(
    () => (semaine ? avecDeplacement(semaine, deplacement) : null),
    [semaine, deplacement],
  )
  // Ce que lisent les menus et l'éditeur : la semaine affichée et les shifts
  // des semaines voisines (coupure de repos du lundi et du dimanche, comme
  // le moteur).
  const source = useMemo(
    () => ({
      semaine: affichee,
      avant: donnees?.avant ?? null,
      apres: donnees?.apres ?? null,
    }),
    [affichee, donnees],
  )

  // ---------------------------------------------------- données de la grille

  // Cache des lignes : une ligne dont rien n'a changé garde son objet, donc
  // la mémoïsation de `LigneStaff` évite de la redessiner après une écriture.
  const cacheLignes = useRef<{
    referentiel: Referentiel | null
    lignes: Map<number, { cle: string; ligne: DonneesLigne }>
  }>({ referentiel: null, lignes: new Map() })
  const { groupes, parSalarie, nbPersonnes } = useMemo(() => {
    const vide = {
      groupes: [],
      parSalarie: new Map<number, DonneesLigne>(),
      nbPersonnes: 0,
    }
    if (!affichee || !referentiel) return vide
    const visibles = referentiel.salaries.filter(
      (s) =>
        sousContrat(s, dates[0], dates[6]) &&
        (s.actif || affichee.affectations.some((a) => a.salarie_id === s.id)),
    )
    const lignes = new Map<number, DonneesLigne>()
    // Le référentiel change (couleur d'un code, nom d'un poste) : tout est redessiné.
    if (cacheLignes.current.referentiel !== referentiel) {
      cacheLignes.current = { referentiel, lignes: new Map() }
    }
    const cache = cacheLignes.current.lignes
    for (const s of visibles) {
      const bilan = affichee.bilan.find((b) => b.salarie_id === s.id)
      const siens = affichee.affectations.filter((a) => a.salarie_id === s.id)
      const cle = JSON.stringify([s, bilan, siens, affichee.verrouillee])
      const deja = cache.get(s.id)
      if (deja && deja.cle === cle) {
        lignes.set(s.id, deja.ligne)
        continue
      }
      const ligne: DonneesLigne = {
        salarie: s,
        bilan,
        cases: JOURS.map((_, j) => {
          const a = siens.find((x) => x.jour === j)
          return a
            ? {
                shift: { id: a.id, c: contenuCarte(a, s, referentiel) },
                statut: null,
              }
            : {
                shift: null,
                statut: statutDuJour(
                  bilan,
                  j,
                  referentiel.motifs,
                  affichee.verrouillee,
                ),
              }
        }),
      }
      cache.set(s.id, { cle, ligne })
      lignes.set(s.id, ligne)
    }
    const enGroupes = parGroupe(
      visibles,
      referentiel.groupes,
      referentiel.postes,
    ).map((g) => ({
      id: g.id,
      nom: g.nom,
      lignes: g.membres.map((m) => lignes.get(m.id) as DonneesLigne),
    }))
    return {
      groupes: enGroupes,
      parSalarie: lignes,
      nbPersonnes: visibles.length,
    }
  }, [affichee, referentiel, dates])

  const statutDe = useCallback(
    (salarieId: number, jour: number): ContenuStatut | null => {
      const c = parSalarie.get(salarieId)?.cases[jour]
      return c && !c.shift ? c.statut : null
    },
    [parSalarie],
  )
  const personne = (id: number) =>
    referentiel?.salaries.find((s) => s.id === id)
  const bilanDe = (id: number) =>
    semaine?.bilan.find((b) => b.salarie_id === id)

  // Un jour est à valider s'il a un shift OU un repos en proposition
  // (décision U9 du 2026-11-01 : la coche valide les deux).
  const joursAValider = useMemo(() => {
    const repos = affichee ? reposProposesParJour(affichee) : []
    return JOURS.map(
      (_, j) =>
        gestes &&
        (!!affichee?.affectations.some((a) => a.jour === j && !a.epinglee) ||
          (repos[j] ?? 0) > 0),
    )
  }, [affichee, gestes])

  // -------------------------------------------------------------- écritures

  /** Exécute une écriture ; signale ensuite les alertes de la case touchée. */
  const executer = useCallback(
    async (
      action: () => Promise<unknown>,
      echec: string,
      touche?: CaseJour,
      options?: OptionsEcritureGrille,
    ) => {
      // Toute écriture de la grille est annulable (Ctrl+Z, 2026-11-18) ; la
      // lecture d'après met l'écran à jour, rien d'autre n'est relu
      // (2026-12-15).
      const r = await ecrireGrille(action, echec, options)
      if (!r.ok) notifier(r.message ?? `${echec}.`, 'danger')
      else if (touche) setAVerifier({ ...touche, n: Date.now() })
      return r
    },
    [ecrireGrille, notifier],
  )

  /** Ce qui occupe la semaine, dit par son nom (le mot « calcul » est
   * réservé au calcul). */
  const occupation = (): string | null =>
    !pret
      ? MSG_CHARGEMENT
      : arret.current
        ? MSG_CALCUL
        : estOccupe()
          ? MSG_ACTION
          : null
  /** Pour une action sur toute la semaine : aussi la pose des horaires fixes
   * et les gestes en cours. */
  const occupationSemaine = (): string | null =>
    occupation() ??
    (fixes.estOccupe()
      ? MSG_FIXES
      : grille.enCours()
        ? MSG_ENREGISTREMENT
        : null)

  // Après une écriture réussie, les données sont déjà relues : les alertes de
  // la case touchée sont celles de la semaine affichée.
  useEffect(() => {
    if (!aVerifier || !semaine) return
    const alertes = semaine.affectations
      .filter(
        (a) =>
          a.salarie_id === aVerifier.salarie_id && a.jour === aVerifier.jour,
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
    setAVerifier(null)
  }, [aVerifier, semaine, notifier])

  /** Garde-fou commun : semaine ouverte, chargée, rien en cours. */
  const siOuverte = (action: () => void) => {
    if (!droits.ecrire) return
    if (verrou) return notifier(MSG_VERROU, 'attention')
    const raison = occupation()
    if (raison) return notifier(raison, 'attention')
    action()
  }
  /** Un jour passé ne se modifie qu'avec la gestion de la page. */
  const siJourOuvert = (jour: number, action: () => void) =>
    siOuverte(() =>
      joursFiges[jour] ? notifier(MSG_JOUR_PASSE, 'attention') : action(),
    )
  const siSousContrat = (salarieId: number, jour: number, action: () => void) =>
    siJourOuvert(jour, () =>
      statutDe(salarieId, jour)?.genre === 'hors'
        ? notifier(MSG_HORS_CONTRAT, 'attention')
        : action(),
    )

  const lancerGeneration = async (options: { tout?: boolean }) => {
    if (!pret || verrou || passee) return
    const raison = occupationSemaine()
    if (raison) return notifier(raison, 'attention')
    const ctrl = new AbortController()
    arret.current = ctrl
    setEnGeneration(options.tout ? 'Tout recalculer' : 'Compléter la semaine')
    try {
      await pendant(async () => {
        try {
          // Horizon glissant : la semaine suivante est esquissée ; ses
          // shifts, validés ou proposés, restent des faits.
          const r = await avecHistorique([lundi], () =>
            generer(lundi, {
              ...options,
              signal: ctrl.signal,
              horizon: { suivanteRecalculee: false },
            }),
          )
          const n = trous(r.semaine, aujourdhui)
          const passes = noteJoursPasses(
            joursPassesVides([r.semaine], (d) => d < aujourdhui),
          )
          // Des places restées vides : le message reste jusqu'à ce qu'on le
          // ferme (il dit quoi faire ensuite).
          notifier(
            messageGeneration(n, 'Planning', r.poses) +
              (passes ? ` ${passes}` : ''),
            n ? 'attention' : 'info',
            n || passes ? GARDER : undefined,
          )
        } catch (err) {
          if (err instanceof CalculArrete)
            notifier("Calcul arrêté : rien n'a changé.")
          else notifier(messageErreur(err, 'Génération impossible'), 'danger')
        }
      })
    } finally {
      arret.current = null
      setEnGeneration(null)
    }
  }

  // Ctrl+Z / Ctrl+Y (2026-11-18) : annuler ou rétablir la dernière action de
  // la grille. L'annulation elle-même ne s'inscrit pas dans l'historique.
  useAnnulerRetablir({
    actif: droits.ecrire && pret,
    refus: () => (verrou ? MSG_VERROU : occupationSemaine()),
    executer: async (action, echec) => {
      const r = await pendant(() => ecrire(action, echec))
      if (!r.ok) notifier(r.message ?? `${echec}.`, 'danger')
      return r
    },
    notifier: (t, ton) => notifier(t, ton),
  })

  const arreterGeneration = () => {
    arret.current?.abort()
    arreterCalcul()
  }

  const basculerVerrou = async () => {
    if (!droits.gerer || !pret) return
    const raison = occupationSemaine()
    if (raison) return notifier(raison, 'attention')
    const etait = verrou
    // Le cadenas vit dans les réglages : ils sont relus.
    const r = await executer(
      () => service.verrouiller(lundi, !etait),
      etait ? 'Déverrouillage impossible' : 'Verrouillage impossible',
      undefined,
      { referentiel: true },
    )
    // Message de réussite seulement si la base a accepté (anomalie du prototype).
    if (r.ok) {
      notifier(
        etait
          ? 'Semaine déverrouillée : elle se modifie de nouveau'
          : 'Semaine verrouillée',
      )
    }
  }

  const action = (f: () => Promise<unknown>, echec: string) => () =>
    siOuverte(() => void executer(f, echec))

  // ----------------------------------------------------- rappels de la grille

  const rappelsRef = useRef<RappelsGrille | null>(null)
  rappelsRef.current = {
    ajouter: (salarieId, jour) =>
      siSousContrat(salarieId, jour, () =>
        setEdition({ mode: 'creation', salarie_id: salarieId, jour }),
      ),
    ouvrirShift: (id) =>
      siOuverte(() => {
        const shift = semaine?.affectations.find((a) => a.id === id)
        if (!shift) return
        if (joursFiges[shift.jour]) return notifier(MSG_JOUR_PASSE, 'attention')
        setEdition({ mode: 'modification', shift })
      }),
    fiche: (id) => setFicheId(id),
    basculer: (salarieId, jour) =>
      siOuverte(() => {
        const shift = semaine?.affectations.find(
          (a) => a.salarie_id === salarieId && a.jour === jour,
        )
        const repos =
          shift || !referentiel
            ? null
            : validationRepos(
                semaine?.bilan.find((b) => b.salarie_id === salarieId),
                jour,
                referentiel.motifs,
              )
        const valide = shift ? shift.epinglee : repos?.valide
        if (valide === undefined) return
        // Valider un jour passé reste permis ; le remettre en proposition, non.
        if (valide && joursFiges[jour])
          return notifier(MSG_JOUR_PASSE, 'attention')
        void executer(
          () =>
            service.valider(
              lundi,
              salarieId,
              jour,
              !valide,
              repos?.deduit && !valide ? [{ salarie_id: salarieId, jour }] : [],
            ),
          'Validation impossible',
          undefined,
          // La case change tout de suite ; un repos déduit n'existe pas
          // encore en base, il attend la relecture.
          repos?.deduit
            ? undefined
            : {
                optimiste: validationAttendue(lundi, salarieId, jour, !valide),
              },
        )
      }),
    validerJour: (jour) =>
      siOuverte(
        () =>
          void executer(
            () =>
              service.valider(
                lundi,
                null,
                jour,
                true,
                reposAValider(semaine, jour),
              ),
            'Validation impossible',
          ),
      ),
  }
  const rappels = useMemo<RappelsGrille>(
    () => ({
      ajouter: (s, j) => rappelsRef.current?.ajouter(s, j),
      ouvrirShift: (id) => rappelsRef.current?.ouvrirShift(id),
      fiche: (id) => rappelsRef.current?.fiche(id),
      validerJour: (j) => rappelsRef.current?.validerJour(j),
      basculer: (s, j) => rappelsRef.current?.basculer(s, j),
    }),
    [],
  )

  // ------------------------------------------------------ glisser-déposer

  const capteurs = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
  )

  const debutVol = (e: DragStartEvent) => {
    const [type, a, b] = String(e.active.id).split(':')
    if (type === 'statut') {
      const statut = statutDe(Number(a), Number(b))
      if (statut && !statut.fixe) {
        setEnVol({
          type: 'statut',
          salarie_id: Number(a),
          jour: Number(b),
          statut,
        })
      }
    } else {
      const shift = affichee?.affectations.find((x) => x.id === Number(a))
      if (shift) setEnVol({ type: 'shift', shift })
    }
  }

  const finVol = (e: DragEndEvent) => {
    const vol = enVol
    setEnVol(null)
    if (!vol || !e.over || !affichee || verrou || !pret || !droits.ecrire)
      return
    const occupee = occupation()
    if (occupee) return notifier(occupee, 'attention')
    const [, sid, j] = String(e.over.id).split(':')
    const cible = { salarie_id: Number(sid), jour: Number(j) }
    const depart = vol.type === 'statut' ? vol.jour : vol.shift.jour
    if (joursFiges[depart] || joursFiges[cible.jour])
      return notifier(MSG_JOUR_PASSE, 'attention')
    const statutCible = statutDe(cible.salarie_id, cible.jour)

    if (vol.type === 'statut') {
      if (vol.salarie_id === cible.salarie_id && vol.jour === cible.jour) return
      if (statutCible?.genre === 'hors')
        return notifier(MSG_HORS_CONTRAT, 'attention')
      if (statutCible?.fixe) return notifier(MSG_FIXE, 'attention')
      if (vol.statut.repos && vol.salarie_id !== cible.salarie_id) {
        return notifier(MSG_REPOS, 'attention')
      }
      void executer(
        () =>
          service.deplacerStatut({
            lundi,
            salarieId: vol.salarie_id,
            jour: vol.jour,
            versSalarieId: cible.salarie_id,
            versJour: cible.jour,
          }),
        'Déplacement impossible',
      )
      return
    }

    const s = vol.shift
    if (s.salarie_id === cible.salarie_id && s.jour === cible.jour) return
    if (statutCible?.genre === 'hors')
      return notifier(MSG_HORS_CONTRAT, 'attention')
    const occupant = shiftDe(affichee, cible)
    const copie = !!(e.activatorEvent as MouseEvent | undefined)?.altKey
    if (copie) {
      if (occupant) return notifier(MSG_DOUBLON, 'attention')
      void executer(
        () =>
          service.ajouterShift(lundi, {
            ...champs(s),
            ...cible,
            epinglee: true,
          }),
        'Copie impossible',
        cible,
      )
      return
    }
    // Déplacement affiché tout de suite ; sur une case occupée, les deux
    // shifts s'échangent (la base fait l'échange). En cas de refus, la
    // semaine relue remet tout en place.
    setDeplacement({
      id: s.id,
      vers: cible,
      depuis: { salarie_id: s.salarie_id, jour: s.jour },
      occupant: occupant?.id ?? null,
    })
    void executer(
      () => service.modifierShift(s.id, cible),
      'Déplacement impossible',
      cible,
    ).finally(() => setDeplacement(null))
  }

  const niveauxEtab = useMemo(
    () => lireRegles(referentiel).niveaux,
    [referentiel],
  )
  const indice = useCallback(
    (s: Salarie, jour: number, statut: ContenuStatut | null) =>
      indiceDe(
        enVol,
        s,
        jour,
        affichee?.bilan.find((b) => b.salarie_id === s.id),
        statut,
        niveauxEtab,
      ),
    [enVol, affichee, niveauxEtab],
  )

  // Points d'attention : jours à venir ; le bouton compte ce que le panneau
  // montre.
  const nbAlertes =
    affichee && referentiel
      ? pointsAttention(
          [affichee],
          referentiel.salaries,
          referentiel.postes,
          porteeSemaine(aujourdhui),
          lireRegles(referentiel),
        ).total
      : 0

  // ------------------------------------------------------- clic droit

  const ouvrirMenu = (e: EvenementSouris) => {
    setMenu(null)
    setMenuNom(null)
    const nom = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-nom-salarie]',
    )
    if (nom) return ouvrirMenuNom(e, Number(nom.dataset.nomSalarie))
    const td = (e.target as HTMLElement).closest<HTMLElement>('[data-case]')
    const [sid, j] = (td?.dataset.case ?? '').split(':').map(Number)
    const p = td ? personne(sid) : undefined
    if (!td || !p || !referentiel || !affichee) {
      e.preventDefault()
      return
    }
    let refus: string | null = null
    if (verrou) refus = MSG_VERROU
    else if (occupation()) refus = occupation()
    else if (joursFiges[j]) refus = MSG_JOUR_PASSE
    else if (statutDe(sid, j)?.genre === 'hors') refus = MSG_HORS_CONTRAT
    if (refus) {
      e.preventDefault()
      notifier(refus, 'attention')
      return
    }
    const o = { salarie_id: sid, jour: j }
    const shift = shiftDe(affichee, o)
    const codes = codesUniques(
      rubriquesDeLaCase({
        referentiel,
        personne: p,
        jour: j,
        source,
        shift,
      }),
      p,
      referentiel.postes,
      shift?.poste_id,
    )
    // Journée étoile : les horaires de 7 h de son horaire (ou l'horaire de
    // 8 h, s'il en est déjà un), posés d'un clic comme un horaire.
    const etoile = shift
      ? etoileDeLaCase({
          referentiel,
          personne: p,
          posteId: shift.poste_id,
          jour: j,
          source,
          sauf: shift.id,
          horaireId: shift.type_shift_id,
        })
      : null
    // Absence ou école posée ici (pas celle de la semaine type) : se retire.
    const st = shift ? null : statutDe(sid, j)
    const absenceRetirable =
      !!st && (st.genre === 'absence' || st.genre === 'ecole') && !st.fixe
    // Repos et absences posés d'un clic, sauf sur un jour figé par la
    // semaine type (il se change dans la fiche).
    const absenceFixe =
      !!st && (st.genre === 'absence' || st.genre === 'ecole') && st.fixe
    // Repos qui se valide comme un shift (2026-10-31), jamais un repos fixe.
    const reposValidable = shift
      ? null
      : validationRepos(bilanDe(sid), j, referentiel.motifs)
    const motifActuel = shift
      ? null
      : (absenceDe(bilanDe(sid), j)?.motif_id ?? null)
    const ouvSpecifique = ouvertureSpecifique({
      referentiel,
      personne: p,
      jour: j,
      source,
      shift,
      titre: `${nomComplet(p)} · ${JOURS[j].toLowerCase()} ${Number(ajouterJours(lundi, j).slice(8))}`,
    })
    setMenu({
      ...o,
      nom: nomComplet(p),
      actuel: shift?.type_shift_id,
      actuelPoste: shift?.poste_id,
      codes,
      // Tous les autres horaires, permis à la main avec leur alerte
      // (2026-11-18) ; la journée étoile garde les siens.
      autres: autresShifts({
        referentiel,
        personne: p,
        jour: j,
        source,
        shift,
        deja: new Set([
          ...codes.codes.map((c) => c.horaire.id),
          ...(etoile?.versions ?? []).map((c) => c.horaire.id),
          ...(etoile?.normales ?? []).map((c) => c.horaire.id),
          // L'horaire actuel garde sa ligne « actuel » (ou sa coche).
          ...(shift?.type_shift_id != null ? [shift.type_shift_id] : []),
        ]),
      }),
      validation: shift
        ? {
            active: shift.epinglee,
            onBasculer: () =>
              siOuverte(
                () =>
                  void executer(
                    () => service.valider(lundi, sid, j, !shift.epinglee),
                    'Validation impossible',
                  ),
              ),
          }
        : reposValidable
          ? {
              active: reposValidable.valide,
              repos: true,
              jfr: !!st?.jfr || !!st?.jfPropose,
              onBasculer: () =>
                siOuverte(
                  () =>
                    void executer(
                      () =>
                        service.valider(
                          lundi,
                          sid,
                          j,
                          !reposValidable.valide,
                          reposValidable.deduit
                            ? [{ salarie_id: sid, jour: j }]
                            : [],
                        ),
                      'Validation impossible',
                    ),
                ),
            }
          : undefined,
      etoile: etoile ?? undefined,
      vider: shift
        ? () =>
            siOuverte(
              () =>
                void executer(
                  () => service.supprimerShift(shift.id),
                  'Suppression impossible',
                ),
            )
        : absenceRetirable
          ? () =>
              siOuverte(
                () =>
                  void executer(
                    () =>
                      service.poserAbsences(
                        sid,
                        [ajouterJours(lundi, j)],
                        null,
                      ),
                    'Absence non retirée',
                  ),
              )
          : undefined,
      specifique: {
        actuel:
          shift && shift.type_shift_id === null
            ? `${heureAffichee(shift.debut)}–${heureAffichee(shift.fin)}`
            : null,
        interdit: ouvSpecifique.ferme,
        onOuvrir: () => setSpecifique({ o, ouverture: ouvSpecifique }),
      },
      absences: absenceFixe
        ? undefined
        : {
            ...motifsDuJour(referentiel.motifs, p),
            actuel: motifActuel,
            onPoser: (motifId) => {
              // R1 : une absence sur un repos fixe est ignorée.
              const repos = refusAbsenceSurReposFixe(
                referentiel,
                sid,
                ajouterJours(lundi, j),
                motifId,
              )
              if (repos) return notifier(repos, 'attention')
              siOuverte(
                () =>
                  void executer(
                    () =>
                      service.poserAbsences(
                        sid,
                        [ajouterJours(lundi, j)],
                        motifId,
                      ),
                    'Absence non posée',
                    o,
                  ),
              )
            },
          },
    })
  }

  /** Clic droit sur un nom : valider ou invalider tous ses shifts de la
   * semaine, en une requête (2026-11-18). */
  const ouvrirMenuNom = (e: EvenementSouris, sid: number) => {
    const p = personne(sid)
    if (!p || !affichee) return e.preventDefault()
    let refus: string | null = null
    if (verrou) refus = MSG_VERROU
    else if (occupation()) refus = occupation()
    if (refus) {
      e.preventDefault()
      notifier(refus, 'attention')
      return
    }
    const periode = { salaries: [sid], du: dates[0], au: dates[6] }
    const compte = (epinglee: boolean) =>
      shiftsAChanger([affichee], periode, epinglee, aujourdhui, droits.gerer)
    setMenuNom({
      nom: nomComplet(p),
      periode: `semaine ${numeroSemaine(lundi)}`,
      aValider: compte(true),
      aInvalider: compte(false),
      onValider: (epinglee) =>
        siOuverte(
          () =>
            void executer(
              () =>
                service.validerPeriode(
                  periode.salaries,
                  periode.du,
                  periode.au,
                  epinglee,
                ),
              epinglee
                ? 'Validation impossible'
                : 'Remise en proposition impossible',
            ),
        ),
    })
  }

  // ------------------------------------------- copie au Ctrl (2026-11-18)

  const copie = useCopieCtrl(gestes)
  // La semaine relue au moment où le collage s'écrit (les collages sont en
  // file : le précédent a pu changer la case).
  const afficheeRef = useRef(affichee)
  afficheeRef.current = affichee

  const coller = (o: CaseJour, c: ShiftCopie) => {
    if (!droits.ecrire || !pret) return
    if (verrou) return notifier(MSG_VERROU, 'attention')
    if (arret.current) return notifier(MSG_CALCUL, 'attention')
    if (joursFiges[o.jour]) return notifier(MSG_JOUR_PASSE, 'attention')
    const st = statutDe(o.salarie_id, o.jour)
    if (st?.genre === 'hors') return notifier(MSG_HORS_CONTRAT, 'attention')
    if (st && (st.genre === 'absence' || st.genre === 'ecole') && st.fixe)
      return notifier(MSG_FIXE, 'attention')
    if (st?.genre === 'ecole') return notifier(TEXTE_RAISON.ecole, 'attention')
    void copie.enFile(async () => {
      const actuelle = afficheeRef.current
      if (!actuelle) return
      const shift = shiftDe(actuelle, o)
      if (shift && memeShift(shift, c)) return
      const absence = absenceDe(
        actuelle.bilan.find((b) => b.salarie_id === o.salarie_id),
        o.jour,
      )
      await executer(
        poserCopie(lundi, o, shift, absence, c),
        'Shift non collé',
        o,
      )
    })
  }

  /** Clic touche du mode copie enfoncée : le premier retient le shift de la
   * case, les suivants le collent. Un clic sans la touche arrête le mode
   * (la touche a pu être relâchée hors de la fenêtre). */
  const surClicCopie = (e: EvenementSouris) => {
    if (!gestes) return
    if (!clicDeCopie(e, copie.touche)) {
      if (copie.memoire) copie.arreter()
      return
    }
    const td = (e.target as HTMLElement).closest<HTMLElement>('[data-case]')
    if (!td || !affichee) return
    e.preventDefault()
    e.stopPropagation()
    const cle = td.dataset.case ?? ''
    const [sid, j] = cle.split(':').map(Number)
    const o = { salarie_id: sid, jour: j }
    if (!copie.memoire) {
      const shift = shiftDe(affichee, o)
      if (shift) copie.copier({ copie: copieDe(shift), source: cle })
      return
    }
    if (cle === copie.memoire.source) return
    coller(o, copie.memoire.copie)
  }

  const poserLeSpecifique = (v: {
    debut: string
    fin: string
    pause: number
    poste_id: number
  }) => {
    if (!specifique || !affichee) return
    const { o } = specifique
    const shift = shiftDe(affichee, o)
    const absence = absenceDe(bilanDe(o.salarie_id), o.jour)
    siOuverte(
      () =>
        void executer(
          poserSpecifique(lundi, o, shift, absence, v, v.poste_id),
          'Horaire spécifique non posé',
          o,
        ),
    )
  }

  const choisirHoraire = (h: Horaire, posteId: number) => {
    if (!menu || !affichee) return
    const o = { salarie_id: menu.salarie_id, jour: menu.jour }
    const shift = shiftDe(affichee, o)
    const absence = absenceDe(bilanDe(o.salarie_id), o.jour)
    siOuverte(
      () =>
        void executer(
          poserHoraire(lundi, o, shift, absence, h, posteId),
          'Horaire non posé',
          o,
        ),
    )
  }

  // ------------------------------------------------------------- rendu

  const numero = numeroSemaine(lundi)
  const contenuVol =
    enVol?.type === 'shift' && referentiel
      ? contenuCarte(enVol.shift, personne(enVol.shift.salarie_id), referentiel)
      : null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <EnTeteSemaine
        numero={numero}
        dates={dates}
        semaine={pret ? affichee : null}
        nbAlertes={nbAlertes}
        pret={pret}
        ecrire={droits.ecrire}
        gerer={droits.gerer}
        occupe={occupe || fixes.occupe}
        enGeneration={enGeneration !== null}
        passee={passee}
        enCours={enCours}
        blocage={pretGen.blocage?.texte}
        actions={{
          onMois: () => onMois(ajouterJours(lundi, 3).slice(0, 7)),
          onPrecedente: () => onLundi(ajouterJours(lundi, -7)),
          onSuivante: () => onLundi(ajouterJours(lundi, 7)),
          onCetteSemaine: () => onLundi(lundiCourant),
          onDate: (d) => onLundi(lundiDe(d)),
          onInfractions: () => setInfractionsOuvertes(true),
          aujourdhui,
          onVerrou: () => setConfirmation('verrou'),
          onAlertes: () => setAlertesOuvertes(true),
          onCompleter: () => {
            if (arret.current) arreterGeneration()
            else confirmGen.demander(() => void lancerGeneration({}))
          },
          onFullAuto: () => setConfirmation('fullauto'),
          onValiderSemaine: (epinglee) =>
            action(
              () =>
                service.valider(
                  lundi,
                  null,
                  null,
                  epinglee,
                  epinglee ? reposAValider(semaine) : [],
                ),
              epinglee
                ? 'Validation impossible'
                : 'Remise en proposition impossible',
            )(),
          onEffacerPropositions: action(() => {
            oublierFixes()
            return service.vider(lundi, true)
          }, 'Effacement impossible'),
          onVider: () => setConfirmation('vider'),
        }}
      />

      {isError && !semaine ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-6 text-sm">
          <p>La semaine ne se charge pas.</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Réessayer
          </Button>
        </div>
      ) : !affichee || !referentiel ? (
        <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
          <span className="sr-only">Chargement du planning…</span>
          <FormePlanningSemaine sansEntete />
        </div>
      ) : (
        <GardeDemarrage
          etat={pretGen}
          vide={!affichee.affectations.length}
          modifiable={droits.gerer}
        >
          <DndContext
            // Capteurs constants (React exige une liste de même taille) : ce sont
            // les cartes qui se désactivent, hors droits et pendant un calcul.
            sensors={capteurs}
            onDragStart={debutVol}
            onDragEnd={finVol}
            onDragCancel={() => setEnVol(null)}
          >
            <ContextMenu
              onOpenChange={(o) => {
                if (!o) {
                  setMenu(null)
                  setMenuNom(null)
                }
              }}
            >
              <ContextMenuTrigger
                asChild
                disabled={!droits.ecrire || !pret}
                onContextMenu={droits.ecrire && pret ? ouvrirMenu : undefined}
              >
                <div
                  className={cn(
                    'min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border bg-card',
                    copie.enfonce && 'planning-copie',
                  )}
                  onClickCapture={surClicCopie}
                >
                  <GrilleSemaine
                    dates={dates}
                    aujourdhui={aujourdhui}
                    groupes={groupes}
                    nbPersonnes={nbPersonnes}
                    postes={referentiel.postes}
                    gestes={gestes && !occupe}
                    joursFiges={joursFiges}
                    cliquable={pret && droits.ecrire}
                    verrou={verrou}
                    enGlisser={!!enVol}
                    joursAValider={joursAValider}
                    validerJourActif={!occupe}
                    indice={indice}
                    rappels={rappels}
                    presence={semaine?.presence ?? []}
                  />
                </div>
              </ContextMenuTrigger>
              {menuNom ? (
                <MenuNomContexte ouverture={menuNom} />
              ) : (
                <MenuCase ouverture={menu} onHoraire={choisirHoraire} />
              )}
              <DialogHoraireSpecifique
                ouverture={specifique?.ouverture ?? null}
                onValider={poserLeSpecifique}
                onFermer={() => setSpecifique(null)}
              />
            </ContextMenu>
            <IndicateurCopie
              memoire={copie.memoire}
              touche={copie.touche}
              attribut="data-case"
            />
            <DragOverlay dropAnimation={null}>
              {enVol?.type === 'statut' && (
                <CarteStatut s={enVol.statut} enVol />
              )}
              {contenuVol && <CarteShift c={contenuVol} enVol />}
            </DragOverlay>
          </DndContext>
        </GardeDemarrage>
      )}

      {edition && referentiel && (
        <EditeurShift
          key={
            edition.mode === 'modification'
              ? `m${edition.shift.id}`
              : `c${edition.salarie_id}:${edition.jour}`
          }
          edition={edition}
          lundi={lundi}
          referentiel={referentiel}
          absence={
            edition.mode === 'creation'
              ? absenceDe(bilanDe(edition.salarie_id), edition.jour)
              : null
          }
          repos={
            edition.mode === 'creation'
              ? reposDe(bilanDe(edition.salarie_id), edition.jour)
              : null
          }
          source={source}
          onFermer={() => setEdition(null)}
          onCreer={(s) => {
            setEdition(null)
            void executer(
              () => service.ajouterShift(lundi, s),
              'Ajout impossible',
              s,
            )
          }}
          onModifier={(id, v) => {
            setEdition(null)
            void executer(
              () => service.modifierShift(id, v),
              'Modification impossible',
              v.salarie_id !== undefined && v.jour !== undefined
                ? { salarie_id: v.salarie_id, jour: v.jour }
                : undefined,
            )
          }}
          onSupprimer={(id) => {
            setEdition(null)
            void executer(
              () => service.supprimerShift(id),
              'Suppression impossible',
            )
          }}
          onPoserAbsence={(sid, jour, motifId) => {
            setEdition(null)
            const repos = refusAbsenceSurReposFixe(
              referentiel,
              sid,
              ajouterJours(lundi, jour),
              motifId,
            )
            if (repos) return notifier(repos, 'attention')
            void executer(
              () =>
                service.poserAbsences(
                  sid,
                  [ajouterJours(lundi, jour)],
                  motifId,
                ),
              'Absence non posée',
            )
          }}
          onRetirerAbsence={(sid, jour) => {
            setEdition(null)
            void executer(
              () =>
                service.poserAbsences(sid, [ajouterJours(lundi, jour)], null),
              'Absence non retirée',
            )
          }}
        />
      )}

      {confirmGen.dialogue}

      <FicheSalarie
        salarieId={ficheId}
        ouvert={ficheId !== null}
        onFermer={() => setFicheId(null)}
        onOuvrirContrat={(s) => setFicheId(s.id)}
      />

      {semaine && referentiel && (
        <PanneauAlertes
          regles={lireRegles(referentiel)}
          ouvert={alertesOuvertes}
          onFermer={() => setAlertesOuvertes(false)}
          semaines={[semaine]}
          salaries={referentiel.salaries}
          postes={referentiel.postes}
          periode="Cette semaine"
          portee={porteeSemaine(aujourdhui)}
          horaires={referentiel.horaires}
          // Étape 8 : « Placer quelqu'un » ouvre la case, comme un clic.
          onPlacer={
            droits.ecrire && pret && !verrou
              ? (d) =>
                  siSousContrat(d.salarieId, d.jour, () =>
                    setEdition({
                      mode: 'creation',
                      salarie_id: d.salarieId,
                      jour: d.jour,
                      poste_id: d.posteId,
                      horaire_id: d.horaireId,
                      moment: d.moment ?? null,
                    }),
                  )
              : undefined
          }
        />
      )}

      {semaine && referentiel && (
        <PanneauAlertes
          regles={lireRegles(referentiel)}
          ouvert={infractionsOuvertes}
          onFermer={() => setInfractionsOuvertes(false)}
          semaines={[semaine]}
          salaries={referentiel.salaries}
          postes={referentiel.postes}
          periode="Cette semaine"
          infractionsSeules
        />
      )}

      <ConfirmDialog
        open={confirmation === 'vider'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title="Vider la semaine ?"
        description={
          enCours
            ? "Tous les shifts à partir d'aujourd'hui sont supprimés, validés compris. Les absences restent."
            : 'Tous les shifts de la semaine sont supprimés, validés compris. Les absences restent.'
        }
        confirmLabel="Vider la semaine"
        destructive
        onConfirm={action(() => {
          oublierFixes()
          return service.vider(lundi, false)
        }, 'Vidage impossible')}
      />
      <ConfirmDialog
        open={confirmation === 'fullauto'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title="Tout recalculer ?"
        description="Le planning repart de zéro : les shifts validés sont eux aussi recalculés."
        confirmLabel="Tout recalculer"
        onConfirm={() =>
          confirmGen.demander(() => void lancerGeneration({ tout: true }))
        }
      />
      <ConfirmDialog
        open={confirmation === 'verrou'}
        onOpenChange={(o) => !o && setConfirmation(null)}
        title={
          verrou ? 'Déverrouiller la semaine ?' : 'Verrouiller la semaine ?'
        }
        description={
          verrou
            ? 'Le planning réalisé redevient modifiable, et la génération peut de nouveau le changer.'
            : "La semaine devient un planning réalisé : plus aucune modification ni génération, jusqu'à ce que la gestion la rouvre."
        }
        confirmLabel={verrou ? 'Déverrouiller' : 'Verrouiller'}
        onConfirm={() => void basculerVerrou()}
      />
      <FenetreCalcul
        calcul={
          enGeneration
            ? {
                titre: enGeneration,
                i: 1,
                n: 1,
                lundi,
                carte:
                  semaine && referentiel && semaine.lundi === lundi
                    ? carteCalcul(
                        new Map([[lundi, semaine]]),
                        [lundi],
                        referentiel,
                      )
                    : null,
              }
            : null
        }
        onArreter={arreterGeneration}
      />
    </div>
  )
}
