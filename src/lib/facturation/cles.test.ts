import { afterEach, describe, expect, it } from 'vitest'

import { raisonBlocageTampon } from '#/lib/facturation/atelier.ts'
import {
  budgetLabel,
  comptesForCode,
  fillComptes,
  missingComptes,
  setBudgetLines,
} from '#/lib/facturation/budgetRegistry.ts'
import {
  clesDuCode,
  clesDuJournal,
  codeDe,
  codesPurs,
  couplesEnDouble,
  estCleEnPlus,
  nouvelleCle,
  rangDe,
} from '#/lib/facturation/cles.ts'
import { lignesApprises } from '#/lib/facturation/designations.ts'
import {
  ajouterImputation,
  changerCodes,
  retirerCode,
  retirerLeCode,
} from '#/lib/facturation/refus.ts'
import { stampLines } from '#/lib/facturation/stampLayout.ts'
import type { BudgetLine, InvoiceRecord } from '#/lib/facturation/types.ts'

/*
 * Un même code analytique sur plusieurs comptes (2026-12-17) : clés
 * `code`, `code#2`… pour ce qui va par imputation, code pur pour ce qui
 * s'apprend.
 */

const ligne = (code: string, compte: string): BudgetLine =>
  ({
    code,
    compte,
    label: `Libellé ${code}`,
    category: 'SEC',
    tags: [],
  }) as unknown as BudgetLine

afterEach(() => setBudgetLines([]))

describe('clés d’imputation', () => {
  it('codeDe, rangDe, estCleEnPlus', () => {
    expect(codeDe('FMELEC')).toBe('FMELEC')
    expect(codeDe('FMELEC#2')).toBe('FMELEC')
    expect(rangDe('FMELEC')).toBe(1)
    expect(rangDe('FMELEC#3')).toBe(3)
    expect(estCleEnPlus('FMELEC')).toBe(false)
    expect(estCleEnPlus('FMELEC#2')).toBe(true)
  })

  it('nouvelleCle prend le code seul, puis le plus petit n libre', () => {
    expect(nouvelleCle('A', [])).toBe('A')
    expect(nouvelleCle('A', ['A'])).toBe('A#2')
    expect(nouvelleCle('A', ['A', 'A#2'])).toBe('A#3')
    expect(nouvelleCle('A', ['A', 'A#3'])).toBe('A#2')
    expect(nouvelleCle('A', ['A#2'])).toBe('A')
  })

  it('codesPurs et clesDuCode', () => {
    expect(codesPurs(['A', 'B', 'A#2', 'A#3'])).toEqual(['A', 'B'])
    expect(clesDuCode(['A', 'B', 'A#2'], 'A')).toEqual(['A', 'A#2'])
  })

  it('clesDuJournal : chaque code puis ses imputations en plus, par rang', () => {
    expect(
      clesDuJournal({
        codes: ['A', 'B'],
        comptes: { A: '1', 'A#3': '3', 'A#2': '2', B: '1' },
        montants: { 'A#3': 5, 'A#2': 4 },
      }),
    ).toEqual(['A', 'A#2', 'A#3', 'B'])
  })

  it('clesDuJournal ignore une clé sans son code, et les rangs invalides', () => {
    expect(
      clesDuJournal({
        codes: ['B'],
        comptes: { 'A#2': '2', 'B#1': 'x', 'B#02': 'x', 'B#': 'x' },
        montants: { 'B#10': 1 },
      }),
    ).toEqual(['B', 'B#10'])
  })

  it('une facture enregistrée avant ce jour ne change pas', () => {
    expect(
      clesDuJournal({ codes: ['A', 'B'], comptes: { A: '1' }, montants: {} }),
    ).toEqual(['A', 'B'])
  })

  it('couplesEnDouble repère un même code sur un même compte', () => {
    expect(couplesEnDouble(['A', 'A#2'], { A: '1', 'A#2': '2' })).toEqual([])
    expect(couplesEnDouble(['A', 'A#2'], { A: '1', 'A#2': '1' })).toEqual([
      'A#2',
    ])
    expect(couplesEnDouble(['A', 'B'], { A: '1', B: '1' })).toEqual([])
    expect(couplesEnDouble(['A', 'A#2'], { A: '', 'A#2': '' })).toEqual([])
  })
})

