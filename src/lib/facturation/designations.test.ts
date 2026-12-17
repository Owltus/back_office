import { describe, expect, it } from 'vitest'

import {
  corrigerDesignation,
  designationDe,
  dernierChoix,
  ligneSous,
  lignesApprises,
} from '#/lib/facturation/designations.ts'
import type { LignePdf } from '#/lib/facturation/lignes.ts'
import type { InvoiceRecord, PagePreview } from '#/lib/facturation/types.ts'
import type { ZoneMontant } from '#/lib/facturation/zonesMontants.ts'

const ligne = (texte: string, y: number, montant?: number): LignePdf => {
  const mots = texte.split(' ').map((t, i) => ({
    texte: t,
    x: 50 + i * 60,
    y,
    w: 50,
    h: 10,
  }))
  if (montant !== undefined)
    mots.push({ texte: String(montant), x: 400, y, w: 40, h: 10 })
  return { texte, x: 50, y, w: 390, h: 10, mots }
}

const zone = (
  valeur: number,
  y: number,
  texte: string,
  claire = true,
): ZoneMontant => ({
  x: 400,
  y,
  w: 40,
  h: 10,
  valeur,
  texte: String(valeur),
  designation: {
    texte,
    mots: { [texte.split(' ')[0].toLowerCase()]: 1 },
    boite: { x: 50, y, w: 300, h: 10 },
    claire,
    ...(!claire && { raison: 'un autre montant est à sa droite' }),
  },
})

const page: PagePreview = {
  dataUrl: '',
  width: 595,
  height: 842,
  lignes: [
    ligne('Peinture murale blanche', 100, 120),
    ligne('Rouleau laine', 120, 30),
    ligne('Livraison chantier Nantes', 140),
  ],
  montants: [
    zone(120, 100, 'Peinture murale blanche'),
    zone(30, 120, 'Rouleau laine', false),
  ],
}

const facture = (o: Partial<InvoiceRecord> = {}) => ({
  codes: ['A'],
  imputationActive: 'A',
  previews: [page],
  detection: null,
  montants: {},
  ...o,
})

describe('ligneSous / dernierChoix', () => {
  it('trouve la ligne sous le point', () => {
    expect(ligneSous(page.lignes!, 70, 125)).toBe(1)
    expect(ligneSous(page.lignes!, 70, 300)).toBe(-1)
  })
  it('le dernier montant cliqué pour une imputation', () => {
    expect(dernierChoix({ '0:0': 'A', '0:1': 'B', '0:2': 'A' }, 'A')).toBe(
      '0:2',
    )
    expect(dernierChoix({}, 'A')).toBeNull()
  })
})

describe('corrigerDesignation (D9)', () => {
  const r = facture({ choixMontants: { '0:1': 'A' } })
  it('une autre ligne remplace la désignation du dernier montant cliqué', () => {
    const corr = corrigerDesignation(r, 0, 70, 145)
    expect(corr).not.toBeNull()
    expect(corr!['0:1'].texte).toBe('Livraison chantier Nantes')
    const d = designationDe({ ...r, designationsCorrigees: corr! }, '0:1')
    expect(d?.claire).toBe(true)
    expect(d?.mots).toMatchObject({ livraison: 1, chantier: 1 })
  })
  it('les montants de la ligne ne sont pas des mots de désignation', () => {
    const corr = corrigerDesignation(r, 0, 70, 105)
    // Ligne 0 n'est la désignation d'aucun montant cliqué (seul 0:1 l'est).
    expect(corr!['0:1'].texte).toBe('Peinture murale blanche')
  })
  it('ne fait rien sur une ligne déjà désignation, hors ligne, autre page, sans clic', () => {
    expect(corrigerDesignation(r, 0, 70, 125)).toBeNull()
    expect(corrigerDesignation(r, 0, 70, 400)).toBeNull()
    expect(corrigerDesignation(r, 1, 70, 145)).toBeNull()
    expect(corrigerDesignation(facture(), 0, 70, 145)).toBeNull()
    expect(
      corrigerDesignation(
        { ...r, codes: [], imputationActive: undefined },
        0,
        70,
        145,
      ),
    ).toBeNull()
  })
})

