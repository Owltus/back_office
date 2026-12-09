import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  accorderAuxCodes,
  attribuerCouleurs,
  montantPreRempli,
  montantsEffectifs,
  totalHtLu,
  zonePreRemplie,
} from '#/lib/facturation/imputations.ts'
import { stampDataOf } from '#/lib/facturation/stampLayout.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import {
  COULEURS_IMPUTATION,
  couleurImputation,
  surlignagesDe,
} from '#/lib/facturation/zonesMontants.ts'
import type { ZoneMontant } from '#/lib/facturation/zonesMontants.ts'

const zone = (valeur: number, texte?: string): ZoneMontant => ({
  x: 400,
  y: 100,
  w: 40,
  h: 10,
  valeur,
  texte: String(valeur),
  ...(texte && {
    designation: {
      texte,
      mots: {},
      boite: { x: 50, y: 100, w: 200, h: 10 },
      claire: true,
    },
  }),
})

const detection = (amount: string | null) =>
  ({
    hints: { amount, date: null, invoiceNumber: null },
    codes: [],
  }) as unknown as InvoiceRecord['detection']

const facture = (o: Partial<InvoiceRecord> = {}): InvoiceRecord => ({
  id: 'f',
  file: new File([''], 'f.pdf'),
  fileName: 'f.pdf',
  status: 'ready',
  method: 'native',
  pageCount: 1,
  text: '',
  detection: null,
  previews: [],
  position: null,
  stampScale: 1,
  codes: [],
  comptes: {},
  supplierName: '',
  learned: false,
  invoiceDate: '',
  processedDate: '2026-12-09',
  error: null,
  ...o,
})

describe('totalHtLu', () => {
  it('prend le total HT lu sur la page plutôt que le total TTC du texte', () => {
    const previews = [
      {
        dataUrl: '',
        width: 595,
        height: 842,
        montants: [
          zone(12, 'Vis inox x 100'),
          zone(100, 'Total HT'),
          zone(120, 'Total TTC'),
          zone(20, 'TVA 20 %'),
        ],
      },
    ]
    expect(totalHtLu({ previews })).toBe(100)
  })
  it('reconnaît Montant H.T. et Net HT, jamais un total TTC', () => {
    const p = (t: string) => [
      { dataUrl: '', width: 1, height: 1, montants: [zone(7, t)] },
    ]
    expect(totalHtLu({ previews: p('Montant H.T.') })).toBe(7)
    expect(totalHtLu({ previews: p('Net HT à payer') })).toBe(7)
    expect(totalHtLu({ previews: p('Total TTC') })).toBeNull()
  })
  it('jamais le total repéré dans le texte (souvent le TTC) : rien', () => {
    expect(totalHtLu({ previews: [] })).toBeNull()
    const p = [
      { dataUrl: '', width: 1, height: 1, montants: [zone(120, 'Total')] },
    ]
    expect(totalHtLu({ previews: p })).toBeNull()
  })
  it('avoir : le total HT négatif de plus grande valeur absolue, signe gardé', () => {
    const p = [
      {
        dataUrl: '',
        width: 1,
        height: 1,
        montants: [
          zone(-10, 'Total HT remise'),
          zone(-250, 'Total HT'),
          zone(-300, 'Total TTC'),
        ],
      },
    ]
    expect(totalHtLu({ previews: p })).toBe(-250)
  })
})

describe('pré-remplissage (D2)', () => {
  const d = [
    { dataUrl: '', width: 1, height: 1, montants: [zone(42.1, 'Total HT')] },
  ]
  it('une imputation sans saisie reçoit le total lu', () => {
    const r = facture({ codes: ['A'], previews: d })
    expect(montantPreRempli(r)).toBe('42,10')
    expect(montantsEffectifs(r)).toEqual({ A: '42,10' })
  })
  it("n'écrase jamais une saisie, même vide", () => {
    expect(
      montantsEffectifs(
        facture({ codes: ['A'], previews: d, montants: { A: '10' } }),
      ),
    ).toEqual({ A: '10' })
    expect(
      montantPreRempli(
        facture({ codes: ['A'], previews: d, montants: { A: '' } }),
      ),
    ).toBeNull()
  })
  it('le total TTC du texte ne pré-remplit jamais', () => {
    const r = facture({ codes: ['A'], detection: detection('50,52') })
    expect(montantPreRempli(r)).toBeNull()
    expect(montantsEffectifs(r)).toEqual({})
  })
  it('plusieurs imputations : rien de pré-rempli, rien de faux après un ajout', () => {
    const r = facture({ codes: ['A', 'B'], previews: d })
    expect(montantsEffectifs(r)).toEqual({})
  })
  it('le tampon imprime le montant pré-rempli', () => {
    const r = facture({ codes: ['A'], previews: d })
    expect(stampDataOf(r).montants).toEqual({ A: 42.1 })
  })
})

