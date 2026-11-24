import type { CSSProperties, ReactNode } from 'react'

import { Skeleton } from '#/components/ui/skeleton.tsx'
import { SkeletonTable } from '#/components/shared/skeleton/SkeletonTable.tsx'
import { ALL_ROOMS } from '#/lib/hotel/rooms.ts'
import { cn } from '#/lib/utils.ts'

/*
 * Silhouettes de chargement PAR PAGE.
 *
 * POURQUOI — mesure du 2026-09-23. Le squelette de route dessinait la même
 * forme (4 cartes + tableau de 8 lignes) sur TOUTES les pages, soit 789 px
 * partout. Écart avec le contenu réel, mesuré page par page :
 *
 *   /pdj                  789 -> 1 243 px   (+58 %)
 *   /repjour/analytique   789 -> 1 249 px   (+58 %, en deux temps)
 *   /repjour              789 -> 1 044 px   (+32 %)
 *   /caisse               789 -> 1 015 px   (+29 %)
 *   /literie              789 ->   877 px   (+11 %)
 *   /rapro                789 ->   809 px   (+2 %)
 *   /parking              789 ->   789 px   (0)
 *
 * COMMENT — ces silhouettes réutilisent les VRAIES classes de mise en page
 * (`pdj-stats-grid`, `pdj-floors`, `literie-floors`, `caisse-denoms`…). C'est
 * possible parce que toutes les feuilles de `src/styles/` sont chaînées depuis
 * `styles.css`, donc présentes dans la feuille GLOBALE — pas dans le chunk de
 * la page. Le squelette obtient ainsi les mêmes paddings, les mêmes hauteurs de
 * ligne et la même grille que le contenu, sans importer une ligne de code de
 * board (ce qui annulerait le découpage par route).
 *
 * ⚠ UNE SEULE SILHOUETTE PAR PAGE — la règle qui a coûté le plus cher.
 * Chaque board avait son propre squelette local ET recevait celui de la route.
 * Les deux dérivaient en silence : sur /pdj, 4 cellules par ligne contre 5
 * (215 px manquants) ; sur /repjour, 3 cartes sur `sm:grid-cols-3` contre 4 sur
 * `sm:grid-cols-4`, de sorte que la rangée passait de 4 à 3 puis à 4 colonnes
 * sous les yeux de l'utilisateur. Les boards DÉLÈGUENT donc tous ici. Ne jamais
 * réécrire une silhouette dans un board : la corriger ici.
 *
 * ⚠ Ces silhouettes restent des RÉFLEXIONS : si un board change de structure,
 * elles dérivent. Le garde-fou est `PageShapes.test.tsx`, qui RÉALISE le rendu
 * et compte les éléments (tuiles, colonnes, lignes, étages) — un test qui peut
 * réellement échouer, contrairement au précédent qui ne vérifiait qu'une
 * partition de `ALL_ROOMS` par elle-même.
 */

/**
 * Espace de chasse nulle (U+200B), placé dans chaque cellule du squelette.
 *
 * ⚠ Ce n'est pas une coquetterie : c'est lui qui donne sa HAUTEUR à la ligne.
 * Une vraie cellule contient du TEXTE, donc une boîte de ligne à l'interligne
 * hérité. Une cellule qui ne contient qu'une barre de squelette de 12 px
 * produit une boîte de 12 px — d'où 27,2 px de ligne contre 35,5 px en vrai, et
 * 215 px manquants sur la page PDJ.
 *
 * Un caractère invisible rétablit la boîte de ligne du texte ; la barre, rendue
 * `inline-block`, s'y aligne sans la dépasser. La hauteur suit donc toute
 * évolution de la police ou de l'interligne, ce qu'un `h-[35px]` codé en dur
 * n'aurait pas fait.
 *
 * ⚠ ÉCRIT ÉCHAPPÉ, jamais en littéral. Un U+200B brut dans la source est
 * invisible en revue, s'affiche comme une chaîne vide dans `git diff`, et
 * disparaît sans bruit au premier « trim on save », coup de `prettier` mal
 * configuré ou `sed` de nettoyage — emportant avec lui 215 px de fidélité.
 */
const CALE_LIGNE = '\u200B'

/** Cellule de tableau en squelette : barre + cale de ligne (cf. `CALE_LIGNE`). */
function CelluleSquelette({
  className,
  largeur,
}: {
  className: string
  largeur: string
}) {
  return (
    <td className={className}>
      <Skeleton className={`inline-block h-3 align-middle ${largeur}`} />
      {CALE_LIGNE}
    </td>
  )
}

