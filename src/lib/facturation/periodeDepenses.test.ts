import { describe, expect, it } from 'vitest'

import {
  bornesPeriode,
  libellePeriode,
} from '#/lib/facturation/periodeDepenses.ts'

const jour = new Date(2026, 1, 14) // 14 février 2026

describe('bornesPeriode', () => {
  it('tout : sans borne', () => {
    expect(bornesPeriode({ choix: 'tout' }, jour)).toEqual({
      du: null,
      au: null,
    })
  })
  it('ce mois : du premier au dernier jour (février non bissextile)', () => {
    expect(bornesPeriode({ choix: 'mois' }, jour)).toEqual({
      du: '2026-02-01',
      au: '2026-02-28',
    })
  })
  it('cette année', () => {
    expect(bornesPeriode({ choix: 'annee' }, jour)).toEqual({
      du: '2026-01-01',
      au: '2026-12-31',
    })
  })
  it('dates libres : une seule borne, ou remises dans l’ordre', () => {
    expect(bornesPeriode({ choix: 'libre', du: '2026-01-10' }, jour)).toEqual({
      du: '2026-01-10',
      au: null,
    })
    expect(
      bornesPeriode(
        { choix: 'libre', du: '2026-03-01', au: '2026-01-01' },
        jour,
      ),
    ).toEqual({
      du: '2026-01-01',
      au: '2026-03-01',
    })
  })
  it('libellés', () => {
    expect(libellePeriode({ choix: 'mois' }, jour)).toBe('février 2026')
    expect(
      libellePeriode(
        { choix: 'libre', du: '2026-01-10', au: '2026-01-20' },
        jour,
      ),
    ).toBe('Du 10/01/2026 au 20/01/2026')
  })
})
