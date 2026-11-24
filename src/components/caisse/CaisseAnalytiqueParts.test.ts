import { describe, expect, it } from 'vitest'

import { chargementAnalytiqueCaisse } from '#/components/caisse/CaisseAnalytiqueParts.tsx'

/*
 * Les cautions entrent dans le calcul des anomalies : la vue analytique ne doit
 * rien afficher d'anomalique tant qu'elles ne sont pas lues.
 */
describe('chargementAnalytiqueCaisse', () => {
  it('reste en chargement tant que les cautions ne sont pas lues', () => {
    expect(
      chargementAnalytiqueCaisse({
        feuillesEnCours: false,
        cautionsEnCours: true,
      }),
    ).toBe(true)
  })

  it('reste en chargement tant que les feuilles ne sont pas lues', () => {
    expect(
      chargementAnalytiqueCaisse({
        feuillesEnCours: true,
        cautionsEnCours: false,
      }),
    ).toBe(true)
  })

  it('affiche quand feuilles et cautions sont lues', () => {
    expect(
      chargementAnalytiqueCaisse({
        feuillesEnCours: false,
        cautionsEnCours: false,
      }),
    ).toBe(false)
  })
})
