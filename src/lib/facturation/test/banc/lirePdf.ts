import { fileURLToPath } from 'node:url'

import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

/*
 * Lecture d'un PDF par le VRAI pdf.js, en Node (build `legacy`, sans worker : pdf.js
 * bascule tout seul sur son « faux worker » dans le même fil). Réservé aux tests et au
 * banc : `extract.ts` reste le module du navigateur.
 *
 * `lirePdf` reproduit EXACTEMENT ce que fait `extract.ts` :
 *  - `texte` = `readNativeText` (les morceaux de chaque page joints par une espace,
 *    une ligne par page, le tout rogné) ;
 *  - `fragments` = `fragmentsNatifs` (positions en points, origine en haut à gauche,
 *    morceaux vides écartés) — ce que l'étape 2 (désignation par ligne) réutilisera.
 */

/** Polices standard de pdf.js (sinon un avertissement par document, sans effet sur le texte). */
const POLICES = fileURLToPath(
  new URL(
    '../../../../../node_modules/pdfjs-dist/standard_fonts/',
    import.meta.url,
  ),
).replaceAll('\\', '/') // pdf.js exige des « / », même sous Windows

export interface PdfLu {
  texte: string
  pages: { largeur: number; hauteur: number; fragments: Fragment[] }[]
}

export async function lirePdf(octets: Uint8Array): Promise<PdfLu> {
  // pdf.js détache le tampon qu'on lui donne : on lui passe une copie.
  const task = pdfjs.getDocument({
    data: new Uint8Array(octets),
    standardFontDataUrl: POLICES,
    disableFontFace: true,
    verbosity: 0,
  })
  const pdf = await task.promise
  try {
    let texte = ''
    const pages: PdfLu['pages'] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      // readNativeText
      texte +=
        content.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n'
      // fragmentsNatifs
      const viewport = page.getViewport({ scale: 1 })
      const fragments: Fragment[] = []
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const t = pdfjs.Util.transform(viewport.transform, it.transform)
        const h = Math.hypot(t[2], t[3])
        fragments.push({ texte: it.str, x: t[4], y: t[5] - h, w: it.width, h })
      }
      pages.push({
        largeur: viewport.width,
        hauteur: viewport.height,
        fragments,
      })
    }
    return { texte: texte.trim(), pages }
  } finally {
    await task.destroy()
  }
}
