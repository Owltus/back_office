import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'

import {
  canLearn,
  detect,
  normalize,
  redetect,
} from '#/lib/facturation/detect.ts'
import { issuerKey, normalizeIssuer } from '#/lib/facturation/text.ts'
import { hashText, hashBytes } from '#/lib/facturation/hash.ts'
import {
  closestName,
  levenshtein,
  similarity,
} from '#/lib/facturation/similarity.ts'
import {
  abstains,
  computeStats,
  confusableCodes,
  countTokens,
  DISC_FLOOR,
  maturity,
  preselect,
  rankWords,
  scoreInvoice,
  seedPool,
  tokenize,
} from '#/lib/facturation/wordpool.ts'
import {
  cleEmetteur,
  cleEmetteurChoisi,
  doublonsEmetteurs,
  emetteursDansMots,
  choisirSiren,
  matchIssuer,
} from '#/lib/facturation/issuers.ts'
import { extractSiren } from '#/lib/facturation/siret.ts'
import {
  bumpIssuerCodes,
  issuerMaturity,
  issuerOutliers,
  issuerPrior,
  mergeIssuerCodes,
  removeIssuerCode,
  type IssuerCodes,
} from '#/lib/facturation/issuerCodes.ts'
import { reviewQueue } from '#/lib/facturation/anomalies.ts'
import {
  familyGuidanceReady,
  familyTier,
  issuerFamilyPrior,
  plausibleFamilies,
} from '#/lib/facturation/issuerFamilies.ts'
import {
  deniedCodes,
  mergeDenylist,
  removeDeny,
} from '#/lib/facturation/issuerDenylist.ts'
import { buildGalaxy } from '#/lib/facturation/galaxy.ts'
import { buildStampedPdf } from '#/lib/facturation/stamp.ts'
import { stampBoxSize, stampLines } from '#/lib/facturation/stampLayout.ts'
import {
  bornerZoom,
  computeGrid,
  pageAt,
  zoomerGrille,
} from '#/lib/facturation/grid.ts'
import { SEED_RULES } from '#/lib/facturation/constants.ts'
import {
  budgetLabel,
  compteLabel,
  fillComptes,
  missingComptes,
  setBudgetLines,
  setCompteLabels,
} from '#/lib/facturation/budgetRegistry.ts'
import {
  formatCompteLabel,
  formatImputation,
  formatImputationLabel,
  imputationParts,
} from '#/lib/facturation/imputationFormat.ts'
import {
  issuerCandidates,
  preferredCompte,
  type IssuerMemory,
} from '#/lib/facturation/issuerMemory.ts'
import type {
  PagePreview,
  StampData,
  SupplierRule,
} from '#/lib/facturation/types.ts'

// Référentiel minimal pour les tests : le vrai vit en base (facturation_budget_lines) et n'est
// plus importable en dur. On seed le registre synchrone une fois → budgetLabel/budgetTag résolvent.
const BUDGET_FIXTURE = [
  {
    code: 'FMELECoooo',
    compte: '60612100',
    label: 'Electricité',
    category: 'FRAIS EXPLOITATION / OPERATION',
    hint: 'electricité',
    tags: ['Énergie & fluides'],
  },
]
setBudgetLines(BUDGET_FIXTURE)

const A4 = (): PagePreview => ({ dataUrl: '', width: 595, height: 842 })

const STAMP: StampData = {
  codes: ['FMELECoooo'],
  comptes: {},
  invoiceDate: '2026-07-12',
  processedDate: '2026-07-15',
  scale: 1,
}

/*
 * Vérifie la brique métier du prototype Facturation, hors navigateur :
 *  - détection déterministe fournisseur → code (robuste aux accents),
 *  - extraction best-effort des indices (date, montant, n° de facture),
 *  - bump de confiance d'une règle apprise,
 *  - construction d'un PDF tamponné valide (pdf-lib tourne en Node).
 * L'extraction PDF/OCR (pdf.js + Tesseract) est browser-only et n'est pas couverte ici.
 */

const EDF_TEXT = [
  'EDF Entreprises',
  'Facture d’électricité',
  'Facture n° FR-2026-004512',
  'Date : 12/07/2026',
  'Consommation électricité - Juin 2026',
  'Total TTC 1 488,60 €',
].join('\n')

describe('similarity', () => {
  it('levenshtein compte les éditions', () => {
    expect(levenshtein('booking', 'bookng')).toBe(1)
    expect(levenshtein('abc', 'abc')).toBe(0)
    expect(levenshtein('', 'abc')).toBe(3)
  })

  it('similarity : 1 identique, décroît avec la distance', () => {
    expect(similarity('abc', 'abc')).toBe(1)
    expect(similarity('booking', 'bookng')).toBeGreaterThan(0.8)
    expect(similarity('booking', 'xyzzy')).toBeLessThan(0.5)
  })

  it('closestName suggère un proche, ignore l’identique et le lointain', () => {
    expect(closestName('bookng', ['booking', 'adyen'])).toBe('booking')
    expect(closestName('booking', ['booking', 'adyen'])).toBeNull() // identique
    expect(closestName('zzzzz', ['booking', 'adyen'])).toBeNull() // trop loin
  })
})

describe('normalizeIssuer', () => {
  it('compacte espaces et retire les suffixes juridiques', () => {
    expect(normalizeIssuer('Martin SARL')).toBe('martin')
    expect(normalizeIssuer('Martin SA')).toBe(normalizeIssuer('martin sa'))
    expect(normalizeIssuer('  Booking.com  ')).toBe('booking com')
  })

  it('ne vide jamais un nom réduit à un seul mot-suffixe', () => {
    expect(normalizeIssuer('SA')).toBe('sa') // garde-fou words.length > 1
  })
})

describe('issuerKey (clé émetteur canonique, anti-fragmentation)', () => {
  it('unifie les variantes d’un même émetteur sous une seule clé', () => {
    const k = issuerKey('Martin')
    expect(issuerKey('Martin SARL')).toBe(k)
    expect(issuerKey('MARTIN,')).toBe(k)
    expect(issuerKey('Martin  ')).toBe(k) // double espace
    expect(k).toBe('martin')
  })

  it('privilégie le SIREN quand il est fourni, repli sur le nom sinon', () => {
    // SIREN présent → clé « siren:<9 chiffres> », indépendante du nom (même court, même mal saisi).
    expect(issuerKey('EDF', '552081317')).toBe('siren:552081317')
    expect(issuerKey('E.D.F. mal océrisé', '552081317')).toBe('siren:552081317')
    // Sans SIREN (ou SIREN vide) → repli STRICTEMENT inchangé sur normalizeIssuer(nom).
    expect(issuerKey('EDF')).toBe(normalizeIssuer('EDF'))
    expect(issuerKey('EDF', '')).toBe(normalizeIssuer('EDF'))
  })

  it('canLearn juge la LONGUEUR de la clé canonique (suffixe retiré)', () => {
    expect(canLearn('Martin')).toBe(true)
    // « EDF SAS » → clé « edf » (3 car.) → NON mémorisable, cohérent avec « EDF ».
    expect(canLearn('EDF')).toBe(false)
    expect(canLearn('EDF SAS')).toBe(false)
    expect(canLearn('EDF SAS')).toBe(canLearn('EDF'))
    // …mais un SIREN rend le nom court mémorisable (clé siren:… toujours assez longue).
    expect(canLearn('EDF', '552081317')).toBe(true)
  })
})