describe('lignesApprises', () => {
  it('cliqué, tapé : une ligne par terme, avec sa provenance', () => {
    const lignes = lignesApprises(
      facture({
        codes: ['A', 'B'],
        montants: { A: '120,00 + 7,5', B: '30,00' },
        choixMontants: { '0:0': 'A', '0:1': 'B' },
      }),
    )
    expect(lignes).toEqual([
      {
        code: 'A',
        montant: 120,
        mots: { peinture: 1 },
        claire: true,
        provenance: 'clique',
      },
      { code: 'A', montant: 7.5, mots: {}, claire: false, provenance: 'tape' },
      {
        code: 'B',
        montant: 30,
        mots: { rouleau: 1 },
        claire: false,
        provenance: 'clique',
      },
    ])
  })
  it('un montant cliqué effacé à la main ne compte plus', () => {
    const lignes = lignesApprises(
      facture({ montants: { A: '9' }, choixMontants: { '0:0': 'A' } }),
    )
    expect(lignes).toEqual([
      { code: 'A', montant: 9, mots: {}, claire: false, provenance: 'tape' },
    ])
  })
  it('une désignation corrigée part claire', () => {
    const lignes = lignesApprises(
      facture({
        montants: { A: '30,00' },
        choixMontants: { '0:1': 'A' },
        designationsCorrigees: {
          '0:1': {
            texte: 'Livraison',
            mots: { livraison: 1 },
            boite: { x: 0, y: 0, w: 1, h: 1 },
          },
        },
      }),
    )
    expect(lignes[0]).toMatchObject({ claire: true, mots: { livraison: 1 } })
  })
  it('le total pré-rempli d’une facture à une imputation (D2)', () => {
    const lignes = lignesApprises(
      facture({
        previews: [
          {
            dataUrl: '',
            width: 1,
            height: 1,
            montants: [zone(88, 10, 'Total HT')],
          },
        ],
      }),
    )
    expect(lignes).toEqual([
      {
        code: 'A',
        montant: 88,
        mots: {},
        claire: false,
        provenance: 'facture',
      },
    ])
  })

  describe('facture à une imputation : lignes lues sans clic', () => {
    const pageLue: PagePreview = {
      dataUrl: '',
      width: 1,
      height: 1,
      montants: [
        zone(120, 100, 'Peinture murale blanche'),
        zone(30, 120, 'Rouleau laine', false),
        zone(150, 140, 'Total HT'),
        zone(165, 160, 'Net à payer TTC'),
        zone(15, 180, 'TVA 10 %'),
      ],
    }
    it('total pré-rempli + désignations claires, hors récapitulatifs', () => {
      const lignes = lignesApprises(facture({ previews: [pageLue] }))
      expect(lignes).toEqual([
        {
          code: 'A',
          montant: 150,
          mots: {},
          claire: false,
          provenance: 'facture',
        },
        {
          code: 'A',
          montant: 120,
          mots: { peinture: 1 },
          claire: true,
          provenance: 'facture',
        },
      ])
    })
    it('banc réel : ni mention légale ni montant plus grand que le total HT', () => {
      const page: PagePreview = {
        ...pageLue,
        montants: [
          zone(120, 100, 'Peinture murale blanche'),
          zone(13467, 110, 'SAS au capital de 13 467 € actions simplifiée'),
          zone(40, 115, 'Indemnité forfaitaire pour frais de recouvrement'),
          zone(9000, 118, 'Peinture façade entière'),
          zone(150, 140, 'Total HT'),
        ],
      }
      const lignes = lignesApprises(facture({ previews: [page] }))
      expect(lignes.filter((l) => l.claire).map((l) => l.montant)).toEqual([
        120,
      ])
    })
    it('un montant cliqué n’est pas repris deux fois', () => {
      const lignes = lignesApprises(
        facture({
          previews: [pageLue],
          montants: { A: '120,00' },
          choixMontants: { '0:0': 'A' },
        }),
      )
      expect(lignes.map((l) => l.provenance)).toEqual(['clique'])
    })
    it('plusieurs imputations : aucune ligne non cliquée', () => {
      const lignes = lignesApprises(
        facture({
          codes: ['A', 'B'],
          previews: [pageLue],
          montants: { A: '120,00', B: '30,00' },
          choixMontants: { '0:1': 'B' },
        }),
      )
      expect(lignes.every((l) => l.provenance !== 'facture')).toBe(true)
    })
    it('bornées sous les limites de la base', () => {
      const beaucoup: PagePreview = {
        dataUrl: '',
        width: 1,
        height: 1,
        montants: Array.from({ length: 700 }, (_, i) =>
          zone(i + 1, i, `Article${i} murale`),
        ),
      }
      const lignes = lignesApprises(facture({ previews: [beaucoup] }))
      expect(lignes.length).toBeLessThanOrEqual(300)
    })
  })
})
