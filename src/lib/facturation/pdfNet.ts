import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

import { MAX_PDF_BYTES, ouvrirPdf } from '#/lib/facturation/extract.ts'
import type { PlanPage } from '#/lib/facturation/renduNet.ts'

/*
 * Documents pdf.js du rendu net de l'aperçu (voir renduNet.ts). Un document
 * par fichier, ouvert une fois (cache par `File`), compté par ses utilisateurs
 * et détruit (worker libéré) un moment après le dernier départ : revenir sur
 * une facture juste quittée ne relit pas le fichier. Le fichier est lu par
 * `file.arrayBuffer()`, jamais par `fetch()` (la CSP de prod refuse `blob:`).
 *
 * Importé dynamiquement par StampPreview : pdf.js reste hors du bundle principal.
 */

interface Entree {
  doc: Promise<PDFDocumentProxy>
  detruire: () => Promise<void>
  refs: number
  minuterie: ReturnType<typeof setTimeout> | null
}

const documents = new WeakMap<File, Entree>()
/** Délai avant de libérer un document que plus personne n'affiche (ms). */
const DELAI_LIBERATION = 30_000

/** Prend le document d'un fichier ; `liberer` le rend (une fois). */
export function prendreDocument(file: File): {
  doc: Promise<PDFDocumentProxy>
  liberer: () => void
} {
  let e = documents.get(file)
  if (!e) {
    if (file.size > MAX_PDF_BYTES) {
      return {
        doc: Promise.reject(new Error('PDF trop volumineux')),
        liberer: () => {},
      }
    }
    let tache: ReturnType<typeof ouvrirPdf> | null = null
    const doc = file.arrayBuffer().then((buf) => {
      tache = ouvrirPdf(new Uint8Array(buf))
      return tache.promise
    })
    const entree: Entree = {
      doc,
      refs: 0,
      minuterie: null,
      detruire: async () => {
        documents.delete(file)
        await doc.catch(() => {})
        await tache?.destroy()
      },
    }
    // Un fichier illisible ne reste pas en cache : un nouvel essai repart de zéro.
    doc.catch(() => documents.delete(file))
    documents.set(file, entree)
    e = entree
  }
  const ent = e
  ent.refs++
  if (ent.minuterie) {
    clearTimeout(ent.minuterie)
    ent.minuterie = null
  }
  let rendu = false
  return {
    doc: ent.doc,
    liberer: () => {
      if (rendu) return
      rendu = true
      ent.refs--
      if (ent.refs > 0) return
      ent.minuterie = setTimeout(() => {
        if (ent.refs === 0) void ent.detruire()
      }, DELAI_LIBERATION)
    },
  }
}

/** Rendu en cours : la tâche (annulable) et le canvas qu'elle remplit. */
export interface RenduEnCours {
  promesse: Promise<HTMLCanvasElement>
  annuler: () => void
}

/**
 * Dessine la zone d'un plan sur un NOUVEAU canvas (l'ancien reste affiché
 * jusqu'au bout). `annuler` arrête pdf.js (`RenderTask.cancel()`) ; la
 * promesse est alors rejetée.
 */
export function dessinerZone(
  doc: PDFDocumentProxy,
  plan: PlanPage,
): RenduEnCours {
  let tache: RenderTask | null = null
  const etat = { annule: false }
  const promesse = (async () => {
    const page = await doc.getPage(plan.page + 1)
    if (etat.annule) throw new Error('annulé')
    const viewport = page.getViewport({ scale: plan.echelle })
    const canvas = document.createElement('canvas')
    canvas.width = plan.largeurPx
    canvas.height = plan.hauteurPx
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas 2D indisponible')
    tache = page.render({
      canvas,
      canvasContext: ctx,
      viewport,
      // Seule la zone du plan tombe dans le canvas.
      transform: [1, 0, 0, 1, -plan.decalageX, -plan.decalageY],
    })
    try {
      await tache.promise
    } catch (err) {
      canvas.width = 0
      canvas.height = 0
      throw err
    }
    return canvas
  })()
  return {
    promesse,
    annuler: () => {
      etat.annule = true
      tache?.cancel()
    },
  }
}

/** Une annulation voulue (pas une erreur à journaliser). */
export function estAnnulation(err: unknown): boolean {
  return (
    (err instanceof Error &&
      (err.name === 'RenderingCancelledException' ||
        err.message === 'annulé')) ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: string }).name === 'RenderingCancelledException')
  )
}
