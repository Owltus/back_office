import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'

import {
  largeurGras,
  stampLines,
  STAMP_TAB_GAP,
} from '#/lib/facturation/stampLayout.ts'
import {
  COULEURS_IMPUTATION,
  couleurImputation,
} from '#/lib/facturation/zonesMontants.ts'

describe('tabulation du tampon', () => {
  it('mesure comme pdf-lib (Helvetica-Bold), donc même place à l’écran et sur le PDF', async () => {
    const doc = await PDFDocument.create()
    const f = await doc.embedFont(StandardFonts.HelveticaBold)
    let ascii = ''
    for (let c = 32; c < 127; c++) ascii += String.fromCharCode(c)
    // Lettre par lettre : `drawText` de pdf-lib n'applique pas le crénage, que
    // `widthOfTextAtSize` compte sur un mot entier.
    const dessine = (t: string) =>
      [...t].reduce((w, c) => w + f.widthOfTextAtSize(c, 10), 0)
    for (const t of [ascii, 'FMMATTECHo', 'FMNONOBLIo', 'WWWWiiii']) {
      expect(largeurGras(t, 10)).toBeCloseTo(dessine(t), 5)
    }
  })
  it('pose tous les comptes à la même tabulation, après le code le plus large', () => {
    const lignes = stampLines({
      codes: ['FMELECoooo', 'FMMATTECHo'],
      comptes: { FMELECoooo: '60612000', FMMATTECHo: '60630000' },
      comment: '',
      invoiceDate: '',
      processedDate: '',
      scale: 1,
    })
    const tab = largeurGras('FMMATTECHo', 10) + STAMP_TAB_GAP
    expect(lignes.map((l) => [l.text, l.col2, l.tab, l.code])).toEqual([
      ['FMELECoooo', '60612000', tab, 'FMELECoooo'],
      ['FMMATTECHo', '60630000', tab, 'FMMATTECHo'],
    ])
  })
})

describe('couleurImputation', () => {
  it('une couleur par rang, stable, et distincte pour les premières', () => {
    const codes = ['A', 'B', 'C']
    expect(couleurImputation(codes, 'A')).toBe(COULEURS_IMPUTATION[0])
    expect(couleurImputation(codes, 'C')).toBe(COULEURS_IMPUTATION[2])
    expect(new Set(codes.map((c) => couleurImputation(codes, c))).size).toBe(3)
  })
})
