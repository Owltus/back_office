import type { PDFDocumentProxy } from 'pdfjs-dist'
import { log } from '#/lib/log.ts'
import { STAMP_FLOU_PT } from '#/lib/facturation/stampLayout.ts'

/*
 * Dessous FLOUTÉ du cartouche dans le PDF tamponné (« dépoli »), fidèle à
 * l'écran (décision utilisateur du 2026-12-09, étape 4 du plan
 * `facturation-seance-tampon-2026-12-09`).
 *
 * À l'écran, le cartouche est un `backdrop-filter: blur(STAMP_FLOU_PT × échelle
 * px)` sur une page affichée à `échelle` px CSS par point PDF : le flou vaut donc
 * STAMP_FLOU_PT POINTS PDF d'écart type (le `blur()` CSS est un gaussien dont le
 * rayon est l'écart type), quel que soit le zoom. Dans le PDF : pdf.js rend la
 * zone de la page sous le cartouche à DEPOLI_PPP (150 ppp, soit
 * 150 / 72 ≈ 2,08 pixels par point), plus une marge de 3 écarts types (sans
 * elle, le bord du cartouche mélangerait du vide : bords clairs), le flou y est
 * appliqué avec un écart type de STAMP_FLOU_PT × pixels par point (≈ 4,2 px),
 * puis seule la zone du cartouche (sans la marge) est rendue en JPEG. stamp.ts
 * la pose sous le voile blanc, découpée selon le contour arrondi.
 *
 * Coordonnées : tout est dans l'ESPACE UTILISATEUR de la page (celui de
 * pdf-lib, origine en bas à gauche, sans rotation). pdf.js rend donc la page
 * avec `rotation: 0` : l'image se pose telle quelle, même sur une page tournée,
 * et le décalage de la CropBox (`page.view`) est compensé par `decalageRendu`.
 *
 * pdf.js n'est chargé que par import() dynamique (via extract.ts). La partie
 * géométrique et le flou de repli sont PURS et testés ; le rendu canvas est
 * injectable (`RenduDepoli`) : hors navigateur, stamp.ts s'en passe.
 */

/** Rectangle en points PDF, espace utilisateur (origine en bas à gauche). */
export interface ZonePdf {
  x: number
  y: number
  w: number
  h: number
}

/** Résolution du rendu flouté (points par pouce). Le contenu est flou : plus
 *  serait du poids sans gain visible. */
export const DEPOLI_PPP = 150
/** Plafond de pixels du rendu (marge comprise) : un tampon agrandi au maximum
 *  reste borné. */
export const DEPOLI_PLAFOND_PIXELS = 1_500_000
/** Marge rendue autour du cartouche, en écarts types du flou. */
export const DEPOLI_MARGE_SIGMAS = 3
/** Délai au-delà duquel le tampon part avec le voile seul (ms). */
export const DEPOLI_DELAI_MS = 3000
/** Qualité JPEG de l'image floutée. */
export const DEPOLI_QUALITE_JPEG = 0.85

/** Ce qu'il faut rendre pour un cartouche. */
export interface PlanDepoli {
  /** Pixels par point PDF. */
  pxParPt: number
  /** Taille de l'image finale (le cartouche), en pixels. */
  largeurPx: number
  hauteurPx: number
  /** Marge rendue de chaque côté, en pixels. */
  margePx: number
  /** Écart type du flou, en pixels. */
  sigmaPx: number
  /** Emplacement exact de l'image dans la page, en points (espace utilisateur).
   *  Commence au coin haut-gauche du cartouche ; peut le dépasser de moins d'un
   *  pixel à droite et en bas (arrondi), ce que la découpe masque. */
  pose: ZonePdf
}

/**
 * Géométrie du rendu : résolution (DEPOLI_PPP, réduite si le plafond de pixels
 * l'exige), tailles entières en pixels, écart type en pixels. Null si la zone
 * est vide.
 */
export function planDepoli(
  zone: ZonePdf,
  flouPt = STAMP_FLOU_PT,
  ppp = DEPOLI_PPP,
  plafond = DEPOLI_PLAFOND_PIXELS,
): PlanDepoli | null {
  if (!(zone.w > 0) || !(zone.h > 0) || !(ppp > 0) || !(plafond > 0))
    return null
  const margePt = DEPOLI_MARGE_SIGMAS * Math.max(0, flouPt)
  const aire = (zone.w + 2 * margePt) * (zone.h + 2 * margePt)
  const r = Math.min(ppp / 72, Math.sqrt(plafond / aire))
  const largeurPx = Math.max(1, Math.ceil(zone.w * r))
  const hauteurPx = Math.max(1, Math.ceil(zone.h * r))
  return {
    pxParPt: r,
    largeurPx,
    hauteurPx,
    margePx: Math.ceil(margePt * r),
    sigmaPx: Math.max(0, flouPt) * r,
    pose: {
      x: zone.x,
      y: zone.y + zone.h - hauteurPx / r,
      w: largeurPx / r,
      h: hauteurPx / r,
    },
  }
}