/**
 * Une tuile de statistique en squelette, aux VRAIES classes (`stat-tile`,
 * `stat-tile__body`, `stat-tile__label`).
 *
 * ⚠ `stat-tile__label` n'a AUCUNE règle écran (sa seule définition est dans un
 * `@media print`) : les utilitaires de typographie repris ici de `StatTile`
 * sont ce qui donne réellement sa hauteur au label. Reprendre la classe seule
 * ne garantirait rien.
 *
 * Exportée parce qu'elle sert partout : silhouettes PDJ et RepJour, bande de
 * synthèse transverse, cartes analytiques. Les avoir écrites séparément est
 * exactement ce qui a laissé diverger les squelettes (mesuré : 60 px contre
 * 77,8 px pour la vraie tuile).
 */
export function TuileSquelette({ sub = true }: { sub?: boolean }) {
  return (
    <div className="stat-tile flex items-stretch overflow-hidden rounded-xl border border-border bg-card">
      <span className="w-2 shrink-0 bg-muted" />
      <div className="stat-tile__body flex min-w-0 flex-1 flex-col gap-1 px-3 py-[0.55rem]">
        <span className="stat-tile__label text-[0.6rem] font-semibold uppercase leading-[1.15] tracking-[0.03em] text-muted-foreground">
          <Skeleton className="inline-block h-2.5 w-16 align-middle" />
          {CALE_LIGNE}
        </span>
        <div className="flex flex-1 flex-col justify-center gap-1">
          <Skeleton className="h-6 w-12" />
          {sub && <Skeleton className="h-3 w-20" />}
        </div>
      </div>
    </div>
  )
}

/**
 * Un bloc de la bande de synthèse transverse : un titre puis une rangée de
 * tuiles. Relevé en production le 2026-09-23 : 105 px par bloc.
 *
 * ⚠ Sert au squelette de route ET à `DayCrossSummary` lui-même, qui rendait
 * `null` pendant le chargement de ses dix lectures — d'où une section de
 * 346 px qui surgissait APRÈS que la page semblait finie.
 */
export function BlocBandeSquelette({ tuiles = 4 }: { tuiles?: number }) {
  return (
    <div className="space-y-2">
      <Skeleton className="h-3 w-32" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {Array.from({ length: tuiles }).map((_, i) => (
          <TuileSquelette key={i} />
        ))}
      </div>
    </div>
  )
}

/**
 * Barre d'en-tête PageHeader en squelette : titre à gauche, actions à droite.
 *
 * `actions` absent = deux boutons (h-8 w-24 et size-8), la barre standard.
 * `actions={null}` = titre seul, pour une page sans action dans son en-tête.
 *
 * ⚠ Les actions font `h-8` / `size-8` (les pages utilisent `size="sm"` et
 * `size="icon-sm"`, 32 px). À 36 px, c'était le squelette, et non le titre, qui
 * pilotait la hauteur de la ligne.
 */
export function EnteteSquelette({ actions }: { actions?: ReactNode | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3" aria-hidden="true">
      <div className="min-w-0 flex-1">
        <Skeleton className="h-7 w-44" />
      </div>
      {actions !== null && (
        <div className="flex shrink-0 items-center gap-2">
          {actions === undefined ? (
            <>
              <Skeleton className="h-8 w-24 rounded-md" />
              <Skeleton className="size-8 rounded-md" />
            </>
          ) : (
            actions
          )}
        </div>
      )}
    </div>
  )
}

/** Chambres par étage, dérivées de l'inventaire réel — jamais codées en dur. */
export const CHAMBRES_PAR_ETAGE = [
  ...new Set(ALL_ROOMS.map((r) => Math.floor(r / 100))),
].map((etage) => ALL_ROOMS.filter((r) => Math.floor(r / 100) === etage).length)

