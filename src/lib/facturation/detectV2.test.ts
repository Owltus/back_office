import { describe, expect, it } from 'vitest'
import fc from 'fast-check'

import {
  detectV2,
  HABITUDE_PROBA,
  LIVRE_PROBA,
  plafondProba,
  REGLAGES_V2,
  retraitRefus,
} from '#/lib/facturation/detectV2.ts'
import type { ConnaissanceV2 } from '#/lib/facturation/detectV2.ts'
import { nuageGlobal } from '#/lib/facturation/connaissance.ts'
import {
  savoirGlobal,
  savoirGlobalVide,
} from '#/lib/facturation/motsPertinents.ts'
import {
  apprendreDocument,
  etatEmetteursVide,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type {
  DocumentAppris,
  EtatEmetteurs,
} from '#/lib/facturation/nuagesEmetteur.ts'
import { sansMots } from '#/lib/facturation/fournisseursLivres.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'

/*
 * Moteur v2 : chaque imputation jugée seule. Les chiffres d'ensemble sont au banc
 * (`test/banc/detectV2.banc.test.ts`) ; ici, les règles une par une.
 */

/** Connaissance construite en apprenant des factures « à la ligne ». */
function connaissance(
  factures: {
    lignes: [string, string][]
    refus?: string[]
    emetteur?: string
  }[],
): ConnaissanceV2 {
  let emetteurs: EtatEmetteurs = etatEmetteursVide()
  const docs: DocumentAppris[] = []
  for (const f of factures) {
    const codes = [...new Set(f.lignes.map(([c]) => c))]
    const texte = f.lignes.map(([, t]) => t).join(' ')
    const d: DocumentAppris = {
      emetteur: f.emetteur ?? 'ombrelune',
      codes,
      deltas: countTokens(texte),
      lignes: f.lignes.map(([code, t]) => ({
        code,
        montant: null,
        mots: countTokens(t),
        claire: true,
      })),
      refus: f.refus ?? [],
      montants: null,
    }
    emetteurs = apprendreDocument(emetteurs, d)
    docs.push(d)
  }
  return {
    emetteurs,
    global: nuageGlobal(
      savoirGlobal(docs),
      { perIssuer: emetteurs.facturesCode },
      Object.entries(emetteurs.factures).map(([name, count]) => ({
        name,
        display: name,
        count,
      })),
    ),
  }
}

const QUATRE: [string, string][] = [
  ['A', 'bravolin castiron grenuche'],
  ['B', 'fendrape molquin ostrabel'],
  ['C', 'nubelix tramolin vescadre'],
  ['D', 'halbrique sindoval trevaille'],
]

describe('detectV2 — chaque imputation jugée seule', () => {
  it('après 25 factures aux 4 mêmes imputations, une facture à une seule reçoit celle-là seule', () => {
    const c = connaissance(
      Array.from({ length: 25 }, () => ({ lignes: QUATRE })),
    )
    for (const [code, texte] of QUATRE) {
      const d = detectV2({ texte, emetteur: 'ombrelune' }, c)
      expect(d.codes).toEqual([code])
    }
    // Et la facture aux quatre reçoit les quatre (pas de plafond à 3).
    const toutes = detectV2(
      { texte: QUATRE.map(([, t]) => t).join(' '), emetteur: 'ombrelune' },
      c,
    )
    expect([...toutes.codes].sort()).toEqual(['A', 'B', 'C', 'D'])
  })

  it('un mot habituel ABSENT fait baisser l imputation', () => {
    const c = connaissance(
      Array.from({ length: 6 }, () => ({
        lignes: [['A', 'bravolin castiron grenuche pelivar']] as [
          string,
          string,
        ][],
      })),
    )
    const complet = detectV2(
      { texte: 'bravolin castiron grenuche pelivar', emetteur: 'ombrelune' },
      c,
    ).scores[0]
    const partiel = detectV2({ texte: 'bravolin', emetteur: 'ombrelune' }, c)
      .scores[0]
    expect(partiel.proba).toBeLessThan(complet.proba)
    expect(partiel.manquants).toContain('castiron')
  })

  it('un refus répété fait baisser, jusqu à ne plus proposer', () => {
    // B se reconnaît à « fendrape ». Ensuite, des factures de A portent ce mot hors de
    // leurs lignes : B y est proposée, puis retirée à chaque fois (refus).
    const base = [
      ...Array.from({ length: 3 }, () => ({
        lignes: [['B', 'fendrape']] as [string, string][],
      })),
      ...Array.from({ length: 3 }, () => ({
        lignes: [['A', 'bravolin castiron']] as [string, string][],
      })),
    ]
    const entree = {
      texte: 'bravolin castiron fendrape',
      emetteur: 'ombrelune',
    }
    const pB = (d: ReturnType<typeof detectV2>) =>
      d.scores.find((s) => s.code === 'B')!.proba
    const sans = detectV2(entree, connaissance(base))
    expect(sans.codes).toContain('B')
    const refusee = (n: number) =>
      connaissance([
        ...base,
        ...Array.from({ length: n }, () => ({
          lignes: [['A', 'bravolin castiron']] as [string, string][],
          refus: ['B'],
        })),
      ])
    // B a 3 factures : 1 et 3 refus ne retirent rien (seule l'habitude bouge),
    // 8 refus (5 en trop) la font tomber.
    const p = [1, 3, 8].map((n) => pB(detectV2(entree, refusee(n))))
    expect(p[0]).toBeLessThanOrEqual(pB(sans))
    expect(p[1]).toBeLessThanOrEqual(p[0])
    expect(detectV2(entree, refusee(3)).codes).toContain('B')
    expect(p[2]).toBeLessThan(p[1])
    expect(detectV2(entree, refusee(8)).codes).toEqual(['A'])
  })

  it('un refus ne fait tomber que si les refus dépassent les confirmations', () => {
    // Retrait nul tant que refus ≤ factures de l'imputation chez l'émetteur.
    expect(retraitRefus(1, 2, REGLAGES_V2)).toBe(0)
    expect(retraitRefus(2, 2, REGLAGES_V2)).toBe(0)
    expect(retraitRefus(3, 2, REGLAGES_V2)).toBeGreaterThan(2)
    expect(retraitRefus(-4, 0, REGLAGES_V2)).toBe(0)
    // Imputation jeune (vue 2 fois), refusée une fois : toujours proposée.
    const vue2 = [
      { lignes: [['B', 'fendrape molquin']] as [string, string][] },
      { lignes: [['B', 'fendrape molquin']] as [string, string][] },
      { lignes: [['A', 'bravolin castiron']] as [string, string][] },
      {
        lignes: [['A', 'bravolin castiron']] as [string, string][],
        refus: ['B'],
      },
    ]
    const entree = { texte: 'fendrape molquin', emetteur: 'ombrelune' }
    expect(detectV2(entree, connaissance(vue2)).codes).toEqual(['B'])
    const sans = detectV2(entree, connaissance(vue2)).scores[0].proba
    // Trois refus pour deux confirmations : elle baisse ; huit : plus proposée.
    const plus = (n: number) => [
      ...vue2,
      ...Array.from({ length: n }, () => ({
        lignes: [['A', 'bravolin castiron']] as [string, string][],
        refus: ['B'],
      })),
    ]
    const pB = (n: number) =>
      detectV2(entree, connaissance(plus(n))).scores.find(
        (x) => x.code === 'B',
      )!.proba
    expect(pB(2)).toBeLessThan(sans)
    expect(detectV2(entree, connaissance(plus(7))).codes).toEqual([])
  })

  it('comptes incohérents (imputation vue plus souvent que son émetteur) : % fini', () => {
    const c = connaissance([
      { lignes: [['A', 'bravolin castiron']] as [string, string][] },
    ])
    c.emetteurs.facturesCode.ombrelune = { A: 9 }
    c.emetteurs.factures.ombrelune = 2
    c.global.fournisseursCode = { A: 9 }
    c.global.fournisseurs = 2
    const d = detectV2({ texte: 'bravolin castiron', emetteur: 'ombrelune' }, c)
    const a = d.scores.find((x) => x.code === 'A')!
    expect(Number.isFinite(a.detail.habitude)).toBe(true)
    expect(a.proba).toBeGreaterThan(0.5)
    expect(d.codes).toEqual(['A'])
    // Comptes négatifs : rien de non fini non plus.
    c.emetteurs.facturesCode.ombrelune = { A: -1 }
    c.emetteurs.factures.ombrelune = -3
    for (const x of detectV2({ texte: 'bravolin', emetteur: 'ombrelune' }, c)
      .scores)
      for (const v of Object.values(x.detail))
        if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true)
  })

  it('aucun mot parlant : l habituelle du fournisseur dès sa première facture, à 60 % au plus', () => {
    const fois = (n: number) =>
      connaissance(
        Array.from({ length: n }, () => ({
          lignes: [['A', 'bravolin castiron']] as [string, string][],
        })),
      )
    for (const n of [1, 8])
      for (const texte of ['', 'zorglub']) {
        const d = detectV2({ texte, emetteur: 'ombrelune' }, fois(n))
        expect(d).toMatchObject({ codes: ['A'], habitudeSeule: true })
        expect(d.scores[0]).toMatchObject({ code: 'A' })
        expect(d.scores[0].proba).toBeLessThanOrEqual(HABITUDE_PROBA)
      }
    // Refusée plus souvent que retenue, ou interdite : non.
    const refusee = fois(1)
    refusee.emetteurs.refus.ombrelune = { A: 2 }
    const entree = { texte: 'zorglub', emetteur: 'ombrelune' }
    expect(detectV2(entree, refusee).codes).toEqual([])
    expect(
      detectV2({ ...entree, deny: new Set(['A']) }, fois(8)).codes,
    ).toEqual([])
    // Deux imputations qui se partagent ses factures : pas d'habituelle.
    const partage = connaissance([
      { lignes: [['A', 'bravolin']] },
      { lignes: [['B', 'fendrape']] },
    ])
    expect(detectV2(entree, partage).codes).toEqual([])
    // Plusieurs imputations habituelles à égalité (émetteur toujours à 4
    // imputations, aucune ligne claire) : pas de devinette.
    const quatre = connaissance(
      Array.from({ length: 25 }, () => ({ lignes: QUATRE })),
    )
    const q = detectV2({ texte: 'zorglub', emetteur: 'ombrelune' }, quatre)
    expect(q).toMatchObject({
      codes: [],
      abstention: true,
      habitudeSeule: false,
    })
  })

  it('des mots qui contredisent : doute dès 3 factures, habitude avant', () => {
    // « bravolin » ne couvre qu'un mot sur dix de ce que A montre d'habitude.
    const lignes: [string, string][] = [
      [
        'A',
        'bravolin castiron grenuche doravel pelivar ostrabel nubelix tramolin vescadre halbrique',
      ],
    ]
    const c = (n: number) =>
      connaissance(Array.from({ length: n }, () => ({ lignes })))
    const entree = { texte: 'bravolin', emetteur: 'ombrelune' }
    expect(detectV2(entree, c(3))).toMatchObject({
      codes: [],
      abstention: true,
    })
    expect(detectV2(entree, c(1)).codes).toEqual(['A'])
  })

  it('l émetteur mûr restreint les imputations possibles ; un émetteur inconnu les voit toutes', () => {
    const c = connaissance([
      ...Array.from({ length: 4 }, () => ({
        lignes: [['A', 'bravolin castiron']] as [string, string][],
      })),
      { lignes: [['Z', 'zorglub zigomar']], emetteur: 'quintavelle' },
      { lignes: [['Z', 'zorglub zigomar']], emetteur: 'quintavelle' },
    ])
    const texte = 'zorglub zigomar'
    // Z n'est pas jugée chez lui ; aucun de ses mots à lui : son habituelle.
    const chezLui = detectV2({ texte, emetteur: 'ombrelune' }, c)
    expect(chezLui).toMatchObject({ codes: ['A'], habitudeSeule: true })
    expect(chezLui.scores.map((x) => x.code)).toEqual(['A'])
    // Un inconnu voit Z, mais deux mots d'un seul fournisseur ne la proposent pas.
    const inconnu = detectV2({ texte, emetteur: 'brumaval' }, c)
    expect(inconnu.codes).toEqual([])
    expect(inconnu.scores.map((x) => x.code)).toContain('Z')
  })

  it('jamais 100 % : plafond selon les factures de l imputation chez l émetteur', () => {
    expect(plafondProba(0)).toBeCloseTo(0.9)
    expect(plafondProba(3)).toBeCloseTo(0.95)
    expect(plafondProba(1000)).toBe(0.99)
    const c = connaissance(
      Array.from({ length: 200 }, () => ({ lignes: QUATRE })),
    )
    for (const s of detectV2({ texte: QUATRE[0][1], emetteur: 'ombrelune' }, c)
      .scores)
      expect(s.proba).toBeLessThan(1)
  })
})

