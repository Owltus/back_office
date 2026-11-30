import { describe, expect, it } from 'vitest'

import { snapRangeToWeeks } from '#/lib/parking/model.ts'

// Comparaison en 'YYYY-MM-DD' LOCAL (pas `toISOString`, qui bascule en UTC et
// décalerait d'un jour selon le fuseau de la machine de test).
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d)

describe('snapRangeToWeeks — arrondi aux semaines (lundi → dimanche)', () => {
  it('milieu de semaine → lundi de la semaine de from, dimanche de la semaine de to', () => {
    // 2026-09-14 est un lundi ; 2026-11-03 un mardi (semaine du 2 au 8 novembre).
    const r = snapRangeToWeeks(local(2026, 9, 16), local(2026, 11, 3))
    expect(ymd(r.from)).toBe('2026-09-14')
    expect(ymd(r.to)).toBe('2026-11-08')
  })

  it('from un lundi, to un dimanche → inchangés', () => {
    const r = snapRangeToWeeks(local(2026, 9, 14), local(2026, 9, 20))
    expect(ymd(r.from)).toBe('2026-09-14')
    expect(ymd(r.to)).toBe('2026-09-20')
  })

  it('from un dimanche → le lundi PRÉCÉDENT (il appartient à la semaine qui finit ce jour-là)', () => {
    // 2026-09-13 est un dimanche : sa semaine commence le lundi 7.
    const r = snapRangeToWeeks(local(2026, 9, 13), local(2026, 9, 13))
    expect(ymd(r.from)).toBe('2026-09-07')
    expect(ymd(r.to)).toBe('2026-09-13')
  })

  it('décembre → pas de débordement de l’année (les bornes suivent le calendrier)', () => {
    const r = snapRangeToWeeks(local(2026, 12, 28), local(2026, 12, 31))
    expect(ymd(r.from)).toBe('2026-12-28')
    expect(ymd(r.to)).toBe('2027-01-03')
  })

  it('idempotente : arrondir une fenêtre déjà arrondie ne change rien (sinon l’effet d’agrandissement boucle)', () => {
    const once = snapRangeToWeeks(local(2026, 7, 17), local(2027, 1, 9))
    const twice = snapRangeToWeeks(once.from, once.to)
    expect(ymd(twice.from)).toBe(ymd(once.from))
    expect(ymd(twice.to)).toBe(ymd(once.to))
  })

  it("n'élargit jamais dans le mauvais sens : from ≤ demande, to ≥ demande", () => {
    const from = local(2026, 8, 31)
    const to = local(2026, 9, 1)
    const r = snapRangeToWeeks(from, to)
    expect(r.from.getTime()).toBeLessThanOrEqual(from.getTime())
    expect(r.to.getTime()).toBeGreaterThanOrEqual(to.getTime())
  })

  it("ignore l'heure des bornes reçues (résultat à minuit local)", () => {
    const r = snapRangeToWeeks(
      new Date(2026, 8, 14, 23, 59, 59),
      new Date(2026, 8, 14, 0, 0, 1),
    )
    expect(r.from.getHours()).toBe(0)
    expect(r.to.getHours()).toBe(0)
    expect(ymd(r.from)).toBe('2026-09-14')
    expect(ymd(r.to)).toBe('2026-09-20')
  })

  it('la clé reste STABLE d’un jour à l’autre au sein de la semaine', () => {
    // Deux fenêtres glissantes [J-52, J+21] pour deux jours de la même semaine
    // (lundi 14 et mercredi 16 septembre 2026) : les deux bornes doivent coïncider.
    const win = (today: Date) =>
      snapRangeToWeeks(
        new Date(today.getFullYear(), today.getMonth(), today.getDate() - 52),
        new Date(today.getFullYear(), today.getMonth(), today.getDate() + 21),
      )
    const lundi = win(local(2026, 9, 14))
    const mercredi = win(local(2026, 9, 16))
    expect(ymd(lundi.from)).toBe(ymd(mercredi.from))
    expect(ymd(lundi.to)).toBe(ymd(mercredi.to))
  })
})