/**
 * `/pdj` — rangée de six tuiles puis les tableaux par étage.
 *
 * ⚠ Renvoie un FRAGMENT de deux éléments, pas un `<div>` englobant. Le
 * conteneur réel (`.pdj-doc`) est un `flex flex-col gap-5` dont `.pdj-stats` et
 * `.pdj-floors` sont deux enfants DIRECTS : les enfermer dans un `<div>` nu
 * annulait le `gap-5` et réintroduisait 20 px de saut. Les appelants doivent
 * donc fournir un parent en `gap-5` (le board l'a déjà, le squelette de route
 * le pose explicitement).
 *
 * ⚠ ÉCART CONNU, tablette portrait (768-1023 px). Le vrai contenu n'affiche que
 * CINQ tuiles ET pose `pdj-stats-grid--tablet-portrait`, qui fait passer la
 * grille à 5 colonnes — soit un seul rang. Le squelette, à six tuiles sans la
 * classe, reste sur 3 colonnes, donc DEUX rangs : ~90 px de trop qui
 * disparaissent au chargement. Corriger cela demande de connaître la largeur au
 * rendu, ce que le squelette de route ne peut pas faire avant l'hydratation
 * sans rouvrir l'erreur React #418. `tabletPortrait` permet au BOARD (monté
 * après hydratation, donc libre) de rendre la bonne forme.
 */
export function FormePdj({
  tabletPortrait = false,
}: {
  tabletPortrait?: boolean
}) {
  return (
    <>
      <div className="pdj-stats" aria-hidden="true">
        <div
          className={`pdj-stats-grid${tabletPortrait ? ' pdj-stats-grid--tablet-portrait' : ''}`}
        >
          {Array.from({ length: tabletPortrait ? 5 : 6 }).map((_, i) => (
            <TuileSquelette key={i} />
          ))}
        </div>
      </div>
      <div className="pdj-floors" aria-hidden="true">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="pdj-floor">
            <table>
              <tbody>
                {Array.from({ length: nb }).map((_, r) => (
                  /* CINQ cellules, comme la vraie ligne. L'ancienne silhouette
                     n'en dessinait que quatre : elle omettait la colonne des
                     cases à cocher, qui est justement l'élément le plus HAUT de
                     la ligne. Mesuré le 2026-09-23 : vraie ligne 35,5 px,
                     silhouette 26,4 px — soit 215 px manquants sur la page. */
                  <tr key={r}>
                    <CelluleSquelette className="pdj-room" largeur="w-8" />
                    <CelluleSquelette className="pdj-name" largeur="w-24" />
                    <CelluleSquelette
                      className="pdj-c pdj-status"
                      largeur="w-4"
                    />
                    <CelluleSquelette
                      className="pdj-c pdj-stay-count"
                      largeur="w-6"
                    />
                    <CelluleSquelette className="pdj-c" largeur="w-6" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * `/repjour` — la page d'accueil, et la plus composite.
 *
 * Structure RELEVÉE en production le 2026-09-23, section par section, au lieu
 * d'être devinée (ma première silhouette faisait 419 px pour 1 206 px de
 * contenu — elle omettait purement et simplement la bande transverse) :
 *
 *   cartes de synthèse                78 px   (grille de QUATRE, pas trois)
 *   barre de progression du mois      66 px
 *   tableau KPI                      293 px   (+ mention « Montants HT »)
 *   bande de synthèse transverse     346 px   (3 blocs de 105 px)
 *   pavé d'import                    194 px   volontairement NON dessiné
 *
 * ⚠ Aucune « barre de date » : elle n'existe pas dans le DOM réel. La date est
 * le `title` du `PageHeader`, déjà dessiné au-dessus. J'en avais mis une de
 * 32 px, relevée à l'œil sur une capture — une section fantôme de 48 px avec
 * son gap.
 *
 * ⚠ Le pavé d'import n'est PAS modélisé : il n'apparaît que le jour d'import et
 * seulement pour un compte qui en a le droit. Une section de 194 px qui
 * disparaîtrait à l'arrivée des données serait pire que son absence.
 *
 * ⚠ `bande` applique la MÊME règle à la bande transverse, qui est elle aussi
 * conditionnelle (`DayCrossSummary` : un bloc par droit accordé, `null` si
 * aucun). Le board, qui connaît les droits, passe la liste réelle ; le
 * squelette de route, qui tourne avant leur résolution, garde `[4, 3, 4]` —
 * le cas de tous les comptes de l'hôtel sauf exception.
 */
export function FormeRepjour({
  bande = [4, 3, 4],
}: {
  bande?: number[] | null
}) {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="space-y-3">
        {/* Cartes de synthèse : QUATRE colonnes, 78 px — mesuré. Les quatre
            `StatTile` de `SummaryCards` sont INCONDITIONNELLES (celle « Pris
            depuis la veille » affiche un tiret quand il n'y a rien à comparer,
            elle ne disparaît pas) : le squelette du board en dessinait trois
            sur `sm:grid-cols-3` en invoquant une option qui n'existe plus. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <TuileSquelette key={i} />
          ))}
        </div>
        {/* Barre de progression du mois (66 px). */}
        <div className="space-y-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-sm sm:px-5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-2 flex-1 rounded-full" />
            <Skeleton className="h-4 w-12" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-3 w-16" />
            ))}
          </div>
        </div>
      </div>

      {/* Tableau KPI : cinq lignes de valeurs dans son cadre, puis la mention
          « Montants HT » (25 px) que la silhouette omettait. */}
      <div className="rounded-xl border border-border bg-card p-2 sm:p-3">
        <div className="flex items-center gap-4 px-1 py-2">
          <Skeleton className="h-3.5 w-24" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="ml-auto h-3.5 w-12" />
          ))}
        </div>
        <div className="divide-y divide-border/50">
          {Array.from({ length: 5 }).map((_, r) => (
            <div key={r} className="flex items-center gap-4 px-1 py-2.5">
              <Skeleton className="h-3.5 w-28" />
              {Array.from({ length: 5 }).map((_col, c) => (
                <Skeleton key={c} className="ml-auto h-3.5 w-12" />
              ))}
            </div>
          ))}
        </div>
        <Skeleton className="mt-2 h-3 w-28" />
      </div>

      {/* Bande de synthèse transverse : un bloc par droit accordé, avec
          respectivement 4, 3 et 4 tuiles — relevé en production. */}
      {bande && bande.length > 0 && (
        <section className="space-y-4">
          {bande.map((nb, b) => (
            <BlocBandeSquelette key={b} tuiles={nb} />
          ))}
        </section>
      )}
    </div>
  )
}

