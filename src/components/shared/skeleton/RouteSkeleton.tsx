import { useRouterState } from '@tanstack/react-router'

import { PageContainer } from '#/components/shared/PageContainer.tsx'
import { SkeletonCardsRow } from '#/components/shared/skeleton/SkeletonCardsRow.tsx'
import { SkeletonTable } from '#/components/shared/skeleton/SkeletonTable.tsx'
import {
  AnalytiqueSkeleton,
  paramsAnalytique,
} from '#/components/analytique/AnalytiqueSkeleton.tsx'
import {
  ClasseurAvecColonne,
  EnteteSquelette,
  FormeAffichage,
  FormeCaisse,
  FormeChapitre,
  FormeClasseurDashboard,
  FormeClasseurListe,
  FormeComptes,
  FormeDetail,
  FormeEasterEggs,
  FormeEquipePlanning,
  FormeFacturation,
  FormeGalaxie,
  FormeGestion,
  FormeLiterie,
  FormeParking,
  FormePdj,
  FormePlanningMois,
  FormePlanningSemaine,
  FormeProfil,
  FormeRapro,
  FormeRepjour,
  FormeReglagesPlanning,
} from '#/components/shared/skeleton/PageShapes.tsx'

/*
 * Squelette de page au niveau BOOT / GARDE (avant qu'un board ne soit monté),
 * adapté à la ROUTE d'atterrissage.
 *
 * Deux corrections de fond par rapport à l'ancien squelette « dashboard
 * universel » :
 *   1. il réserve la barre PageHeader (titre + actions) pour les pages QUI EN
 *      ONT UNE. Sans elle, le contenu descendait d'une ligne (~44 px) à
 *      l'arrivée du board — un board rend son PageHeader hors de sa propre
 *      branche de chargement, mais le squelette boot/garde, lui, remplace la
 *      page ENTIÈRE, en-tête compris. La réciproque est vraie : `/profil` n'a
 *      pas de PageHeader, lui en dessiner un était une ligne fantôme.
 *   2. il choisit une forme de corps proche de la vraie page au lieu de plaquer
 *      des cartes+tableau larges sur un formulaire `/profil` ou une liste
 *      `/comptes` — ce qui provoquait un saut de forme et de largeur.
 *
 * La largeur (`max-w-*`) et l'espacement collent au conteneur réel de chaque
 * famille de page. Décoratif (aria-hidden).
 *
 * ⚠ HYDRATATION. L'application est une SPA dont le shell est PRÉRENDU UNE SEULE
 * FOIS puis servi tel quel pour toutes les routes (rewrite Vercel vers
 * `_shell.html` — vérifié : l'empreinte du HTML servi est identique sur /pdj et
 * /profil). Le shell contient donc la variante d'UNE seule route. Adapter ce
 * squelette au chemin dès le PREMIER rendu client faisait diverger le DOM de
 * celui du shell sur toute page d'une autre famille — d'où une erreur
 * d'hydratation React (#418) à chaque visite.
 *
 * D'où `SHELL_VARIANT` : avant l'hydratation, on rend la variante du shell ;
 * on n'adapte qu'ensuite (cf. `AppAuthGate`). Ce qui protège réellement, c'est
 * que `AuthContext` démarre à `loading = true`, donc que `AppAuthGate` rend
 * `BootSkeleton` (variante forcée) au premier rendu client — `PageGuard`,
 * `ProtectedRoute` et `PendingRoute`, qui appellent ce composant SANS variante,
 * sont sous `<Outlet/>` et donc hors d'atteinte à ce moment. Cet invariant est
 * figé par un test : voir `RouteSkeleton.test.ts`.
 *
 * ⚠ LA RECHERCHE D'URL (`recherche`, `location.searchStr`) n'entre dans le
 * choix de famille que pour `/planning` (`?vue=semaine`). Le shell prérendu ne
 * la voit pas : `SHELL_VARIANT` reste `board` quelle que soit l'URL.
 */

/**
 * Familles de page ayant une silhouette de chargement distincte.
 *
 * ⚠ Élargi le 2026-09-23 puis le 2026-11-24 (planning, affichage, parking,
 * easter eggs, gestion, rapro, facturation, galaxie). `board` reste le REPLI, et
 * reste la variante du shell prérendu (`SHELL_VARIANT`) : ne pas la retirer.
 */
export type SkeletonVariant =
  | 'profil'
  | 'comptes'
  | 'analytique'
  | 'pdj'
  | 'repjour'
  | 'caisse'
  | 'literie'
  | 'classeur'
  | 'planning-mois'
  | 'planning-semaine'
  | 'planning-reglages'
  | 'planning-equipe'
  | 'affichage'
  | 'easter-eggs'
  | 'gestion'
  | 'parking'
  | 'rapro'
  | 'facturation'
  | 'facturation-galaxie'
  | 'board'

