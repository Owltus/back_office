import { describe, it } from 'vitest'
import fc from 'fast-check'

import { issuerKey } from '#/lib/facturation/text.ts'
import { levenshtein, similarity } from '#/lib/facturation/similarity.ts'
import {
  bumpIssuerCodes,
  mergeIssuerCodes,
  type IssuerCodes,
} from '#/lib/facturation/issuerCodes.ts'
import {
  mergeDenylist,
  removeDeny,
  type IssuerDenylist,
} from '#/lib/facturation/issuerDenylist.ts'

/*
 * Propriétés générées (fast-check) sur le noyau de `src/lib/facturation/` — en COMPLÉMENT de
 * `facturation.test.ts` (couverture par l'exemple, ~107 cas), jamais en doublon. Ici : des
 * invariants vérifiés sur un grand nombre d'entrées ALÉATOIRES plutôt que des cas choisis à la
 * main — la distance de Levenshtein comme oracle mathématique, l'immutabilité des fusions de
 * modèles. (La denylist du moteur : `detectV2.test.ts`.)
 */

// --- Générateurs partagés --------------------------------------------------

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('')
const letter = fc.constantFrom(...LETTERS)

/** Un « mot » ASCII minuscule, 2 à 8 lettres — alphabet restreint et contrôlé, pour pouvoir
 *  raisonner sur ce que `normalize` (NFD + retrait du non-ASCII) en fait. */
const word = fc
  .array(letter, { minLength: 2, maxLength: 8 })
  .map((cs) => cs.join(''))

/** Chaîne ASCII quelconque (lettres, chiffres, ponctuation, espaces) — pour les propriétés
 *  mathématiques pures (Levenshtein, similarity) où le CONTENU n'a pas besoin d'avoir un sens
 *  métier, seulement d'exercer la fonction sur des cas variés (dont chaînes vides, répétitions). */
const anyAsciiString = fc.string({ minLength: 0, maxLength: 20 })

describe('issuerKey — stabilité par normalisation (propriété)', () => {
  /** Table d'accentuation : chaque voyelle ASCII a des variantes accentuées qui, une fois
   *  passées par `normalize` (NFD + retrait des caractères hors ASCII), redonnent EXACTEMENT
   *  la voyelle ASCII d'origine (le diacritique, isolé par la décomposition NFD, est retiré). */
  const ACCENTS: Record<string, string[]> = {
    a: ['à', 'â', 'ä'],
    e: ['é', 'è', 'ê', 'ë'],
    i: ['î', 'ï'],
    o: ['ô', 'ö'],
    u: ['ù', 'û', 'ü'],
    c: ['ç'],
  }

  function accentuate(w: string): string {
    return w
      .split('')
      .map((ch) => {
        const variants = ACCENTS[ch]
        return variants ? variants[0] : ch
      })
      .join('')
  }

  /** Spécification d'un mot mutable : le mot de base + les cosmétiques à lui appliquer. */
  const wordSpec = fc.record({
    base: word,
    accent: fc.boolean(),
    upper: fc.boolean(),
    trailingPunct: fc.constantFrom('', ',', ';', '.', '!', ')', ' - '),
  })

  it('ponctuation, casse, espaces doublés et accents ne changent pas la clé', () => {
    fc.assert(
      fc.property(
        fc.array(wordSpec, { minLength: 1, maxLength: 5 }),
        fc.constantFrom(' ', '  ', '   '),
        (specs, spacer) => {
          const base = specs.map((s) => s.base).join(' ')
          const mutated = specs
            .map((s) => {
              let w = s.accent ? accentuate(s.base) : s.base
              if (s.upper) w = w.toUpperCase()
              return w + s.trailingPunct
            })
            .join(spacer)

          return issuerKey(base) === issuerKey(mutated)
        },
      ),
      { numRuns: 500 },
    )
  })

  it('le SIREN prime : à SIREN identique, le libellé n’influence plus la clé', () => {
    fc.assert(
      fc.property(
        anyAsciiString,
        anyAsciiString,
        fc
          .array(fc.integer({ min: 0, max: 9 }), { minLength: 9, maxLength: 9 })
          .map((ds) => ds.join('')),
        (labelA, labelB, siren) => {
          const keyA = issuerKey(labelA, siren)
          const keyB = issuerKey(labelB, siren)
          return keyA === keyB && keyA === `siren:${siren}`
        },
      ),
      { numRuns: 300 },
    )
  })
})