/**
 * `/caisse` — feuille de caisse.
 *
 * ⚠ RELEVÉE sur le DOM réel le 2026-09-24. La version précédente était dessinée
 * à vue et ne ressemblait à rien de la page : un bandeau d'état pleine largeur
 * qui n'existe pas (le `LockBadge` est un badge DANS l'en-tête), deux colonnes
 * de saisie à la place d'une table unique, et des cases de comptage de 36 px
 * pour des cellules qui en font 88 — sans la carte Commentaires, pourtant
 * extensible en `flex-1`.
 *
 * Structure réelle, trois enfants flex du conteneur `gap-4` :
 *   1. table des montants : `thead` + 3 lignes de saisie + 1 ligne d'écarts
 *   2. carte de comptage : `caisse-denoms`, 15 cellules de `h-[5.5rem]`
 *   3. carte Commentaires : `flex-1`, plancher `min-h-16`
 *
 * `cols` = nombre de colonnes de paiement. La colonne « Carte web / Adyen »
 * n'existe que le matin et le soir (`paymentColumns`), d'où 4 par défaut (le
 * cas des deux tiers des shifts) et 3 pour la nuit. Le board, qui connaît le
 * shift affiché, passe la vraie valeur.
 *
 * La carte Cautions n'est PAS dessinée : elle n'apparaît que s'il existe une
 * caution active — même règle que le pavé d'import de RepJour.
 */
