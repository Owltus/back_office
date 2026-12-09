import { describe, expect, it, vi } from 'vitest'
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from 'pdf-lib'

import {
  DEPOLI_MARGE_SIGMAS,
  boitesGauss,
  decalageRendu,
  flouGaussien,
  obtenirDepoli,
  planDepoli,
} from '#/lib/facturation/depoli.ts'
import type { ImageDepoli, RenduDepoli } from '#/lib/facturation/depoli.ts'
import { buildStampedPdf, contourArrondi } from '#/lib/facturation/stamp.ts'
import { STAMP_FLOU_PT, stampBoxSize } from '#/lib/facturation/stampLayout.ts'
import type { StampData } from '#/lib/facturation/types.ts'

const STAMP: StampData = {
  codes: ['FMELECoooo'],
  comptes: {},
  invoiceDate: '2026-09-20',
  processedDate: '2026-09-28',
  scale: 1,
}

/** PNG 1 × 1 valide (pdf-lib le décode vraiment). */
const PNG_1PX = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

describe('planDepoli', () => {
  it('150 ppp, marge de 3 écarts types, écart type en pixels', () => {
    const p = planDepoli({ x: 300, y: 600, w: 236, h: 100 })!
    const r = 150 / 72
    expect(p.pxParPt).toBeCloseTo(r)
    expect(p.largeurPx).toBe(Math.ceil(236 * r))
    expect(p.hauteurPx).toBe(Math.ceil(100 * r))
    expect(p.sigmaPx).toBeCloseTo(STAMP_FLOU_PT * r)
    expect(p.margePx).toBe(Math.ceil(DEPOLI_MARGE_SIGMAS * STAMP_FLOU_PT * r))
  })

  it("l'image commence au coin haut-gauche et couvre tout le cartouche", () => {
    const z = { x: 300, y: 600, w: 236.3, h: 100.7 }
    const p = planDepoli(z)!
    expect(p.pose.x).toBe(z.x)
    expect(p.pose.y + p.pose.h).toBeCloseTo(z.y + z.h)
    expect(p.pose.w).toBeGreaterThanOrEqual(z.w)
    expect(p.pose.h).toBeGreaterThanOrEqual(z.h)
    // Moins d'un pixel de plus.
    expect(p.pose.w - z.w).toBeLessThan(1 / p.pxParPt)
    expect(p.pose.h - z.h).toBeLessThan(1 / p.pxParPt)
  })

  it('réduit la résolution au plafond de pixels', () => {
    const p = planDepoli({ x: 0, y: 0, w: 590, h: 400 }, 2, 150, 100_000)!
    const total = (p.largeurPx + 2 * p.margePx) * (p.hauteurPx + 2 * p.margePx)
    expect(p.pxParPt).toBeLessThan(150 / 72)
    expect(total).toBeLessThan(100_000 * 1.02)
  })

  it('zone vide : rien', () => {
    expect(planDepoli({ x: 0, y: 0, w: 0, h: 10 })).toBeNull()
  })
})

describe('decalageRendu', () => {
  it('page sans décalage : coin haut-gauche moins la marge', () => {
    const zone = { x: 100, y: 700, w: 200, h: 80 }
    const p = planDepoli(zone)!
    const d = decalageRendu([0, 0, 595, 842], zone, p)
    expect(d.x).toBeCloseTo(100 * p.pxParPt - p.margePx)
    expect(d.y).toBeCloseTo((842 - 780) * p.pxParPt - p.margePx)
  })

  it('CropBox décalée : compensée', () => {
    const zone = { x: 100, y: 700, w: 200, h: 80 }
    const p = planDepoli(zone)!
    const d = decalageRendu([20, 30, 615, 872], zone, p)
    expect(d.x).toBeCloseTo((100 - 20) * p.pxParPt - p.margePx)
    expect(d.y).toBeCloseTo((872 - 780) * p.pxParPt - p.margePx)
  })
})

describe('boitesGauss', () => {
  it('trois boîtes impaires dont la variance approche σ²', () => {
    const sigma = 4.17
    const b = boitesGauss(sigma)
    expect(b).toHaveLength(3)
    for (const w of b) expect(w % 2).toBe(1)
    const variance = b.reduce((s, w) => s + (w * w - 1) / 12, 0)
    expect(Math.abs(Math.sqrt(variance) - sigma)).toBeLessThan(0.5)
  })
})

describe('flouGaussien', () => {
  it('étale une impulsion avec un écart type proche de σ, sans perdre de matière', () => {
    const w = 81
    const h = 1
    const c = 40
    // Ligne d'un pixel : seul le sens horizontal compte. Impulsion au centre.
    const img = new Uint8ClampedArray(w * 4)
    img[c * 4] = 255
    const grand = new Float64Array(w)
    flouGaussien(img, w, h, 3)
    let somme = 0
    let moment2 = 0
    for (let i = 0; i < w; i++) {
      grand[i] = img[i * 4]
      somme += grand[i]
      moment2 += grand[i] * (i - c) ** 2
    }
    expect(Math.abs(somme - 255)).toBeLessThan(20)
    expect(Math.sqrt(moment2 / somme)).toBeGreaterThan(2.3)
    expect(Math.sqrt(moment2 / somme)).toBeLessThan(3.7)
    expect(img[c * 4]).toBeLessThan(255)
  })

  it('une image unie reste unie', () => {
    const data = new Uint8ClampedArray(10 * 10 * 4).fill(200)
    flouGaussien(data, 10, 10, 2)
    expect(data.every((v) => v === 200)).toBe(true)
  })
})

