import { describe, expect, it } from 'vitest'

import {
  motsDeRecherche,
  plat,
  rechercheur,
} from '#/lib/facturation/rechercheHistorique.ts'
import type { FicheHistorique } from '#/lib/facturation/rechercheHistorique.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'

const entree = (o: Partial<JournalEntry>): JournalEntry => ({
  hash: 'h',
  issuerKey: 'k',
  codes: [],
  deltas: {},
  method: 'native',
  learnedAt: '2026-12-10T10:00:00Z',
  ...o,
})

const FICHES: FicheHistorique[] = [
  {
    entree: entree({
      hash: 'a',
      codes: ['FOOD'],
      comptes: { FOOD: '601100' },
      montants: { FOOD: 52.5 },
      nomFichier: 'Facture 01051068.pdf',
      lignes: [
        { code: 'FOOD', montant: 12.3, mots: { baguette: 1 }, claire: true },
      ],
    }),
    emetteur: 'Boulangerie Éxemple',
    entete: { numero: '2631301-23221', date: '2026-12-08', ht: 52.5, ttc: 63 },
  },
  {
    entree: entree({
      hash: 'b',
      codes: ['LINGE'],
      comptes: { LINGE: '606300', 'LINGE#2': '615500' },
      montants: { LINGE: 1000, 'LINGE#2': 234.5 },
      learnedAt: '2026-11-03T10:00:00Z',
    }),
    emetteur: 'Blanchisserie Modèle',
  },
]

const chercher = rechercheur(FICHES, {
  imputation: (c) =>
    ({ FOOD: 'Achats alimentaires', LINGE: 'Linge et blanchisserie' })[
      c.split('#')[0]
    ] ?? c,
  compte: (c) => (c === '615500' ? 'Entretien réparations' : ''),
})
const hashes = (q: string) => chercher(q).map((f) => f.entree.hash)

describe('rechercheHistorique', () => {
  it('vide : tout', () => {
    expect(hashes('')).toEqual(['a', 'b'])
    expect(hashes('   ')).toEqual(['a', 'b'])
  })

  it('fournisseur, sans accents ni majuscules, mot partiel', () => {
    expect(hashes('exemple')).toEqual(['a'])
    expect(hashes('BLANCH')).toEqual(['b'])
  })

  it('numéro de facture, avec ou sans ponctuation', () => {
    expect(hashes('2631301-23221')).toEqual(['a'])
    expect(hashes('263130123221')).toEqual(['a'])
    expect(hashes('2631301 23221')).toEqual(['a'])
  })

  it('fichier, code, libellé, compte et nom du compte', () => {
    expect(hashes('01051068')).toEqual(['a'])
    expect(hashes('linge')).toEqual(['b'])
    expect(hashes('alimentaires')).toEqual(['a'])
    expect(hashes('6063')).toEqual(['b'])
    expect(hashes('entretien')).toEqual(['b'])
  })

  it('montants : imputation, total, TTC, ligne ; écrits de plusieurs façons', () => {
    expect(hashes('52,50')).toEqual(['a'])
    expect(hashes('52.5')).toEqual(['a'])
    expect(hashes('63')).toEqual(['a'])
    expect(hashes('12,30')).toEqual(['a'])
    expect(hashes('1 234,50')).toEqual(['b'])
    expect(hashes('1234.5€')).toEqual(['b'])
  })

  it('dates : jour de la facture, mois du tampon', () => {
    expect(hashes('08/12/2026')).toEqual(['a'])
    expect(hashes('novembre')).toEqual(['b'])
  })

  it('produits appris', () => {
    expect(hashes('baguette')).toEqual(['a'])
  })

  it('chaque mot doit se retrouver', () => {
    expect(hashes('exemple 52,50')).toEqual(['a'])
    expect(hashes('exemple linge')).toEqual([])
    expect(hashes('introuvable')).toEqual([])
  })
})

describe('outils', () => {
  it('plat et mots', () => {
    expect(plat(' L’Écume  Été ')).toBe('l ecume ete')
    expect(motsDeRecherche('Total 1 234,50 €')).toEqual([
      'total',
      '1234,50',
      '€',
    ])
  })
})
