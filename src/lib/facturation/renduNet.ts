import type { PageBox } from '#/lib/facturation/grid.ts'

/*
 * Rendu NET de l'aperçu, logique PURE (méthode des lecteurs de PDF).
 *
 * L'aperçu de base est une image JPEG rendue une fois à `PREVIEW_RASTER_SCALE`
 * (≈ 108 ppp) : zoomée, elle devient floue. Par-dessus, page par page, on
 * redessine depuis le vrai PDF la seule zone VISIBLE (plus une marge), à la
 * densité de l'écran. Ce module calcule QUOI dessiner : la zone de chaque page,
 * en points PDF (elle suit donc le zoom sans recalcul, juste étirée), le nombre
 * de pixels du canvas, et l'échelle de rendu. Le budget total de pixels est
 * borné : jamais une page entière à 400 % × densité en mémoire.
 */

/** Rectangle (x, y, largeur, hauteur). */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Budget de pixels de TOUS les calques nets réunis (≈ 48 Mo en RGBA). */
export const PLAFOND_PIXELS_NET = 12_000_000
/** Marge rendue autour de la vue, en fraction de sa taille : un petit
 *  défilement reste net sans attendre. */
export const MARGE_VUE_NET = 0.25
/** Attente après le dernier zoom ou défilement avant de redessiner (ms). */
export const DELAI_RENDU_NET = 120

/** Ce qu'il faut dessiner pour une page. */
export interface PlanPage {
  page: number
  /** Zone dessinée, en points PDF (origine en haut à gauche de la page). */
  zone: Rect
  /** Partie réellement à l'écran (sans la marge), en points PDF. */
  visible: Rect
  /** Taille du canvas, en pixels. */
  largeurPx: number
  hauteurPx: number
  /** Échelle de rendu pdf.js : points PDF → pixels du canvas. */
  echelle: number
  /** Décalage du canvas dans la page rendue à `echelle` (pixels). */
  decalageX: number
  decalageY: number
}

/** Intersection de deux rectangles (null si vide). */
export function intersection(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  if (x1 <= x0 || y1 <= y0) return null
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Partie visible d'une page, en px CSS relatifs au coin de la page (marge
 * comprise, bornée à la page). `vue` est en px du contenu de la grille.
 */
export function zoneVisiblePage(
  box: PageBox,
  vue: Rect,
  marge = MARGE_VUE_NET,
): Rect | null {
  const mx = vue.w * marge
  const my = vue.h * marge
  const elargie = {
    x: vue.x - mx,
    y: vue.y - my,
    w: vue.w + 2 * mx,
    h: vue.h + 2 * my,
  }
  const i = intersection(elargie, {
    x: box.left,
    y: box.top,
    w: box.w,
    h: box.h,
  })
  if (!i) return null
  return { x: i.x - box.left, y: i.y - box.top, w: i.w, h: i.h }
}

/**
 * Plans de rendu des pages visibles. `scale` = points PDF → px CSS (grille
 * zoomée), `dpr` = densité de l'écran, `rasterImage` = échelle de l'image de
 * fond (points → pixels). Vide quand l'image suffit déjà (elle a au moins
 * autant de pixels par px CSS que l'écran) ou quand rien n'est visible.
 */
export function planifierRenduNet(
  boxes: PageBox[],
  vue: Rect,
  scale: number,
  dpr: number,
  rasterImage: number,
  plafond = PLAFOND_PIXELS_NET,
  marge = MARGE_VUE_NET,
): PlanPage[] {
  if (!(scale > 0) || !(dpr > 0) || vue.w <= 0 || vue.h <= 0) return []
  // Pixels de l'image de fond par px CSS : si l'écran n'en demande pas plus,
  // l'image est déjà aussi nette que l'écran.
  if (rasterImage / scale >= dpr) return []
  const zones = boxes
    .map((b, page) => ({
      page,
      z: zoneVisiblePage(b, vue, marge),
      v: zoneVisiblePage(b, vue, 0),
    }))
    .filter((v): v is { page: number; z: Rect; v: Rect | null } => v.z !== null)
  if (zones.length === 0) return []
  const aire = zones.reduce((s, v) => s + v.z.w * v.z.h, 0)
  // Pixels du canvas par px CSS : la densité, réduite si le budget l'exige.
  const r = Math.min(dpr, Math.sqrt(plafond / aire))
  // Plus grossier que l'image de fond : aucun gain, on ne dessine rien.
  if (r <= rasterImage / scale) return []
  const echelle = scale * r
  return zones.map(({ page, z, v }) => {
    // Bords alignés sur des pixels entiers du rendu : aucun demi-pixel, le
    // calque tombe exactement sur la page.
    const x0 = Math.floor(z.x * r)
    const y0 = Math.floor(z.y * r)
    const x1 = Math.ceil((z.x + z.w) * r)
    const y1 = Math.ceil((z.y + z.h) * r)
    return {
      page,
      zone: {
        x: x0 / echelle,
        y: y0 / echelle,
        w: (x1 - x0) / echelle,
        h: (y1 - y0) / echelle,
      },
      visible: v
        ? { x: v.x / scale, y: v.y / scale, w: v.w / scale, h: v.h / scale }
        : { x: 0, y: 0, w: 0, h: 0 },
      largeurPx: x1 - x0,
      hauteurPx: y1 - y0,
      echelle,
      decalageX: x0,
      decalageY: y0,
    }
  })
}

/**
 * Le calque déjà dessiné suffit-il ? Même échelle de rendu et sa zone contient
 * toute la partie à l'écran du nouveau plan : un petit défilement dans la marge
 * ne redessine rien.
 */
export function calqueSuffit(
  ancien: PlanPage | undefined,
  plan: PlanPage,
): boolean {
  if (!ancien || ancien.page !== plan.page) return false
  if (Math.abs(ancien.echelle - plan.echelle) > 1e-9 * plan.echelle)
    return false
  const a = ancien.zone
  const v = plan.visible
  const eps = 1e-6
  return (
    v.x >= a.x - eps &&
    v.y >= a.y - eps &&
    v.x + v.w <= a.x + a.w + eps &&
    v.y + v.h <= a.y + a.h + eps
  )
}