describe('detectV2 — invariants (propriétés)', () => {
  const CODES = ['C1', 'C2', 'C3', 'C4', 'C5']
  const MOTS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'booking']
  const ligne = fc.tuple(
    fc.constantFrom(...CODES),
    fc
      .array(fc.constantFrom(...MOTS), { minLength: 1, maxLength: 3 })
      .map((m) => m.join(' ')),
  )
  const facture = fc.record({
    lignes: fc.array(ligne, { minLength: 1, maxLength: 3 }),
    refus: fc.array(fc.constantFrom(...CODES), { maxLength: 2 }),
    emetteur: fc.constantFrom('ombrelune', 'quintavelle'),
  })
  const texte = fc
    .array(fc.constantFrom(...MOTS, 'zorglub'), { maxLength: 8 })
    .map((m) => m.join(' '))

  it('aucun code interdit (denylist) n est jamais proposé ; % dans [0, 1] ; au plus 6', () => {
    fc.assert(
      fc.property(
        fc.array(facture, { maxLength: 12 }),
        texte,
        fc.constantFrom('ombrelune', 'quintavelle', 'brumaval', null),
        fc.subarray(CODES, { minLength: 1 }),
        (passe, t, emetteur, interdits) => {
          const deny = new Set(interdits)
          const d = detectV2({ texte: t, emetteur, deny }, connaissance(passe))
          expect(d.codes.filter((c) => deny.has(c))).toEqual([])
          expect(d.scores.filter((s) => deny.has(s.code))).toEqual([])
          expect(d.codes.length).toBeLessThanOrEqual(6)
          for (const s of d.scores) {
            expect(s.proba).toBeGreaterThanOrEqual(0)
            expect(s.proba).toBeLessThanOrEqual(1)
          }
          // Une proposition est toujours une imputation jugée (dans `scores`).
          for (const c of d.codes)
            expect(d.scores.some((s) => s.code === c)).toBe(true)
        },
      ),
      { numRuns: 300 },
    )
  })

  it('le seuil des réglages est bien celui appliqué', () => {
    fc.assert(
      fc.property(fc.array(facture, { maxLength: 10 }), texte, (passe, t) => {
        const d = detectV2(
          { texte: t, emetteur: 'ombrelune' },
          connaissance(passe),
        )
        if (d.habitudeSeule) return
        for (const c of d.codes)
          expect(
            d.scores.find((s) => s.code === c)!.proba,
          ).toBeGreaterThanOrEqual(Math.min(REGLAGES_V2.seuil, 0.6))
      }),
      { numRuns: 200 },
    )
  })
})

