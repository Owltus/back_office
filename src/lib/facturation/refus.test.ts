import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  ajouterCode,
  changerCodes,
  retirerCode,
} from '#/lib/facturation/refus.ts'
import type { ApresGeste } from '#/lib/facturation/refus.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

const detection = (codes: string[]) =>
  ({ codes }) as unknown as InvoiceRecord['detection']

const depart = (proposes: string[]) => ({
  codes: [...proposes],
  detection: detection(proposes),
  refuses: [] as string[],
})

describe('refus (D6)', () => {
  it('une proposition retirée est un refus, remise elle ne l’est plus', () => {
    const r0 = depart(['A', 'B'])
    const r1 = { ...r0, ...retirerCode(r0, 'A') }
    expect(r1).toMatchObject({ codes: ['B'], refuses: ['A'] })
    const r2 = { ...r1, ...ajouterCode(r1, 'A') }
    expect(r2).toMatchObject({ codes: ['B', 'A'], refuses: [] })
  })
  it('un code ajouté à la main puis retiré n’est jamais un refus', () => {
    const r0 = depart(['A'])
    const r1 = { ...r0, ...ajouterCode(r0, 'Z') }
    const r2 = { ...r1, ...retirerCode(r1, 'Z') }
    expect(r2).toMatchObject({ codes: ['A'], refuses: [] })
  })
  it('la liste des imputations : diff entre avant et après', () => {
    const r0 = depart(['A', 'B', 'C'])
    expect(changerCodes(r0, ['C', 'D'])).toEqual({
      codes: ['C', 'D'],
      refuses: ['A', 'B'],
    })
  })
  it('sans détection, rien n’est un refus', () => {
    expect(
      retirerCode({ codes: ['A'], detection: null, refuses: [] }, 'A'),
    ).toEqual({ codes: [], refuses: [] })
  })
})

type Geste = { type: 'retirer' | 'ajouter'; code: string }

const CODES = ['A', 'B', 'C', 'D', 'E']
const arbGeste: fc.Arbitrary<Geste> = fc.record({
  type: fc.constantFrom('retirer' as const, 'ajouter' as const),
  code: fc.constantFrom(...CODES),
})

function jouer(
  proposes: string[],
  gestes: Geste[],
  appliquer: (r: ReturnType<typeof depart>, g: Geste) => ApresGeste = (r, g) =>
    g.type === 'retirer' ? retirerCode(r, g.code) : ajouterCode(r, g.code),
) {
  let r = depart(proposes)
  for (const g of gestes) r = { ...r, ...appliquer(r, g) }
  return r
}

describe('refus : propriétés', () => {
  const arbProposes = fc.uniqueArray(fc.constantFrom(...CODES), {
    maxLength: 4,
  })
  it('refuses ∩ codes = ∅, et refuses = proposés absents à la fin', () => {
    fc.assert(
      fc.property(arbProposes, fc.array(arbGeste), (proposes, gestes) => {
        const r = jouer(proposes, gestes)
        expect(r.refuses.filter((c) => r.codes.includes(c))).toEqual([])
        expect([...r.refuses].sort()).toEqual(
          proposes.filter((c) => !r.codes.includes(c)).sort(),
        )
      }),
    )
  })
  it('l’ordre des gestes ne change rien au résultat final', () => {
    fc.assert(
      fc.property(
        arbProposes,
        fc.array(arbGeste),
        fc.nat(),
        (proposes, gestes, graine) => {
          const a = jouer(proposes, gestes)
          // Permutation qui mène aux mêmes codes retenus (même ensemble).
          const melange = [...gestes].sort(
            (x, y) =>
              ((CODES.indexOf(x.code) * 7 + graine) % 5) -
              ((CODES.indexOf(y.code) * 7 + graine) % 5),
          )
          const b = jouer(proposes, melange)
          if ([...a.codes].sort().join() !== [...b.codes].sort().join()) return
          expect([...a.refuses].sort()).toEqual([...b.refuses].sort())
        },
      ),
    )
  })
  it('mutation « tout retrait est un refus » : attrapée', () => {
    // Version fausse : un code ajouté à la main puis retiré devient un refus.
    const faux = (r: ReturnType<typeof depart>, g: Geste): ApresGeste => {
      if (g.type === 'ajouter') return ajouterCode(r, g.code)
      const vrai = retirerCode(r, g.code)
      return r.codes.includes(g.code) && !vrai.refuses.includes(g.code)
        ? { ...vrai, refuses: [...vrai.refuses, g.code] }
        : vrai
    }
    const attrapee = fc.check(
      fc.property(arbProposes, fc.array(arbGeste), (proposes, gestes) => {
        const r = jouer(proposes, gestes, faux)
        expect([...r.refuses].sort()).toEqual(
          proposes.filter((c) => !r.codes.includes(c)).sort(),
        )
      }),
    )
    expect(attrapee.failed).toBe(true)
  })
})