/**
 * Variante contenue dans le SHELL PRÉRENDU, donc celle que le navigateur a déjà
 * sous les yeux au moment de l'hydratation.
 *
 * Le shell est prérendu pour `/`, qui retombe sur la variante « board ».
 * Vérification, si le prérendu change un jour :
 *   `curl -s https://backoffice.naostack.com/pdj | grep -o 'max-w-[a-z0-9]*'`
 * doit montrer `max-w-5xl`, et le premier conteneur porter `space-y-4`.
 */
export const SHELL_VARIANT: SkeletonVariant = 'board'

/** Familles qui divergent du shell APRÈS hydratation : toutes sauf `board`.
 * Exporté pour que le test puisse borner cet ensemble : c'est son ÉTENDUE qui
 * mesure le risque si l'invariant « `loading` est vrai au premier rendu »
 * venait à tomber. */
export const VARIANTES_DIVERGENTES: SkeletonVariant[] = [
  'profil',
  'comptes',
  'analytique',
  'pdj',
  'repjour',
  'caisse',
  'literie',
  'classeur',
  'planning-mois',
  'planning-semaine',
  'planning-reglages',
  'planning-equipe',
  'affichage',
  'easter-eggs',
  'gestion',
  'parking',
  'rapro',
  'facturation',
  'facturation-galaxie',
]

/** Famille de page d'un chemin. Pure : c'est elle qu'on teste, pas le rendu.
 *
 * ⚠ L'ordre compte : `/analytique` est testé AVANT les pages, parce que
 * `/pdj/analytique` doit rendre la silhouette analytique, pas celle du board
 * PDJ.
 *
 * ⚠ Les préfixes sont testés segment par segment (`/pdj` ou `/pdj/…`), pas par
 * `startsWith('/pdj')` seul : une route `/pdjXXX` aurait hérité de la
 * silhouette de PDJ. */
function estSous(pathname: string, prefixe: string): boolean {
  return pathname === prefixe || pathname.startsWith(`${prefixe}/`)
}

/** Vue demandée par la recherche d'URL. Absente ou inconnue = mois, comme
 * `lirePlanningSearch`. */
function vuePlanning(recherche: string): 'mois' | 'semaine' {
  return new URLSearchParams(recherche).get('vue') === 'semaine'
    ? 'semaine'
    : 'mois'
}

export function skeletonVariant(
  pathname: string,
  recherche: string = '',
): SkeletonVariant {
  if (estSous(pathname, '/profil')) return 'profil'
  if (estSous(pathname, '/comptes')) return 'comptes'
  if (pathname.includes('/analytique')) return 'analytique'
  if (estSous(pathname, '/pdj')) return 'pdj'
  if (estSous(pathname, '/repjour')) return 'repjour'
  if (estSous(pathname, '/caisse')) return 'caisse'
  if (estSous(pathname, '/literie')) return 'literie'
  if (estSous(pathname, '/classeur')) return 'classeur'
  // Planning : les réglages avant la page mère, qui se lit par la recherche.
  if (estSous(pathname, '/planning/equipe')) return 'planning-equipe'
  if (
    ['/planning/besoins', '/planning/horaires', '/planning/postes'].some((p) =>
      estSous(pathname, p),
    )
  )
    return 'planning-reglages'
  if (estSous(pathname, '/planning'))
    return vuePlanning(recherche) === 'semaine'
      ? 'planning-semaine'
      : 'planning-mois'
  if (estSous(pathname, '/affichage')) return 'affichage'
  if (estSous(pathname, '/easter-eggs')) return 'easter-eggs'
  if (estSous(pathname, '/gestion')) return 'gestion'
  if (estSous(pathname, '/parking')) return 'parking'
  if (estSous(pathname, '/rapro')) return 'rapro'
  if (estSous(pathname, '/facturation/galaxie')) return 'facturation-galaxie'
  if (estSous(pathname, '/facturation')) return 'facturation'
  return 'board'
}

/** Forme d'une page du Classeur d'après la profondeur du chemin :
 *  `/classeur` liste, `/classeur/1` tableau de bord, `/classeur/1/2`
 *  chapitre, `/classeur/1/2/document/3` (ou suivi, signature, intercalaire)
 *  détail. Pure : c'est elle qu'on teste. */
export type FormeClasseur = 'liste' | 'dashboard' | 'chapitre' | 'detail'

export function paramsClasseur(pathname: string): FormeClasseur {
  const segments = pathname.split('/').filter((s) => s !== '')
  // segments[0] === 'classeur'
  if (segments.length <= 1) return 'liste'
  if (segments.length === 2) return 'dashboard'
  if (segments.length === 3) return 'chapitre'
  return 'detail'
}

