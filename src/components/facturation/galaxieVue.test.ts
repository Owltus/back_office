import { describe, expect, it } from 'vitest'

import {
  foyerDe,
  libelleSelonTaille,
  OPACITE_ATTENUEE,
  OPACITE_LUNE,
  OPACITE_SOEUR,
  opacite,
  SEUIL_LIBELLE_PX,
  sortieDouce,
  ZOOM_DETAIL,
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
/** Lunes ÉCLAIRÉES (pleine opacité) quand on regarde `f`. */
const lunes = (f: number) =>
  sys.astres.flatMap((a, i) =>
    a.niveau === 'fournisseur' && opacite(sys, i, f) === 1 ? [i] : [],
  )

describe('divulgation progressive', () => {
  it('vue d’ensemble : tout est dessiné, les lunes discrètes', () => {
    for (let i = 0; i < sys.astres.length; i++)
      expect(opacite(sys, i, -1)).toBe(
        sys.astres[i].niveau === 'fournisseur' ? OPACITE_LUNE : 1,
      )
  })

  it('aucun astre n’est jamais effacé, quel que soit le foyer', () => {
    for (let f = -1; f < sys.astres.length; f++)
      for (let i = 0; i < sys.astres.length; i++)
        expect(opacite(sys, i, f)).toBeGreaterThan(0)
  })

  it('un soleil regardé : son système éclairé, ses lunes paraissent, le reste s’atténue', () => {
    expect(opacite(sys, 1, 1)).toBe(1)
    expect(opacite(sys, 0, 1)).toBe(OPACITE_ATTENUEE)
    expect(opacite(sys, 2, 1)).toBe(OPACITE_ATTENUEE)
    expect(opacite(sys, 3, 1)).toBe(1)
    expect(lunes(1)).toEqual([6, 7, 8])
    // La lune d'un autre système reste là, très atténuée.
    expect(opacite(sys, 5, 1)).toBe(OPACITE_ATTENUEE * OPACITE_LUNE)
  })

  it('une planète regardée : seulement ses lunes, ses sœurs en retrait', () => {
    expect(lunes(3)).toEqual([6, 7])
    expect(opacite(sys, 8, 3)).toBe(OPACITE_SOEUR * OPACITE_LUNE)
    expect(opacite(sys, 4, 3)).toBe(OPACITE_SOEUR)
    expect(opacite(sys, 1, 3)).toBe(1)
  })

  it('une lune regardée : les lunes de sa planète', () => {
    expect(foyerDe(sys, 7)).toEqual({ soleil: 1, planete: 3 })
    expect(lunes(7)).toEqual([6, 7])
  })

  it('zoom sémantique : comptes toujours, puis codes, puis fournisseurs', () => {
    const { code, fournisseur } = SEUIL_LIBELLE_PX
    // Vue d'ensemble : les comptes seuls, même une grosse planète se tait.
    expect(libelleSelonTaille('compte', 3, 1)).toBe(true)
    expect(libelleSelonTaille('code', code * 3, 1)).toBe(false)
    expect(libelleSelonTaille('fournisseur', fournisseur * 3, 1)).toBe(false)
    // Plus près : le code passe son seuil, pas la lune de même montant
    // (dessinée 0,32 / 0,55 fois plus petite).
    expect(libelleSelonTaille('code', code, ZOOM_DETAIL)).toBe(true)
    expect(libelleSelonTaille('code', code - 0.1, 3)).toBe(false)
    expect(
      libelleSelonTaille('fournisseur', (code * 0.32) / 0.55, ZOOM_DETAIL),
    ).toBe(false)
    // Encore plus près : la lune aussi.
    expect(libelleSelonTaille('fournisseur', fournisseur, 4)).toBe(true)
    expect(libelleSelonTaille('fournisseur', fournisseur - 0.1, 4)).toBe(false)
  })

  it('sortie douce : 0 → 0, 1 → 1, rapide au début', () => {
    expect(sortieDouce(0)).toBe(0)
    expect(sortieDouce(1)).toBe(1)
    expect(sortieDouce(0.5)).toBeGreaterThan(0.8)
  })
})
