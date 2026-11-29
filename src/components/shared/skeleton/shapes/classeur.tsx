import type { CSSProperties, ReactNode } from 'react'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { cn } from '#/lib/utils.ts'

/** Colonnes par défaut de la grille du chapitre (`useChapterZoom`, LARGEUR_CIBLE). */
const GRILLE_CHAPITRE: CSSProperties = {
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
}

/**
 * Tableau des classeurs (`ClasseurList`, décision utilisateur du
 * 2026-10-19). UNE source de classes pour le tableau et sa silhouette.
 */
export const TABLEAU_CLASSEURS = {
  /*
   * PLUSIEURS tableaux l'un sous l'autre (demande utilisateur du
   * 2026-11-16). C'est la PAGE qui défile (barre de l'app au bord de la
   * fenêtre), jamais une zone interne : une barre au milieu de la page, à
   * côté des tableaux, était « pas très belle ». Colonnes de largeur FIXE
   * (`table`, `colAuteur`, `colDate`) : les tableaux empilés s'alignent.
   */
  sections: 'flex flex-col gap-6 pb-2',
  section: 'flex flex-col gap-2',
  titre:
    'px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase',
  carte: 'overflow-hidden rounded-xl border border-border bg-card',
  table: 'w-full table-fixed text-sm',
  colAuteur: 'hidden w-44 sm:table-cell',
  colDate: 'hidden w-28 sm:table-cell',
  // Sous 640 px, la seule colonne restante s'appelle comme le tableau : en-tête masqué.
  thead:
    'hidden bg-muted shadow-[inset_0_-1px_0_var(--border)] sm:table-header-group',
  th: 'px-3 py-2 text-xs font-medium text-muted-foreground',
  ligne:
    'border-b border-border/50 transition-colors last:border-b-0 hover:bg-accent/50',
} as const

/**
 * Silhouette de la liste des classeurs : la barre des boutons (Nouveau
 * classeur, puis le groupe « ? » et Importer) puis les TABLEAUX (un par
 * type), mêmes colonnes et mêmes points de bascule que `ClasseurList`.
 * `actions = false` : les tableaux seuls (pendant le chargement, sous la
 * barre réelle). `sections` : le nombre de tableaux que la page affichera.
 */
export function FormeClasseurListe({
  cartes = 3,
  actions = true,
  sections = 2,
}: {
  cartes?: number
  actions?: boolean
  sections?: number
}) {
  // Au moins un tableau : la liste réelle en affiche toujours un (Publics).
  const nombre = Math.max(1, sections)
  const tableau = (k: number) => (
    <div key={k} className={TABLEAU_CLASSEURS.section}>
      <div className={TABLEAU_CLASSEURS.titre}>
        <Skeleton className="h-3 w-20" />
      </div>
      <div className={TABLEAU_CLASSEURS.carte}>
        <table className={TABLEAU_CLASSEURS.table}>
          <thead className={TABLEAU_CLASSEURS.thead}>
            <tr>
              <th className={cn(TABLEAU_CLASSEURS.th, 'text-left')}>
                <Skeleton className="h-3 w-16" />
              </th>
              <th
                className={cn(
                  TABLEAU_CLASSEURS.th,
                  TABLEAU_CLASSEURS.colAuteur,
                )}
              >
                <Skeleton className="h-3 w-12" />
              </th>
              <th
                className={cn(TABLEAU_CLASSEURS.th, TABLEAU_CLASSEURS.colDate)}
              >
                <Skeleton className="mx-auto h-3 w-16" />
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: k === 0 ? cartes : 1 }).map((_, i) => (
              <tr key={i} className={TABLEAU_CLASSEURS.ligne}>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-11 shrink-0 rounded-xl" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-full max-w-48" />
                      <Skeleton className="h-3 w-28" />
                    </div>
                  </div>
                </td>
                <td className="hidden px-3 py-3 sm:table-cell">
                  <Skeleton className="h-3.5 w-24" />
                </td>
                <td className="hidden px-3 py-3 sm:table-cell">
                  <Skeleton className="mx-auto h-3.5 w-14" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
  const tableaux = (
    <div className={TABLEAU_CLASSEURS.sections}>
      {Array.from({ length: nombre }).map((_, k) => tableau(k))}
    </div>
  )
  if (!actions)
    return (
      <div aria-hidden="true" className="flex flex-col">
        {tableaux}
      </div>
    )
  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-col gap-4"
      aria-hidden="true"
    >
      {/* Nouveau classeur (libellé), puis le groupe « ? » + Importer. */}
      <div className="flex justify-end gap-2">
        <Skeleton className="h-8 w-40 rounded-md" />
        <div className="inline-flex">
          <Skeleton className="size-8 rounded-l-md rounded-r-none" />
          <Skeleton className="size-8 rounded-l-none rounded-r-md" />
        </div>
      </div>
      {tableaux}
    </div>
  )
}