/**
 * Vrai si la forme classeur du chemin pose SON conteneur de page (le
 * `PageContainer` de la colonne de droite), donc si l'enveloppe de
 * `PendingRoute` ne doit PAS en ajouter un autour de la rangée.
 *
 * Pourquoi : dans la vraie app, `/classeur/$classeurId` (le layout) ne pose
 * aucun conteneur sur son chemin nominal ; c'est la page enfant (tableau de
 * bord, chapitre, détail) qui pose UN `PageContainer fillHeight`, à droite de la
 * colonne des chapitres. Un squelette qui l'enveloppait d'un second conteneur
 * décalait tout le contenu de 16 px (mobile) / 24 px (md+) sur les quatre côtés,
 * et poussait la colonne des chapitres loin des bords.
 * La liste `/classeur` n'a pas de colonne : elle garde l'enveloppe de
 * `PendingRoute`, comme sa page réelle (`classeur/index.tsx`). */
export function conteneurDansLaColonne(pathname: string): boolean {
  return (
    skeletonVariant(pathname) === 'classeur' &&
    paramsClasseur(pathname) !== 'liste'
  )
}

/**
 * Nombre de jours du mois d'un chemin `…/analytique/AAAA/M`, ou `null` si le
 * chemin n'en porte pas (vue annuelle) ou si le mois est hors de 1..12.
 * `new Date(année, mois, 0)` donne le dernier jour du mois `mois` (1-indexé).
 */
export function joursDuMois(pathname: string): number | null {
  const m = /\/analytique\/(\d{4})\/(\d{1,2})(?:\/|$)/.exec(pathname)
  if (!m) return null
  const annee = Number(m[1])
  const mois = Number(m[2])
  if (mois < 1 || mois > 12) return null
  return new Date(annee, mois, 0).getDate()
}

