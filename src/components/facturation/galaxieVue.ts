import type { SystemeDepenses } from '#/lib/facturation/systemeDepenses.ts'

/*
 * Contrat du rendu de la galaxie des dépenses (Canvas 2D) et règles PURES de
 * ce qu'il montre : qui est éclairé, qui s'efface, quelles lunes paraissent.
 * Aucun canvas ici : testable en Node.
 *
 * Divulgation progressive (retours utilisateur des 2026-12-09 et 10 :
 * « illisible », puis « les satellites toujours affichés sans le texte dans un
 * premier temps, juste visibles, et quand je me rapproche je vois plus
 * d'info ») :
 *  - TOUS les astres sont dessinés, lunes comprises (petites, discrètes) ;
 *  - un soleil ou une planète survolé ou choisi (le « foyer ») : son système
 *    reste éclairé, les lunes du foyer s'allument, le reste s'atténue ;
 *  - les LIBELLÉS suivent la taille de l'astre à l'écran (zoom sémantique,
 *    `libelleSelonTaille`) : loin, les comptes ; plus près, les codes ;
 *    encore plus près, les fournisseurs et leur montant. Jamais deux libellés
 *    l'un sur l'autre (place libre vérifiée au dessin).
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
/** Opacité d'une lune au repos (visible, discrète, sans texte). */
export const OPACITE_LUNE = 0.5

/**
 * Rayon À L'ÉCRAN (px) à partir duquel un astre a son libellé, par niveau.
 * Un compte l'a toujours. Le zoom grossit tous les astres d'un même facteur :
 * les codes passent le seuil avant les fournisseurs, les gros avant les
 * petits. La place libre (aucun chevauchement) tranche ensuite.
 */
export const SEUIL_LIBELLE_PX = {
  compte: 0,
  code: 15,
  fournisseur: 9,
} as const

/**
 * En vue d'ensemble (zoom ≤ ce facteur de l'échelle d'ensemble), seuls les
 * comptes sont nommés, quelle que soit la taille des planètes (« dans un
 * premier temps, juste visibles »).
 */
export const ZOOM_DETAIL = 1.25

/**
 * L'astre a-t-il droit à son libellé ? `rayonPx` : taille à l'écran ;
 * `zoom` : échelle courante rapportée à celle de la vue d'ensemble.
 */
export function libelleSelonTaille(
  niveau: keyof typeof SEUIL_LIBELLE_PX,
  rayonPx: number,
  zoom: number,
): boolean {
  if (niveau === 'compte') return true
  if (zoom < ZOOM_DETAIL) return false
  return rayonPx >= SEUIL_LIBELLE_PX[niveau]
}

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
 * Grille de rectangles (cases de `cote` px) : « ce rectangle touche-t-il un
 * rectangle posé ? » sans tout parcourir (des centaines de lunes à l'écran).
 */
export class GrilleRects {
  private cases = new Map<number, number[]>()
  private rects: Rect[] = []
  private ids: number[] = []
  constructor(private cote = 64) {}
  private cle = (cx: number, cy: number) => cx * 100003 + cy
  ajouter(r: Rect, id = -1): void {
    const k = this.rects.length
    this.rects.push(r)
    this.ids.push(id)
    const c = this.cote
    for (let cx = Math.floor(r.x / c); cx <= Math.floor((r.x + r.l) / c); cx++)
      for (
        let cy = Math.floor(r.y / c);
        cy <= Math.floor((r.y + r.h) / c);
        cy++
      ) {
        const cle = this.cle(cx, cy)
        const l = this.cases.get(cle)
        if (l) l.push(k)
        else this.cases.set(cle, [k])
      }
  }
  /** Vrai si `r` chevauche un rectangle posé (sauf celui d'identifiant `sauf`). */
  touche(r: Rect, sauf = -2): boolean {
    const c = this.cote
    for (let cx = Math.floor(r.x / c); cx <= Math.floor((r.x + r.l) / c); cx++)
      for (
        let cy = Math.floor(r.y / c);
        cy <= Math.floor((r.y + r.h) / c);
        cy++
      ) {
        const l = this.cases.get(this.cle(cx, cy))
        if (!l) continue
        for (const k of l)
          if (this.ids[k] !== sauf && seChevauchent(this.rects[k], r))
            return true
      }
    return false
  }
}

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
 * d'ensemble). Toujours > 0 : tout est dessiné.
 */
export function opacite(
  sys: SystemeDepenses,
  i: number,
  foyer: number,
): number {
  const a = sys.astres[i]
  const f = foyer >= 0 ? foyerDe(sys, foyer) : null
  if (a.niveau === 'fournisseur') {
    if (!f) return OPACITE_LUNE
    if (a.soleil !== f.soleil) return OPACITE_ATTENUEE * OPACITE_LUNE
    return f.planete < 0 || a.parent === f.planete
      ? 1
      : OPACITE_SOEUR * OPACITE_LUNE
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