describe('obtenirDepoli', () => {
  const zone = { x: 0, y: 0, w: 10, h: 10 }
  const image: ImageDepoli = { octets: PNG_1PX, format: 'png', pose: zone }

  it("rend l'image quand le rendu réussit", async () => {
    const rendu: RenduDepoli = async () => image
    expect(await obtenirDepoli(rendu, new Uint8Array(), 0, zone)).toBe(image)
  })

  it('échec : null, sans lever', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rendu: RenduDepoli = () => Promise.reject(new Error('scan illisible'))
    expect(await obtenirDepoli(rendu, new Uint8Array(), 0, zone)).toBeNull()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('délai dépassé : null, et le rendu est prévenu (signal)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let signal: AbortSignal | null = null
    const rendu: RenduDepoli = (_o, _p, _z, s) => {
      signal = s
      return new Promise(() => {})
    }
    expect(await obtenirDepoli(rendu, new Uint8Array(), 0, zone, 20)).toBeNull()
    expect(signal!.aborted).toBe(true)
    warn.mockRestore()
  })
})

/** Contenu décodé de toutes les pages du document. */
function contenu(doc: PDFDocument): string {
  const page = doc.getPages()[0]
  const contents = page.node.Contents()
  const refs: unknown[] = []
  if (contents && 'asArray' in contents) refs.push(...contents.asArray())
  else refs.push(page.node.get(PDFName.of('Contents')))
  return refs
    .map((r) => {
      const s = r instanceof PDFRef ? doc.context.lookup(r) : r
      if (!(s instanceof PDFRawStream)) return ''
      return new TextDecoder().decode(decodePDFRawStream(s).decode())
    })
    .join('\n')
}

function images(doc: PDFDocument): number {
  const res = doc.getPages()[0].node.Resources()
  const xo = res?.lookupMaybe(PDFName.of('XObject'), PDFDict)
  if (!xo) return 0
  return xo
    .keys()
    .filter(
      (k) =>
        xo.lookup(k) instanceof PDFRawStream &&
        (xo.lookup(k) as PDFRawStream).dict.get(PDFName.of('Subtype')) ===
          PDFName.of('Image'),
    ).length
}

describe('buildStampedPdf — dessous flouté', () => {
  async function source(): Promise<Uint8Array> {
    const doc = await PDFDocument.create()
    doc.addPage([595, 842])
    return doc.save()
  }

  it("pose l'image floutée, découpée, dans le calque, AVANT le voile", async () => {
    const vues: Array<{ page: number; zone: unknown }> = []
    const rendu: RenduDepoli = async (_o, page, zone) => {
      vues.push({ page, zone })
      return { octets: PNG_1PX, format: 'png', pose: zone }
    }
    const pos = { page: 0, x: 100, y: 50 }
    const out = await PDFDocument.load(
      await buildStampedPdf(await source(), STAMP, pos, { depoli: rendu }),
    )
    expect(images(out)).toBe(1)
    // La zone demandée = le cartouche, en espace utilisateur (origine en bas).
    const box = stampBoxSize(STAMP)
    expect(vues).toEqual([
      {
        page: 0,
        zone: { x: 100, y: 842 - 50 - box.height, w: box.width, h: box.height },
      },
    ])
    const ops = contenu(out)
    const bdc = ops.indexOf('BDC')
    const decoupe = ops.indexOf('W\nn')
    const dessin = ops.indexOf(' Do')
    const voile = ops.indexOf('gs', dessin)
    expect(bdc).toBeGreaterThanOrEqual(0)
    expect(decoupe).toBeGreaterThan(bdc)
    expect(dessin).toBeGreaterThan(decoupe)
    expect(voile).toBeGreaterThan(dessin)
  })

  it('rendu en échec : le tampon part avec le voile seul', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rendu: RenduDepoli = () => Promise.reject(new Error('illisible'))
    const out = await PDFDocument.load(
      await buildStampedPdf(await source(), STAMP, null, { depoli: rendu }),
    )
    expect(images(out)).toBe(0)
    expect(out.getPageCount()).toBe(1)
    warn.mockRestore()
  })

  it('image illisible : voile seul, sans échec', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rendu: RenduDepoli = async (_o, _p, zone) => ({
      octets: new Uint8Array([1, 2, 3]),
      format: 'png',
      pose: zone,
    })
    const out = await PDFDocument.load(
      await buildStampedPdf(await source(), STAMP, null, { depoli: rendu }),
    )
    expect(images(out)).toBe(0)
    warn.mockRestore()
  })
})

describe('contourArrondi', () => {
  it('ferme un contour qui reste dans la boîte', () => {
    const ops = contourArrondi(10, 20, 100, 50, 7).map((o) => o.toString())
    expect(ops[0]).toBe('17 70 m')
    expect(ops.at(-1)).toBe('h')
    const nombres = ops
      .join(' ')
      .split(/\s+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n))
    // Abscisses et ordonnées alternées : toutes dans [10, 110] × [20, 70].
    for (let i = 0; i < nombres.length; i += 2) {
      expect(nombres[i]).toBeGreaterThanOrEqual(10)
      expect(nombres[i]).toBeLessThanOrEqual(110)
      expect(nombres[i + 1]).toBeGreaterThanOrEqual(20)
      expect(nombres[i + 1]).toBeLessThanOrEqual(70)
    }
  })
})
