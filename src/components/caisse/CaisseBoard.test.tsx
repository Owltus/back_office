// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))

import { doitAfficherEchecFeuille } from '#/components/caisse/CaisseBoard.tsx'

/*
 * Échec de lecture de la feuille de caisse. `sheet` reste `undefined` après une
 * erreur : sans ce garde, le squelette `FormeCaisse` tournait pour toujours.
 */
describe('doitAfficherEchecFeuille', () => {
  it('affiche l’échec quand la lecture a échoué sans feuille', () => {
    expect(
      doitAfficherEchecFeuille({ sheet: undefined, sheetError: true }),
    ).toBe(true)
  })

  it('reste sur le squelette pendant un chargement normal', () => {
    expect(
      doitAfficherEchecFeuille({ sheet: undefined, sheetError: false }),
    ).toBe(false)
  })

  it('garde la feuille quand un rafraîchissement échoue', () => {
    expect(
      doitAfficherEchecFeuille({ sheet: { id: 1 }, sheetError: true }),
    ).toBe(false)
  })

  it('ne confond pas « aucune feuille » (null) et « pas encore lu » (undefined)', () => {
    expect(doitAfficherEchecFeuille({ sheet: null, sheetError: false })).toBe(
      false,
    )
  })
})
