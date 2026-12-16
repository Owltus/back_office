/*
 * Le planning en schéma, pour la fenêtre du calcul (demandes utilisateur du
 * 2026-12-16 : « une représentation de ce qui est déjà fait… comme un
 * puzzle qui se monte ; si des pièces sont déjà là, représente-les », puis
 * « ne prends pas tout le personnel, sois plus simple : juste mais
 * schématique, sinon trop de pixels »).
 *
 * Un JOUR = ses pièces : les shifts posés ce jour-là (couleur de l'horaire,
 * validé ou en proposition) et le nombre de places encore à pourvoir. La
 * fenêtre en fait une colonne de quelques cases : la part tenue du jour.
 * Rien n'est inventé : tout vient du planning au moment du rendu.
 */

import { estNuit, MOMENTS_HOTEL } from '#/lib/planning/moment.ts'
import type { Esquisse } from '#/lib/planning/modele.ts'
import type { SemaineOut } from '#/lib/planning/semaine.ts'
import type { Referentiel } from '#/lib/planning/types.ts'

export interface Piece {
  /** Couleur de l'horaire ; null : horaire spécifique. */
  couleur: string | null
  /** Encore en proposition (pas validé). */
  proposition: boolean
  /** Ce que la couleur représente, sans heure ni jour : « Shift du matin ». */
  libelle: string
  /** Shift de nuit : toujours montré dans sa colonne (`colonneDuJour`). */
  nuit?: boolean
  /** Minutes de travail, pause déduite (absent : inconnu). */
  minutes?: number
}

export interface JourCarte {
  /** Les shifts du jour, du plus tôt au plus tard. */
  pieces: readonly Piece[]
  /** Places encore à pourvoir ce jour-là (0 : le jour est tenu). */
  manque: number
}

/** Ce qu'un horaire donne à dessiner (pour une `Esquisse` du calcul). */
export type PieceHoraire = Omit<Piece, 'proposition' | 'minutes'>

export interface CarteCalcul {
  /** Par id d'horaire (en texte). Absent : carte vide. */
  horaires?: ReadonlyMap<string, PieceHoraire>
  /** Les semaines montrées, dans l'ordre. */
  lundis: readonly string[]
  /** 7 jours par semaine. */
  jours: readonly JourCarte[]
}

const NOM_MOMENT: Record<string, string> = {
  matin: 'du matin',
  middle: 'du milieu de journée',
  soir: 'du soir',
  nuit: 'de nuit',
}

const PIECE_LIBRE: PieceHoraire = {
  couleur: null,
  libelle: 'Horaire spécifique',
}

const pieceHoraire = (h: {
  couleur: string | null
  periode: string | null
}): PieceHoraire => ({
  couleur: h.couleur,
  libelle: h.periode ? `Shift ${NOM_MOMENT[h.periode] ?? h.periode}` : 'Shift',
  ...(estNuit(MOMENTS_HOTEL, h.periode) ? { nuit: true } : {}),
})

/**
 * Un jour PENDANT le calcul (`Esquisse`) : les shifts déjà là que le calcul
 * garde (les validés d'abord), puis ceux qu'il pose à ce stade, en
 * proposition.
 */
export function jourEsquisse(
  jour: JourCarte,
  e: Esquisse['jours'][number],
  horaires: CarteCalcul['horaires'],
): JourCarte {
  const gardes = [...jour.pieces]
    .sort((a, b) => Number(a.proposition) - Number(b.proposition))
    .slice(0, e.gardes)
  const nouveaux = e.nouveaux.map((n) => ({
    ...((n.horaire !== null && horaires?.get(n.horaire)) || PIECE_LIBRE),
    proposition: true,
    minutes: n.minutes,
  }))
  return { pieces: [...gardes, ...nouveaux], manque: e.manque }
}

