import type { SystemeDepenses } from '#/lib/facturation/systemeDepenses.ts'

/*
 * Contrat du rendu de la galaxie des dépenses (Canvas 2D) et règles PURES de
 * ce qu'il montre : qui est éclairé, qui s'efface, quelles lunes paraissent.
 * Aucun canvas ici : testable en Node.
 *
 * Divulgation progressive (retour utilisateur du 2026-12-09 : « illisible ») :
 *  - vue d'ensemble : soleils et planètes, pas de lune ;
 *  - un soleil ou une planète survolé ou choisi (le « foyer ») : son système
 *    reste éclairé, les autres s'atténuent, et les lunes du foyer paraissent.
 */

export interface VueGalaxieProps {
  systeme: SystemeDepenses
  /** Index de l'astre choisi, -1 pour aucun. */
  selection: number
  /** Compteur : chaque incrément ramène la vue d'ensemble. */
  vueEnsemble: number
  onSelection: (index: number) => void
  /** Survol : index (-1 = rien) et position du pointeur dans le conteneur. */
  onSurvol: (index: number, x: number, y: number) => void
}

/** Rayon minimal d'un astre pour le survol (px), même minuscule à l'écran. */
export const RAYON_SURVOL_MIN_PX = 7
/** Opacité d'un astre hors du système regardé. */
export const OPACITE_ATTENUEE = 0.22
/** Opacité d'une planète sœur de la planète regardée. */
export const OPACITE_SOEUR = 0.6

/** Rectangle occupé par un libellé (pour éviter les chevauchements). */
export interface Rect {
  x: number
  y: number
  l: number
  h: number
}

export const seChevauchent = (a: Rect, b: Rect) =>
  a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Le foyer d'un astre : le soleil de son système et la planète dont les
 * lunes paraissent (-1 si c'est un soleil : toutes les lunes du système).
 */
export function foyerDe(
  sys: SystemeDepenses,
  i: number,
): { soleil: number; planete: number } | null {
  const a = sys.astres.at(i)
  if (!a) return null
  if (a.niveau === 'compte') return { soleil: i, planete: -1 }
  if (a.niveau === 'code') return { soleil: a.soleil, planete: i }
  return { soleil: a.soleil, planete: a.parent }
}

/**
 * Opacité de l'astre `i` quand on regarde `foyer` (index d'astre, -1 = vue
 * d'ensemble). 0 = non dessiné (lune hors du foyer).
 */
export function opacite(
  sys: SystemeDepenses,
  i: number,
  foyer: number,
): number {
  const a = sys.astres[i]
  const f = foyer >= 0 ? foyerDe(sys, foyer) : null
  if (a.niveau === 'fournisseur') {
    if (!f || a.soleil !== f.soleil) return 0
    return f.planete < 0 || a.parent === f.planete ? 1 : 0
  }
  if (!f) return 1
  if (a.soleil !== f.soleil) return OPACITE_ATTENUEE
  if (a.niveau === 'code' && f.planete >= 0 && i !== f.planete)
    return OPACITE_SOEUR
  return 1
}

/** Le mouvement réduit est-il demandé par le système ? */
export function mouvementReduit(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Courbe de sortie douce (ease-out cubique), t dans [0, 1]. */
export const sortieDouce = (t: number) => 1 - Math.pow(1 - t, 3)

/** Couleur hexadécimale `#rrggbb` → [r, g, b] en 0..255. */
export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
