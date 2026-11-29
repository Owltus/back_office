// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))

import {
  etatPlanningLits,
  nombreLitsSquelette,
} from '#/components/literie/BabyCotBoard.tsx'

const TOUT_CHARGE = {
  datesPretes: true,
  cotsCharges: true,
  cotsEchec: false,
  rowsCharges: true,
  rowsEchec: false,
}

/*
 * Lits bébé : une lecture en échec sans donnée ne doit ni rester en squelette
 * (`chargement` indéfini), ni afficher une grille vide (`pret`).
 */
describe('etatPlanningLits', () => {
  it('passe en échec quand la liste des lits échoue sans donnée', () => {
    expect(
      etatPlanningLits({ ...TOUT_CHARGE, cotsCharges: false, cotsEchec: true }),
    ).toBe('echec')
  })

  it('passe en échec quand le planning échoue sans donnée, même si les lits sont lus', () => {
    expect(
      etatPlanningLits({ ...TOUT_CHARGE, rowsCharges: false, rowsEchec: true }),
    ).toBe('echec')
  })

  it('reste en chargement sans erreur tant que les données manquent', () => {
    expect(etatPlanningLits({ ...TOUT_CHARGE, rowsCharges: false })).toBe(
      'chargement',
    )
    expect(etatPlanningLits({ ...TOUT_CHARGE, datesPretes: false })).toBe(
      'chargement',
    )
  })

  it('garde l’affichage quand un rafraîchissement échoue sur des données déjà lues', () => {
    expect(etatPlanningLits({ ...TOUT_CHARGE, rowsEchec: true })).toBe('pret')
  })

  it('est prêt quand tout est lu', () => {
    expect(etatPlanningLits(TOUT_CHARGE)).toBe('pret')
  })
})

/*
 * Squelette du planning : il prend le nombre de lits du cache de la liste, et
 * le plancher de 4 seulement quand le cache est vide. Revenir à un plancher
 * fixe fait échouer le cas à 6 lits.
 */
describe('nombreLitsSquelette', () => {
  const lits = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `c${i}`,
      label: `Lit ${i}`,
      active: true,
    }))

  it('prend le nombre de lits du cache quand il dépasse le plancher', () => {
    expect(nombreLitsSquelette(lits(6))).toBe(6)
    expect(nombreLitsSquelette(lits(9))).toBe(9)
  })

  it('garde le plancher de 4 quand le cache a moins de lits', () => {
    expect(nombreLitsSquelette(lits(2))).toBe(4)
  })

  it('garde le plancher de 4 quand le cache est vide ou absent (premier accès)', () => {
    expect(nombreLitsSquelette([])).toBe(4)
    expect(nombreLitsSquelette(undefined)).toBe(4)
  })
})