export function carteCalcul(
  semaines: ReadonlyMap<string, SemaineOut>,
  lundis: readonly string[],
  referentiel: Referentiel,
): CarteCalcul {
  const horaires = new Map(referentiel.horaires.map((h) => [h.id, h]))
  return {
    horaires: new Map(
      referentiel.horaires.map((h) => [String(h.id), pieceHoraire(h)]),
    ),
    lundis,
    jours: lundis.flatMap((l) => {
      const sem = semaines.get(l)
      return Array.from({ length: 7 }, (_, j): JourCarte => ({
        pieces: (sem?.affectations ?? [])
          .filter((a) => a.jour === j)
          .sort((a, b) => a.debut.localeCompare(b.debut))
          .map((a) => {
            const h =
              a.type_shift_id === null
                ? undefined
                : horaires.get(a.type_shift_id)
            return {
              ...(h ? pieceHoraire(h) : PIECE_LIBRE),
              proposition: !a.epinglee,
              minutes: a.duree,
            }
          }),
        manque: (sem?.a_pourvoir ?? [])
          .filter((a) => a.jour === j)
          .reduce((t, a) => t + a.manquant, 0),
      }))
    }),
  }
}

/** Sans planning lu : des jours vides, pour garder la forme. */
export function carteVide(lundis: readonly string[]): CarteCalcul {
  return {
    lundis,
    jours: Array.from({ length: lundis.length * 7 }, () => ({
      pieces: [],
      manque: 0,
    })),
  }
}

/**
 * La colonne d'un jour, en `hauteur` cases, de bas en haut : la part tenue
 * (shifts posés sur shifts posés + places à pourvoir), chaque case prenant
 * la couleur d'un des shifts, dans l'ordre de la journée. Un jour qui a au
 * moins un shift a au moins une case ; un jour avec une place à pourvoir
 * n'est jamais plein. `null` : case vide.
 */
export function colonneDuJour(
  jour: JourCarte,
  hauteur: number,
): Array<Piece | null> {
  const n = jour.pieces.length
  const total = n + jour.manque
  let pleines = total === 0 ? 0 : Math.round((hauteur * n) / total)
  if (n > 0) pleines = Math.max(1, pleines)
  if (jour.manque > 0) pleines = Math.min(hauteur - 1, pleines)
  if (pleines === 0) return Array.from({ length: hauteur }, () => null)
  // Une MOYENNE du jour : chaque sorte de shift (sa couleur) a sa part des
  // cases, et au moins une. La nuit ne disparaît jamais derrière les équipes
  // de jour, plus nombreuses (demande utilisateur du 2026-12-16).
  const groupes: Piece[][] = []
  for (const p of jour.pieces) {
    const g = groupes.find(
      (x) => x[0].couleur === p.couleur && !!x[0].nuit === !!p.nuit,
    )
    if (g) g.push(p)
    else groupes.push([p])
  }
  // Moins de cases que de sortes : la nuit d'abord, puis les plus nombreuses.
  const gardes =
    groupes.length <= pleines
      ? groupes
      : [...groupes]
          .sort(
            (a, b) =>
              Number(!!b[0].nuit) - Number(!!a[0].nuit) || b.length - a.length,
          )
          .slice(0, pleines)
  const retenus = groupes.filter((g) => gardes.includes(g))
  const compte = retenus.reduce((t, g) => t + g.length, 0)
  // La part de chacune, au moins une case ; le reste aux plus grands restes.
  const parts = retenus.map((g) => (pleines * g.length) / compte)
  const cases = parts.map((p) => Math.max(1, Math.floor(p)))
  const ordre = parts
    .map((p, i) => [p - cases[i], i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
  let ecart = pleines - cases.reduce((t, c) => t + c, 0)
  for (const [, i] of ordre) {
    if (ecart <= 0) break
    cases[i]++
    ecart--
  }
  // Trop de cases (les « au moins une ») : reprises aux plus servies.
  while (ecart < 0) {
    cases[cases.indexOf(Math.max(...cases))]--
    ecart++
  }
  const colonne: Array<Piece | null> = retenus.flatMap((g, i) => {
    // Dans une sorte : les validés d'abord.
    const tri = [...g].sort(
      (a, b) => Number(a.proposition) - Number(b.proposition),
    )
    return Array.from(
      { length: cases[i] },
      (_, k) => tri[Math.floor((k * tri.length) / cases[i])],
    )
  })
  while (colonne.length < hauteur) colonne.push(null)
  return colonne
}
