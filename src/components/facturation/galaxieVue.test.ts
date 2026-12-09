import { describe, expect, it } from 'vitest'

import {
  foyerDe,
  OPACITE_ATTENUEE,
  OPACITE_SOEUR,
  opacite,
  sortieDouce,
} from '#/components/facturation/galaxieVue.ts'
import { construireSysteme } from '#/lib/facturation/systemeDepenses.ts'
import type { LigneDepense } from '#/lib/facturation/systemeDepenses.ts'

const ligne = (
  compte: string,
  code: string,
  emetteur: string,
  totalHt: number,
): LigneDepense => ({
  compte,
  compteLibelle: `Compte ${compte}`,
  code,
  codeLibelle: `Poste ${code}`,
  section: 'RESTAURATION',
  emetteur,
  emetteurNom: `Fournisseur ${emetteur}`,
  totalHt,
  factures: 1,
  sansMontant: 0,
})

// Soleils : 0 (615), 1 (606) ; planètes : 2 (615/A), 3 (606/A), 4 (606/B) ;
// lunes : 5 (615/A/z), 6 (606/A/x), 7 (606/A/y), 8 (606/B/x).
const sys = construireSysteme([
  ligne('606', 'A', 'x', 100),
  ligne('606', 'A', 'y', 50),
  ligne('606', 'B', 'x', 30),
  ligne('615', 'A', 'z', 400),
])
const lunes = (f: number) =>
  sys.astres.flatMap((a, i) =>
    a.niveau === 'fournisseur' && opacite(sys, i, f) > 0 ? [i] : [],
  )

describe('divulgation progressive', () => {
  it('vue d’ensemble : soleils et planètes, aucune lune', () => {
    for (let i = 0; i < sys.astres.length; i++)
      expect(opacite(sys, i, -1)).toBe(
        sys.astres[i].niveau === 'fournisseur' ? 0 : 1,
      )
  })

  it('un soleil regardé : son système éclairé, ses lunes paraissent, le reste s’atténue', () => {
    expect(opacite(sys, 1, 1)).toBe(1)
    expect(opacite(sys, 0, 1)).toBe(OPACITE_ATTENUEE)
    expect(opacite(sys, 2, 1)).toBe(OPACITE_ATTENUEE)
    expect(opacite(sys, 3, 1)).toBe(1)
    expect(lunes(1)).toEqual([6, 7, 8])
  })

  it('une planète regardée : seulement ses lunes, ses sœurs en retrait', () => {
    expect(lunes(3)).toEqual([6, 7])
    expect(opacite(sys, 4, 3)).toBe(OPACITE_SOEUR)
    expect(opacite(sys, 1, 3)).toBe(1)
  })

  it('une lune regardée : les lunes de sa planète', () => {
    expect(foyerDe(sys, 7)).toEqual({ soleil: 1, planete: 3 })
    expect(lunes(7)).toEqual([6, 7])
  })

  it('sortie douce : 0 → 0, 1 → 1, rapide au début', () => {
    expect(sortieDouce(0)).toBe(0)
    expect(sortieDouce(1)).toBe(1)
    expect(sortieDouce(0.5)).toBeGreaterThan(0.8)
  })
})
