import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { savoirGlobal } from '#/lib/facturation/motsPertinents.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'

const doc = (
  emetteur: string | null,
  codes: string[],
  deltas: Record<string, number>,
  lignes: DocumentAppris['lignes'] = [],
): DocumentAppris => ({
  emetteur,
  codes,
  deltas,
  lignes,
  refus: [],
  montants: null,
})

describe('mots courants', () => {
  const courants = (docs: DocumentAppris[]) => savoirGlobal(docs).courants

  it('trois fournisseurs ET deux imputations, jamais moins', () => {
    const a = doc('fournisseur un', ['A'], { siret: 1 })
    const b = doc('fournisseur deux', ['B'], { siret: 1 })
    const c = doc('fournisseur trois', ['A'], { siret: 1 })
    expect(courants([a, b])).toEqual([])
    expect(courants([a, b, c])).toEqual(['siret'])
  })

  it('trois fournisseurs d une seule imputation : le mot parle, il reste', () => {
    expect(
      courants(
        ['un', 'deux', 'trois', 'quatre'].map((x) =>
          doc(`quincaillier ${x}`, ['VIS'], { tournevis: 2 }),
        ),
      ),
    ).toEqual([])
  })

  it('une facture à deux imputations : un mot de ligne claire garde SON imputation', () => {
    const ligne = (code: string, mots: Record<string, number>) => ({
      code,
      montant: 1,
      mots,
      claire: true,
    })
    const vis = { tournevis: 1 }
    const docs = [
      doc('quincaillier un', ['VIS'], { ...vis, siret: 1 }, [
        ligne('VIS', vis),
      ]),
      doc('quincaillier deux', ['VIS'], { ...vis, siret: 1 }, [
        ligne('VIS', vis),
      ]),
      doc(
        'quincaillier trois',
        ['VIS', 'COLLE'],
        { ...vis, mastic: 1, siret: 1 },
        [ligne('VIS', vis), ligne('COLLE', { mastic: 1 })],
      ),
    ]
    // « siret », hors ligne, compte pour les deux ; « tournevis » reste.
    expect(courants(docs)).toEqual(['siret'])
  })

  it('il faut aussi 15 % des fournisseurs : une grande base garde ses produits', () => {
    const base = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        doc(`fournisseur ${i}`, [i % 2 ? 'A' : 'B'], {
          siret: 1,
          ...(i < 3 ? { mastic: 1 } : {}),
        }),
      )
    expect(courants(base(20))).toEqual(['mastic', 'siret'])
    expect(courants(base(21))).toEqual(['siret'])
  })

  it('compte des fournisseurs, pas des factures', () => {
    expect(
      courants(
        Array.from({ length: 10 }, (_, i) =>
          doc('toujours le meme', [i % 2 ? 'A' : 'B'], { siret: 1 }),
        ),
      ),
    ).toEqual([])
  })

  it('lit le texte entier, pas seulement les mots appris', () => {
    const ligne = (code: string, mot: string) => [
      { code, montant: 1, mots: { [mot]: 1 }, claire: true },
    ]
    const docs = [
      doc('un un', ['A'], { siret: 1, rose: 1 }, ligne('A', 'rose')),
      doc('deux deux', ['B'], { siret: 1, lilas: 1 }, ligne('B', 'lilas')),
      doc('trois trois', ['C'], { siret: 1, iris: 1 }, ligne('C', 'iris')),
    ]
    expect(savoirGlobal(docs)).toEqual({
      courants: ['siret'],
      voix: { A: { rose: 1 }, B: { lilas: 1 }, C: { iris: 1 } },
      total: { rose: 1, lilas: 1, iris: 1 },
    })
  })

  it('ignore une facture sans émetteur valide', () => {
    expect(
      courants([
        doc(null, ['A'], { siret: 1 }),
        doc('abc', ['B'], { siret: 1 }),
        doc('fournisseur un', ['A'], { siret: 1 }),
        doc('fournisseur deux', ['B'], { siret: 1 }),
      ]),
    ).toEqual([])
  })
})

describe('une voix par fournisseur', () => {
  it('total : un fournisseur à deux imputations ne compte qu une fois', () => {
    const lignes = ['A', 'B'].map((code) => ({
      code,
      montant: 1,
      mots: { colle: 3 },
      claire: true,
    }))
    const s = savoirGlobal([
      doc('fournisseur un', ['A', 'B'], { colle: 6 }, lignes),
    ])
    expect(s.voix).toEqual({ A: { colle: 1 }, B: { colle: 1 } })
    expect(s.total).toEqual({ colle: 1 })
  })
})

describe('propriétés', () => {
  const arb = fc.array(
    fc
      .tuple(
        fc.constantFrom('ombrelune', 'quintavelle', 'zephirine', 'abc', null),
        fc.uniqueArray(fc.constantFrom('A', 'B', 'C'), {
          minLength: 1,
          maxLength: 2,
        }),
        fc.dictionary(
          fc.constantFrom('siret', 'vis', 'colle', 'constructor'),
          fc.integer({ min: 0, max: 3 }),
        ),
        fc.boolean(),
      )
      .map(([e, codes, mots, clair]) =>
        doc(
          e,
          codes,
          mots,
          clair
            ? codes.map((code) => ({ code, montant: 1, mots, claire: true }))
            : [],
        ),
      ),
    { maxLength: 12 },
  )
  it('l ordre ne change rien, répéter une facture non plus', () => {
    fc.assert(
      fc.property(arb, (docs) => {
        const ref = savoirGlobal(docs)
        expect(savoirGlobal([...docs].reverse())).toEqual(ref)
        expect(savoirGlobal([...docs, ...docs])).toEqual(ref)
      }),
    )
  })
})
