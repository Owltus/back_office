import { describe, expect, it } from 'vitest'

import { etatAppris, preparerCorrection } from '#/lib/facturation/correction.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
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

const previews: PagePreview[] = [
  {
    dataUrl: '',
    width: 595,
    height: 842,
    montants: [
      zone(12.4, 100, 'Biere blonde pression fut'),
      zone(30, 140, 'Pomme golden categorie un'),
      zone(8.1, 160, 'Tomate cerise barquette'),
      zone(50.5, 200, 'Total HT'),
    ],
  },
]

const ligne = (texte: string, code: string, montant: number) => ({
  code,
  montant,
  mots: countTokens(texte),
  claire: true,
  provenance: 'clique',
})

describe('corriger une facture déjà apprise', () => {
  it('rouverte dans l’état appris : imputations, comptes, lignes surlignées', () => {
    const p = preparerCorrection(
      { previews, comptes: {} },
      {
        codes: ['ALCOOL', 'FOOD'],
        comptes: { ALCOOL: '6071', FOOD: '6072' },
        montants: { ALCOOL: 12.4, FOOD: 38.1 },
        lignes: [
          ligne('Biere blonde pression fut', 'ALCOOL', 12.4),
          ligne('Pomme golden categorie un', 'FOOD', 30),
          ligne('Tomate cerise barquette', 'FOOD', 8.1),
        ],
      },
    )
    expect(p.correction).toBe(true)
    expect(p.userEdited).toBe(true)
    expect(p.codes).toEqual(['FOOD', 'ALCOOL'])
    expect(p.comptes).toEqual({ ALCOOL: '6071', FOOD: '6072' })
    expect(lireMontant(p.montants?.ALCOOL)).toBe(12.4)
    expect(lireMontant(p.montants?.FOOD)).toBeCloseTo(38.1)
    // Chaque ligne cliquée est de nouveau surlignée à son imputation.
    expect(Object.values(p.choixMontants ?? {}).sort()).toEqual([
      'ALCOOL',
      'FOOD',
      'FOOD',
    ])
  })

  it('une imputation sans ligne reprend son montant appris ; une seule imputation aussi', () => {
    const p = preparerCorrection(
      { previews, comptes: { DIVERS: '6000' } },
      {
        codes: ['DIVERS'],
        comptes: {},
        montants: { DIVERS: 50.5 },
        lignes: [],
      },
    )
    expect(p.codes).toEqual(['DIVERS'])
    expect(p.comptes).toEqual({ DIVERS: '6000' })
    expect(lireMontant(p.montants?.DIVERS)).toBe(50.5)
    expect(p.choixMontants).toEqual({})
  })

  it('doublon au dépôt : l’état appris sans correction, lignes cliquées surlignées même à une imputation', () => {
    const p = etatAppris(
      { previews, comptes: {} },
      {
        codes: ['FOOD'],
        comptes: { FOOD: '6072' },
        montants: { FOOD: 38.1 },
        lignes: [
          ligne('Pomme golden categorie un', 'FOOD', 30),
          ligne('Tomate cerise barquette', 'FOOD', 8.1),
        ],
      },
    )
    expect(p.correction).toBeUndefined()
    expect(p.codes).toEqual(['FOOD'])
    expect(lireMontant(p.montants?.FOOD)).toBeCloseTo(38.1)
    expect(Object.values(p.choixMontants ?? {})).toEqual(['FOOD', 'FOOD'])
  })

  it('une imputation en plus d’un même code (autre compte) est gardée', () => {
    const p = preparerCorrection(
      { previews, comptes: {} },
      {
        codes: ['FOOD'],
        comptes: { FOOD: '6072', 'FOOD#2': '6073' },
        montants: { FOOD: 30, 'FOOD#2': 8.1 },
        lignes: null,
      },
    )
    expect(p.codes).toEqual(['FOOD', 'FOOD#2'])
    expect(p.comptes).toEqual({ FOOD: '6072', 'FOOD#2': '6073' })
    expect(lireMontant(p.montants?.['FOOD#2'])).toBeCloseTo(8.1)
  })
})
