import { describe, expect, it } from 'vitest'

import {
  estAddition,
  formatMontant,
  lireMontant,
  montantsDes,
} from '#/lib/facturation/montant.ts'
import { stampLines } from '#/lib/facturation/stampLayout.ts'
import type { StampData } from '#/lib/facturation/types.ts'

describe('lireMontant', () => {
  it.each([
    ['142,50', 142.5],
    ['142.50', 142.5],
    ['142', 142],
    ['1 234,56', 1234.56],
    ['1 234,56 €', 1234.56],
    ['1.234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['1.234.567', 1234567],
    ['-12,30', -12.3],
    [',50', 0.5],
  ])('%s → %s', (saisie, attendu) => {
    expect(lireMontant(saisie)).toBe(attendu)
  })
  it('additionne les lignes de la facture', () => {
    expect(lireMontant('120 + 45,50 + 7')).toBe(172.5)
    expect(lireMontant('0,10+0,20')).toBe(0.3)
  })
  it('rend null pour une saisie vide ou illisible', () => {
    for (const s of [
      '',
      '   ',
      undefined,
      'abc',
      '12,3,4',
      '12 +',
      '+',
      '.',
      '1x',
    ])
      expect(lireMontant(s)).toBeNull()
  })
})

describe('estAddition', () => {
  it('reconnaît plusieurs lignes', () => {
    expect(estAddition('120 + 45')).toBe(true)
    expect(estAddition('120')).toBe(false)
    expect(estAddition('120 +')).toBe(false)
  })
})

describe('formatMontant', () => {
  it('écrit à la française, insécable ordinaire (lisible par la police du PDF)', () => {
    expect(formatMontant(1234.5)).toBe('1 234,50 €')
    expect(formatMontant(0)).toBe('0,00 €')
    expect(formatMontant(-12.3)).toBe('-12,30 €')
    expect(formatMontant(1234567.891)).toBe('1 234 567,89 €')
  })
})

describe('montantsDes', () => {
  it('ne compte que les codes retenus au montant lisible', () => {
    const r = montantsDes(['A', 'B', 'C'], {
      A: '100',
      B: 'abc',
      C: '20 + 0,50',
      D: '999',
    })
    expect(r).toEqual({ parCode: { A: 100, C: 20.5 }, total: 120.5, nb: 2 })
  })
})

describe('tampon avec montants', () => {
  const base: StampData = {
    codes: ['FMELECoooo', 'FMGAZooooo'],
    comptes: {},
    comment: '',
    invoiceDate: '',
    processedDate: '',
    scale: 1,
  }
  it('pose le montant à droite de chaque imputation et un total', () => {
    const lignes = stampLines({
      ...base,
      montants: { FMELECoooo: 100, FMGAZooooo: 20.5 },
    })
    expect(lignes.map((l) => [l.text, l.right])).toEqual([
      ['FMELECoooo', '100,00 €'],
      ['FMGAZooooo', '20,50 €'],
      ['Total HT', '120,50 €'],
    ])
  })
  it('pas de total pour un seul montant, rien sans montant', () => {
    expect(
      stampLines({ ...base, montants: { FMELECoooo: 100 } }).map((l) => l.text),
    ).toEqual(['FMELECoooo', 'FMGAZooooo'])
    expect(stampLines(base).some((l) => l.right)).toBe(false)
  })
})
