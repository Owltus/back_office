import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

import {
  OCR_CHAR_THRESHOLD,
  PREVIEW_RASTER_SCALE,
} from '#/lib/facturation/constants.ts'
import type { ExtractResult, PagePreview } from '#/lib/facturation/types.ts'
import { zonesMontants } from '#/lib/facturation/zonesMontants.ts'
import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

/*
 * Lecture d'un PDF, 100 % navigateur. Deux chemins, choisis automatiquement :
 *
 *  1. PDF « natif » (couche texte) → extraction directe via pdf.js. Rapide, fiable.
 *  2. PDF « scanné » (peu ou pas de texte) → chaque page est rendue sur un
 *     <canvas> puis passée à Tesseract (OCR, français). Plus lourd et plus lent.
 *
 * La méthode est décidée D'ABORD (densité de la couche texte), puis chaque page
 * n'est rasterisée QU'UNE fois : le même canvas sert à l'aperçu ET, si besoin, à
 * l'OCR. tesseract.js n'est chargé (import dynamique) que si l'OCR est requis.
 *
 * Ce module lui-même est importé dynamiquement par le board → pdf.js reste hors
 * du bundle principal.
 */

/** Bornes d'entrée (audit 2026-09-06) : un PDF tiers ne doit pas pouvoir geler l'onglet. */
export const MAX_PDF_BYTES = 25 * 1024 * 1024
export const MAX_PDF_PAGES = 30

// pdf.js exige un worker ; Vite le résout en URL servie depuis node_modules.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** Rend une page pdf.js sur un <canvas> à l'échelle donnée (null si pas de 2D). */
async function renderPageToCanvas(
  page: Awaited<ReturnType<pdfjs.PDFDocumentProxy['getPage']>>,
  scale: number,
): Promise<HTMLCanvasElement | null> {
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  return canvas
}

/** Concatène la couche texte de toutes les pages (chaîne vide si scan pur). */
async function readNativeText(pdf: pdfjs.PDFDocumentProxy): Promise<string> {
  let text = ''
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const line = content.items
      .map((it) => ('str' in it ? it.str : ''))
      .join(' ')
    text += line + '\n'
  }
  return text.trim()
}

type PdfPage = Awaited<ReturnType<pdfjs.PDFDocumentProxy['getPage']>>

/** Morceaux de texte d'une page native, en points (origine en haut à gauche). */
async function fragmentsNatifs(page: PdfPage): Promise<Fragment[]> {
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const out: Fragment[] = []
  for (const it of content.items) {
    if (!('str' in it) || !it.str.trim()) continue
    // Position dans le repère de la page affichée (rotation de page comprise).
    const t = pdfjs.Util.transform(viewport.transform, it.transform)
    const h = Math.hypot(t[2], t[3])
    out.push({ texte: it.str, x: t[4], y: t[5] - h, w: it.width, h })
  }
  return out
}

interface BoiteOcr {
  x0: number
  y0: number
  x1: number
  y1: number
}
interface BlocOcr {
  paragraphs: { lines: { words: { text: string; bbox: BoiteOcr }[] }[] }[]
}

/** Mots reconnus par l'OCR sur un canvas rendu à `echelle`, ramenés en points. */
function fragmentsOcr(blocs: BlocOcr[] | null, echelle: number): Fragment[] {
  const out: Fragment[] = []
  for (const b of blocs ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const w of l.words)
          out.push({
            texte: w.text,
            x: w.bbox.x0 / echelle,
            y: w.bbox.y0 / echelle,
            w: (w.bbox.x1 - w.bbox.x0) / echelle,
            h: (w.bbox.y1 - w.bbox.y0) / echelle,
          })
  return out
}

/**
 * Rasterise chaque page UNE seule fois → aperçus (dataURL + dimensions en points),
 * et, si `withOcr`, lit aussi le texte OCR depuis le même canvas.
 */
async function renderPages(
  pdf: pdfjs.PDFDocumentProxy,
  withOcr: boolean,
): Promise<{ previews: PagePreview[]; ocrText: string }> {
  const previews: PagePreview[] = []
  let ocrText = ''
  // Chemins LOCAUX : par défaut tesseract.js télécharge son worker, son moteur
  // WASM et son modèle de langue depuis le CDN jsdelivr au premier OCR, ce que
  // la CSP de vercel.json bloque (`script-src 'self'`). Les binaires sont copiés
  // depuis node_modules au build par scripts/prepare-tesseract.mjs ; le modèle
  // `fra` est versionné dans public/tesseract/lang/. `corePath` doit désigner un
  // RÉPERTOIRE : tesseract y choisit lui-même la variante selon le support SIMD.
  const worker = withOcr
    ? await import('tesseract.js').then((m) =>
        m.createWorker('fra', undefined, {
          workerPath: '/tesseract/worker.min.js',
          corePath: '/tesseract/',
          langPath: '/tesseract/lang',
        }),
      )
    : null
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const base = page.getViewport({ scale: 1 })
      const canvas = await renderPageToCanvas(page, PREVIEW_RASTER_SCALE)
      if (!canvas) continue
      // Montants cliquables : positions de la couche texte, ou des mots de l'OCR.
      // Best-effort : un échec ne prive que du clic, jamais de la facture.
      let fragments: Fragment[] = []
      if (worker) {
        const { data } = await worker.recognize(canvas, {}, { blocks: true })
        ocrText += data.text + '\n'
        fragments = fragmentsOcr(data.blocks, PREVIEW_RASTER_SCALE)
      } else {
        fragments = await fragmentsNatifs(page).catch(() => [])
      }
      previews.push({
        dataUrl: canvas.toDataURL('image/jpeg', 0.85),
        width: base.width,
        height: base.height,
        montants: zonesMontants(fragments),
      })
    }
  } finally {
    if (worker) await worker.terminate()
  }
  return { previews, ocrText: ocrText.trim() }
}

/**
 * Extrait le texte d'un fichier PDF. Retourne le texte, la méthode retenue
 * (`native` / `ocr`), le nombre de pages et les aperçus. Bascule sur l'OCR quand
 * la couche texte est trop maigre pour être exploitable (seuil par page).
 */
export async function extractPdf(file: File): Promise<ExtractResult> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('Fichier PDF trop volumineux (25 Mo maximum)')
  }
  const buf = await file.arrayBuffer()
  // Un PDF de fournisseur est une entrée TIERCE : pdfjs-dist >= 6.2.108
  // obligatoire (CVE-2026-16633, exécution de JS par PDF piégé) ; depuis la v5
  // pdf.js ne compile plus jamais de code (l'option isEvalSupported a disparu).
  // La CSP sans 'unsafe-eval' reste le second filet.
  const task = pdfjs.getDocument({ data: new Uint8Array(buf) })
  const pdf = await task.promise
  const pageCount = pdf.numPages
  if (pageCount > MAX_PDF_PAGES) {
    await task.destroy()
    throw new Error(`PDF trop long (${MAX_PDF_PAGES} pages maximum)`)
  }
  try {
    const native = await readNativeText(pdf)
    const density = native.replace(/\s+/g, '').length
    const useOcr = density < OCR_CHAR_THRESHOLD * pageCount

    const { previews, ocrText } = await renderPages(pdf, useOcr)
    return {
      text: useOcr ? ocrText : native,
      method: useOcr ? 'ocr' : 'native',
      pageCount,
      previews,
    }
  } finally {
    await task.destroy()
  }
}