describe('hash (empreinte de document)', () => {
  it('hashText est déterministe, normalisé (casse/accents) et long de 64 hex', async () => {
    const h = await hashText('Facture ACME')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(await hashText('facture acme')).toBe(h) // normalize absorbe la casse
    expect(await hashText('Facture ACMÉ')).toBe(h) // et les accents
  })

  it('hashText distingue deux textes différents', async () => {
    expect(await hashText('alpha')).not.toBe(await hashText('beta'))
  })

  it('hashBytes est déterministe sur les mêmes octets', async () => {
    const a = new TextEncoder().encode('xyz').buffer
    const b = new TextEncoder().encode('xyz').buffer
    expect(await hashBytes(a)).toBe(await hashBytes(b))
    expect(await hashBytes(new TextEncoder().encode('zzz').buffer)).not.toBe(
      await hashBytes(a),
    )
  })
})

describe('detect', () => {
  it('électricité : plus de règle mot-clé générique → détection par le pull APPRIS', () => {
    // Plus de règle « electricite » (mot générique = libellé) : sans éducation, on
    // s'abstient plutôt que d'imputer par le nom de la ligne.
    const cold = detect(EDF_TEXT, SEED_RULES)
    expect(cold.code).toBeNull()
    // Avec un pull APPRIS (mots d'une vraie facture d'électricité), le contexte tranche.
    const pool = {
      perCode: {
        FMELECoooo: { electricite: 5, consommation: 4, releve: 3, edf: 3 },
        HECOMMOTAo: { booking: 5, sejour: 3, nuitee: 2 },
      },
    }
    const warm = detect(EDF_TEXT, SEED_RULES, pool)
    expect(warm.codes).toContain('FMELECoooo')
    expect(budgetLabel('FMELECoooo')).toBe('Electricité')
  })

  it('pré-sélectionne TOUS les codes dont un mot-clé matche', () => {
    const d = detect('Facture booking.com et commission adyen', SEED_RULES)
    expect(d.codes).toContain('HECOMMOTAo') // booking → OTA
    expect(d.codes).toContain('FACOMMENCo') // adyen → encaissement
  })

  it('extrait les indices date / montant / numéro', () => {
    const d = detect(EDF_TEXT, SEED_RULES)
    expect(d.hints.date).toBe('2026-07-12')
    expect(d.hints.amount).toBe('1 488,60')
    expect(d.hints.invoiceNumber).toBe('FR-2026-004512')
  })

  it('mots génériques = libellé retirés → imputation laissée à l’éducation', () => {
    // alcool / chauffage urbain / blanchissage / gardiennage ne sont plus des règles :
    // sans pull appris, on s'abstient au lieu d'imputer par le nom de la ligne.
    expect(
      detect('Facture achat alcool — vins et spiritueux', SEED_RULES).code,
    ).toBeNull()
    expect(detect('Facture chauffage urbain', SEED_RULES).code).toBeNull()
    expect(
      detect('Prestation gardiennage nocturne', SEED_RULES).code,
    ).toBeNull()
  })

  it('retourne un résultat vide quand rien ne matche', () => {
    const d = detect('Boulangerie du coin — baguette', SEED_RULES)
    expect(d.supplier).toBeNull()
    expect(d.code).toBeNull()
    expect(d.codes).toEqual([])
    expect(d.confidence).toBe(0)
  })

  it('un nuage MÛR et FORT est proposé même si une règle tranche ailleurs', () => {
    // Règle : mot-clé « martin » → code A (curé). Mais le corps de la facture ressemble
    // fortement au nuage de HECOMMOTAo (B). Base mûre (3 codes, > 60 tokens) → B proposé.
    const rules: SupplierRule[] = [
      {
        id: 'r:martin',
        supplier: 'Martin',
        code: 'RESSTFBooo',
        keywords: ['martin'],
        learned: false,
      },
    ]
    const pool = {
      perCode: {
        HECOMMOTAo: {
          booking: 20,
          sejour: 15,
          nuitee: 12,
          reservation: 10,
          commission: 8,
        },
        FMELECoooo: { edf: 3, kwh: 2 },
        RESSTFBooo: { autre: 2, chose: 1 },
      },
    }
    const text = 'Facture Martin — booking sejour nuitee reservation commission'
    const d = detect(text, rules, pool)
    expect(d.codes).toContain('HECOMMOTAo') // le nuage fort remonte…
    expect(d.codes[0]).toBe('HECOMMOTAo') // …et passe en tête (ordonné par confiance)
    expect(d.codes).toContain('RESSTFBooo') // la règle reste proposée
  })

  it('une règle apprise démarre avec une confiance plus haute', () => {
    const learned: SupplierRule[] = [
      {
        id: 'learned:acme',
        supplier: 'ACME Traiteur',
        code: 'RESSTFBooo',
        keywords: ['acme'],
        learned: true,
      },
    ]
    const d = detect('Facture ACME Traiteur', learned)
    expect(d.supplier).toBe('ACME Traiteur')
    expect(d.learned).toBe(true)
    expect(d.confidence).toBeGreaterThanOrEqual(0.75)
  })
})

describe('detect + filtre émetteur', () => {
  const POOL = {
    perCode: {
      TECH: { ascenseur: 5, reparation: 3, panne: 2 },
      OTA: { booking: 5, sejour: 3, nuitee: 2 },
    },
  }

  it('sans émetteur : mots muets → abstention (comportement inchangé)', () => {
    const d = detect('xyzzy plughx sans rapport', undefined, POOL)
    expect(d.codes).toEqual([])
    expect(d.abstained).toBe(true)
  })

  it('émetteur concentré + mots muets : propose son code, marqué « à vérifier »', () => {
    const d = detect('xyzzy plughx sans rapport', undefined, POOL, {
      prior: { TECH: 1 },
      concentrated: true,
    })
    expect(d.codes).toContain('TECH')
    expect(d.abstained).toBe(false)
    expect(d.fromIssuerOnly).toBe(true) // suggestion émetteur seul → à confirmer
    // Proposée sur la foi du seul émetteur : jamais présentée comme sûre.
    expect(d.confidence).toBeLessThan(1)
    expect(d.confidence).toBeLessThanOrEqual(0.6)
  })

  it('les mots priment : un code voté par les mots n’est jamais « à vérifier »', () => {
    const d = detect('reparation ascenseur panne', undefined, POOL, {
      prior: { TECH: 1 },
      concentrated: true,
    })
    expect(d.codes).toContain('TECH')
    expect(d.fromIssuerOnly).toBeFalsy() // les mots soutiennent → pas un simple « à vérifier »
  })

  it('émetteur re-pondère le départage entre codes soutenus par les mots', () => {
    const pool2 = {
      perCode: {
        A: { alpha: 5, xray: 3 },
        B: { alpha: 5, yoyo: 3 },
        C: { zeta: 5, whis: 3 },
      },
    }
    // « alpha » soutient A et B à égalité ; le prior émetteur départage vers B.
    const d = detect('alpha', undefined, pool2, {
      prior: { B: 1 },
      concentrated: false,
    })
    expect(d.codes[0]).toBe('B')
  })

  it('denylist : un code interdit disparaît même si les mots le soutiennent', () => {
    // « ascenseur/reparation » vote TECH, mais l'émetteur a TECH banni → OTA sinon rien.
    const d = detect('reparation ascenseur panne', undefined, POOL, {
      prior: {},
      concentrated: false,
      deny: new Set(['TECH']),
    })
    expect(d.codes).not.toContain('TECH')
  })

  it('denylist : ne bloque pas un émetteur immature sur les autres codes', () => {
    // Émetteur non mûr (prior vide, non concentré) mais avec une interdiction : les mots
    // continuent de piloter, seul le code banni est retiré.
    const d = detect('booking sejour nuitee', [], POOL, {
      prior: {},
      concentrated: false,
      deny: new Set(['TECH']),
    })
    expect(d.codes).toContain('OTA')
    expect(d.codes).not.toContain('TECH')
  })

  it('denylist : retire aussi un code issu de la couche 1 (règle déterministe)', () => {
    const rules = [
      {
        id: 'r-widget',
        supplier: 'Widget SA',
        code: 'BANNI',
        keywords: ['widget'],
      },
    ]
    const allowed = detect('facture widget', rules)
    expect(allowed.codes).toContain('BANNI') // sans denylist, la règle vote
    const denied = detect('facture widget', rules, undefined, {
      prior: {},
      concentrated: false,
      deny: new Set(['BANNI']),
    })
    expect(denied.codes).not.toContain('BANNI') // la règle bannie ne remonte plus
  })
})

