import { describe, expect, it } from 'vitest'

import { raisonBlocageTampon } from '#/lib/facturation/atelier.ts'
import { sommesEnDouble } from '#/lib/facturation/imputations.ts'
import type { PagePreview } from '#/lib/facturation/types.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import type { ZoneMontant } from '#/lib/facturation/zonesMontants.ts'

const zone = (valeur: number, y: number, texte: string) =>
  ({
    x: 400,
    y,
    w: 40,
    h: 10,
    valeur,
    texte: String(valeur),
    designation: {
      texte,
      mots: countTokens(texte),
      boite: { x: 50, y, w: 300, h: 10 },
      claire: true,
    },
  }) satisfies ZoneMontant

// 0:0 jus 27,24 · 0:1 chips 3,28 · 0:2 salade 6,20 · 0:3 tomate 6,20 · 0:4 total HT 42,92
const previews: PagePreview[] = [
  {
    dataUrl: '',
    width: 595,
    height: 842,
    montants: [
      zone(27.24, 100, 'Jus pomme fruits rouges'),
      zone(3.28, 120, 'Chips banane'),
      zone(6.2, 140, 'Salade premium'),
      zone(6.2, 160, 'Tomate cerise'),
      zone(42.92, 200, 'Total HT'),
    ],
  },
]

describe('une somme, une imputation', () => {
  it('une ligne cliquée dans une imputation et tapée dans une autre : en double', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD', 'PDJ'],
        montants: { FOOD: '27,24 + 3,28', PDJ: '3,28' },
        choixMontants: { '0:0': 'FOOD', '0:1': 'FOOD' },
      }),
    ).toEqual([{ valeur: 3.28, codes: ['FOOD', 'PDJ'] }])
  })

  it('deux produits au même prix, un dans chaque imputation : permis', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD', 'PDJ'],
        montants: { FOOD: '6,20', PDJ: '6,20' },
        choixMontants: { '0:2': 'FOOD', '0:3': 'PDJ' },
      }),
    ).toEqual([])
  })

  it('tapée sans clic alors que sa ligne est libre : permis', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD', 'PDJ'],
        montants: { FOOD: '27,24', PDJ: '3,28' },
        choixMontants: { '0:0': 'FOOD' },
      }),
    ).toEqual([])
  })

  it('le total HT tapé dans une imputation alors qu’une autre a des lignes : en double', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD', 'PDJ'],
        montants: { FOOD: '42,92', PDJ: '3,28' },
        choixMontants: { '0:1': 'PDJ' },
      }),
    ).toEqual([{ valeur: 42.92, codes: ['FOOD', 'PDJ'] }])
  })

  it('cliquée et tapée en plus dans la même imputation : en double aussi', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD', 'PDJ'],
        montants: { FOOD: '3,28 + 3,28', PDJ: '27,24' },
        choixMontants: { '0:1': 'FOOD', '0:0': 'PDJ' },
      }),
    ).toEqual([{ valeur: 3.28, codes: ['FOOD'] }])
  })

  it('une seule imputation : jamais', () => {
    expect(
      sommesEnDouble({
        previews,
        codes: ['FOOD'],
        montants: { FOOD: '3,28 + 3,28' },
        choixMontants: { '0:1': 'FOOD' },
      }),
    ).toEqual([])
  })

  it('le tampon est refusé, avec la somme et les deux imputations', () => {
    const raison = raisonBlocageTampon({
      supplierName: 'Le Fourgon',
      siren: '',
      previews,
      codes: ['FOOD', 'PDJ'],
      comptes: { FOOD: '60710000', PDJ: '60710000' },
      montants: { FOOD: '27,24 + 3,28', PDJ: '3,28' },
      choixMontants: { '0:0': 'FOOD', '0:1': 'FOOD' },
    })
    expect(raison).toMatch(
      /^3,28.€ est compté deux fois \(.+ et .+\)\. Une somme ne va qu’à une imputation/,
    )
  })
})
