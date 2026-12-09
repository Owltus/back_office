import { describe, expect, it } from 'vitest'

import {
  depotBloqueParJournal,
  galaxieDisponible,
} from '#/lib/facturation/chargement.ts'

describe('galaxieDisponible', () => {
  const rempli = [{ compte: '606' }]
  const vide: unknown[] = []

  it('est désactivée pendant le chargement, même avec des données', () => {
    expect(galaxieDisponible(rempli, true)).toBe(false)
  })

  it('suit les données une fois chargé', () => {
    expect(galaxieDisponible(rempli, false)).toBe(true)
    expect(galaxieDisponible(vide, false)).toBe(false)
    expect(galaxieDisponible(undefined, false)).toBe(false)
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