describe('detectV2 — base vide (départ à zéro)', () => {
  const vide: ConnaissanceV2 = {
    emetteurs: etatEmetteursVide(),
    global: nuageGlobal(savoirGlobalVide(), { perIssuer: {} }, []),
  }
  it('rien appris : rien proposé, sans erreur', () => {
    const d = detectV2(
      { texte: 'peinture murale blanche', emetteur: 'ombrelune' },
      vide,
    )
    expect(d.codes).toEqual([])
  })
  it('fournisseur de la liste livrée, jamais vu : son imputation', () => {
    const d = detectV2(
      { texte: 'Cabinet KPMG honoraires', emetteur: null },
      vide,
    )
    expect(d).toMatchObject({
      codes: ['FACOMPTooo'],
      livre: { code: 'FACOMPTooo', motCle: 'kpmg' },
    })
    expect(d.scores[0].proba).toBe(LIVRE_PROBA)
    // Interdite : rien.
    expect(
      detectV2(
        {
          texte: 'Cabinet KPMG',
          emetteur: null,
          deny: new Set(['FACOMPTooo']),
        },
        vide,
      ).codes,
    ).toEqual([])
  })
  it('un moyen de paiement, ou deux fournisseurs de la liste : personne', () => {
    for (const texte of [
      'Paiement accepte : AMEX, ANCV, Adyen',
      'Expedia et Coriolis',
      'rekpmgation',
    ])
      expect(detectV2({ texte, emetteur: null }, vide).codes, texte).toEqual([])
  })
  it('fournisseur choisi à la main : la liste se lit dans son NOM, plus dans le texte', () => {
    const codes = (texte: string, nomChoisi: string) =>
      detectV2({ texte, nomChoisi, emetteur: null }, vide).codes
    expect(codes('', 'American Express')).toEqual(['FACOMMENCo'])
    expect(codes('remboursement Expedia', 'Martin')).toEqual([])
    expect(codes('remboursement Expedia', '')).toEqual([])
  })
  it('la liste ne parle jamais pour un fournisseur connu', () => {
    const c = connaissance([
      { lignes: [['MAISON', 'abonnement ligne']], emetteur: 'coriolis' },
    ])
    expect(
      detectV2({ texte: 'Coriolis abonnement ligne', emetteur: 'coriolis' }, c)
        .codes,
    ).toEqual(['MAISON'])
  })
})

