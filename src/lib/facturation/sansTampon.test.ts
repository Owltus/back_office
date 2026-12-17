import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'

import { hashText } from '#/lib/facturation/hash.ts'
import { nomSansTampon, retirerTampon } from '#/lib/facturation/sansTampon.ts'
import { buildStampedPdf } from '#/lib/facturation/stamp.ts'
import { lirePdf } from '#/lib/facturation/test/banc/lirePdf.ts'
import type { StampData } from '#/lib/facturation/types.ts'

const STAMP: StampData = {
  codes: ['ZZALCoooo', 'ZZFOODooo'],
  comptes: {},
  montants: { ZZALCoooo: 12.5, ZZFOODooo: 40 },
  invoiceDate: '2026-12-10',
  processedDate: '2026-12-17',
  scale: 1,
  couleurs: { ZZALCoooo: 'jaune', ZZFOODooo: 'vert' },
  surlignages: [
    { page: 0, x: 100, y: 200, w: 40, h: 10, couleur: 'jaune' },
    { page: 1, x: 100, y: 300, w: 40, h: 10, couleur: 'vert' },
  ] as StampData['surlignages'],
}

/** Facture de deux pages, avec un calque à elle. */
async function facture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const f = await doc.embedFont(StandardFonts.Helvetica)
  for (const lignes of [
    ['Facture 42', 'Biere blonde 12,50'],
    ['Tomates 40,00', 'Total HT 52,50'],
  ]) {
    const p = doc.addPage([595, 842])
    lignes.forEach((t, i) =>
      p.drawText(t, { x: 50, y: 780 - i * 20, size: 11, font: f }),
    )
  }
  const ocg = doc.context.register(
    doc.context.obj({ Type: 'OCG', Name: PDFString.of('Existant') }),
  )
  doc.catalog.set(
    PDFName.of('OCProperties'),
    doc.context.obj({ OCGs: [ocg], D: doc.context.obj({ ON: [ocg] }) }),
  )
  return doc.save()
}

const calques = async (octets: Uint8Array) => {
  const doc = await PDFDocument.load(octets)
  const ocgs = doc.catalog
    .lookup(PDFName.of('OCProperties'), PDFDict)
    .lookup(PDFName.of('OCGs'), PDFArray)
  return ocgs
    .asArray()
    .map((r) =>
      (
        doc.context.lookup(r, PDFDict).lookup(PDFName.of('Name')) as PDFString
      ).decodeText(),
    )
}

describe('tampon retiré d’un PDF tamponné par l’app', () => {
  it('le texte redevient exactement celui de la facture d’origine (même empreinte)', async () => {
    const origine = await facture()
    const tamponne = await buildStampedPdf(origine, STAMP)
    const avant = await lirePdf(origine)
    expect((await lirePdf(tamponne)).texte).not.toBe(avant.texte)
    const net = await retirerTampon(tamponne)
    expect(net).not.toBeNull()
    const apres = await lirePdf(net!)
    expect(apres.texte).toBe(avant.texte)
    expect(await hashText(apres.texte)).toBe(await hashText(avant.texte))
  })

  it('surlignages retirés sur toutes les pages, calque « Tampon » retiré, les autres gardés', async () => {
    const tamponne = await buildStampedPdf(await facture(), STAMP)
    expect(await calques(tamponne)).toEqual(['Existant', 'Tampon'])
    const net = (await retirerTampon(tamponne))!
    expect(await calques(net)).toEqual(['Existant'])
    const doc = await PDFDocument.load(net)
    for (const p of doc.getPages()) {
      const c = p.node.get(PDFName.of('Contents'))
      // Un seul flux : celui d'origine (plus de q / Q / ajouts).
      expect(c instanceof PDFArray ? c.size() : 1).toBe(1)
    }
  })

  it('retamponner le PDF nettoyé puis le nettoyer redonne encore l’origine', async () => {
    const origine = await facture()
    const une = (await retirerTampon(await buildStampedPdf(origine, STAMP)))!
    const deux = (await retirerTampon(await buildStampedPdf(une, STAMP)))!
    expect((await lirePdf(deux)).texte).toBe((await lirePdf(origine)).texte)
  })

  it('un PDF retouché par un autre outil, sans calque « Tampon », est gardé tel quel', async () => {
    const doc = await PDFDocument.load(await facture())
    doc.getPages()[0].drawText('Annotation', { x: 50, y: 50, size: 9 })
    expect(await retirerTampon(await doc.save())).toBeNull()
  })

  it('une page qui n’a pas la forme [q, origine, Q, ajouts] est gardée telle quelle', async () => {
    const doc = await PDFDocument.load(
      await buildStampedPdf(await facture(), STAMP),
    )
    const p0 = doc.getPages()[0].node
    const flux = (p0.get(PDFName.of('Contents')) as PDFArray).asArray()
    // Un autre flux à la place du « q » d'ouverture.
    p0.set(PDFName.of('Contents'), doc.context.obj([flux[3], ...flux.slice(1)]))
    const net = await retirerTampon(await doc.save())
    const c = (await PDFDocument.load(net!))
      .getPages()[0]
      .node.get(PDFName.of('Contents'))
    expect(c instanceof PDFArray ? c.size() : 1).toBe(flux.length)
  })

  it('un PDF jamais tamponné est gardé tel quel', async () => {
    expect(await retirerTampon(await facture())).toBeNull()
    expect(await retirerTampon(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('nom du fichier d’origine', () => {
    expect(nomSansTampon('1000022391-tampon.pdf')).toBe('1000022391.pdf')
    expect(nomSansTampon('IN-26-E7-008391-tampon EUROFINS.pdf')).toBe(
      'IN-26-E7-008391 EUROFINS.pdf',
    )
    expect(nomSansTampon('Facture 42.pdf')).toBe('Facture 42.pdf')
  })
})