export function FormeCaisse({ cols = 4 }: { cols?: number }) {
  return (
    <>
      <div
        className="caisse-table overflow-x-auto rounded-xl border border-border bg-card"
        aria-hidden="true"
      >
        <table className="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-xs uppercase text-muted-foreground">
              <th className="w-32 px-3 py-1.5 text-left font-medium">
                <Skeleton className="inline-block h-3 w-14 align-middle" />
                {CALE_LIGNE}
              </th>
              {Array.from({ length: cols }).map((_, c) => (
                <th key={c} className="px-3 py-1.5 text-center font-medium">
                  <Skeleton className="inline-block h-3 w-16 align-middle" />
                  {CALE_LIGNE}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 3 }).map((_, r) => (
              <tr key={r} className="border-b border-border/60">
                <td className="px-3 py-2">
                  <Skeleton className="h-4 w-24" />
                </td>
                {Array.from({ length: cols }).map((_col, c) => (
                  <td key={c} className="px-2 py-1">
                    <Skeleton className="h-9 w-full rounded-md" />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-border bg-muted/30">
              <td className="px-3 py-1.5">
                <Skeleton className="h-4 w-16" />
              </td>
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="px-3 py-1.5">
                  <Skeleton className="ml-auto h-4 w-12" />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div
        className="rounded-xl border border-border bg-card p-3"
        aria-hidden="true"
      >
        {/* 15 coupures (`DENOMINATIONS`), cellules de 5,5rem — pas 15 barres de
            36 px. Le 500 € occupe deux colonnes sur mobile, comme en vrai. */}
        <div className="caisse-denoms grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-flow-col lg:grid-cols-5 lg:grid-rows-3">
          {Array.from({ length: 15 }).map((_, i) => (
            <Skeleton
              key={i}
              className={`h-[5.5rem] rounded-lg${i === 0 ? ' col-span-2 sm:col-span-1' : ''}`}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>

      {/* Zone commentaire FLEXIBLE : même bornage que le contenu réel
          (`flex-1` + plancher) pour ne rien décaler au passage au contenu. */}
      <div
        className="flex flex-1 flex-col rounded-xl border border-border bg-card p-3"
        aria-hidden="true"
      >
        <Skeleton className="mb-2 h-4 w-28" />
        <Skeleton className="min-h-16 w-full flex-1 rounded-md" />
      </div>
    </>
  )
}

/**
 * `/literie` — literie anti-allergène.
 *
 * ⚠ ENTIÈREMENT RÉÉCRITE le 2026-09-24. La version précédente dessinait quatre
 * cartes de stock et un tableau de huit lignes : **aucun des deux n'existe sur
 * cette page**. Le suivi de stock a été retiré du board, et le contenu réel est
 * une grille `literie-floors` de six cartes d'étage portant les 80 pastilles de
 * chambre, une légende, puis le planning des lits bébé ENTIER — plusieurs
 * centaines de pixels qui n'étaient pas modélisés du tout.
 *
 * Le planning des lits bébé est dimensionné comme le sien propre :
 * `HEADER_H + max(4, lits) × ROW_H`, soit 44 + 4 × 44 = 220 px au plancher.
 */
const BABYCOT_HEADER_H = 44
const BABYCOT_ROW_H = 44
const BABYCOT_LABEL_W = 48
const BABYCOT_LITS_PLANCHER = 4

/**
 * Planning des lits bébé, dans sa forme CHARGÉE (carte `rounded-2xl`, colonne
 * « Lit » de LABEL_W, en-tête HEADER_H, lignes ROW_H), pour ne pas la montrer
 * autrement que le board la montre une fois ses données arrivées. Constantes
 * recopiées de `BabyCotBoard.tsx` (LABEL_W 48, HEADER_H 44, ROW_H 44).
 */
export function FormeLiterieFidele({
  lits = BABYCOT_LITS_PLANCHER,
  grilleSeule = false,
}: {
  lits?: number
  grilleSeule?: boolean
}) {
  // Zone de grille seule : le board garde sa colonne « Lit » et sa carte.
  const zoneGrille = (
    <div className="min-w-0 flex-1 overflow-hidden" aria-hidden="true">
      <div
        className="p-3"
        style={{ height: BABYCOT_HEADER_H + lits * BABYCOT_ROW_H }}
      >
        <Skeleton className="h-full rounded-xl" />
      </div>
    </div>
  )
  if (grilleSeule) return zoneGrille
  return (
    <div
      className="flex overflow-hidden rounded-2xl border border-border bg-card"
      aria-hidden="true"
    >
      <div
        className="shrink-0 border-r border-border"
        style={{ width: BABYCOT_LABEL_W }}
      >
        <div
          className="flex items-center justify-center border-b border-border"
          style={{ height: BABYCOT_HEADER_H }}
        >
          <Skeleton className="h-3 w-6" />
        </div>
        {Array.from({ length: lits }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-center border-t border-border"
            style={{ height: BABYCOT_ROW_H }}
          >
            <Skeleton className="h-3.5 w-6" />
          </div>
        ))}
      </div>
      {zoneGrille}
    </div>
  )
}

export function FormeLiterie() {
  return (
    <>
      <div className="literie-floors" aria-hidden="true">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="literie-floor">
            <div className="literie-floor-head">
              <span className="literie-floor-title">
                <Skeleton className="inline-block h-3 w-12 align-middle" />
                {CALE_LIGNE}
              </span>
            </div>
            <div className="literie-rooms">
              {Array.from({ length: nb }).map((_, r) => (
                <span key={r} className="literie-room">
                  <Skeleton className="h-3 w-8" />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Légende (souris + plume/synthétique). */}
      <div
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs"
        aria-hidden="true"
      >
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-40" />
      </div>

      {/* Planning des lits bébé : en-tête, grille, légende. */}
      <div className="flex min-w-0 flex-1 flex-col gap-4" aria-hidden="true">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-7 w-52" />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
          </div>
        </div>
        <FormeLiterieFidele />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <Skeleton className="h-3 w-56" />
          <Skeleton className="h-3 w-28" />
        </div>
      </div>
    </>
  )
}

/**
 * `/profil` — colonne étroite : carte d'identité puis TROIS cartes de
 * formulaire, et le bouton d'enregistrement.
 *
 * ⚠ La page ne rend AUCUN `PageHeader` : le squelette de route lui en dessinait
 * un, soit une ligne fantôme de 36 px plus 24 px d'espacement. Et les deux
 * silhouettes existantes (route et board) omettaient des cartes — la route deux
 * sur trois, le board celle « Ordre de mes pages ». Une seule ici, complète.
 */
export function FormeProfil() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-6" aria-hidden="true">
      {/* Identité : avatar, nom, e-mail, pastille de rôle. */}
      <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-4 w-20 rounded-full" />
        </div>
      </div>

      {/* Informations personnelles : titre + Prénom / Nom. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="h-4 w-44" />
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="space-y-1">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          ))}
        </div>
      </div>

      {/* Ordre de mes pages : titre + paragraphe + liste ordonnable. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-md" />
          ))}
        </div>
      </div>

      {/* Mot de passe : titre + deux champs + rappel + 5 critères. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="h-4 w-48" />
        <div className="space-y-2">
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-3 w-52" />
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-3 w-32" />
            ))}
          </div>
        </div>
      </div>

      <Skeleton className="h-11 w-full rounded-md" />
    </div>
  )
}

/* ------------------------------------------------------------------------- *
 * Classeur — quatre pages, quatre silhouettes (2026-09-25).                  *
 *                                                                           *
 * Relevées sur le DOM réel des boards (`components/classeur/*`) : mêmes      *
 * classes de grille et de carte, même rapport 210/297 des miniatures A4.    *
 * Les boards DÉLÈGUENT ici (règle « une silhouette par page ») ; la route    *
 * (`RouteSkeleton`, variante `classeur`) choisit la forme d'après le chemin. *
 * ------------------------------------------------------------------------- */

/** Grille de la liste des classeurs et des chapitres du tableau de bord. */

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

/**
 * Mois du planning : la carte de jours, huit barres (`VueMois.tsx`,
 * chargement). L'en-tête est posé par `RouteSkeleton` (`EnteteSquelette`).
 */
export function FormePlanningMois() {
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border bg-card p-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  )
}

/**
 * Semaine du planning : barre d'en-tête (navigation de semaine), puis la carte
 * de la semaine (`VueSemaine.tsx`, chargement : une barre d'en-tête de
 * colonne, puis huit lignes de personnes).
 * ⚠ Les actions de la barre sont une approximation : la barre réelle n'a pas
 * de classe propre dans le chargement ; trois boutons de 32 px.
 */
export function FormePlanningSemaine({
  sansEntete = false,
}: {
  sansEntete?: boolean
} = {}) {
  // Carte seule : le board affiche déjà `EnTeteSemaine` au-dessus.
  const carte = (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border bg-card p-3"
      aria-hidden="true"
    >
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  )
  if (sansEntete) return carte
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <EnteteSquelette
        actions={
          <>
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-8 w-40 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </>
        }
      />
      {carte}
    </div>
  )
}

/**
 * Écrans de réglages du planning (Postes, Horaires, Besoins) : grille de trois
 * blocs de 16 rem (`reglages/cadre.tsx`, chargement). L'en-tête est posé par
 * `RouteSkeleton`.
 */
export function FormeReglagesPlanning() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-64 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/** Équipe du planning (`EquipePage.tsx`, chargement) : un intitulé, une liste. */
export function FormeEquipePlanning() {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  )
}

/**
 * Affiche (`AffichageBoard.tsx`) : panneau des textes à gauche (`lg:w-80`),
 * aperçu A3 au centre (ratio 1123 / 1587), colonne d'impression à droite
 * (`lg:w-80`). Pas de PageHeader sur cette page : pas d'en-tête.
 */
export function FormeAffichage({
  apercuSeul = false,
}: {
  /** Seulement l'aperçu A3 centré : pour le chargement interne d'`AffichageBoard`. */
  apercuSeul?: boolean
} = {}) {
  if (apercuSeul)
    return (
      <div
        className="flex h-full w-full items-center justify-center"
        aria-hidden="true"
      >
        <Skeleton className="h-full w-auto max-w-full rounded-xl aspect-[1123/1587]" />
      </div>
    )
  return (
    <div
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6"
      aria-hidden="true"
    >
      <aside className="flex min-h-0 w-full shrink-0 flex-col gap-5 rounded-xl border border-border bg-card p-5 lg:max-h-full lg:w-80">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-20 w-full rounded-md" />
          </div>
        ))}
      </aside>
      <div className="order-last flex min-w-0 flex-1 flex-col gap-3 lg:order-none lg:min-h-0">
        <div className="min-h-0 min-w-0 flex-1">
          <div className="flex h-full w-full items-center justify-center">
            <Skeleton className="h-full w-auto max-w-full rounded-xl aspect-[1123/1587]" />
          </div>
        </div>
      </div>
      <div className="flex min-h-0 w-full shrink-0 flex-col gap-4 lg:max-h-full lg:w-80">
        <div className="hidden shrink-0 rounded-xl border border-border bg-card p-4 lg:block">
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Skeleton className="h-40 w-full rounded-md" />
        </div>
      </div>
    </div>
  )
}

/** Lignes des places du parking (`ParkingBoard.tsx`, constantes relevées). */
const PARKING_LABEL_W = 56
const PARKING_HEADER_H = 52
const PARKING_ROW_H = 44
const PARKING_PLACES = 14

/**
 * Parking (`ParkingBoard.tsx`) : en-tête, puis la carte des places (colonne
 * fixe de 56 px, 14 rangées de 44 px sous un en-tête de 52 px). Sans `max-w` :
 * la page occupe toute la largeur.
 */
export function FormeParking({
  corpsSeul = false,
  hauteur = PARKING_HEADER_H + PARKING_PLACES * PARKING_ROW_H,
}: {
  /** Seulement le corps de la grille (zone des jours), sans en-tête ni colonne
   * des places : pour le chargement interne de `ParkingBoard`. */
  corpsSeul?: boolean
  /** Hauteur réelle du corps (`headerH + SPOTS * rowH`, calculée par le board). */
  hauteur?: number
}) {
  if (corpsSeul)
    return (
      <div className="p-3" style={{ height: hauteur }} aria-hidden="true">
        <Skeleton className="h-full w-full rounded-xl" />
      </div>
    )
  return (
    <div
      className="parking-doc flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <EnteteSquelette
        actions={
          <>
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </>
        }
      />
      <div className="flex rounded-2xl border border-border bg-card">
        <div
          className="min-h-0 shrink-0 border-r border-border"
          style={{ width: PARKING_LABEL_W }}
        >
          <div
            className="flex items-center justify-center"
            style={{ height: PARKING_HEADER_H }}
          >
            <Skeleton className="h-3 w-10" />
          </div>
          {Array.from({ length: PARKING_PLACES }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-center border-t border-border"
              style={{ height: PARKING_ROW_H }}
            >
              <Skeleton className="h-3.5 w-5" />
            </div>
          ))}
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          <div
            className="p-3"
            style={{
              height: PARKING_HEADER_H + PARKING_PLACES * PARKING_ROW_H,
            }}
          >
            <Skeleton className="h-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Easter eggs (`EasterEggsBoard.tsx`) : en-tête sans action, bande de chips,
 * formulaire d'ajout (deux champs et un bouton), deux lignes de liste à
 * h-[74px].
 */
export function FormeEasterEggs({
  corpsSeul = false,
}: {
  corpsSeul?: boolean
} = {}) {
  // Liste seule : le board affiche déjà son PageHeader, la bande de chips et le
  // formulaire (réels, hors chargement). Seule la liste attend ses données.
  if (corpsSeul) {
    return (
      <div className="space-y-3" aria-hidden="true">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
    )
  }
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6" aria-hidden="true">
      <EnteteSquelette actions={null} />
      <div className="space-y-2.5">
        <Skeleton className="h-3 w-64" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-28 rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/**
 * Gestion budgétaire (`GestionBoard.tsx`) : en-tête avec le sélecteur
 * d'onglets (Données / Budget, fond `bg-muted`), puis le tableau de 12
 * lignes et 5 colonnes de `BudgetContent`.
 */
export function FormeGestion() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6" aria-hidden="true">
      <EnteteSquelette
        actions={
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            <Skeleton className="h-8 w-20 rounded-md" />
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
        }
      />
      <SkeletonTable cols={5} rows={12} bounded={false} />
    </div>
  )
}

/**
 * Rapprochement (`RaproBoard.tsx`, chargement) : six tuiles de synthèse
 * (toujours six, Bloquées veille comprise) puis la grille des étages. Les
 * tuiles reprennent `TuileSquelette` sans sous-texte. L'en-tête est posé par
 * `RouteSkeleton`. Étages : `CHAMBRES_PAR_ETAGE` (80 chambres), une pastille
 * par chambre.
 */
export function FormeRapro() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="rapro-stats">
        {Array.from({ length: 6 }).map((_, i) => (
          <TuileSquelette key={i} sub={false} />
        ))}
      </div>
      <div className="rapro-floors">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="rapro-floor">
            <div className="rapro-floor-head">
              <span className="rapro-floor-title">
                <Skeleton className="inline-block h-3 w-12 align-middle" />
                {CALE_LIGNE}
              </span>
            </div>
            <div className="rapro-rooms">
              {Array.from({ length: nb }).map((_, r) => (
                <div key={r} className="rapro-room">
                  <Skeleton className="mx-auto h-4 w-7" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Facturation (`FacturationBoard.tsx`) : colonne des factures à gauche
 * (`lg:w-80`), aperçu au centre, galaxie et imputation à droite (`lg:w-80`).
 * Pas d'en-tête : la page n'a pas de PageHeader.
 */
export function FormeFacturation() {
  return (
    <div
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6"
      aria-hidden="true"
    >
      <aside className="flex min-h-0 w-full shrink-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:max-h-full lg:w-80">
        <Skeleton className="min-h-[240px] flex-1 rounded-2xl" />
        <Skeleton className="h-9 w-full rounded-md" />
      </aside>
      <section className="order-last flex min-h-[55vh] min-w-0 flex-1 flex-col gap-3 lg:order-none lg:min-h-0">
        <div className="flex min-h-0 flex-1 rounded-xl border border-border bg-muted/30 p-3">
          <Skeleton className="h-full w-full rounded-lg" />
        </div>
      </section>
      <div className="flex min-h-0 w-full shrink-0 flex-col gap-3 lg:max-h-full lg:w-80">
        <div className="rounded-xl border border-border bg-card p-3">
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-xl border border-border bg-card p-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
      </div>
    </div>
  )
}

/**
 * Galaxie des imputations (`FacturationGalaxie.tsx`) : la toile sombre pleine
 * hauteur, la pastille centrale qui pulse pendant le chargement, et le panneau
 * de gauche (`w-64`). Pas d'en-tête.
 */
export function FormeGalaxie() {
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#070a18]"
      aria-hidden="true"
    >
      <div className="absolute inset-0 z-[2] flex items-center justify-center">
        <div className="size-40 animate-pulse rounded-full bg-white/5" />
      </div>
      <div className="absolute top-4 left-4 z-10 w-64 max-w-[calc(100%-2rem)] space-y-3 rounded-2xl border border-white/10 bg-[#0a0d1c] p-4 shadow-xl">
        <Skeleton className="h-4 w-32 bg-white/10" />
        <Skeleton className="h-3 w-full bg-white/10" />
        <Skeleton className="h-3 w-3/4 bg-white/10" />
      </div>
    </div>
  )
}

/**
 * Comptes (`ComptesBoard.tsx`) : en-tête avec un seul bouton « Ajouter un
 * compte » (size sm), puis UNE carte à séparateurs de six lignes de 70 px.
 * ⚠ Le chargement réel du board est un `SkeletonList` (lignes de 60 px). La
 * route, elle, dessinait déjà cette carte ; on la garde à l'identique pour ne
 * rien changer à l'écran avant hydratation.
 */
export function FormeComptes({
  corpsSeul = false,
}: {
  corpsSeul?: boolean
} = {}) {
  // Ligne RÉELLE de la liste (`ComptesBoard.tsx`, bouton `px-5 py-4`) : nom en
  // `text-sm` (ligne de 20 px), e-mail en `mt-0.5 text-xs` (16 px) = 38 px de
  // texte + 32 px de padding = 70 px, badge de grade `text-xs` (24 px) à droite.
  // Relevée sur la liste, pas sur l'ancienne forme de cette route (74 px).
  const carte = (
    <div
      className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
      aria-hidden="true"
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center justify-between px-5 py-4">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="mt-0.5 h-4 w-36" />
          </div>
          <Skeleton className="ml-3 h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
  if (corpsSeul) return carte
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6" aria-hidden="true">
      <EnteteSquelette actions={<Skeleton className="h-8 w-44 rounded-md" />} />
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-1.5 px-5 py-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-36" />
          </div>
        ))}
      </div>
    </div>
  )
}
