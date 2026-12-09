import { describe, expect, it } from 'vitest'

import {
  calqueSuffit,
  intersection,
  planifierRenduNet,
  zoneVisiblePage,
} from '#/lib/facturation/renduNet.ts'

// Page A4 (595 × 842 points) à l'échelle 1 → boîte de 595 × 842 px.
const boite = (left: number, top: number, s: number) => ({
  left,
  top,
  w: 595 * s,
  h: 842 * s,
})

describe('intersection', () => {
  it('rend la partie commune, ou null', () => {
    expect(
      intersection({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }),
    ).toEqual({ x: 5, y: 5, w: 5, h: 5 })
    expect(
      intersection({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 }),
    ).toBeNull()
  })
})

describe('zoneVisiblePage', () => {
  it('relative au coin de la page, bornée à la page', () => {
    const b = boite(100, 0, 1)
    // Vue 400 × 300 à partir de (0, 0) : seule la bande x ∈ [100, 400] voit la page.
    expect(zoneVisiblePage(b, { x: 0, y: 0, w: 400, h: 300 }, 0)).toEqual({
      x: 0,
      y: 0,
      w: 300,
      h: 300,
    })
  })

  it('ajoute la marge sans sortir de la page', () => {
    const b = boite(0, 0, 4)
    const z = zoneVisiblePage(b, { x: 1000, y: 1000, w: 400, h: 400 }, 0.25)
    expect(z).toEqual({ x: 900, y: 900, w: 600, h: 600 })
    const bord = zoneVisiblePage(b, { x: 0, y: 0, w: 400, h: 400 }, 0.25)
    expect(bord).toEqual({ x: 0, y: 0, w: 500, h: 500 })
  })

  it('page hors de la vue : null', () => {
    expect(
      zoneVisiblePage(boite(0, 2000, 1), { x: 0, y: 0, w: 800, h: 600 }, 0.25),
    ).toBeNull()
  })
})

describe('planifierRenduNet', () => {
  const vue = { x: 1000, y: 1000, w: 800, h: 600 }

  it("rien quand l'image de fond suffit (100 %, écran normal)", () => {
    // scale 1, image à 1,5 point → pixel : 1,5 px d'image par px CSS ≥ dpr 1.
    expect(planifierRenduNet([boite(0, 0, 1)], vue, 1, 1, 1.5)).toEqual([])
  })

  it('à 100 % sur un écran dense, la page est redessinée', () => {
    const plans = planifierRenduNet(
      [boite(0, 0, 1)],
      { x: 0, y: 0, w: 800, h: 900 },
      1,
      2,
      1.5,
    )
    expect(plans).toHaveLength(1)
    expect(plans[0].echelle).toBeCloseTo(2)
    expect(plans[0].largeurPx).toBe(1190)
  })

  it('à 400 % : seule la zone visible (+ marge), à la densité de l’écran', () => {
    const s = 4
    const [p] = planifierRenduNet([boite(0, 0, s)], vue, s, 2, 1.5)
    // Marge 25 % : 1200 × 900 px CSS, × 2 = 2400 × 1800 pixels.
    expect(p.largeurPx).toBe(2400)
    expect(p.hauteurPx).toBe(1800)
    expect(p.echelle).toBeCloseTo(8)
    // Zone en points : (1000 − 200) / 4 = 200.
    expect(p.zone.x).toBeCloseTo(200)
    expect(p.zone.w).toBeCloseTo(300)
    expect(p.visible).toEqual({ x: 250, y: 250, w: 200, h: 150 })
    // Décalage = coin de la zone dans la page rendue à `echelle`.
    expect(p.decalageX).toBe(1600)
    // Jamais la page entière : 595 × 842 × 64 ≈ 32 Mpx.
    expect(p.largeurPx * p.hauteurPx).toBeLessThan(595 * 842 * 64)
  })

  it('le budget de pixels réduit la densité, jamais au-delà', () => {
    const s = 4
    const plafond = 1_000_000
    const plans = planifierRenduNet(
      [boite(0, 0, s)],
      { x: 0, y: 0, w: 2000, h: 2000 },
      s,
      3,
      1.5,
      plafond,
    )
    const total = plans.reduce((t, p) => t + p.largeurPx * p.hauteurPx, 0)
    // Arrondi aux pixels entiers : une ligne et une colonne de plus au plus.
    expect(total).toBeLessThan(plafond * 1.01)
    expect(plans[0].echelle).toBeLessThan(s * 3)
  })

  it('budget trop serré pour faire mieux que l’image : rien', () => {
    expect(planifierRenduNet([boite(0, 0, 1)], vue, 1, 2, 1.5, 100)).toEqual([])
  })

  it('plusieurs pages visibles se partagent le budget', () => {
    const s = 1.2
    const boxes = [boite(0, 0, s), boite(600 * s, 0, s)]
    const plans = planifierRenduNet(
      boxes,
      { x: 0, y: 0, w: 1500, h: 900 },
      s,
      2,
      1.5,
    )
    expect(plans.map((p) => p.page)).toEqual([0, 1])
    expect(plans[0].echelle).toBeCloseTo(plans[1].echelle)
  })

  it('bords sur des pixels entiers, zone cohérente avec le canvas', () => {
    const [p] = planifierRenduNet(
      [boite(0, 0, 3.3)],
      { x: 333.3, y: 777.7, w: 640.1, h: 480.9 },
      3.3,
      1.75,
      1.5,
    )
    expect(Number.isInteger(p.decalageX)).toBe(true)
    expect(p.zone.x * p.echelle).toBeCloseTo(p.decalageX)
    expect(p.zone.w * p.echelle).toBeCloseTo(p.largeurPx)
    expect(p.zone.h * p.echelle).toBeCloseTo(p.hauteurPx)
  })

  it('entrées invalides : rien', () => {
    expect(planifierRenduNet([boite(0, 0, 1)], vue, 0, 2, 1.5)).toEqual([])
    expect(
      planifierRenduNet([boite(0, 0, 4)], { ...vue, w: 0 }, 4, 2, 1.5),
    ).toEqual([])
  })
})

describe('calqueSuffit', () => {
  const s = 4
  const plan = (x: number, y: number) =>
    planifierRenduNet([boite(0, 0, s)], { x, y, w: 800, h: 600 }, s, 2, 1.5)[0]

  it('un petit défilement dans la marge ne redessine rien', () => {
    expect(calqueSuffit(plan(1000, 1000), plan(1100, 1050))).toBe(true)
  })

  it('un défilement qui sort de la marge redessine', () => {
    expect(calqueSuffit(plan(1000, 1000), plan(1500, 1000))).toBe(false)
  })

  it('autre zoom : redessine', () => {
    const autre = planifierRenduNet(
      [boite(0, 0, 3)],
      { x: 750, y: 750, w: 800, h: 600 },
      3,
      2,
      1.5,
    )[0]
    expect(calqueSuffit(plan(1000, 1000), autre)).toBe(false)
    expect(calqueSuffit(undefined, autre)).toBe(false)
  })
})
