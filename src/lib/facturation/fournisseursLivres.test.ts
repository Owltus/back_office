import { describe, expect, it } from 'vitest'

import { allRules } from '#/lib/facturation/detect.ts'
import {
  estFournisseurLivre,
  sansMots,
  sansMotsRetenus,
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
      'Expedia\u00a0Travel',
      'Booking\u2013Holdings',
      'bookingcom',
      'ExpediaGroup',
      'LightspeedHQ',
      'Day Use',
      'American Express Carte France',
      'Agence Nationale pour les Chèques-Vacances',
      'Travelscape LLC',
    ])
      expect(estFournisseurLivre(nom), nom).toBe(true)
  })
  it('tous les mots-clés livrés sont reconnus seuls', () => {
    for (const k of allRules().flatMap((r) => r.keywords))
      expect(estFournisseurLivre(k), k).toBe(true)
  })
  it('jamais un morceau de mot, ni un nom vide ou une clé SIREN', () => {
    for (const nom of [
      'Pharmadyen',
      'Locamat',
      'Lo Cam Serrurerie',
      'Am Ex Transports',
      'Boo King Pressing',
      'Boulangerie du coin',
      'siren:552100554',
      '',
      null,
      undefined,
    ])
      expect(estFournisseurLivre(nom), String(nom)).toBe(false)
  })
})

describe('sansMotsRetenus', () => {
  it('la marque OU le nom suffit', () => {
    expect(sansMotsRetenus({ display: 'Nouveau nom', sans_mots: true })).toBe(
      true,
    )
    expect(sansMotsRetenus({ display: 'Expedia' })).toBe(true)
    expect(sansMotsRetenus({ display: 'Nouveau nom' })).toBe(false)
    expect(sansMotsRetenus(undefined)).toBe(false)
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