describe('couleurs stables', () => {
  it('retirer une imputation ne change pas la couleur des autres', () => {
    const c1 = attribuerCouleurs(['A', 'B', 'C'], undefined)
    expect(c1).toEqual({ A: 0, B: 1, C: 2 })
    const c2 = attribuerCouleurs(['B', 'C'], c1)
    expect(c2).toEqual({ B: 1, C: 2 })
    // Un nouveau code prend la place libre.
    expect(attribuerCouleurs(['B', 'C', 'D'], c2)).toEqual({ B: 1, C: 2, D: 0 })
  })
  it('surlignages et tampon gardent la couleur du code, pas son rang', () => {
    const couleursCodes = { B: 1, C: 2 }
    const r = facture({
      codes: ['B', 'C'],
      couleursCodes,
      choixMontants: { '0:0': 'C' },
      previews: [{ dataUrl: '', width: 1, height: 1, montants: [zone(5)] }],
    })
    expect(stampDataOf(r).couleurs).toEqual({
      B: COULEURS_IMPUTATION[1],
      C: COULEURS_IMPUTATION[2],
    })
    expect(surlignagesDe(r)[0].couleur).toBe(COULEURS_IMPUTATION[2])
    // Sans rang posé : comme avant, le rang dans la liste.
    expect(couleurImputation(['B', 'C'], 'C')).toBe(COULEURS_IMPUTATION[1])
  })
  it('propriété : rangs distincts, et un code gardé garde le sien', () => {
    const code = fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I')
    fc.assert(
      fc.property(
        fc.array(fc.uniqueArray(code, { maxLength: 9 }), { maxLength: 8 }),
        (suite) => {
          let avant: Record<string, number> | undefined
          for (const codes of suite) {
            const apres = attribuerCouleurs(codes, avant)
            expect(Object.keys(apres).sort()).toEqual([...codes].sort())
            const rangs = Object.values(apres)
            expect(new Set(rangs).size).toBe(rangs.length)
            for (const c of codes)
              if (avant?.[c] !== undefined) expect(apres[c]).toBe(avant[c])
            avant = apres
          }
        },
      ),
    )
  })
})

describe('accorderAuxCodes', () => {
  it('retirer une imputation retire ses montants, ses clics et ses corrections', () => {
    const r = facture({
      codes: ['A'],
      montants: { A: '1', B: '2' },
      choixMontants: { '0:0': 'A', '0:1': 'B' },
      designationsCorrigees: {
        '0:0': { texte: 'x', mots: {}, boite: { x: 0, y: 0, w: 1, h: 1 } },
        '0:1': { texte: 'y', mots: {}, boite: { x: 0, y: 0, w: 1, h: 1 } },
      },
      refuses: ['A', 'C'],
      couleursCodes: { A: 3, B: 0 },
    })
    expect(accorderAuxCodes(r)).toEqual({
      couleursCodes: { A: 3 },
      montants: { A: '1' },
      choixMontants: { '0:0': 'A' },
      designationsCorrigees: {
        '0:0': { texte: 'x', mots: {}, boite: { x: 0, y: 0, w: 1, h: 1 } },
      },
      refuses: ['C'],
    })
  })
  it('une zone décliquée perd sa correction', () => {
    const r = facture({
      codes: ['A'],
      choixMontants: {},
      designationsCorrigees: {
        '0:0': { texte: 'x', mots: {}, boite: { x: 0, y: 0, w: 1, h: 1 } },
      },
    })
    expect(accorderAuxCodes(r).designationsCorrigees).toEqual({})
  })
})

describe('zonePreRemplie — le total HT pré-rempli se surligne', () => {
  const page = (
    montants: { valeur: number; texte: string }[],
  ): InvoiceRecord['previews'][number] => ({
    dataUrl: '',
    width: 595,
    height: 842,
    montants: montants.map((m, i) => ({
      valeur: m.valeur,
      texte: String(m.valeur),
      x: 0,
      y: i * 20,
      w: 40,
      h: 10,
      designation: { texte: m.texte, mots: [], boite: null, claire: true },
    })) as never,
  })
  const previews = [
    page([
      { valeur: 50, texte: 'Vis inox' },
      { valeur: 120, texte: 'Total HT' },
      { valeur: 144, texte: 'Total TTC' },
    ]),
  ]

  it('une imputation, rien saisi : la zone du total HT, pour ce code', () => {
    expect(zonePreRemplie({ codes: ['A'], montants: {}, previews })).toEqual({
      cle: '0:1',
      code: 'A',
    })
  })

  it('saisie vidée à la main, deux codes, ou aucun total HT : rien', () => {
    expect(
      zonePreRemplie({ codes: ['A'], montants: { A: '' }, previews }),
    ).toBeNull()
    expect(
      zonePreRemplie({ codes: ['A', 'B'], montants: {}, previews }),
    ).toBeNull()
    expect(
      zonePreRemplie({
        codes: ['A'],
        montants: {},
        previews: [page([{ valeur: 144, texte: 'Total TTC' }])],
      }),
    ).toBeNull()
  })
})

describe('stampDataOf — le total HT pré-rempli est surligné dans le PDF', () => {
  it('la zone du total HT figure dans les surlignages imprimés', () => {
    const r = facture({
      codes: ['A'],
      previews: [
        {
          dataUrl: '',
          width: 595,
          height: 842,
          montants: [zone(50, 'Vis inox'), zone(120, 'Total HT')],
        },
      ],
    })
    const s = stampDataOf(r).surlignages ?? []
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ page: 0, x: 400, y: 100 })
  })

  it('montant saisi à la main : plus de surlignage pré-rempli', () => {
    const r = facture({
      codes: ['A'],
      montants: { A: '' },
      previews: [
        {
          dataUrl: '',
          width: 595,
          height: 842,
          montants: [zone(120, 'Total HT')],
        },
      ],
    })
    expect(stampDataOf(r).surlignages ?? []).toHaveLength(0)
  })
})