describe('denylist (modèle pur)', () => {
  it('mergeDenylist fait l’union et removeDeny retire un seul code', () => {
    const base = mergeDenylist(
      { perIssuer: {} },
      { perIssuer: { martin: new Set(['A']) } },
    )
    const twoCodes = mergeDenylist(base, {
      perIssuer: { martin: new Set(['B']) },
    })
    expect([...deniedCodes(twoCodes, 'martin')].sort()).toEqual(['A', 'B'])

    const afterUnban = removeDeny(twoCodes, 'martin', 'A')
    expect(deniedCodes(afterUnban, 'martin').has('A')).toBe(false)
    expect(deniedCodes(afterUnban, 'martin').has('B')).toBe(true)
  })

  it('removeDeny supprime l’entrée émetteur une fois vidée de tous ses codes', () => {
    const one = mergeDenylist(
      { perIssuer: {} },
      { perIssuer: { dupont: new Set(['X']) } },
    )
    const empty = removeDeny(one, 'dupont', 'X')
    expect(empty.perIssuer.dupont).toBeUndefined() // pas de coquille vide
    expect(deniedCodes(empty, 'dupont').size).toBe(0)
  })

  it('removeDeny est immuable (n’altère pas l’entrée d’origine)', () => {
    const src = mergeDenylist(
      { perIssuer: {} },
      { perIssuer: { martin: new Set(['A', 'B']) } },
    )
    removeDeny(src, 'martin', 'A')
    expect(deniedCodes(src, 'martin').has('A')).toBe(true) // source intacte
  })
})

describe('redetect', () => {
  it('ré-impute depuis le texte quand le pool s’enrichit', () => {
    const text = 'intervention reparation ascenseur en panne'
    const froid = redetect(text, { perCode: {} })
    // Deux codes : l'idf est non nul (pouvoir discriminant), condition d'un score.
    const chaud = redetect(text, {
      perCode: {
        TECH: { ascenseur: 5, reparation: 3, panne: 2 },
        OTA: { booking: 5, sejour: 3, nuitee: 2 },
      },
    })
    expect(froid.codes).toEqual([]) // base vide → aucune imputation par les nuages
    expect(chaud.codes).toContain('TECH') // pool enrichi → imputation trouvée
    expect(chaud.codes).not.toEqual(froid.codes)
  })
})

describe('maturity', () => {
  it('base vide → niveau « vide »', () => {
    const m = maturity({ perCode: {} })
    expect(m.tokens).toBe(0)
    expect(m.level).toBe('vide')
  })

  it('peu de codes/tokens → « faible »', () => {
    const m = maturity({ perCode: { A: { x: 2, y: 1 } } })
    expect(m.codes).toBe(1)
    expect(m.level).toBe('faible')
  })

  it('assez de codes et de volume → « ok »', () => {
    const m = maturity({
      perCode: {
        A: { a: 30, b: 20 },
        B: { c: 15 },
        C: { d: 10 },
      },
    })
    expect(m.codes).toBe(3)
    expect(m.tokens).toBe(75)
    expect(m.level).toBe('ok')
  })
})

describe('wordpool', () => {
  const POOL = {
    perCode: {
      TECH: { ascenseur: 5, reparation: 3, panne: 2 },
      OTA: { booking: 5, sejour: 3, nuitee: 2 },
    },
  }

  it('tokenize retire chiffres, mots courts et mots vides', () => {
    const t = tokenize('Facture 12/07/2026 réparation ASCENSEUR TTC 150')
    expect(t).toContain('reparation')
    expect(t).toContain('ascenseur')
    expect(t).not.toContain('facture') // mot vide
    expect(t.some((x) => /\d/.test(x))).toBe(false) // aucun token avec chiffre
  })

  it('amorçage : socle TRÈS court — squelette de facture + grammaire + identité hôtel', () => {
    // Le squelette universel (facture, total, tva…) + l'identité hôtel sont filtrés dès tokenize.
    const t = tokenize('Facture total TTC TVA montant OKKO Nantes réparation')
    for (const w of [
      'facture',
      'total',
      'ttc',
      'tva',
      'montant',
      'okko',
      'nantes',
    ])
      expect(t).not.toContain(w)
    expect(t).toContain('reparation')
  })

  it('amorçage : les mots de NATURE produit passent (jamais filtrés en dur)', () => {
    const t = tokenize(
      'Livraison de gaz et alcool, consommation electricite, réparation',
    )
    for (const w of [
      'gaz',
      'alcool',
      'consommation',
      'electricite',
      'reparation',
    ])
      expect(t).toContain(w)
  })

  it('amorçage : le générique NON universel n’est plus effacé en dur (data-driven)', () => {
    // reglement/livraison/mentions ne sont PLUS des stopwords : ils passent tokenize et seront
    // dévalués par le poids de discriminance (disc), à partir des données — pas d'une liste en dur.
    const t = tokenize(
      'Règlement par chèque, bon de livraison, mentions légales',
    )
    for (const w of ['reglement', 'livraison', 'mentions'])
      expect(t).toContain(w)
    // Seul le squelette universel disparaît.
    expect(countTokens('facture total gaz')).toEqual({ gaz: 1 })
  })

  it('discriminance : un mot concentré sur une imputation pèse plus qu’un mot transverse', () => {
    // « legallais » est présent dans les 3 codes (transverse) ; « scie » dans un seul (concentré).
    const pool = {
      perCode: {
        A: { legallais: 9, scie: 4 },
        B: { legallais: 8, lame: 5 },
        C: { legallais: 7, vis: 3 },
      },
    }
    const s = computeStats(pool)
    expect(s.disc['scie']).toBeGreaterThan(s.disc['legallais'])
    // Transverse (présent PARTOUT) → au plancher, mais JAMAIS 0 (« filtrer, pas ignorer »).
    expect(s.disc['legallais']).toBeCloseTo(DISC_FLOOR, 5)
    expect(s.disc['legallais']).toBeGreaterThan(0)
  })

  it('les mots concentrés votent le bon code', () => {
    const s = scoreInvoice('intervention reparation ascenseur en panne', POOL)
    expect(s[0].code).toBe('TECH')
    expect(s[0].words).toContain('ascenseur')
  })

  it('scoring : un mot rare vote son code ; un mot transverse est dévalué mais jamais effacé', () => {
    const cell = (extra: Record<string, number>) => ({ commun: 3, ...extra })
    const big = {
      perCode: {
        C1: cell({ special: 5 }),
        C2: cell({}),
        C3: cell({}),
        C4: cell({}),
        C5: cell({}),
        C6: cell({}),
        C7: { autre: 4 },
        C8: { encore: 4 },
      },
    }
    // Le mot rare et concentré vote pour son code.
    expect(scoreInvoice('special', big)[0]?.code).toBe('C1')
    // « commun » (6/8 codes) est dévalué SOUS « special », mais son poids reste > 0 (plancher).
    const s = computeStats(big)
    expect(s.disc['special']).toBeGreaterThan(s.disc['commun'])
    expect(s.disc['commun']).toBeGreaterThan(0)
  })

  it('rankWords : classe par pouvoir discriminant (concentré d’abord), sans rien masquer', () => {
    const pool = {
      perCode: {
        A: { legallais: 9, scie: 2, lame: 5 },
        B: { legallais: 8, autre: 4 },
      },
    }
    const s = computeStats(pool)
    const ranked = rankWords(pool.perCode['A'], s)
    // Rien n'est retiré : les 3 mots de la cellule sont présents.
    expect(ranked.map((w) => w.token).sort()).toEqual([
      'lame',
      'legallais',
      'scie',
    ])
    // « legallais » (dans A ET B → transverse) passe DERRIÈRE les mots propres à A, malgré son
    // count le plus élevé : le tri suit le pouvoir votant, pas la fréquence brute.
    expect(ranked[ranked.length - 1].token).toBe('legallais')
    expect(ranked[0].token).toBe('lame') // concentré (A seul) + count le plus fort
  })

  it('abstention quand aucun mot informatif', () => {
    expect(abstains(scoreInvoice('xyzzy plughx', POOL))).toBe(true)
  })

  it('pré-sélectionne le SEUL meilleur code quand il domine', () => {
    expect(preselect(scoreInvoice('reparation ascenseur panne', POOL))).toEqual(
      ['TECH'],
    )
  })

  it('garde plusieurs codes seulement s’ils sont comparables', () => {
    const pool3 = {
      perCode: {
        A: { alpha: 5, xray: 3 },
        B: { alpha: 5, yoyo: 3 },
        C: { zeta: 5, whis: 3 },
      },
    }
    // « alpha » est partagé par A et B (scores égaux), absent de C.
    expect(preselect(scoreInvoice('alpha', pool3)).sort()).toEqual(['A', 'B'])
  })

  it('la graine amorce le nuage OTA depuis « booking »', () => {
    expect(seedPool().perCode['HECOMMOTAo']?.booking).toBeGreaterThan(0)
  })

  it('confiance BASSE quand peu de mots votent (pas de sur-confiance)', () => {
    const pool = {
      perCode: {
        A: { castalie: 5, autre: 3 },
        B: { zzz: 5, www: 3 },
      },
    }
    const s = scoreInvoice('castalie', pool)
    expect(s[0].code).toBe('A')
    // Un seul mot vote : même si le cosinus est élevé, la proba reste modeste.
    expect(s[0].proba).toBeLessThan(0.4)
  })
})

