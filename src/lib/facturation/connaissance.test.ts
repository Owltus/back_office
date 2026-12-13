import { describe, expect, it } from 'vitest'
import fc from 'fast-check'

import { probaFor } from '#/components/facturation/confidence.ts'
import {
  appliquerAuPool,
  appliquerAuSavoir,
  connaissance,
  depuisV2,
  oublierDesCodes,
  oublierEmetteur,
  savoirVide,
} from '#/lib/facturation/connaissance.ts'
import type { SavoirEmetteur } from '#/lib/facturation/connaissance.ts'
import type { DetectionV2, ScoreV2 } from '#/lib/facturation/detectV2.ts'
import { bumpIssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import {
  apportsGlobal,
  apprendreDocument,
  etatEmetteursVide,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'
import type { Detection } from '#/lib/facturation/types.ts'
import { mergePools } from '#/lib/facturation/wordpool.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Bascule vers le moteur v2 (étape 8) : adaptateur vers la forme de l'écran,
 * règle de repli, et patchs optimistes = règle de la base.
 */

const ancienne = (d: Partial<Detection> = {}): Detection => ({
  supplier: 'Fournisseur',
  code: 'VIEUX',
  codes: ['VIEUX', 'AUTRE'],
  matchedKeyword: 'motcle',
  confidence: 0.7,
  learned: false,
  hints: { date: '2026-12-01', invoiceNumber: 'F12', amount: '12,00' },
  scores: [
    { code: 'VIEUX', proba: 0.7, words: ['a'], source: 'words' },
    { code: 'AUTRE', proba: 0.3, words: ['b'], source: 'words' },
  ],
  abstained: false,
  familyPrior: { F: 1 },
  familyReady: true,
  ...d,
})

const score = (code: string, proba: number, presents = 1): ScoreV2 => ({
  code,
  proba,
  mots: ['mot'],
  manquants: [],
  detail: {
    presents,
    absents: 0,
    couverture: 1,
    habitude: 0,
    refus: 0,
    montant: false,
    facturesEmetteur: 3,
  },
})

const v2 = (d: Partial<DetectionV2> = {}): DetectionV2 => ({
  codes: ['A', 'B'],
  scores: [
    score('A', 0.95),
    score('B', 0.8),
    score('C', 0.2),
    score('D', 0.1, 0),
  ],
  abstention: false,
  habitudeSeule: false,
  ...d,
})

describe('adaptateur v2 → Detection', () => {
  it('codes, pourcentages et indices de l ancienne détection', () => {
    const d = depuisV2(ancienne(), v2())
    expect(d.codes).toEqual(['A', 'B'])
    expect(d.code).toBe('A')
    expect(probaFor('A', d)).toBeCloseTo(0.95)
    expect(probaFor('B', d)).toBeCloseTo(0.8)
    // Une imputation que les mots soutiennent garde son % (liste de choix).
    expect(probaFor('C', d)).toBeCloseTo(0.2)
    // Sans aucun mot : pas montrée.
    expect(probaFor('D', d)).toBeUndefined()
    // Ce qui ne vient pas du moteur reste celui de l'ancienne détection.
    expect(d.hints).toEqual(ancienne().hints)
    expect(d.familyPrior).toEqual({ F: 1 })
    expect(d.supplier).toBe('Fournisseur')
    expect(d.abstained).toBe(false)
  })

  it('abstention : rien de proposé, rien de pré-coché', () => {
    const d = depuisV2(
      ancienne(),
      v2({ codes: [], abstention: true, scores: [score('C', 0.2)] }),
    )
    expect(d.codes).toEqual([])
    expect(d.code).toBeNull()
    expect(d.confidence).toBe(0)
    expect(d.abstained).toBe(true)
  })

  it('habitude seule : marquée comme venant de l émetteur', () => {
    const d = depuisV2(
      ancienne(),
      v2({ codes: ['A'], habitudeSeule: true, scores: [score('A', 0.7, 0)] }),
    )
    expect(d.fromIssuerOnly).toBe(true)
    expect(d.scores?.[0]).toMatchObject({ code: 'A', source: 'issuer' })
  })
})

describe('connaissance lue par l écran', () => {
  it('comptes tirés des émetteurs et de leurs imputations', () => {
    const issuerCodes: IssuerCodes = {
      perIssuer: { ombrelune: { A: 2, B: 1, Z: 0 }, quintavelle: { A: 1 } },
    }
    const issuers = [
      { name: 'ombrelune', display: 'Ombrelune', count: 3 },
      { name: 'quintavelle', display: 'Quintavelle', count: 1 },
    ]
    const savoir: SavoirEmetteur = {
      nuages: { A: { bravolin: 2 } },
      refus: { B: 1 },
      montants: { A: [12] },
    }
    const c = connaissance(
      { courants: ['siret'], voix: { A: { vis: 2 } }, total: { vis: 2 } },
      { ombrelune: savoir },
      issuerCodes,
      issuers,
    )
    expect(c.emetteurs.factures).toEqual({ ombrelune: 3, quintavelle: 1 })
    expect(c.emetteurs.facturesCode.ombrelune).toEqual({ A: 2, B: 1 })
    expect(c.emetteurs.nuages.ombrelune).toEqual(savoir.nuages)
    expect(c.emetteurs.nuages.quintavelle).toBeUndefined()
    // Le global compte des FOURNISSEURS, pas des factures.
    expect(c.global.fournisseursCode).toEqual({ A: 2, B: 1 })
    expect(c.global.fournisseurs).toBe(2)
    expect(c.global.voix.A).toEqual({ vis: 2 })
    // La liste livrée vaut une voix par mot-clé.
    expect(c.global.voix.HECOMMOTAo.booking).toBe(1)
    expect([...c.global.courants]).toEqual(['siret'])
  })
})

// --- Patchs optimistes : même règle que la base -----------------------------

const code = fc.constantFrom('A', 'B', 'C', 'D')
const mot = fc.constantFrom('bravolin', 'castiron', 'fendrape', 'molquin')
const mots = fc.dictionary(mot, fc.integer({ min: 0, max: 5 }))
const emetteurs = ['ombrelune', 'quintavelle'] as const
const docArb: fc.Arbitrary<DocumentAppris> = fc.record({
  emetteur: fc.constantFrom<string | null>(...emetteurs, 'abc', null),
  codes: fc.uniqueArray(code, { maxLength: 3 }),
  deltas: mots,
  lignes: fc.option(
    fc.array(
      fc.record({
        code,
        montant: fc.option(fc.integer({ min: 1, max: 999 })),
        mots,
        claire: fc.boolean(),
      }),
      { maxLength: 3 },
    ),
  ),
  refus: fc.array(code, { maxLength: 3 }),
  montants: fc.option(fc.dictionary(code, fc.integer({ min: -50, max: 500 }))),
})

const savoirDe = (
  etat: ReturnType<typeof etatEmetteursVide>,
  e: string,
): SavoirEmetteur => ({
  nuages: etat.nuages[e] ?? {},
  refus: etat.refus[e] ?? {},
  montants: etat.montants[e] ?? {},
})

describe('patch optimiste par émetteur = règle de la base', () => {
  it('apprendre au savoir d un émetteur = apprendreDocument restreint à lui', () => {
    fc.assert(
      fc.property(fc.array(docArb, { maxLength: 6 }), docArb, (passe, d) => {
        const etat = passe.reduce(apprendreDocument, etatEmetteursVide())
        const apres = apprendreDocument(etat, d)
        for (const e of emetteurs)
          expect(appliquerAuSavoir(savoirDe(etat, e), e, d, 1)).toEqual(
            savoirDe(apres, e),
          )
      }),
    )
  })

  it('apprendre puis oublier redonne le savoir de départ', () => {
    fc.assert(
      fc.property(fc.array(docArb, { maxLength: 6 }), docArb, (passe, d) => {
        const etat = passe.reduce(apprendreDocument, etatEmetteursVide())
        for (const e of emetteurs) {
          const depart = savoirDe(etat, e)
          const aller = appliquerAuSavoir(depart, e, d, 1)
          expect(appliquerAuSavoir(aller, e, d, -1)).toEqual(depart)
        }
      }),
    )
  })

  it('un autre émetteur n est pas touché', () => {
    const s = savoirVide()
    const d: DocumentAppris = {
      emetteur: 'quintavelle',
      codes: ['A'],
      deltas: { bravolin: 2 },
      lignes: [],
      refus: [],
      montants: null,
    }
    expect(appliquerAuSavoir(s, 'ombrelune', d, 1)).toBe(s)
  })

  it('nuage global : apprendre puis oublier redonne le nuage de départ', () => {
    const pool = fc.dictionary(
      code,
      fc.dictionary(mot, fc.integer({ min: 1, max: 9 })),
    )
    fc.assert(
      fc.property(pool, docArb, (perCode, d) => {
        const sansVides = (p: WordPool) =>
          Object.fromEntries(
            Object.entries(p.perCode).filter(([, c]) => Object.keys(c).length),
          )
        const depart: WordPool = { perCode }
        const aller = appliquerAuPool(depart, d, 1)
        expect(sansVides(appliquerAuPool(aller, d, -1))).toEqual(
          sansVides(depart),
        )
      }),
    )
  })

  it('nuage global : patch = règle de la base (apports ajoutés, puis reconstruction)', () => {
    fc.assert(
      fc.property(fc.array(docArb, { maxLength: 6 }), (docs) => {
        // Incrémental (tampons successifs) = somme des apports (reconstruction).
        const incremental = docs.reduce<WordPool>(
          (p, d) => appliquerAuPool(p, d, 1),
          { perCode: {} },
        )
        const somme = docs.reduce<WordPool>(
          (p, d) => mergePools(p, { perCode: apportsGlobal(d) }),
          { perCode: {} },
        )
        expect(incremental).toEqual(somme)
      }),
    )
  })

  it('nuage global : à la ligne comme par émetteur, ancien chemin cartésien', () => {
    const base = {
      emetteur: null,
      deltas: { bravolin: 3, castiron: 1 },
      refus: [],
      montants: null,
    }
    const vide: WordPool = { perCode: {} }
    // Plusieurs imputations sans ligne claire : aucun mot.
    expect(
      appliquerAuPool(vide, { ...base, codes: ['A', 'B'], lignes: [] }, 1),
    ).toEqual(vide)
    // Une imputation sans ligne : la facture à moitié, même sans émetteur.
    expect(
      appliquerAuPool(vide, { ...base, codes: ['A'], lignes: [] }, 1),
    ).toEqual({ perCode: { A: { bravolin: 2, castiron: 1 } } })
    // Lignes claires : chaque ligne à son imputation seulement.
    expect(
      appliquerAuPool(
        vide,
        {
          ...base,
          codes: ['A', 'B'],
          lignes: [
            { code: 'A', montant: 1, mots: { fendrape: 2 }, claire: true },
            { code: 'B', montant: 1, mots: { molquin: 1 }, claire: false },
          ],
        },
        1,
      ),
    ).toEqual({ perCode: { A: { fendrape: 2 } } })
    // Ancien chemin (`lignes` nul) : produit cartésien, comme il a été appris.
    expect(
      appliquerAuPool(vide, { ...base, codes: ['A', 'B'], lignes: null }, 1),
    ).toEqual({
      perCode: {
        A: { bravolin: 3, castiron: 1 },
        B: { bravolin: 3, castiron: 1 },
      },
    })
  })

  it('émetteur → codes et dictionnaire : oublier défait le tampon', () => {
    const avant: IssuerCodes = { perIssuer: { ombrelune: { A: 1 } } }
    const apres = bumpIssuerCodes(avant, 'ombrelune', ['A', 'B'])
    expect(oublierDesCodes(apres, 'ombrelune', ['A', 'B'])).toEqual(avant)
    const issuers = [
      { name: 'ombrelune', display: 'O', count: 1 },
      { name: 'quintavelle', display: 'Q', count: 2 },
    ]
    expect(oublierEmetteur(issuers, 'ombrelune')).toEqual([issuers[1]])
    expect(oublierEmetteur(issuers, 'quintavelle')[1].count).toBe(1)
  })
})
