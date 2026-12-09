import type { SystemeDepenses } from '#/lib/facturation/systemeDepenses.ts'

/*
 * Contrat commun aux deux rendus de la galaxie des dépenses (three.js et plan
 * en Canvas 2D) et petites aides partagées. Aucun import de three ici : ce
 * module est chargé avec la page.
 */

export interface MesureRendu {
  /** Images par seconde mesurées sur la dernière fenêtre de 2 s. */
  fps: number
  /** Halo lumineux plein écran (bloom) actif. */
  bloom: boolean
  /** Temps de construction de la scène (ms). */
  constructionMs: number
}

export interface VueGalaxieProps {
  systeme: SystemeDepenses
  /** Index de l'astre choisi, -1 pour aucun. */
  selection: number
  /** Les orbites tournent (faux : pause ou mouvement réduit demandé). */
  mouvement: boolean
  /** Compteur : chaque incrément ramène la vue d'ensemble. */
  vueEnsemble: number
  onSelection: (index: number) => void
  /** Survol : index (-1 = rien) et position du pointeur dans le conteneur. */
  onSurvol: (index: number, x: number, y: number) => void
  /** Le rendu ne peut pas continuer (WebGL absent ou perdu). */
  onEchec?: (raison: string) => void
  onMesure?: (mesure: MesureRendu) => void
}

/** Nombre maximal de libellés posés sur la scène. */
export const LIBELLES_MAX = 20
/** Rayon minimal d'un astre pour le survol (px), même minuscule à l'écran. */
export const RAYON_SURVOL_MIN_PX = 7

/** Rectangle occupé par un libellé (pour éviter les chevauchements). */
export interface Rect {
  x: number
  y: number
  l: number
  h: number
}

export const seChevauchent = (a: Rect, b: Rect) =>
  a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.h && b.y < a.y + a.h

/** Le mouvement réduit est-il demandé par le système ? */
export function mouvementReduit(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** WebGL est-il disponible sur ce poste ? (contexte d'essai rendu aussitôt) */
export function webglDisponible(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const c = document.createElement('canvas')
    const gl =
      (c.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (c.getContext('webgl') as WebGLRenderingContext | null)
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

/** Compteur d'images par fenêtres de 2 s. */
export function compteurImages(surFenetre: (fps: number) => void) {
  let debut = 0
  let images = 0
  return {
    image(now: number) {
      if (!debut) debut = now
      images++
      const ecoule = now - debut
      if (ecoule >= 2000) {
        surFenetre((images * 1000) / ecoule)
        debut = now
        images = 0
      }
    },
    /** La boucle s'est arrêtée : la fenêtre en cours ne compte pas. */
    remettre() {
      debut = 0
      images = 0
    },
  }
}

/** Couleur hexadécimale `#rrggbb` → [r, g, b] en 0..1 (sRGB). */
export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