/**
 * Décalage (en pixels) à donner à pdf.js pour que le canvas commence au coin
 * haut-gauche de la zone rendue (cartouche + marge). Viewport à `rotation: 0`
 * d'échelle r sur la boîte `view` = [x0, y0, x1, y1] : un point (x, y) de
 * l'espace utilisateur tombe en ((x − x0) × r, (y1 − y) × r).
 */
export function decalageRendu(
  view: readonly number[],
  zone: ZonePdf,
  plan: PlanDepoli,
): { x: number; y: number } {
  const r = plan.pxParPt
  const xMin = Math.min(view[0], view[2])
  const yMax = Math.max(view[1], view[3])
  return {
    x: (zone.x - xMin) * r - plan.margePx,
    y: (yMax - (zone.y + zone.h)) * r - plan.margePx,
  }
}

/**
 * Tailles des trois flous en boîte successifs qui approchent un gaussien
 * d'écart type `sigma` (méthode de W. Jarosz / P. Kovesi). Rend des LARGEURS
 * impaires.
 */
export function boitesGauss(sigma: number, n = 3): number[] {
  if (!(sigma > 0)) return Array.from({ length: n }, () => 1)
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1)
  let wl = Math.floor(wIdeal)
  if (wl % 2 === 0) wl--
  const wu = wl + 2
  const mIdeal =
    (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4)
  const m = Math.round(mIdeal)
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu))
}

/** Un flou en boîte horizontal (sens 'h') ou vertical, bords prolongés. */
function passeBoite(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  w: number,
  h: number,
  rayon: number,
  sens: 'h' | 'v',
): void {
  const longueur = sens === 'h' ? w : h
  const lignes = sens === 'h' ? h : w
  const pas = sens === 'h' ? 4 : w * 4
  const largeur = 2 * rayon + 1
  for (let l = 0; l < lignes; l++) {
    const base = sens === 'h' ? l * w * 4 : l * 4
    for (let c = 0; c < 4; c++) {
      const at = (i: number) =>
        src[base + Math.max(0, Math.min(longueur - 1, i)) * pas + c]
      let somme = 0
      for (let i = -rayon; i <= rayon; i++) somme += at(i)
      for (let i = 0; i < longueur; i++) {
        dst[base + i * pas + c] = Math.round(somme / largeur)
        somme += at(i + rayon + 1) - at(i - rayon)
      }
    }
  }
}

/**
 * Flou gaussien approché (trois boîtes) d'une image RGBA, en place. Repli des
 * navigateurs sans `CanvasRenderingContext2D.filter` (Safari avant la 18).
 */
export function flouGaussien(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sigma: number,
): void {
  if (!(sigma > 0) || w <= 0 || h <= 0) return
  const tampon = new Uint8ClampedArray(data.length)
  for (const largeur of boitesGauss(sigma)) {
    const rayon = (largeur - 1) / 2
    if (rayon <= 0) continue
    passeBoite(data, tampon, w, h, rayon, 'h')
    passeBoite(tampon, data, w, h, rayon, 'v')
  }
}

/** Image floutée prête à poser dans le PDF. */
export interface ImageDepoli {
  octets: Uint8Array
  format: 'jpg' | 'png'
  /** Emplacement de l'image (points, espace utilisateur). */
  pose: ZonePdf
}

/** Rend l'image floutée sous `zone` de la page `page` (0 = première) du PDF
 *  `octets`. `signal` annule le travail en cours (délai dépassé). */
export type RenduDepoli = (
  octets: Uint8Array,
  page: number,
  zone: ZonePdf,
  signal: AbortSignal,
) => Promise<ImageDepoli | null>

/**
 * Lance le rendu borné par un délai. Échec, délai dépassé ou rien à rendre :
 * null (le tampon part avec le voile seul), journalisé, jamais levé.
 */
export async function obtenirDepoli(
  rendu: RenduDepoli,
  octets: Uint8Array,
  page: number,
  zone: ZonePdf,
  delaiMs = DEPOLI_DELAI_MS,
): Promise<ImageDepoli | null> {
  const controle = new AbortController()
  let minuterie: ReturnType<typeof setTimeout> | undefined
  const delai = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => {
      controle.abort()
      rejeter(new Error(`rendu du dépoli au-delà de ${delaiMs} ms`))
    }, delaiMs)
  })
  try {
    return await Promise.race([
      rendu(octets, page, zone, controle.signal),
      delai,
    ])
  } catch (err) {
    log.warn('facturation', 'tampon sans flou (voile seul)', err)
    return null
  } finally {
    clearTimeout(minuterie)
  }
}