/**
 * Panneau de l'accueil d'un classeur (décision utilisateur du 2026-10-04 :
 * une liste façon page de réglages, la grille de tuiles est abandonnée).
 * UNE source de classes pour l'accueil et sa silhouette : la carte (sections
 * séparées d'un trait plein), l'intitulé d'une section, la liste de ses
 * lignes (traits plus discrets, aucun avant la première).
 */
export const PANNEAU_ACCUEIL_CLASSEUR =
  'divide-y divide-border overflow-hidden rounded-xl border border-border bg-card'

/**
 * Les sections de l'accueil, SÉPARÉES par un espace (demande utilisateur du
 * 2026-10-05 : « un gap entre les parties au lieu de tout fusionner ») :
 * intitulé au-dessus, puis la carte de ses lignes. `PANNEAU_ACCUEIL_CLASSEUR`
 * ne sert plus qu'aux résultats de recherche.
 */
export const SECTIONS_ACCUEIL_CLASSEUR = 'flex flex-col gap-6'

export const INTITULE_SECTION_CLASSEUR =
  'px-1 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase'

export const LIGNES_SECTION_CLASSEUR =
  'divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card'

/**
 * Une ligne d'action (`LigneAction`) en silhouette : celles du squelette de
 * route, et les places que l'accueil réserve aux lignes d'écriture tant que
 * les droits du classeur ne sont pas lus. Même boîte que la ligne réelle :
 * `h-14` (`h-16` au doigt), carré d'icône de 32 px, titre et description.
 */
export function LigneActionSquelette() {
  return (
    <div
      className="flex h-14 items-center gap-3 px-4 pointer-coarse:h-16"
      aria-hidden="true"
      data-ligne-squelette=""
    >
      <Skeleton className="size-8 shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Skeleton className="h-3.5 w-full max-w-36" />
        <Skeleton className="h-3 w-full max-w-56" />
      </div>
    </div>
  )
}

/**
 * Les sections du panneau de l'accueil et leurs lignes, dans l'ordre du DOM
 * de `ClasseurDashboard`. Forme de qui peut écrire : Nouveau chapitre et
 * Corbeille sont réservés à l'écriture (un lecteur voit sept lignes).
 */
const SECTIONS_ACCUEIL: { cle: string; lignes: string[] }[] = [
  { cle: 'contenu', lignes: ['nouveau', 'images'] },
  { cle: 'imprimer', lignes: ['pdf', 'sommaire', 'modifies'] },
  { cle: 'fichiers', lignes: ['echange', 'markdown'] },
  { cle: 'historique', lignes: ['historique', 'corbeille'] },
]

/**
 * /classeur/$id (accueil) : champ de recherche pleine largeur puis LE
 * panneau, relevé sur le DOM de l'accueil : quatre sections (intitulé puis
 * lignes) Contenu (2), Imprimer (3), Fichiers (2), Historique et
 * sécurité (2). Neuf lignes.
 */