describe('issuerCodes (modèle émetteur→codes)', () => {
  const M = {
    perIssuer: {
      martin: { HECOMMOTAo: 5, FMELECoooo: 1 }, // concentré (5/6 ≥ 0.8)
      dupont: { A: 2, B: 2 }, // multi-codes, immature (total 4 mais 50/50)
      neuf: { A: 1 }, // immature (total 1)
    },
  }

  it('issuerPrior : distribution sommant à 1, {} si inconnu', () => {
    const p = issuerPrior(M, 'martin')
    expect(p.HECOMMOTAo).toBeCloseTo(5 / 6)
    expect(Object.values(p).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(issuerPrior(M, 'inconnu')).toEqual({})
  })

  it('issuerMaturity : fort au-delà du seuil, concentré si un code domine', () => {
    expect(issuerMaturity(M, 'neuf').strong).toBe(false) // total 1 < 5 (seuil)
    expect(issuerMaturity(M, 'martin').strong).toBe(true) // total 6 ≥ 5
    expect(issuerMaturity(M, 'martin').concentrated).toBe(true) // 5/6 ≥ 0.8
    expect(issuerMaturity(M, 'dupont').concentrated).toBe(false) // 2/4 < 0.8
  })

  it('bumpIssuerCodes incrémente sans muter la source', () => {
    const next = bumpIssuerCodes(M, 'martin', ['HECOMMOTAo', 'ZZ'])
    expect(next.perIssuer.martin.HECOMMOTAo).toBe(6)
    expect(next.perIssuer.martin.ZZ).toBe(1)
    expect(M.perIssuer.martin.HECOMMOTAo).toBe(5) // source intacte
  })

  it('mergeIssuerCodes additionne les compteurs', () => {
    const merged = mergeIssuerCodes(M, {
      perIssuer: { martin: { HECOMMOTAo: 2 } },
    })
    expect(merged.perIssuer.martin.HECOMMOTAo).toBe(7)
    expect(merged.perIssuer.dupont.A).toBe(2)
  })

  it('removeIssuerCode retire un couple, purge l’émetteur vidé, sans muter', () => {
    const m = {
      perIssuer: { martin: { A: 3, B: 2 }, dupont: { A: 1 } },
    }
    const afterA = removeIssuerCode(m, 'martin', 'A')
    expect(afterA.perIssuer.martin).toEqual({ B: 2 }) // A retiré, B conservé
    expect(m.perIssuer.martin.A).toBe(3) // source intacte

    const gone = removeIssuerCode(afterA, 'dupont', 'A')
    expect(gone.perIssuer.dupont).toBeUndefined() // émetteur vidé → supprimé
  })
})

describe('anomalies', () => {
  it('issuerOutliers : isole une imputation marginale chez un émetteur mûr', () => {
    const model = {
      perIssuer: {
        ramery: { FMPONCTUEL: 12, HECOMMOTAo: 1 }, // Z marginal (1/13) → suspect
        petit: { A: 2 }, // total 2 < 5 → pas mûr → ignoré
      },
    }
    const out = issuerOutliers(model)
    expect(out).toHaveLength(1)
    expect(out[0].code).toBe('HECOMMOTAo')
    expect(out[0].dominant).toBe('FMPONCTUEL')
  })

  it('confusableCodes : remonte deux nuages qui se ressemblent (pas les autres)', () => {
    // 3 codes (N≥3 pour que l'idf des tokens partagés soit > 0). A et B ont le MÊME
    // vocabulaire → cosinus élevé ; C est disjoint.
    const pool = {
      perCode: {
        A: { alpha: 5, beta: 5, gamma: 5 },
        B: { alpha: 5, beta: 5, gamma: 5 },
        C: { zeta: 5, whis: 5 },
      },
    }
    const pairs = confusableCodes(pool, 0.6)
    expect(pairs).toHaveLength(1)
    expect([pairs[0].a, pairs[0].b].sort()).toEqual(['A', 'B'])
    expect(pairs[0].cosine).toBeGreaterThan(0.9)
  })

  it('reviewQueue agrège outliers + confusables', () => {
    const pool = {
      perCode: { A: { x: 3, y: 3 }, B: { x: 3, y: 3 }, C: { z: 3 } },
    }
    const model = { perIssuer: { acme: { A: 10, B: 1 } } }
    const q = reviewQueue(pool, model)
    expect(q.some((a) => a.kind === 'issuer-outlier')).toBe(true)
    expect(q.some((a) => a.kind === 'confusable-codes')).toBe(true)
  })
})

describe('matchIssuer', () => {
  it('reconnaît un émetteur connu par sous-chaîne', () => {
    const list = [{ name: 'martin', display: 'Entreprise Martin', count: 3 }]
    expect(matchIssuer('facture MARTIN sarl 2026', list)?.display).toBe(
      'Entreprise Martin',
    )
  })

  it('retourne null si aucun émetteur connu', () => {
    const list = [{ name: 'martin', display: 'M', count: 1 }]
    expect(matchIssuer('facture dupont', list)).toBeNull()
  })

  it('préfère l’émetteur le plus confirmé', () => {
    const list = [
      { name: 'martin bois', display: 'A', count: 1 },
      { name: 'martin', display: 'B', count: 9 },
    ]
    // Les deux sont dans le texte en mots entiers ; le plus confirmé gagne.
    expect(matchIssuer('facture martin bois', list)?.display).toBe('B')
  })

  it('un nom se cherche en mots entiers (« martin » absent de « martins »)', () => {
    const list = [{ name: 'martin', display: 'Martin', count: 9 }]
    expect(matchIssuer('facture martins', list)).toBeNull()
  })

  it('ponctuation et retour à la ligne : « Martin & Fils », « MARTIN-FILS »', () => {
    const list = [{ name: 'martin fils', display: 'Martin & Fils', count: 2 }]
    expect(
      matchIssuer('MARTIN &' + String.fromCharCode(10) + 'FILS SARL', list)
        ?.display,
    ).toBe('Martin & Fils')
    expect(matchIssuer('Martin-Fils', list)?.display).toBe('Martin & Fils')
  })

  it('appris par son SIREN, reconnu par son nom quand le numéro est mal lu', () => {
    const list = [
      { name: 'siren:732829320', display: 'Boulangerie Durand SAS', count: 3 },
    ]
    expect(matchIssuer('BOULANGERIE DURAND, facture n°12', list)?.name).toBe(
      'siren:732829320',
    )
  })

  it('ignore un nom trop court', () => {
    const list = [{ name: 'sa', display: 'SA', count: 5 }]
    expect(matchIssuer('facture sa', list)).toBeNull()
  })

  it('ne reconnaît jamais l’hôtel par son nom (il est sur toutes les factures)', () => {
    const list = [
      { name: 'okko', display: 'OKKO', count: 12 },
      { name: 'okko hotels paris', display: 'OKKO Paris', count: 3 },
    ]
    // Incident du 2026-12-07 : « OKKO » prérempli sur chaque facture au fournisseur inconnu.
    expect(
      matchIssuer('Facture adressée à OKKO Hotels Paris, Nantes', list),
    ).toBeNull()
    // Mais un vrai fournisseur présent dans le texte reste reconnu.
    const avecMartin = [
      ...list,
      { name: 'martin', display: 'Martin', count: 1 },
    ]
    expect(matchIssuer('Martin, client OKKO HOTELS', avecMartin)?.display).toBe(
      'Martin',
    )
  })

  it('reconnaît encore l’hôtel par son SIREN (vrai émetteur, ex. un autre OKKO)', () => {
    const list = [{ name: 'siren:123456782', display: 'OKKO Paris', count: 1 }]
    expect(matchIssuer('okko', list, '123456782')?.display).toBe('OKKO Paris')
  })

  it('reconnaît par SIREN en priorité (nom trop court pour un match par nom)', () => {
    const list = [{ name: 'siren:552081317', display: 'EDF', count: 2 }]
    // Aucun match par sous-chaîne possible (« edf » n'est pas dans le texte, et la clé
    // « siren:… » ne l'est pas non plus) : c'est le SIREN qui identifie l'émetteur.
    expect(
      matchIssuer('facture electricite 552 081 317', list, '552081317')
        ?.display,
    ).toBe('EDF')
  })

  it('repli sur le nom quand le SIREN ne correspond à aucun émetteur connu', () => {
    const list = [{ name: 'martin', display: 'Entreprise Martin', count: 3 }]
    // SIREN fourni mais inconnu du dictionnaire → comportement historique (sous-chaîne de nom).
    expect(
      matchIssuer('facture MARTIN 999 999 999', list, '380129866')?.display,
    ).toBe('Entreprise Martin')
  })
})

describe('extractSiren (identité émetteur fiable)', () => {
  it('reconnaît un SIREN valide (9 chiffres, tolérant aux espaces)', () => {
    expect(extractSiren('SIREN 552 081 317 — EDF')).toBe('552081317')
    expect(extractSiren('siren: 552081317')).toBe('552081317')
  })

  it('extrait le SIREN (9 premiers chiffres) d’un SIRET (14 chiffres) valide', () => {
    expect(extractSiren('SIRET 552 081 317 00018')).toBe('552081317')
    expect(extractSiren('SIRET55208131700018 (compact)')).toBe('552081317')
  })

  it('ignore un numéro dont la clé de Luhn est invalide (faux positif)', () => {
    // 123456789 : 9 chiffres mais Luhn KO → écarté (ni SIREN, ni numéro de facture).
    expect(extractSiren('facture n° 123456789 du jour')).toBeNull()
    expect(extractSiren('montant 1 234,56 EUR TTC')).toBeNull()
    expect(extractSiren('aucun numero ici')).toBeNull()
  })

  it('accepte les séparateurs points et les espaces insécables', () => {
    expect(extractSiren('SIREN 784.824.153')).toBe('784824153')
    // Insécables écrites en échappement explicite (aucun caractère invisible en source) :
    // fine U+202F (séparateur de milliers français) et insécable U+00A0.
    expect(extractSiren('SIREN 784\u202f824\u202f153')).toBe('784824153')
    expect(extractSiren('SIREN 784\u00a0824\u00a0153')).toBe('784824153')
  })
})

describe('buildGalaxy', () => {
  it('construit le graphe émetteur → code → mots (émetteur depuis issuerCodes)', () => {
    const pool = { perCode: { FMELECoooo: { edf: 5, kwh: 3, releve: 2 } } }
    const issuers = [{ name: 'edf', display: 'EDF', count: 4 }]
    const issuerCodes = { perIssuer: { edf: { FMELECoooo: 5 } } }
    const g = buildGalaxy(pool, issuers, 5, 2, issuerCodes, BUDGET_FIXTURE)
    expect(g.nodes.filter((n) => n.type === 'code')).toHaveLength(1)
    expect(g.nodes.filter((n) => n.type === 'issuer')).toHaveLength(1) // edf (issuerCodes)
    // Tous les tokens du pool sont des MOTS désormais (edf, kwh, releve).
    expect(g.nodes.filter((n) => n.type === 'word')).toHaveLength(3)
    expect(g.links).toContainEqual({
      source: 'issuer:edf',
      target: 'code:FMELECoooo',
      weight: 5,
    })
    expect(g.nodes.find((n) => n.type === 'issuer')?.label).toBe('EDF')
    const code = g.nodes.find((n) => n.type === 'code')!
    // La catégorie = la FAMILLE (section) en casse homogène (plus les tags, désormais vidés).
    expect(code.category).toBe('Frais exploitation / operation')
  })

  it('un émetteur partagé entre plusieurs codes = un seul nœud', () => {
    const pool = { perCode: { A: { edf: 5 }, B: { edf: 4 } } }
    const issuers = [{ name: 'edf', display: 'EDF', count: 9 }]
    const g = buildGalaxy(pool, issuers, 5, 2, {
      perIssuer: { edf: { A: 5, B: 4 } },
    })
    expect(g.nodes.filter((n) => n.type === 'issuer')).toHaveLength(1)
    expect(g.links.filter((l) => l.source === 'issuer:edf')).toHaveLength(2)
  })

  it('un émetteur dont le code n’est pas présent n’ajoute pas de nœud', () => {
    const pool = { perCode: { A: { edf: 5 } } }
    const g = buildGalaxy(pool, [], 5, 2, {
      perIssuer: { edf: { Z: 3 } }, // code Z absent du pool → aucun lien/nœud émetteur
    })
    expect(g.nodes.filter((n) => n.type === 'issuer')).toHaveLength(0)
  })

  it('ignore un code sans mot', () => {
    expect(buildGalaxy({ perCode: { FMELECoooo: {} } }, []).nodes).toHaveLength(
      0,
    )
  })

  it('minCount masque le bruit à faible count (hygiène)', () => {
    const pool = { perCode: { FMELECoooo: { edf: 5, kwh: 3, typo: 1 } } }
    const g = buildGalaxy(pool, [], 5) // minCount défaut = 2
    const words = g.nodes.filter((n) => n.type === 'word').map((n) => n.label)
    expect(words).toContain('kwh')
    expect(words).not.toContain('typo') // count 1 → écarté
    // minCount = 1 le laisse passer.
    const all = buildGalaxy(pool, [], 5, 1)
    expect(all.nodes.some((n) => n.label === 'typo')).toBe(true)
  })

  it('attribue une position logique finie et déterministe à chaque nœud', () => {
    const pool = { perCode: { FMELECoooo: { edf: 5, kwh: 3 } } }
    const issuers = [{ name: 'edf', display: 'EDF', count: 4 }]
    const a = buildGalaxy(pool, issuers, 5)
    const b = buildGalaxy(pool, issuers, 5)
    for (const n of a.nodes) {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    }
    // Le layout a écarté les nœuds (pas tous à l'origine)…
    expect(a.nodes.some((n) => n.x !== 0 || n.y !== 0)).toBe(true)
    // …et reste reproductible d'un appel à l'autre.
    expect(a.nodes.map((n) => [n.x, n.y])).toEqual(
      b.nodes.map((n) => [n.x, n.y]),
    )
  })
})

describe('normalize', () => {
  it('minuscule et retire les accents', () => {
    expect(normalize('Électricité GÉNÉRALE')).toBe('electricite generale')
  })
})

describe('buildStampedPdf', () => {
  it('produit un PDF valide, plus lourd, sans perdre de page', async () => {
    const src = await PDFDocument.create()
    src.addPage([595, 842])
    const font = await src.embedFont(StandardFonts.Helvetica)
    src
      .getPages()[0]
      .drawText('Facture test', { x: 50, y: 800, size: 12, font })
    const srcBytes = await src.save()

    const stamped = await buildStampedPdf(srcBytes, STAMP)

    expect(stamped.byteLength).toBeGreaterThan(srcBytes.byteLength)
    const reloaded = await PDFDocument.load(stamped)
    expect(reloaded.getPageCount()).toBe(1)
  })

  it('accepte une échelle de tampon et reste valide', async () => {
    const src = await PDFDocument.create()
    src.addPage([595, 842])
    const srcBytes = await src.save()

    const stamped = await buildStampedPdf(srcBytes, { ...STAMP, scale: 2 })
    const reloaded = await PDFDocument.load(stamped)
    expect(reloaded.getPageCount()).toBe(1)
  })
})

describe('stampBoxSize', () => {
  it('met la boîte à l’échelle proportionnellement', () => {
    const base = stampBoxSize(STAMP)
    const twice = stampBoxSize({ ...STAMP, scale: 2 })
    expect(twice.width).toBeCloseTo(base.width * 2)
    expect(twice.height).toBeCloseTo(base.height * 2)
  })
})

describe('stampLines', () => {
  it('émet une ligne par code d’imputation (code seul, sans en-tête ni libellé)', () => {
    const lines = stampLines({ ...STAMP, codes: ['FMELECoooo', 'FMGAZooooo'] })
    const codeLines = lines.filter((l) => /^FM/.test(l.text))
    expect(codeLines.map((l) => l.text)).toEqual(['FMELECoooo', 'FMGAZooooo'])
    // Plus d'en-tête « IMPUTATION(S) COMPTABLE(S) ».
    expect(lines.some((l) => /IMPUTATION/.test(l.text))).toBe(false)
  })

  it('affiche un placeholder quand aucun code', () => {
    const lines = stampLines({ ...STAMP, codes: [] })
    expect(lines[0].text).toBe('— à imputer —')
  })

  it('accole le compte au code quand il est renseigné (couple code+compte)', () => {
    const lines = stampLines({
      ...STAMP,
      codes: ['FMELECoooo'],
      comptes: { FMELECoooo: '60612100' },
    })
    expect(
      lines.some((l) => l.text === 'FMELECoooo' && l.col2 === '60612100'),
    ).toBe(true)
  })
})

describe('computeGrid', () => {
  it('page seule : une colonne, tenue en hauteur, centrée en (0,0)', () => {
    const g = computeGrid([A4()], 1000, 700, 1.5)
    expect(g.cols).toBe(1)
    expect(g.boxes).toHaveLength(1)
    expect(g.boxes[0].left).toBe(0)
    expect(g.boxes[0].top).toBe(0)
    // 676/842 borne l'échelle (plus contraignant que 976/595).
    expect(g.scale).toBeCloseTo(676 / 842)
  })

  it('plusieurs pages sur un large écran : deux colonnes côte à côte', () => {
    const g = computeGrid([A4(), A4()], 1400, 800, 1.5)
    expect(g.cols).toBe(2)
    expect(g.boxes[1].left).toBeGreaterThan(g.boxes[0].left)
    expect(g.boxes[1].top).toBe(g.boxes[0].top) // même rangée
  })

  it('taille inconnue → échelle 0 (rien à rendre)', () => {
    expect(computeGrid([A4()], 0, 0, 1.5).scale).toBe(0)
  })
})

describe('pageAt', () => {
  it('retourne l’index de la cellule sous le point', () => {
    const g = computeGrid([A4(), A4()], 1400, 800, 1.5)
    expect(pageAt(g, 10, 10)).toBe(0)
    expect(pageAt(g, g.boxes[1].left + 10, 10)).toBe(1)
    // hors grille → borné à une page existante.
    expect(pageAt(g, 99999, 99999)).toBe(1)
  })
})

describe('zoomerGrille (zoom de l’aperçu)', () => {
  it('agrandit pages et échelle, garde colonnes et écarts', () => {
    const g = computeGrid([A4(), A4()], 1400, 800, 1.5)
    const z = zoomerGrille(g, 2)
    expect(z.cols).toBe(g.cols)
    expect(z.scale).toBeCloseTo(g.scale * 2)
    expect(z.boxes[0].w).toBeCloseTo(g.boxes[0].w * 2)
    // L'écart entre pages ne grandit pas : la 2e page commence à 2 cellules + 1 écart.
    expect(z.boxes[1].left - z.boxes[0].w).toBeCloseTo(
      g.boxes[1].left - g.boxes[0].w,
    )
    expect(pageAt(z, z.boxes[1].left + 5, 5)).toBe(1)
  })

  it('zoom 1 rend la même grille ; bornes 1 à 4', () => {
    const g = computeGrid([A4()], 1000, 700, 1.5)
    expect(zoomerGrille(g, 1)).toBe(g)
    expect(bornerZoom(0.3)).toBe(1)
    expect(bornerZoom(9)).toBe(4)
    expect(bornerZoom(Number.NaN)).toBe(1)
  })
})

describe('preferredCompte + fillComptes (compte habituel de l’émetteur)', () => {
  const mem: IssuerMemory = {
    perIssuer: {
      'siren:552081317': {
        FMGAZooooo: { '60613200': 4, '60613100': 1 }, // le compte …200 domine
      },
      histo_sans_compte: {
        FMGAZooooo: { '': 3 }, // factures apprises avant l’ajout du compte
      },
    },
  }

  // FMGAZooooo porte DEUX comptes (code multi-comptes) le temps de ces tests, puis on
  // restaure la fixture globale (état module partagé par les autres describes).
  beforeAll(() =>
    setBudgetLines([
      ...BUDGET_FIXTURE,
      {
        code: 'FMGAZooooo',
        compte: '60613100',
        label: 'Gaz',
        category: 'FRAIS EXPLOITATION / OPERATION',
        hint: 'gaz ville',
        tags: [],
      },
      {
        code: 'FMGAZooooo',
        compte: '60613200',
        label: 'Gaz',
        category: 'FRAIS EXPLOITATION / OPERATION',
        hint: 'gaz clim',
        tags: [],
      },
    ]),
  )
  afterAll(() => setBudgetLines(BUDGET_FIXTURE))

  it('renvoie le compte le plus fréquent de l’émetteur', () => {
    expect(preferredCompte(mem, 'siren:552081317', 'FMGAZooooo')).toBe(
      '60613200',
    )
  })
  it('renvoie vide si émetteur inconnu ou clé vide', () => {
    expect(preferredCompte(mem, 'siren:000000000', 'FMGAZooooo')).toBe('')
    expect(preferredCompte(mem, '', 'FMGAZooooo')).toBe('')
  })
  it('ignore un historique sans compte (pré-migration)', () => {
    expect(preferredCompte(mem, 'histo_sans_compte', 'FMGAZooooo')).toBe('')
  })
  it('fillComptes : compte unique pré-rempli, multi-comptes vide sans mémoire', () => {
    expect(fillComptes(['FMELECoooo', 'FMGAZooooo'])).toEqual({
      FMELECoooo: '60612100',
      FMGAZooooo: '',
    })
  })
  it('fillComptes : applique le compte habituel de l’émetteur sur un multi-comptes', () => {
    const pref = (code: string) => preferredCompte(mem, 'siren:552081317', code)
    expect(fillComptes(['FMGAZooooo'], {}, pref)).toEqual({
      FMGAZooooo: '60613200',
    })
  })
  it('fillComptes : ignore un compte préféré absent du référentiel', () => {
    expect(fillComptes(['FMGAZooooo'], {}, () => '99999999')).toEqual({
      FMGAZooooo: '',
    })
  })
  it('fillComptes : un choix déjà fait (prev) est prioritaire', () => {
    const pref = (code: string) => preferredCompte(mem, 'siren:552081317', code)
    expect(
      fillComptes(['FMGAZooooo'], { FMGAZooooo: '60613100' }, pref),
    ).toEqual({ FMGAZooooo: '60613100' })
  })
})

describe('issuerCandidates (couples déjà utilisés par un émetteur)', () => {
  const mem: IssuerMemory = {
    perIssuer: {
      'siren:552081317': {
        FMELECoooo: { '60612100': 2 },
        FMGAZooooo: { '60613200': 5, '60613100': 1 },
      },
      histo_sans_compte: {
        FMGAZooooo: { '': 3 }, // seul historique sans compte → aucun candidat
      },
    },
  }

  it('classe les couples par fréquence décroissante', () => {
    const c = issuerCandidates(mem, 'siren:552081317')
    expect(c.map((x) => [x.code, x.compte, x.n])).toEqual([
      ['FMGAZooooo', '60613200', 5],
      ['FMELECoooo', '60612100', 2],
      ['FMGAZooooo', '60613100', 1],
    ])
  })

  it('ignore les comptes vides (historique pré-migration)', () => {
    expect(issuerCandidates(mem, 'histo_sans_compte')).toEqual([])
  })

  it('renvoie [] pour un émetteur inconnu ou une clé vide', () => {
    expect(issuerCandidates(mem, 'siren:000000000')).toEqual([])
    expect(issuerCandidates(mem, '')).toEqual([])
  })
})

describe('imputationFormat (rendu unique du couple code/compte)', () => {
  it('formatImputation : `code · compte` quand le compte est renseigné', () => {
    expect(formatImputation('FMELECoooo', '60612100')).toBe(
      'FMELECoooo · 60612100',
    )
  })
  it('formatImputation : code seul quand le compte est vide ou espacé', () => {
    expect(formatImputation('FMELECoooo', '')).toBe('FMELECoooo')
    expect(formatImputation('FMELECoooo', '   ')).toBe('FMELECoooo')
  })
  it('imputationParts : détoure le compte et porte la règle de présence', () => {
    expect(imputationParts('FMELECoooo', ' 60612100 ')).toEqual({
      code: 'FMELECoooo',
      compte: '60612100',
      hasCompte: true,
    })
    expect(imputationParts('FMELECoooo', '').hasCompte).toBe(false)
  })
})

describe('guidage par famille (issuerFamilies — vivant, déterministe)', () => {
  // Émetteur « technique » : 8 factures, toutes en Exploitation ; jamais de Restauration.
  const model: IssuerCodes = {
    perIssuer: {
      'siren:technique': { FMELECoooo: 5, FMGAZooooo: 3 },
      'siren:varie': { FMELECoooo: 1, REBEALCOOL: 1 }, // 2 factures → pas encore prêt
    },
  }
  // Mapping code → famille injecté (comme budgetCategory).
  const familyOf = (code: string): string =>
    code === 'REBEALCOOL'
      ? 'RESTAURATION'
      : code.startsWith('FM')
        ? 'FRAIS EXPLOITATION / OPERATION'
        : ''

  it('replie les priors code sur leur famille', () => {
    const fp = issuerFamilyPrior(model, 'siren:technique', familyOf)
    expect(fp['FRAIS EXPLOITATION / OPERATION']).toBeCloseTo(1)
    expect(fp['RESTAURATION'] ?? 0).toBe(0)
  })

  it('technique → Exploitation plausible, Restauration improbable', () => {
    const fp = issuerFamilyPrior(model, 'siren:technique', familyOf)
    const ready = familyGuidanceReady(model, 'siren:technique')
    expect(ready).toBe(true)
    expect(familyTier(fp, 'FRAIS EXPLOITATION / OPERATION', ready)).toBe(
      'plausible',
    )
    expect(familyTier(fp, 'RESTAURATION', ready)).toBe('improbable')
    expect(plausibleFamilies(fp, ready)).toEqual([
      'FRAIS EXPLOITATION / OPERATION',
    ])
  })

  it('démarrage à froid : émetteur inconnu → aucune orientation (tout neutre)', () => {
    const fp = issuerFamilyPrior(model, 'siren:inconnu', familyOf)
    const ready = familyGuidanceReady(model, 'siren:inconnu')
    expect(ready).toBe(false)
    expect(familyTier(fp, 'RESTAURATION', ready)).toBe('neutre')
    expect(plausibleFamilies(fp, ready)).toEqual([])
  })

  it('émetteur peu vu (< seuil) → pas encore prêt, neutre', () => {
    const ready = familyGuidanceReady(model, 'siren:varie')
    expect(ready).toBe(false)
    const fp = issuerFamilyPrior(model, 'siren:varie', familyOf)
    expect(familyTier(fp, 'RESTAURATION', ready)).toBe('neutre')
  })

  it('un code SANS section (famille vide) n’est jamais « improbable »', () => {
    const fp = issuerFamilyPrior(model, 'siren:technique', familyOf)
    expect(familyTier(fp, '', true)).toBe('neutre')
  })

  it('le guidage famille N’ALTÈRE PAS les codes détectés (invariant)', () => {
    const base = detect(EDF_TEXT)
    const guided = detect(EDF_TEXT, undefined, undefined, {
      prior: {},
      concentrated: false,
      familyPrior: { 'FRAIS EXPLOITATION / OPERATION': 1 },
      familyReady: true,
    })
    expect(guided.codes).toEqual(base.codes)
    expect(guided.code).toBe(base.code)
    // …mais la Detection porte bien le signal famille pour l'UI.
    expect(guided.familyReady).toBe(true)
    expect(base.familyReady).toBeUndefined()
  })
})

describe('compteLabel + rendus écran par nom humain (dictionnaire des comptes)', () => {
  beforeAll(() =>
    setCompteLabels([
      { compte: '60710000', libelle: 'Achats de denrées' },
      { compte: '60750000', libelle: '  Achats d’alcool  ' }, // espacé → détouré
    ]),
  )
  afterAll(() => setCompteLabels([]))

  it('compteLabel : nom humain si connu, numéro brut en repli, jamais vide', () => {
    expect(compteLabel('60710000')).toBe('Achats de denrées')
    expect(compteLabel('60750000')).toBe('Achats d’alcool')
    expect(compteLabel('99999999')).toBe('99999999') // hors dictionnaire → numéro
  })
  it('formatCompteLabel : nom du compte, vide si pas de compte', () => {
    expect(formatCompteLabel('60710000', compteLabel)).toBe('Achats de denrées')
    expect(formatCompteLabel('', compteLabel)).toBe('')
  })
  it('formatImputationLabel : « poste · nom du compte », poste seul sans compte', () => {
    expect(formatImputationLabel('Alcool', '60750000', compteLabel)).toBe(
      'Alcool · Achats d’alcool',
    )
    expect(formatImputationLabel('Alcool', '', compteLabel)).toBe('Alcool')
  })
})

describe('missingComptes (garde-fou compte à choisir)', () => {
  // Résolveur injecté : FMGAZooooo est multi-comptes, FMELECoooo mono-compte, FMDIVERS legacy 0.
  const comptesFor = (code: string): string[] =>
    code === 'FMGAZooooo'
      ? ['60613100', '60613200']
      : code === 'FMELECoooo'
        ? ['60612100']
        : []

  it('liste un code multi-comptes laissé vide', () => {
    expect(missingComptes(['FMGAZooooo'], {}, comptesFor)).toEqual([
      'FMGAZooooo',
    ])
  })
  it('ignore un code multi-comptes une fois le compte choisi', () => {
    expect(
      missingComptes(['FMGAZooooo'], { FMGAZooooo: '60613200' }, comptesFor),
    ).toEqual([])
  })
  it('ignore un code mono-compte (rien à choisir)', () => {
    expect(missingComptes(['FMELECoooo'], {}, comptesFor)).toEqual([])
  })
  it('ignore un code legacy sans compte au référentiel', () => {
    expect(missingComptes(['FMDIVERS'], {}, comptesFor)).toEqual([])
  })
  it('traite un choix uniquement composé d’espaces comme vide', () => {
    expect(
      missingComptes(['FMGAZooooo'], { FMGAZooooo: '  ' }, comptesFor),
    ).toEqual(['FMGAZooooo'])
  })
})

describe('cleEmetteurChoisi (correction de l’historique)', () => {
  const issuers = [
    { name: 'siren:552081317', display: 'EDF', count: 4 },
    { name: 'martin', display: 'Entreprise Martin', count: 2 },
  ]
  it('garde la clé SIREN d’un émetteur connu sous ce nom', () => {
    expect(cleEmetteurChoisi(' edf ', issuers)).toBe('siren:552081317')
  })
  it('clé du nom pour un émetteur nouveau et mémorisable', () => {
    expect(cleEmetteurChoisi('Fermatic SAS', issuers)).toBe('fermatic')
  })
  it('sans émetteur pour un nom vide ou trop court', () => {
    expect(cleEmetteurChoisi('', issuers)).toBe('')
    expect(cleEmetteurChoisi('SFR', issuers)).toBe('')
  })
})

describe('emetteursDansMots', () => {
  const issuers = [
    { name: 'okko', display: 'OKKO', count: 9 },
    { name: 'siren:552081317', display: 'EDF', count: 4 },
    { name: 'equipe service', display: 'Équipe Service', count: 1 },
    { name: 'legallais', display: 'Legallais', count: 10 },
    { name: 'ramery', display: 'Ramery', count: 7 },
  ]
  it('trouve les émetteurs dont tous les mots sont dans la facture, hôtel exclu', () => {
    const mots = { okko: 3, legallais: 2, equipe: 1, service: 1, vis: 4 }
    expect(emetteursDansMots(mots, issuers).map((i) => i.display)).toEqual([
      'Legallais',
      'Équipe Service',
    ])
  })
  it('un nom à moitié présent ne compte pas', () => {
    expect(emetteursDansMots({ equipe: 1 }, issuers)).toEqual([])
  })
})

describe('un même nom, un même émetteur (2026-12-07)', () => {
  const connus = [
    { name: 'eurofins', display: 'Eurofins', count: 1 },
    { name: 'siren:880108501', display: 'Eurofins', count: 1 },
    { name: 'siren:572141885', display: 'CEDEO', count: 3 },
    { name: 'bruneau', display: 'Bruneau', count: 6 },
  ]

  it('reprend l’émetteur connu sous ce nom, même si un autre SIREN est lu', () => {
    expect(cleEmetteur('Bruneau', '123456789', connus)).toBe('bruneau')
    expect(cleEmetteur('Cedeo SAS', undefined, connus)).toBe('siren:572141885')
  })

  it('préfère le SIREN connu, puis, à nom égal, le SIREN au nom', () => {
    expect(cleEmetteur('Autre nom', '572141885', connus)).toBe(
      'siren:572141885',
    )
    expect(cleEmetteur('Eurofins', undefined, connus)).toBe('siren:880108501')
  })

  it('garde la clé de toujours pour un fournisseur nouveau', () => {
    expect(cleEmetteur('Martin SARL', '111222333', connus)).toBe(
      'siren:111222333',
    )
    expect(cleEmetteur('Martin SARL', undefined, connus)).toBe('martin')
  })

  it('trouve les doublons et garde le SIREN', () => {
    const d = doublonsEmetteurs(connus)
    expect(d).toHaveLength(1)
    expect(d[0]?.cible.name).toBe('siren:880108501')
    expect(d[0]?.sources.map((s) => s.name)).toEqual(['eurofins'])
  })
})

describe('choisirSiren — le SIREN de l’hôtel n’est jamais celui du fournisseur', () => {
  const hotel = '732829320'
  const fournisseur = '552100554'
  it('écarte un SIREN de l’hôtel déduit par la base, même lu en premier', () => {
    expect(choisirSiren([hotel, fournisseur], [], '', new Set([hotel]))).toBe(
      fournisseur,
    )
  })
  it('préfère un SIREN déjà connu comme émetteur', () => {
    const issuers = [
      { name: `siren:${fournisseur}`, display: 'Bois Durand', count: 1 },
    ]
    expect(
      choisirSiren([hotel, fournisseur], issuers, 'Facture Bois Durand'),
    ).toBe(fournisseur)
  })
  it('écarte un SIREN appris sous le nom de l’hôtel', () => {
    const issuers = [
      { name: `siren:${hotel}`, display: 'OKKO Nantes', count: 1 },
    ]
    expect(choisirSiren([hotel, fournisseur], issuers, 'OKKO')).toBe(
      fournisseur,
    )
  })
  it('SIREN du client appris par erreur sous le nom d’un fournisseur : écarté chez les autres', () => {
    const issuers = [
      { name: `siren:${hotel}`, display: 'Bois Durand', count: 1 },
    ]
    expect(
      choisirSiren([hotel, fournisseur], issuers, 'Facture Martin Peinture'),
    ).toBe(fournisseur)
    expect(
      choisirSiren([hotel, fournisseur], issuers, 'Facture Bois Durand'),
    ).toBe(hotel)
  })

  it('nom affiché trop générique : pas de reconnaissance par le nom', () => {
    const list = [{ name: `siren:${fournisseur}`, display: 'SARL', count: 5 }]
    expect(matchIssuer('Dupont SARL', list)).toBeNull()
  })

  it('sinon le premier lu ; rien de lu : undefined', () => {
    expect(choisirSiren([hotel, fournisseur], [], '')).toBe(hotel)
    expect(choisirSiren([], [], '')).toBeUndefined()
  })
})
