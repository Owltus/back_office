import { describe, expect, it } from 'vitest'

import {
  afficherBaseVide,
  depotBloqueParJournal,
  galaxieDisponible,
} from '#/lib/facturation/chargement.ts'

describe('afficherBaseVide', () => {
  it('ne dit « base vide » qu une fois le pool lu', () => {
    expect(afficherBaseVide('vide', false)).toBe(true)
  })

  it('ne dit rien pendant le chargement du pool (pool absent ≠ base vide)', () => {
    expect(afficherBaseVide('vide', true)).toBe(false)
  })

  it('ne concerne que le niveau vide', () => {
    expect(afficherBaseVide('faible', false)).toBe(false)
    expect(afficherBaseVide('ok', false)).toBe(false)
  })
})

describe('galaxieDisponible', () => {
  const rempli = { perCode: { CODE: { mot: 2 } } }
  const vide = { perCode: {} }

  it('est désactivée pendant le chargement, même avec des données', () => {
    expect(galaxieDisponible(rempli, true)).toBe(false)
  })

  it('suit les données une fois chargé', () => {
    expect(galaxieDisponible(rempli, false)).toBe(true)
    expect(galaxieDisponible(vide, false)).toBe(false)
  })
})

describe('depotBloqueParJournal', () => {
  it('bloque le dépôt tant que le journal (hashes connus) charge', () => {
    expect(depotBloqueParJournal(true)).toBe(true)
  })

  it('laisse passer une fois le journal lu', () => {
    expect(depotBloqueParJournal(false)).toBe(false)
  })
})