/** `ctx.filter` réellement géré ? (Une simple affectation sur un navigateur qui
 *  ne le gère pas crée une propriété ordinaire : on lit le prototype.) */
function filtreCanvasGere(): boolean {
  return (
    typeof CanvasRenderingContext2D !== 'undefined' &&
    'filter' in CanvasRenderingContext2D.prototype
  )
}

function versBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resoudre, rejeter) =>
    canvas.toBlob(
      (b) => (b ? resoudre(b) : rejeter(new Error('toBlob a échoué'))),
      'image/jpeg',
      DEPOLI_QUALITE_JPEG,
    ),
  )
}

/**
 * Rendu réel, navigateur : pdf.js (import dynamique) → canvas → flou → JPEG.
 * JPEG et non PNG : le contenu flouté, sans transparence (fond blanc posé
 * d'abord), y pèse plusieurs fois moins.
 */
/** Document pdf.js à rendre, et ce qu'il faut faire après (fermer, ou rendre
 *  au cache de l'aperçu). */
interface SourceDepoli {
  doc: Promise<PDFDocumentProxy>
  fermer: () => Promise<void> | void
}

async function rendreDepuis(
  ouvrir: () => Promise<SourceDepoli>,
  page: number,
  zone: ZonePdf,
  signal: AbortSignal,
): Promise<ImageDepoli | null> {
  const plan = planDepoli(zone)
  if (!plan) return null
  // Relu par une fonction : l'abandon arrive pendant les attentes.
  const abandonne = () => signal.aborted
  if (abandonne()) return null
  const tache = await ouvrir()
  const surAbandon = () => void tache.fermer()
  signal.addEventListener('abort', surAbandon)
  const source = document.createElement('canvas')
  const sortie = document.createElement('canvas')
  try {
    const doc = await tache.doc
    const p = await doc.getPage(page + 1)
    const viewport = p.getViewport({ scale: plan.pxParPt, rotation: 0 })
    const { x: dx, y: dy } = decalageRendu(p.view, zone, plan)
    source.width = plan.largeurPx + 2 * plan.margePx
    source.height = plan.hauteurPx + 2 * plan.margePx
    const ctxSource = source.getContext('2d')
    if (!ctxSource) throw new Error('canvas 2D indisponible')
    await p.render({
      canvas: source,
      canvasContext: ctxSource,
      viewport,
      background: 'white',
      transform: [1, 0, 0, 1, -dx, -dy],
    }).promise
    if (abandonne()) return null

    sortie.width = plan.largeurPx
    sortie.height = plan.hauteurPx
    const ctx = sortie.getContext('2d')
    if (!ctx) throw new Error('canvas 2D indisponible')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, sortie.width, sortie.height)
    if (filtreCanvasGere()) {
      ctx.filter = `blur(${plan.sigmaPx}px)`
      ctx.drawImage(source, -plan.margePx, -plan.margePx)
      ctx.filter = 'none'
    } else {
      const img = ctxSource.getImageData(0, 0, source.width, source.height)
      flouGaussien(img.data, source.width, source.height, plan.sigmaPx)
      ctxSource.putImageData(img, 0, 0)
      ctx.drawImage(source, -plan.margePx, -plan.margePx)
    }
    const blob = await versBlob(sortie)
    if (abandonne()) return null
    return {
      octets: new Uint8Array(await blob.arrayBuffer()),
      format: 'jpg',
      pose: plan.pose,
    }
  } finally {
    signal.removeEventListener('abort', surAbandon)
    source.width = 0
    sortie.width = 0
    await tache.fermer()
  }
}

/** Rendu depuis les octets du PDF : pdf.js relit tout le fichier. */
export const rendreDepoli: RenduDepoli = (octets, page, zone, signal) =>
  rendreDepuis(
    async () => {
      const { ouvrirPdf } = await import('#/lib/facturation/extract.ts')
      // pdf.js TRANSFÈRE le tampon au worker : on lui en donne une copie.
      const tache = ouvrirPdf(octets.slice())
      return { doc: tache.promise, fermer: () => tache.destroy() }
    },
    page,
    zone,
    signal,
  )

/** Rendu depuis le document DÉJÀ ouvert pour l'aperçu de cette facture
 *  (cache de pdfNet.ts) : pas de relecture du fichier au moment du tampon
 *  (relecture adverse : jusqu'à 3 s de plus par tampon pendant d'autres
 *  lectures). */
export function rendreDepoliFichier(file: File): RenduDepoli {
  return (_octets, page, zone, signal) =>
    rendreDepuis(
      async () => {
        const { prendreDocument } = await import('#/lib/facturation/pdfNet.ts')
        const pris = prendreDocument(file)
        return { doc: pris.doc, fermer: pris.liberer }
      },
      page,
      zone,
      signal,
    )
}
