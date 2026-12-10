import { describe, expect, it } from 'vitest'

import {
  REGLAGES,
  REGLAGES_ORIGINE,
  simulerDrapeau,
  type ReglagesTissu,
} from '#/lib/artefact/effects/gwennhaduPhysique.ts'

/*
 * Le tissu du drapeau ne doit pas se replier sur lui-même (retour utilisateur
 * du 2026-12-10 : « il a tendance à s'emmêler »). Mesure : part des paires de
 * mailles voisines dont les normales font plus de 90° (toile repliée), sur
 * deux chutes et 4 s au vent. Les réglages d'origine du prototype en font ;
 * les réglages retenus n'en font pas.
 */

function replis(R: ReglagesTissu, graine: number): number {
  const sim = simulerDrapeau({
    W: 1568,
    H: 783,
    poleX: 300 + graine * 250,
    theta0: (graine % 2 ? -1 : 1) * 0.09,
    thetaRest: 0.02,
    reglages: R,
  })
  const normale = (i: number, j: number) => {
    const a = sim.id(i, j)
    const b = sim.id(i + 1, j)
    const c = sim.id(i, j + 1)
    const d = sim.id(i + 1, j + 1)
    const ex = sim.px[d] - sim.px[a]
    const ey = sim.py[d] - sim.py[a]
    const ez = sim.pz[d] - sim.pz[a]
    const fx = sim.px[c] - sim.px[b]
    const fy = sim.py[c] - sim.py[b]
    const fz = sim.pz[c] - sim.pz[b]
    const x = ey * fz - ez * fy
    const y = ez * fx - ex * fz
    const z = ex * fy - ey * fx
    const l = Math.hypot(x, y, z) || 1
    return [x / l, y / l, z / l]
  }
  let total = 0
  let n = 0
  while (!sim.planted || sim.time - sim.tPlant < 6) {
    sim.step()
    if (++n % 8 || !sim.planted || sim.time - sim.tPlant < 1.5) continue
    for (let j = 0; j < sim.NY; j++)
      for (let i = 0; i < sim.NX; i++) {
        const n0 = normale(i, j)
        for (const [di, dj] of [
          [1, 0],
          [0, 1],
        ]) {
          if (i + di >= sim.NX || j + dj >= sim.NY) continue
          const n1 = normale(i + di, j + dj)
          if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0) total++
        }
      }
  }
  return total
}

describe('Gwenn-ha-du — tissu', () => {
  it('ne se replie pas sur lui-même avec les réglages retenus', () => {
    expect(replis(REGLAGES, 1) + replis(REGLAGES, 2)).toBe(0)
  }, 60_000)

  it('les réglages d’origine se repliaient (la mesure voit le défaut)', () => {
    expect(
      replis(REGLAGES_ORIGINE, 1) + replis(REGLAGES_ORIGINE, 2),
    ).toBeGreaterThan(0)
  }, 60_000)
})