describe('registre et clés', () => {
  it('libellé et comptes lus sur le code', () => {
    setBudgetLines([ligne('A', '1'), ligne('A', '2')])
    expect(budgetLabel('A#2')).toBe('Libellé A')
    expect(comptesForCode('A#2')).toEqual(['1', '2'])
  })

  it('fillComptes ne redonne jamais un compte déjà pris par le même code', () => {
    setBudgetLines([ligne('A', '1'), ligne('A', '2')])
    // Le compte habituel du fournisseur va à la première imputation, l'autre
    // compte, seul restant, à la seconde.
    expect(fillComptes(['A', 'A#2'], {}, () => '1')).toEqual({
      A: '1',
      'A#2': '2',
    })
    expect(fillComptes(['A', 'A#2'], { A: '2' })).toEqual({
      A: '2',
      'A#2': '1',
    })
  })

  it('fillComptes laisse à choisir quand plusieurs comptes restent', () => {
    setBudgetLines([ligne('A', '1'), ligne('A', '2'), ligne('A', '3')])
    expect(fillComptes(['A', 'A#2'], { A: '1' })).toEqual({
      A: '1',
      'A#2': '',
    })
  })

  it('missingComptes vaut pour chaque imputation', () => {
    expect(
      missingComptes(['A', 'A#2'], { A: '1' }, (c) =>
        c === 'A' ? ['1', '2'] : [],
      ),
    ).toEqual(['A#2'])
  })
})

describe('tampon et blocage', () => {
  const imput = (o: Partial<InvoiceRecord> = {}) => ({
    supplierName: 'Legallais',
    siren: undefined,
    codes: ['A', 'A#2'],
    comptes: { A: '1', 'A#2': '2' },
    montants: { A: '120', 'A#2': '80' },
    numeroFacture: 'F-1',
    invoiceDate: '2026-12-10',
    totalHt: '200',
    totalTtc: '240',
    ...o,
  })
  const deux = () => ['1', '2']

  it('deux comptes pour un code, chacun son montant : rien ne bloque', () => {
    expect(raisonBlocageTampon(imput(), deux)).toBeNull()
  })
  it('le même compte deux fois bloque', () => {
    expect(
      raisonBlocageTampon(imput({ comptes: { A: '1', 'A#2': '1' } }), deux),
    ).toBe('Deux imputations ont le même code et le même compte.')
  })
  it('le montant de la seconde imputation est exigé', () => {
    expect(raisonBlocageTampon(imput({ montants: { A: '120' } }), deux)).toBe(
      'Indiquez le montant de chaque imputation.',
    )
  })
  it('le compte de la seconde imputation est exigé', () => {
    expect(raisonBlocageTampon(imput({ comptes: { A: '1' } }), deux)).toBe(
      'Choisissez le compte de chaque imputation.',
    )
  })

  it('le tampon écrit le code seul, chaque ligne avec son compte', () => {
    const lignes = stampLines({
      codes: ['A', 'A#2'],
      comptes: { A: '1', 'A#2': '2' },
      montants: { A: 120, 'A#2': 80 },
      invoiceDate: '',
      processedDate: '',
      scale: 1,
    })
    expect(lignes.map((l) => [l.text, l.col2, l.code])).toEqual([
      ['A', '1', 'A'],
      ['A', '2', 'A#2'],
    ])
  })
})

describe('refus et clés', () => {
  const r = (codes: string[], proposes = ['A']) => ({
    codes,
    detection: { codes: proposes },
    refuses: [] as string[],
  })

  it('ajouterImputation ajoute une clé de plus pour le code', () => {
    expect(ajouterImputation(r(['A']), 'A').codes).toEqual(['A', 'A#2'])
  })
  it('retirer une imputation d’un code qui en garde une n’est pas un refus', () => {
    expect(retirerCode(r(['A', 'A#2']), 'A')).toEqual({
      codes: ['A#2'],
      refuses: [],
    })
  })
  it('retirer la dernière imputation d’un code proposé est un refus du code', () => {
    expect(retirerCode(r(['A#2']), 'A#2')).toEqual({
      codes: [],
      refuses: ['A'],
    })
  })
  it('interdire un code retire toutes ses imputations, refus compté une fois', () => {
    expect(retirerLeCode(r(['A', 'A#2', 'B']), 'A')).toEqual({
      codes: ['B'],
      refuses: ['A'],
    })
  })
  it('changerCodes ne met jamais de clé dans les refus', () => {
    expect(changerCodes(r(['A', 'A#2'], ['A']), []).refuses).toEqual(['A'])
  })
})

describe('apprentissage à la ligne', () => {
  it('une ligne cliquée sur une imputation en plus apprend le code pur', () => {
    const rec = {
      codes: ['A', 'A#2'],
      montants: { A: '120', 'A#2': '80' },
      choixMontants: { '0:0': 'A', '0:1': 'A#2' },
      detection: null,
      previews: [
        {
          montants: [
            {
              valeur: 120,
              designation: { texte: 'pièce', mots: { piece: 1 }, claire: true },
            },
            {
              valeur: 80,
              designation: { texte: 'main', mots: { main: 1 }, claire: true },
            },
          ],
        },
      ],
    } as unknown as Parameters<typeof lignesApprises>[0]
    const lignes = lignesApprises(rec)
    expect(lignes.map((l) => [l.code, l.montant])).toEqual([
      ['A', 120],
      ['A', 80],
    ])
  })
})
