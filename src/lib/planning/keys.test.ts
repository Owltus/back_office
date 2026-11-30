import { describe, expect, it } from 'vitest'

import { planningKeys } from '#/lib/planning/keys.ts'

/* Les clés figées : une invalidation (`planningKeys.all`) doit les couvrir. */
describe('planningKeys', () => {
  it('toutes les clés commencent par le préfixe planning', () => {
    expect(planningKeys.absencesParMotif()).toEqual([
      'planning',
      'absences-par-motif',
    ])
    expect(planningKeys.absences(7)).toEqual(['planning', 'absences', 7])
    for (const cle of [
      planningKeys.referentiel(),
      planningKeys.semaine('2026-11-30'),
      planningKeys.absencesParMotif(),
    ]) {
      expect(cle[0]).toBe(planningKeys.all[0])
    }
  })
})
