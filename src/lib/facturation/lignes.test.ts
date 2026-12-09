import { describe, expect, it } from 'vitest'

import {
  fragmentsOcr,
  lignesDe,
  preparerFragments,
  regrouperEnLignes,
} from '#/lib/facturation/lignes.ts'
import type { BlocOcr } from '#/lib/facturation/lignes.ts'
import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

const f = (
  texte: string,
  x: number,
  y = 100,
  w = texte.length * 5,
  h = 10,
): Fragment => ({ texte, x, y, w, h })

describe('preparerFragments', () => {
  it('rend les mêmes fragments, dans le même ordre, sans interlettrage', () => {
    const fr = [f('Lot bravolin', 0), f('3', 200), f('12,50', 260), f('€', 300)]
    expect(preparerFragments(fr)).toEqual(fr)
  })
  it('recolle un fragment interlettré « O m b r e l u n e »', () => {
    const [g] = preparerFragments([f('b r a v o l i n', 10, 100, 42)])
    expect(g).toMatchObject({
      texte: 'bravolin',
      x: 10,
      w: 42,
      interlettre: true,
    })
  })
  it('laisse « d u », « H T » (deux lettres) et une phrase ordinaire', () => {
    const fr = [f('d u', 0), f('H T', 50), f('à la carte', 100)]
    expect(preparerFragments(fr).map((g) => g.texte)).toEqual([
      'd u',
      'H T',
      'à la carte',
    ])
  })
  it('recolle des caractères isolés presque collés, jamais au-delà d’une espace', () => {
    // h = 10 : écart 1 (0,1 h) recollé ; écart 3 (0,3 h, une espace de mot) non.
    const fr = [
      f('L', 0, 100, 5),
      f('o', 6, 100, 5),
      f('t', 12, 100, 5),
      f('x', 20, 100, 5),
    ]
    expect(preparerFragments(fr).map((g) => g.texte)).toEqual(['Lot', 'x'])
  })
  it('ne recolle pas deux lettres de deux lignes', () => {
    const fr = [f('a', 0, 100, 5), f('b', 6, 130, 5)]
    expect(preparerFragments(fr).map((g) => g.texte)).toEqual(['a', 'b'])
  })
  it('écarte fragments vides ou sans taille', () => {
    expect(preparerFragments([f(' ', 0), { ...f('a', 0), w: 0 }])).toEqual([])
  })
})

describe('regrouperEnLignes', () => {
  it('par hauteur en natif, de haut en bas puis de gauche à droite', () => {
    const l = regrouperEnLignes([
      f('b', 50, 100),
      f('c', 0, 130),
      f('a', 0, 102),
    ])
    expect(l.map((x) => x.map((g) => g.texte))).toEqual([['a', 'b'], ['c']])
  })
  it('suit les lignes de Tesseract en OCR, même penchées', () => {
    // Ligne 0 penchée : son dernier mot est plus bas que le premier de la ligne 1.
    const fr: Fragment[] = [
      { ...f('a', 0, 100), ligne: 0 },
      { ...f('b', 300, 109), ligne: 0 },
      { ...f('c', 0, 106), ligne: 1 },
    ]
    expect(regrouperEnLignes(fr).map((x) => x.map((g) => g.texte))).toEqual([
      ['a', 'b'],
      ['c'],
    ])
    // Sans l'info de ligne, la hauteur les mélange : c'est ce qui est réparé.
    const sans = fr.map(({ ligne: _, ...g }) => g)
    expect(
      regrouperEnLignes(sans).map((x) => x.map((g) => g.texte)),
    ).not.toEqual([['a', 'b'], ['c']])
  })
})

describe('lignesDe', () => {
  it('donne texte, boîte et mots (boîte au prorata des caractères)', () => {
    const [l] = lignesDe([f('Lot bravolin', 0, 100, 60), f('12,50', 200)])
    expect(l.texte).toBe('Lot bravolin 12,50')
    expect(l.mots.map((m) => m.texte)).toEqual(['Lot', 'bravolin', '12,50'])
    expect(l.mots[1].x).toBeCloseTo(20)
    expect(l.mots[1].w).toBeCloseTo(40)
    expect([l.x, l.w, l.y, l.h]).toEqual([0, 225, 100, 10])
  })
  it('recolle les lettres d’une ligne interlettrée', () => {
    const [l] = lignesDe([
      f('L o t', 0, 100, 15),
      f('b r a v o l i n', 21, 100, 42),
    ])
    expect(l.texte).toBe('Lot bravolin')
  })
  it('garde la confiance OCR des mots', () => {
    const [l] = lignesDe([{ ...f('Lot', 0), ligne: 0, confiance: 42 }])
    expect(l.mots[0].confiance).toBe(42)
  })
})

describe('fragmentsOcr', () => {
  it('numérote les lignes de Tesseract, garde la confiance, ramène en points', () => {
    const mot = (text: string, x0: number, confidence?: number) => ({
      text,
      bbox: { x0, y0: 20, x1: x0 + 10, y1: 40 },
      confidence,
    })
    const blocs: BlocOcr[] = [
      {
        paragraphs: [
          { lines: [{ words: [mot('a', 0, 91)] }, { words: [mot('b', 0)] }] },
        ],
      },
      { paragraphs: [{ lines: [{ words: [mot('c', 20, 55)] }] }] },
    ]
    const fr = fragmentsOcr(blocs, 2)
    expect(fr.map((g) => [g.texte, g.ligne, g.confiance])).toEqual([
      ['a', 0, 91],
      ['b', 1, undefined],
      ['c', 2, 55],
    ])
    expect(fr[2]).toMatchObject({ x: 10, y: 10, w: 5, h: 10 })
    expect(fragmentsOcr(null, 2)).toEqual([])
  })
})