describe('detectV2 — un fournisseur jamais vu', () => {
  const legal = 'siret banque virement penalites'
  /** Une facture ; `claires` faux : rien de clair, la facture entière est apprise. */
  const doc = (
    emetteur: string,
    code: string,
    produits: string,
    claires = true,
  ): DocumentAppris => ({
    emetteur,
    codes: [code],
    deltas: countTokens(`${legal} ${produits}`),
    lignes: claires
      ? [{ code, montant: null, mots: countTokens(produits), claire: true }]
      : [],
    refus: [],
    montants: null,
  })
  const sait = (docs: DocumentAppris[]): ConnaissanceV2 => {
    const emetteurs = docs.reduce(apprendreDocument, etatEmetteursVide())
    return {
      emetteurs,
      global: nuageGlobal(
        savoirGlobal(docs),
        { perIssuer: emetteurs.facturesCode },
        Object.entries(emetteurs.factures).map(([name, count]) => ({
          name,
          display: name,
          count,
        })),
      ),
    }
  }
  const inconnu = (texte: string, c: ConnaissanceV2) =>
    detectV2({ texte, emetteur: 'jamais vu' }, c)

  it('les mentions légales ne désignent plus la surreprésentée', () => {
    const c = sait([
      doc('reparateur', 'MAINT', 'chaudiere joint', false),
      doc('boulanger', 'PAIN', 'baguette brioche'),
      doc('fleuriste', 'FLEUR', 'rose tulipe'),
    ])
    expect(inconnu(`${legal} tomate salade`, c).codes).toEqual([])
    // Deux mots de produit vus chez UN fournisseur ne suffisent pas non plus.
    expect(inconnu(`${legal} chaudiere joint`, c).codes).toEqual([])
  })

  it('un fournisseur sans aucun mot retenu : son habitude, pas les mots des autres', () => {
    const nuit = 'hebergement nuits taux prestation'
    for (const n of [1, 2, 3, 10]) {
      const c = sait([
        doc('pressing', 'LINGE', nuit),
        doc('agence', 'OTA', 'commission relais fidelite courtage'),
        ...Array.from({ length: n }, () =>
          sansMots(doc('expedia', 'OTA', nuit)),
        ),
      ])
      for (const texte of [nuit, `${nuit} commission`])
        expect(detectV2({ texte, emetteur: 'expedia' }, c)).toMatchObject({
          codes: ['OTA'],
          habitudeSeule: true,
        })
    }
  })

  it('un mot vu chez trois fournisseurs d une MÊME imputation parle toujours', () => {
    const c = sait([
      doc('quincaillier un', 'VIS', 'tournevis colle cheville rabot'),
      doc('quincaillier deux', 'VIS', 'tournevis colle cheville rabot'),
      doc('quincaillier trois', 'VIS', 'tournevis colle cheville rabot'),
      doc('boulanger', 'PAIN', 'baguette brioche'),
    ])
    const texte = `${legal} tournevis colle cheville rabot`
    expect(inconnu(texte, c).codes).toEqual(['VIS'])
    // Deux mots que plusieurs fournisseurs ont appris suffisent (2026-12-17) ;
    // un seul, non.
    expect(inconnu(`${legal} tournevis colle`, c).codes).toEqual(['VIS'])
    expect(inconnu(`${legal} tournevis`, c).codes).toEqual([])
  })

  it('banc réel : quatre mots d un seul fournisseur ne suffisent pas à un inconnu', () => {
    // Un fournisseur dont les conditions générales ont été apprises avec ses produits.
    const cgv = 'annuel calcule complet correctement'
    const c = sait([
      doc('epicier', 'SNACK', `${cgv} biscuit`),
      doc('epicier deux', 'SNACK', 'biscuit chips'),
      doc('boulanger', 'PAIN', 'baguette brioche'),
    ])
    expect(inconnu(`${legal} ${cgv}`, c).codes).toEqual([])
    // Partagés par deux fournisseurs de l'imputation : ils parlent.
    const c2 = sait([
      doc('epicier', 'SNACK', 'biscuit chips gaufre bonbon'),
      doc('epicier deux', 'SNACK', 'biscuit chips gaufre bonbon'),
      doc('boulanger', 'PAIN', 'baguette brioche'),
    ])
    expect(inconnu(`${legal} biscuit chips gaufre bonbon`, c2).codes).toEqual([
      'SNACK',
    ])
  })

  it('banc réel : un fournisseur connu ne reçoit une imputation neuve que sur preuve forte', () => {
    const c = sait([
      doc('grossiste', 'PDJ', 'lait beurre col'),
      doc('electricien', 'ELEC', 'fournisseur abonnement col'),
      doc('boulanger', 'PAIN', 'baguette brioche'),
    ])
    // « col » et « fournisseur » ne font pas proposer l'électricité au grossiste.
    const d = detectV2(
      { texte: `${legal} lait beurre col fournisseur`, emetteur: 'grossiste' },
      c,
    )
    expect(d.codes).not.toContain('ELEC')
    expect(d.codes).toContain('PDJ')
  })

  it('dix factures d un fournisseur ne valent qu une voix', () => {
    const autres = [doc('boulanger', 'PAIN', 'baguette brioche')]
    const une = doc('reparateur', 'MAINT', 'chaudiere joint')
    const scores = (n: number) =>
      inconnu(
        'chaudiere baguette',
        sait([...autres, ...Array.from({ length: n }, () => une)]),
      ).scores
    expect(scores(10)).toEqual(scores(1))
  })

  it('un fournisseur connu est jugé par les AUTRES au nuage global : apprendre ne le dessert pas', () => {
    // Un mot stable et six mots de passage par facture (menu du jour, références).
    const passage = (k: number) =>
      Array.from({ length: 6 }, (_, i) =>
        ['ba', 'ce', 'di', 'fo', 'gu', 'ly'][i].concat(
          String.fromCharCode(97 + (k % 26), 97 + ((k * 7 + i) % 26)),
          'mot',
        ),
      ).join(' ')
    const proba = (n: number) => {
      const c = sait([
        ...['un', 'deux', 'trois', 'quatre'].map((x, i) =>
          doc(`autre ${x}`, `C${i}`, `produit${'abcd'[i]}x`),
        ),
        ...Array.from({ length: n }, (_, k) =>
          doc('cafetier', 'CAFE', `percolateur ${passage(k)}`),
        ),
      ])
      return detectV2(
        { texte: `percolateur ${passage(99)}`, emetteur: 'cafetier' },
        c,
      )
    }
    for (const n of [3, 10, 20]) expect(proba(n).codes).toEqual(['CAFE'])
  })

  it('un mot courant ne compte pas non plus comme absent', () => {
    const c = sait([
      doc('reparateur', 'MAINT', 'chaudiere joint', false),
      doc('boulanger', 'PAIN', 'baguette'),
      doc('fleuriste', 'FLEUR', 'rose'),
    ])
    const s = detectV2(
      { texte: 'chaudiere', emetteur: 'reparateur' },
      c,
    ).scores.find((x) => x.code === 'MAINT')!
    expect(s.manquants).toEqual(['joint'])
  })
})
