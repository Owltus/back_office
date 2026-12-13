import { describe, expect, it } from 'vitest'

import {
  estFournisseurLivre,
  sansMots,
} from '#/lib/facturation/fournisseursLivres.ts'
import {
  apportsGlobal,
  apportsNuage,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'

describe('estFournisseurLivre', () => {
  it('reconnaît le nom, quelle que soit son écriture', () => {
    for (const nom of [
      'Expedia Travel',
      'BOOKING.COM B.V.',
      'booking',
      'OTA Insight Ltd',
      'Coriolis Télécom',
      'KPMG S.A.',
    ])
      expect(estFournisseurLivre(nom), nom).toBe(true)
  })
  it('jamais un morceau de mot, ni un nom vide ou une clé SIREN', () => {
    for (const nom of [
      'Pharmadyen',
      'Locamat',
      'Boulangerie du coin',
      'siren:552100554',
      '',
      null,
      undefined,
    ])
      expect(estFournisseurLivre(nom), String(nom)).toBe(false)
  })
})

describe('sansMots', () => {
  const doc = (claire: boolean): DocumentAppris => ({
    emetteur: 'expedia',
    codes: ['A'],
    deltas: { dupont: 2, siret: 1 },
    lignes: [{ code: 'A', montant: 12, mots: { dupont: 1 }, claire }],
    refus: ['B'],
    montants: { A: 12 },
  })
  it('n apporte plus aucun mot, ligne claire ou non', () => {
    for (const claire of [true, false]) {
      const d = sansMots(doc(claire))
      expect(apportsNuage(d)).toEqual({})
      expect(apportsGlobal(d)).toEqual({})
      expect(JSON.stringify(d)).not.toContain('dupont')
    }
  })
  it('garde imputations, montants, refus et lignes', () => {
    expect(sansMots(doc(true))).toEqual({
      ...doc(true),
      deltas: {},
      lignes: [{ code: 'A', montant: 12, mots: {}, claire: true }],
    })
  })
})
