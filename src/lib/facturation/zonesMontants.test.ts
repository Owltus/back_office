import { describe, expect, it } from 'vitest'

import {
  basculerZone,
  couleurImputation,
  imputationActive,
  surlignagesDe,
  zonesMontants,
} from '#/lib/facturation/zonesMontants.ts'
import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

const f = (texte: string, x: number, y = 100, h = 10): Fragment => ({
  texte,
  x,
  y,
  w: texte.length * 5,
  h,
})

const valeurs = (fr: Fragment[]) => zonesMontants(fr).map((z) => z.valeur)

describe('zonesMontants', () => {
  it('trouve un montant dans un morceau de texte, avec sa boîte', () => {
    // « Total HT 142,50 EUR » : 19 caractères, le montant commence au 10e.
    const [z] = zonesMontants([f('Total HT 142,50 EUR', 0)])
    expect(z.valeur).toBe(142.5)
    expect(z.texte).toBe('142,50')
    expect(z.x).toBeCloseTo(45)
    expect(z.w).toBeCloseTo(30)
    expect([z.y, z.h]).toEqual([100, 10])
  })
  it('recolle un montant coupé en deux mots proches (OCR)', () => {
    const z = zonesMontants([f('1', 0), f('234,56', 8)])
    expect(z.map((m) => m.valeur)).toEqual([1234.56])
    expect(z[0].x).toBe(0)
    expect(z[0].w).toBeCloseTo(38)
  })
  it('ne recolle jamais deux colonnes éloignées (quantité puis prix)', () => {
    expect(valeurs([f('3', 0), f('125,00', 60)])).toEqual([125])
  })
  it('range les fragments par ligne, même dans le désordre', () => {
    const fr = [f('20,00', 0, 200), f('10,00', 0, 100), f('30,00', 50, 100)]
    expect(valeurs(fr)).toEqual([10, 30, 20])
  })
  it('lit les écritures françaises et anglaises', () => {
    expect(
      valeurs([
        f('1.234,56', 0, 0),
        f('1,234.56', 0, 20),
        f('1\u00A0234,56 €', 0, 40),
        f('-12,30', 0, 60),
      ]),
    ).toEqual([1234.56, 1234.56, 1234.56, -12.3])
  })
  it('ignore dates, quantités, numéros et pourcentages sans deux décimales', () => {
    expect(
      valeurs([
        f('Date 01/12/2026', 0, 0),
        f('12.12.26', 0, 20),
        f('Qté 3', 0, 40),
        f('Facture 5521', 0, 60),
        f('TVA 20 %', 0, 80),
        f('1,2345', 0, 100),
      ]),
    ).toEqual([])
  })
  it('écarte les fragments vides ou sans taille', () => {
    expect(
      zonesMontants([{ texte: '12,00', x: 0, y: 0, w: 0, h: 10 }, f(' ', 0)]),
    ).toEqual([])
  })
})

describe('basculerZone', () => {
  const vide = { montants: {}, choix: {} }
  it('ajoute le montant cliqué à l’imputation active', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:2', 42.5, 'A')
    expect(e.montants).toEqual({ A: '100,00 + 42,50' })
    expect(e.choix).toEqual({ '0:1': 'A', '0:2': 'A' })
  })
  it('un second clic retire le montant', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:2', 42.5, 'A')
    e = basculerZone(e, '0:1', 100, 'A')
    expect(e).toEqual({ montants: { A: '42,50' }, choix: { '0:2': 'A' } })
  })
  it('passe un montant d’une imputation à l’autre', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:1', 100, 'B')
    expect(e).toEqual({
      montants: { A: '', B: '100,00' },
      choix: { '0:1': 'B' },
    })
  })
  it('s’ajoute à ce qui a été tapé à la main, et retire le bon terme', () => {
    let e = basculerZone({ montants: { A: '7' }, choix: {} }, '1:0', 12, 'A')
    expect(e.montants.A).toBe('7 + 12,00')
    e = basculerZone(e, '1:0', 12, 'A')
    expect(e.montants.A).toBe('7')
  })
  it('un terme effacé à la main entre-temps : la zone se libère sans rien casser', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = { ...e, montants: { A: '55' } }
    e = basculerZone(e, '0:1', 100, 'A')
    expect(e).toEqual({ montants: { A: '55' }, choix: {} })
  })
})

describe('imputationActive', () => {
  it('celle choisie, si elle est encore retenue', () => {
    expect(imputationActive({ codes: ['A', 'B'], imputationActive: 'B' })).toBe(
      'B',
    )
  })
  it('sinon la première ; null sans imputation', () => {
    expect(imputationActive({ codes: ['A', 'B'], imputationActive: 'Z' })).toBe(
      'A',
    )
    expect(imputationActive({ codes: ['A'] })).toBe('A')
    expect(imputationActive({ codes: [] })).toBeNull()
  })
})

describe('surlignagesDe', () => {
  const zone = { x: 10, y: 20, w: 30, h: 8, valeur: 42, texte: '42,00' }
  it('rend chaque montant cliqué avec la couleur de son imputation', () => {
    const s = surlignagesDe({
      codes: ['A', 'B'],
      choixMontants: { '0:0': 'B' },
      previews: [{ montants: [zone] }],
    })
    expect(s).toEqual([
      {
        page: 0,
        x: 10,
        y: 20,
        w: 30,
        h: 8,
        couleur: couleurImputation(['A', 'B'], 'B'),
      },
    ])
  })
  it('ignore une imputation retirée ou une zone disparue', () => {
    expect(
      surlignagesDe({
        codes: ['A'],
        choixMontants: { '0:0': 'Z', '0:5': 'A', '3:0': 'A' },
        previews: [{ montants: [zone] }],
      }),
    ).toEqual([])
  })
})
