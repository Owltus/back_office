import { describe, expect, it } from 'vitest'

import { miseAJourSeance } from '#/lib/facturation/seance.ts'
import type { Detection } from '#/lib/facturation/types.ts'

const det = (codes: string[], confiance = 0.6) =>
  ({ codes, confidence: confiance }) as unknown as Detection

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
      ouverte({ codes: ['A'], detection: det(['A'], 0.6) }),
      { detection: det(['A'], 0.8), emetteur: null, nom: null },
      comptes,
    )
    expect(p?.detection).toEqual(det(['A'], 0.8))
    expect(p?.codes).toBeUndefined()
  })

  it('rien de changé : aucun patch (pas de rendu en boucle)', () => {
    const r = ouverte({
      codes: ['A'],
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