describe('levenshtein — vraie distance (propriété, oracle mathématique)', () => {
  it('symétrique : d(a,b) === d(b,a)', () => {
    fc.assert(
      fc.property(anyAsciiString, anyAsciiString, (a, b) => {
        return levenshtein(a, b) === levenshtein(b, a)
      }),
      { numRuns: 2000 },
    )
  })

  it('nulle si et seulement si les chaînes sont égales', () => {
    fc.assert(
      fc.property(anyAsciiString, anyAsciiString, (a, b) => {
        const d = levenshtein(a, b)
        return a === b ? d === 0 : d > 0
      }),
      { numRuns: 2000 },
    )
  })

  it('inégalité triangulaire : d(a,c) <= d(a,b) + d(b,c)', () => {
    fc.assert(
      fc.property(anyAsciiString, anyAsciiString, anyAsciiString, (a, b, c) => {
        return levenshtein(a, c) <= levenshtein(a, b) + levenshtein(b, c)
      }),
      { numRuns: 2000 },
    )
  })
})

describe('similarity — bornée dans [0, 1] (propriété)', () => {
  it('reste dans [0, 1], et vaut exactement 1 pour deux chaînes identiques', () => {
    fc.assert(
      fc.property(anyAsciiString, anyAsciiString, (a, b) => {
        const r = similarity(a, b)
        if (r < 0 || r > 1) return false
        if (a === b && r !== 1) return false
        return true
      }),
      { numRuns: 1000 },
    )
  })
})

describe('immutabilité des fusions de modèles (propriété)', () => {
  const CODES = ['A', 'B', 'C', 'D']
  const ISSUERS = ['martin', 'dupont', 'edf', 'sfr']

  const codeArb = fc.constantFrom(...CODES)
  const issuerArb = fc.constantFrom(...ISSUERS)

  const countCellArb = fc.dictionary(codeArb, fc.integer({ min: 0, max: 20 }))
  const issuerCodesArb: fc.Arbitrary<IssuerCodes> = fc
    .dictionary(issuerArb, countCellArb)
    .map((perIssuer) => ({ perIssuer }))

  const denylistArb: fc.Arbitrary<IssuerDenylist> = fc
    .dictionary(
      issuerArb,
      fc.uniqueArray(codeArb, { minLength: 0, maxLength: 4 }),
    )
    .map((raw) => ({
      perIssuer: Object.fromEntries(
        Object.entries(raw).map(([k, arr]) => [k, new Set(arr)]),
      ),
    }))

  it('mergeIssuerCodes ne modifie aucun de ses arguments', () => {
    fc.assert(
      fc.property(issuerCodesArb, issuerCodesArb, (a, b) => {
        const aBefore = structuredClone(a)
        const bBefore = structuredClone(b)
        mergeIssuerCodes(a, b)
        return (
          JSON.stringify(a) === JSON.stringify(aBefore) &&
          JSON.stringify(b) === JSON.stringify(bBefore)
        )
      }),
      { numRuns: 200 },
    )
  })

  it('bumpIssuerCodes ne modifie pas son modèle source', () => {
    fc.assert(
      fc.property(
        issuerCodesArb,
        issuerArb,
        fc.array(codeArb, { minLength: 0, maxLength: 4 }),
        (model, key, codes) => {
          const before = structuredClone(model)
          bumpIssuerCodes(model, key, codes)
          return JSON.stringify(model) === JSON.stringify(before)
        },
      ),
      { numRuns: 200 },
    )
  })

  it('mergeDenylist ne modifie aucun de ses arguments', () => {
    fc.assert(
      fc.property(denylistArb, denylistArb, (a, b) => {
        const aBefore = structuredClone(a)
        const bBefore = structuredClone(b)
        mergeDenylist(a, b)
        return (
          JSON.stringify(a, replacer) === JSON.stringify(aBefore, replacer) &&
          JSON.stringify(b, replacer) === JSON.stringify(bBefore, replacer)
        )
      }),
      { numRuns: 200 },
    )
  })

  it('removeDeny ne modifie pas son modèle source', () => {
    fc.assert(
      fc.property(denylistArb, issuerArb, codeArb, (model, key, code) => {
        const before = structuredClone(model)
        removeDeny(model, key, code)
        return (
          JSON.stringify(model, replacer) === JSON.stringify(before, replacer)
        )
      }),
      { numRuns: 200 },
    )
  })
})

/** `JSON.stringify` ne sait pas sérialiser un `Set` (donnerait `{}`) : ce replacer le rend
 *  comparable, uniquement pour ces assertions d'immutabilité. */
function replacer(_key: string, value: unknown): unknown {
  return value instanceof Set ? [...value].sort() : value
}