export function FormeClasseurDashboard() {
  return (
    <>
      <Skeleton className="h-9 w-full rounded-md" aria-hidden="true" />
      <div
        className={SECTIONS_ACCUEIL_CLASSEUR}
        aria-hidden="true"
        data-accueil-panneau=""
      >
        {SECTIONS_ACCUEIL.map((s) => (
          <div key={s.cle} data-section-actions="">
            <div className={INTITULE_SECTION_CLASSEUR}>
              <div className="flex h-4 items-center">
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
            <div className={LIGNES_SECTION_CLASSEUR}>
              {s.lignes.map((l) => (
                <LigneActionSquelette key={l} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * /classeur/$id/$chapitre : champ de recherche pleine largeur puis N cartes
 * d'éléments (barre de titre + miniature A4 au rapport 210/297). Le board
 * transmet son `gridStyle` (zoom) ; la route prend les colonnes par défaut.
 */
export function FormeChapitre({
  cartes = 6,
  recherche = true,
  gridStyle = GRILLE_CHAPITRE,
}: {
  cartes?: number
  recherche?: boolean
  gridStyle?: CSSProperties
}) {
  return (
    <>
      {recherche && (
        <Skeleton className="h-9 w-full rounded-md" aria-hidden="true" />
      )}
      <div className="grid gap-4" style={gridStyle} aria-hidden="true">
        {Array.from({ length: cartes }).map((_, i) => (
          <div
            key={i}
            className="overflow-hidden rounded-xl border border-border bg-card"
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <Skeleton className="size-3.5 rounded-sm" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton
              className="w-full rounded-none"
              style={{ aspectRatio: '210 / 297' }}
            />
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * Détail d'un élément (`DocumentDetail` en édition) : grille DEUX colonnes à
 * `xl` (aperçu A4 à gauche, édition à droite), une seule colonne en dessous.
 * Reprend les classes de `DocumentDetail.tsx` (`xl:grid-cols-2`, `xl:min-h-90`,
 * `xl:flex-1`) ; l'aperçu passe en premier à `xl` (`xl:order-1`).
 */
export function FormeDetail() {
  return (
    <div
      className="grid grid-cols-1 gap-4 xl:min-h-90 xl:flex-1 xl:grid-cols-2"
      aria-hidden="true"
    >
      <div className="order-2 flex min-h-0 flex-col rounded-xl border border-border bg-card xl:order-1 xl:h-full">
        <div className="flex justify-center p-6">
          <Skeleton
            className="w-full max-w-[420px] rounded-sm"
            style={{ aspectRatio: '210 / 297' }}
          />
        </div>
      </div>
      <div className="order-1 flex min-h-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 xl:order-2">
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-2/3 rounded-md" />
        <Skeleton className="h-48 w-full rounded-md" />
      </div>
    </div>
  )
}

/**
 * Colonne des chapitres d'un classeur (`ChapterSidebar` dans l'aside de
 * `$classeurId.tsx` : `w-80`, bordure droite, visible à partir de `lg`).
 * Présente sur l'accueil, le chapitre et le détail d'un classeur.
 */
export function ColonneChapitresSquelette() {
  return (
    <aside
      aria-hidden="true"
      className="hidden min-h-0 w-80 shrink-0 border-r border-border bg-card lg:flex lg:flex-col"
    >
      <div className="flex min-h-0 flex-1 flex-col p-2">
        <div className="flex flex-col gap-0.5 border-b border-border pb-2">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Skeleton className="size-4 rounded-sm" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden py-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2 px-2 py-1.5">
              <Skeleton className="size-4 rounded-sm" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ))}
        </div>
      </div>
    </aside>
  )
}

/**
 * Enveloppe des pages d'un classeur (accueil, chapitre, détail) : la colonne
 * des chapitres à gauche à partir de `lg`, le contenu à droite, comme
 * `ClasseurShell`. La liste des classeurs n'est pas sous `$classeurId` : elle
 * n'en a pas.
 */
export function ClasseurAvecColonne({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <ColonneChapitresSquelette />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  )
}

/* ------------------------------------------------------------------------- *
 * Planning, affichage, parking, easter eggs, gestion, rapro, facturation,    *
 * galaxie, comptes (2026-11-24). Classes relevées sur les boards ; là où un  *
 * élément n'a pas de classe lisible, la forme le dit dans son commentaire.   *
 * ------------------------------------------------------------------------- */
