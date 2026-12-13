import { describe, expect, it } from 'vitest'

import { miseAJourSeance } from '#/lib/facturation/seance.ts'
import type { Detection } from '#/lib/facturation/types.ts'

const det = (codes: string[], proba = 0.6): Detection => ({
  codes,
  scores: codes.map((code) => ({ code, proba, words: [] })),
})

const comptes = (_nom: string, codes: string[]) =>
  Object.fromEntries(codes.map((c) => [c, '606']))

const ouverte = (o = {}) => ({
  codes: [] as string[],
  comptes: {},
  detection: det([]),
  emetteurDetecte: null,
  supplierName: '',
  ...o,
})

describe('miseAJourSeance', () => {
  it('fournisseur appris en séance : la facture ouverte reçoit son nom', () => {
    const p = miseAJourSeance(
      ouverte(),
      { detection: det(['A']), emetteur: 'martin', nom: 'Martin' },
      comptes,
    )
    expect(p).toMatchObject({
      supplierName: 'Martin',
      emetteurDetecte: 'martin',
      codes: ['A'],
      comptes: { A: '606' },
    })
  })

  it('fournisseur changé, mêmes imputations : ses comptes à lui', () => {
    const p = miseAJourSeance(
      ouverte({
        supplierName: 'Dupont',
        codes: ['A'],
        comptes: { A: '611' },
        detection: det(['A']),
      }),
      { detection: det(['A']), emetteur: 'martin', nom: 'Martin' },
      comptes,
    )
    expect(p).toMatchObject({ supplierName: 'Martin', comptes: { A: '606' } })
    expect(p?.codes).toBeUndefined()
  })

  it('nom saisi à la main : jamais remplacé', () => {
    const p = miseAJourSeance(
      ouverte({ supplierName: 'Dupont', emetteurSaisi: true }),
      { detection: det([]), emetteur: 'martin', nom: 'Martin' },
      comptes,
    )
    expect(p?.supplierName).toBeUndefined()
  })

  it('mêmes imputations, pourcentages changés : la détection est mise à jour', () => {
    const p = miseAJourSeance(
      ouverte({ codes: ['A'], comptes: { A: '606' }, detection: det(['A']) }),
      { detection: det(['A'], 0.8), emetteur: null, nom: null },
      comptes,
    )
    expect(p?.detection).toEqual(det(['A'], 0.8))
    expect(p?.codes).toBeUndefined()
  })

  it('rien de changé : aucun patch (pas de rendu en boucle)', () => {
    const r = ouverte({
      codes: ['A'],
      comptes: { A: '606' },
      detection: det(['A']),
      emetteurDetecte: 'martin',
      supplierName: 'Martin',
    })
    expect(
      miseAJourSeance(
        r,
        { detection: det(['A']), emetteur: 'martin', nom: 'Martin' },
        comptes,
      ),
    ).toBeNull()
  })
})