export function RouteSkeleton({
  pathname,
  /** Force une variante, quel que soit le chemin. Utilisé avant l'hydratation
   *  pour reproduire exactement le shell prérendu. */
  variant,
  /** Recherche d'URL (`?vue=semaine`), pour le planning. Vide par défaut. */
  recherche = '',
}: {
  pathname: string
  variant?: SkeletonVariant
  recherche?: string
}) {
  const famille = variant ?? skeletonVariant(pathname, recherche)

  // Profil : carte identité + trois cartes de formulaire, colonne étroite.
  // Pas d'en-tête : la page ne rend aucun PageHeader.
  if (famille === 'profil') {
    return <FormeProfil />
  }

  // Comptes : en-tête à un bouton, puis UNE carte à séparateurs internes.
  if (famille === 'comptes') {
    return <FormeComptes />
  }

  // PDJ : rangée de six tuiles + tableaux par étage (la page la plus haute).
  // ⚠ `gap-5`, comme `.pdj-doc` : `FormePdj` renvoie DEUX enfants flex, et
  // c'est le parent qui les espace.
  if (famille === 'pdj') {
    return (
      <div
        className="mx-auto flex w-full max-w-5xl flex-col gap-5"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormePdj />
      </div>
    )
  }

  // RepJour : quatre cartes + barre de progression + tableau KPI + bande
  // de synthèse transverse.
  if (famille === 'repjour') {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4" aria-hidden="true">
        <EnteteSquelette />
        <FormeRepjour />
      </div>
    )
  }

  // Caisse : table des montants, comptage des coupures, commentaires.
  // ⚠ Quatre colonnes de paiement par défaut ; le shift de nuit en a trois.
  // La route ne connaît pas le shift : le board, lui, passe le nombre réel.
  if (famille === 'caisse') {
    return (
      <div
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormeCaisse />
      </div>
    )
  }

  // Literie : grille des six étages + légende + planning des lits bébé.
  if (famille === 'literie') {
    return (
      <div
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormeLiterie />
      </div>
    )
  }

  // Classeur : quatre pages, quatre formes, choisies d'après le chemin. Les
  // trois pages sous `$classeurId` partagent la colonne des chapitres (`lg`).
  // ⚠ Le conteneur n'est posé QU'ICI, dans la colonne (comme la page réelle) :
  // `PendingRoute` ne l'enveloppe pas (`conteneurDansLaColonne`).
  if (famille === 'classeur') {
    const forme = paramsClasseur(pathname)
    if (forme === 'liste') {
      // La liste n'a pas de titre : sa barre de boutons est dans
      // `FormeClasseurListe`, et elle n'est pas sous `$classeurId`.
      return (
        <div
          className="mx-auto flex w-full flex-1 flex-col gap-4 max-w-5xl lg:min-h-0"
          aria-hidden="true"
        >
          <FormeClasseurListe />
        </div>
      )
    }
    return (
      <ClasseurAvecColonne>
        <PageContainer fillHeight className="min-h-0 overflow-hidden">
          {forme === 'dashboard' && (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 min-h-0">
              <EnteteSquelette />
              <FormeClasseurDashboard />
            </div>
          )}
          {forme === 'chapitre' && (
            <div className="flex w-full min-h-0 flex-col gap-4">
              <EnteteSquelette />
              <FormeChapitre />
            </div>
          )}
          {forme === 'detail' && (
            <div className="flex w-full min-h-0 flex-col gap-4">
              <EnteteSquelette />
              <FormeDetail />
            </div>
          )}
        </PageContainer>
      </ClasseurAvecColonne>
    )
  }

  // Planning : mois et semaine (la vue vient de la recherche d'URL).
  if (famille === 'planning-mois') {
    return (
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormePlanningMois />
      </div>
    )
  }
  // La semaine porte sa propre barre d'en-tête (`FormePlanningSemaine`).
  if (famille === 'planning-semaine') {
    return <FormePlanningSemaine />
  }
  if (famille === 'planning-reglages') {
    return (
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormeReglagesPlanning />
      </div>
    )
  }
  if (famille === 'planning-equipe') {
    return (
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <FormeEquipePlanning />
      </div>
    )
  }

  // Affichage : pas d'en-tête (la page n'a pas de PageHeader).
  if (famille === 'affichage') {
    return <FormeAffichage />
  }

  // Easter eggs : la forme porte son en-tête (sans action).
  if (famille === 'easter-eggs') {
    return <FormeEasterEggs />
  }

  // Gestion budgétaire : son en-tête porte le sélecteur d'onglets.
  if (famille === 'gestion') {
    return <FormeGestion />
  }

  // Parking : la forme porte son en-tête et la carte des places.
  if (famille === 'parking') {
    return <FormeParking />
  }

  // Rapprochement : tuiles et grille des étages, sous l'en-tête.
  if (famille === 'rapro') {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4" aria-hidden="true">
        <EnteteSquelette />
        <FormeRapro />
      </div>
    )
  }

  // Facturation : trois colonnes à partir de `lg`, pas d'en-tête.
  if (famille === 'facturation') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" aria-hidden="true">
        <FormeFacturation />
      </div>
    )
  }
  // Galaxie : toile pleine page, pas d'en-tête.
  if (famille === 'facturation-galaxie') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" aria-hidden="true">
        <FormeGalaxie />
      </div>
    )
  }

  // Analytique : LA silhouette analytique (celle des boards), paramétrée par le
  // chemin. Le nombre de lignes d'une vue mensuelle est le nombre RÉEL de jours
  // du mois (28 à 31), pas 31 fixe.
  if (famille === 'analytique') {
    const p = paramsAnalytique(pathname)
    const jours = joursDuMois(pathname)
    return (
      <div
        className="mx-auto flex w-full max-w-5xl flex-col gap-6"
        aria-hidden="true"
      >
        <EnteteSquelette />
        <AnalytiqueSkeleton
          cols={p.cols}
          rows={jours ?? p.rows}
          cards={p.cards}
          cardCols={p.cardCols}
          charts={p.charts}
        />
      </div>
    )
  }

  // Repli (accueil, login, gestion des pages sans forme dédiée) : cartes + tableau.
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4" aria-hidden="true">
      <EnteteSquelette />
      <SkeletonCardsRow count={4} />
      <SkeletonTable cols={5} rows={8} bounded={false} />
    </div>
  )
}

/**
 * Squelette rendu par le ROUTEUR pendant une navigation en cours
 * (`defaultPendingComponent`, voir `router.tsx`).
 *
 * Ce que ça corrige (audit de chargement du 2026-09-20) : au clic sur un onglet,
 * le routeur télécharge le code de la route — jusqu'à une cinquantaine de
 * fichiers pour `/repjour` — en laissant l'ANCIENNE page affichée et figée. Rien
 * ne bougeait à l'écran. Sur tablette, où il n'y a pas de survol donc pas de
 * préchargement, c'était perçu comme un gel de plusieurs secondes.
 *
 * `location` est la destination pendant une transition en cours
 * (`resolvedLocation` reste l'origine) : le squelette prend donc d'emblée la
 * forme de la page vers laquelle on va, pas de celle qu'on quitte.
 *
 * Le conteneur est `PageContainer`, comme les pages réelles : sans lui, le
 * squelette se décalait de 16 px par rapport au contenu qui le remplace.
 * Exception : les pages classeur sous `$classeurId` posent leur conteneur dans
 * la colonne (voir `conteneurDansLaColonne`) ; en envelopper une seconde fois
 * doublerait le padding.
 */
export function PendingRoute() {
  const location = useRouterState({ select: (s) => s.location })
  const squelette = (
    <RouteSkeleton
      pathname={location.pathname}
      recherche={location.searchStr}
    />
  )
  if (conteneurDansLaColonne(location.pathname)) return squelette
  return <PageContainer>{squelette}</PageContainer>
}
