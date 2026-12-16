import { beforeEach, describe, expect, it } from 'vitest'

import type { Esquisse } from '#/lib/planning/modele.ts'
import {
  esquisseRetenue,
  lireCombinaisons,
  lireEsquisse,
  remettreMesures,
  signalerAvancee,
} from '#/lib/planning/solveur.ts'

/** Une esquisse à `vides` places vides le lundi, `shifts` shifts posés. */
const esquisse = (vides: number, shifts = 0, partiel = false): Esquisse => ({
  jours: Array.from({ length: 7 }, (_, j) => ({
    nouveaux:
      j === 0
        ? Array.from({ length: shifts }, () => ({ horaire: '1', minutes: 480 }))
        : [],
    gardes: 0,
    manque: j === 0 ? vides : 0,
  })),
  combinaisons: 100,
  ...(partiel ? { partiel: true } : {}),
})

describe('le schéma ne recule pas (décision utilisateur du 2026-12-16)', () => {
  beforeEach(remettreMesures)

  it('le niveau qui ne place pas encore les heures n’est jamais montré', () => {
    expect(esquisseRetenue(null, esquisse(0, 0, true))).toBe(false)
    expect(esquisseRetenue(esquisse(9), esquisse(0, 5, true))).toBe(false)
  })

  it('la première esquisse complète est montrée', () => {
    expect(esquisseRetenue(null, esquisse(12, 3))).toBe(true)
  })

  it('autant ou moins de places vides : montrée ; plus : l’ancienne reste', () => {
    expect(esquisseRetenue(esquisse(5), esquisse(5))).toBe(true)
    expect(esquisseRetenue(esquisse(5), esquisse(2))).toBe(true)
    expect(esquisseRetenue(esquisse(5), esquisse(6))).toBe(false)
  })

  it('un nouveau passage : l’écran garde l’ancien planning jusqu’au rattrapage', () => {
    signalerAvancee(0.1, esquisse(40, 0, true))
    expect(lireEsquisse()).toBeNull()
    const premier = esquisse(4, 50)
    signalerAvancee(0.3, premier)
    expect(lireEsquisse()).toBe(premier)
    // Le passage suivant repart du début : presque vide, puis moins bon.
    signalerAvancee(0.6, esquisse(40, 0, true))
    signalerAvancee(0.7, esquisse(9, 30))
    expect(lireEsquisse()).toBe(premier)
    const rattrape = esquisse(3, 52)
    signalerAvancee(0.8, rattrape)
    expect(lireEsquisse()).toBe(rattrape)
    // Les combinaisons, elles, comptent chaque étape, montrée ou non.
    expect(lireCombinaisons()).toBe(500)
  })
})
