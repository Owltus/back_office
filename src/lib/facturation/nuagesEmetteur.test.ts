import { describe, expect, it } from 'vitest'
import fc from 'fast-check'

import {
  apportsNuage,
  apprendreDocument,
  etatEmetteursVide,
  oublierDocument,
  refusComptes,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'

/*
 * Miroir de `facturation_learn_document_v2` / `facturation_learned_docs_forget`
 * (migration 20261209100000) : mêmes apports, et apprendre puis oublier redonne
 * EXACTEMENT l'état de départ.
 */

const doc = (d: Partial<DocumentAppris>): DocumentAppris => ({
  emetteur: 'ombrelune',
  codes: ['A'],
  deltas: {},
  lignes: [],
  refus: [],
  montants: null,
  ...d,
})

describe('apports d une facture (règle de la base v2)', () => {
  it('les mots d une ligne claire vont à SON code seulement', () => {
    const a = apportsNuage(
      doc({
        codes: ['A', 'B'],
        deltas: { bravolin: 1, fendrape: 1, entete: 1 },
        lignes: [
          { code: 'A', montant: 10, mots: { bravolin: 1 }, claire: true },
          { code: 'B', montant: 20, mots: { fendrape: 2 }, claire: true },
        ],
      }),
    )
    expect(a).toEqual({ A: { bravolin: 1 }, B: { fendrape: 2 } })
  })

  it('ligne non claire, ou d un code absent de la facture : rien', () => {
    const a = apportsNuage(
      doc({
        codes: ['A', 'B'],
        lignes: [
          { code: 'A', montant: 10, mots: { bravolin: 1 }, claire: false },
          { code: 'Z', montant: 10, mots: { molquin: 1 }, claire: true },
        ],
      }),
    )
    expect(a).toEqual({})
  })

  it('une seule imputation sans ligne claire : la facture entière à moitié (ceil)', () => {
    const a = apportsNuage(
      doc({ codes: ['A'], deltas: { bravolin: 1, castiron: 3, zero: 0 } }),
    )
    expect(a).toEqual({ A: { bravolin: 1, castiron: 2 } })
  })

  it('plusieurs imputations sans ligne claire : rien ; ancien chemin (lignes null) : rien', () => {
    expect(
      apportsNuage(doc({ codes: ['A', 'B'], deltas: { bravolin: 2 } })),
    ).toEqual({})
    expect(
      apportsNuage(doc({ lignes: null, deltas: { bravolin: 2 } })),
    ).toEqual({})
  })

  it('refus : distincts, hors imputations retenues', () => {
    expect(
      refusComptes(doc({ codes: ['A'], refus: ['B', 'B', 'A', 'C'] })),
    ).toEqual(['B', 'C'])
    expect(refusComptes(doc({ lignes: null, refus: ['B'] }))).toEqual([])
  })

  it('compte en FACTURES : +1 par imputation distincte, +1 pour l émetteur', () => {
    const e = apprendreDocument(
      etatEmetteursVide(),
      doc({ codes: ['A', 'B', 'A'], montants: { A: 12.5 } }),
    )
    expect(e.factures).toEqual({ ombrelune: 1 })
    expect(e.facturesCode).toEqual({ ombrelune: { A: 1, B: 1 } })
    expect(e.montants).toEqual({ ombrelune: { A: [12.5] } })
  })

  it('émetteur de moins de 4 caractères : rien n est appris', () => {
    const e = apprendreDocument(
      etatEmetteursVide(),
      doc({ emetteur: 'abc', deltas: { bravolin: 1 } }),
    )
    expect(e).toEqual(etatEmetteursVide())
  })
})

describe('symétrie apprendre / oublier (propriété)', () => {
  const code = fc.constantFrom('A', 'B', 'C', 'D')
  const mot = fc.constantFrom('bravolin', 'castiron', 'fendrape', 'molquin')
  const mots = fc.dictionary(mot, fc.integer({ min: 0, max: 5 }))
  const docArb: fc.Arbitrary<DocumentAppris> = fc.record({
    emetteur: fc.constantFrom('ombrelune', 'quintavelle', 'abc', null),
    codes: fc.array(code, { maxLength: 3 }),
    deltas: mots,
    lignes: fc.option(
      fc.array(
        fc.record({
          code,
          montant: fc.option(fc.integer({ min: 1, max: 999 })),
          mots,
          claire: fc.boolean(),
        }),
        { maxLength: 4 },
      ),
      { nil: null },
    ),
    refus: fc.array(code, { maxLength: 3 }),
    montants: fc.option(
      fc.dictionary(code, fc.integer({ min: -50, max: 500 })),
      {
        nil: null,
      },
    ),
  })

  it('apprendre puis oublier une facture redonne l état de départ, quel qu il soit', () => {
    fc.assert(
      fc.property(fc.array(docArb, { maxLength: 6 }), docArb, (passe, d) => {
        const depart = passe.reduce(apprendreDocument, etatEmetteursVide())
        const copie = structuredClone(depart)
        const apres = oublierDocument(apprendreDocument(depart, d), d)
        // Immuable : l'état de départ n'a pas bougé.
        expect(depart).toEqual(copie)
        expect(apres).toEqual(depart)
      }),
      { numRuns: 500 },
    )
  })

  it('oublier dans un autre ordre que l apprentissage redonne aussi l état vide', () => {
    fc.assert(
      fc.property(fc.array(docArb, { maxLength: 6 }), (docs) => {
        const plein = docs.reduce(apprendreDocument, etatEmetteursVide())
        const vide = [...docs].reverse().reduce(oublierDocument, plein)
        expect(vide).toEqual(etatEmetteursVide())
      }),
      { numRuns: 300 },
    )
  })
})
