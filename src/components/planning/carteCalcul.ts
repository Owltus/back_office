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

import type { SemaineOut } from '#/lib/planning/semaine.ts'
import type { Referentiel } from '#/lib/planning/types.ts'

export interface Piece {
  /** Couleur de l'horaire ; null : horaire spécifique. */
  couleur: string | null
  /** Encore en proposition (pas validé). */
  proposition: boolean
  /** Ce que la couleur représente, sans heure ni jour : « Shift du matin ». */
  libelle: string
}

export interface JourCarte {
  /** Les shifts du jour, du plus tôt au plus tard. */
  pieces: readonly Piece[]
  /** Places encore à pourvoir ce jour-là (0 : le jour est tenu). */
  manque: number
}

export interface CarteCalcul {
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

export function carteCalcul(
  semaines: ReadonlyMap<string, SemaineOut>,
  lundis: readonly string[],
  referentiel: Referentiel,
): CarteCalcul {
  const horaires = new Map(referentiel.horaires.map((h) => [h.id, h]))
  return {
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
              couleur: h?.couleur ?? null,
              proposition: !a.epinglee,
              libelle: !h
                ? 'Horaire spécifique'
                : h.periode
                  ? `Shift ${NOM_MOMENT[h.periode] ?? h.periode}`
                  : 'Shift',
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
  return Array.from({ length: hauteur }, (_, k) =>
    k < pleines ? jour.pieces[Math.floor((k * n) / pleines)] : null,
  )
}
