import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import {
  instantaneAJour,
  patcherApresOubli,
  patcherApresTampon,
  relireApresOubli,
} from '#/components/facturation/apprentissageCaches.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'

const doc: DocumentAppris = {
  emetteur: 'brumaval',
  codes: ['A', 'B'],
  deltas: { vis: 1 },
  lignes: [],
  refus: [],
  montants: null,
}

const entree = (o: Partial<JournalEntry> = {}): JournalEntry => ({
  hash: 'h',
  issuerKey: 'brumaval',
  codes: ['B', 'A'],
  deltas: { vis: 1 },
  method: 'native',
  learnedAt: '2026-12-09T10:00:00Z',
  ...o,
})

describe('instantaneAJour', () => {
  it('même émetteur, mêmes codes (ordre indifférent) : à jour', () => {
    expect(instantaneAJour(entree(), doc)).toBe(true)
  })
  it('corrigée depuis l’historique (codes) : pas à jour', () => {
    expect(instantaneAJour(entree({ codes: ['A'] }), doc)).toBe(false)
    expect(instantaneAJour(entree({ codes: ['A', 'C'] }), doc)).toBe(false)
  })
  it('regroupée (émetteur changé) : pas à jour', () => {
    expect(instantaneAJour(entree({ issuerKey: 'autre' }), doc)).toBe(false)
    expect(instantaneAJour(entree({ issuerKey: null }), doc)).toBe(false)
  })
  it('entrée inconnue (journal pas lu) : on ne peut pas savoir', () => {
    expect(instantaneAJour(undefined, doc)).toBe(false)
  })
})

describe('relireApresOubli', () => {
  it('retire l’entrée et marque nuages (et savoirs par émetteur) à relire', () => {
    const qc = new QueryClient()
    qc.setQueryData(facturationKeys.journal(), {
      entries: [entree(), entree({ hash: 'autre' })],
    })
    qc.setQueryData(facturationKeys.clouds(), { perCode: {} })
    qc.setQueryData(facturationKeys.savoirEmetteur('brumaval'), {
      nuages: {},
      refus: {},
      montants: {},
    })
    qc.setQueryData(facturationKeys.savoirGlobal(), {})
    relireApresOubli(qc, 'h')
    expect(
      qc.getQueryState(facturationKeys.savoirGlobal())?.isInvalidated,
    ).toBe(true)
    const j = qc.getQueryData<{ entries: JournalEntry[] }>(
      facturationKeys.journal(),
    )
    expect(j?.entries.map((e) => e.hash)).toEqual(['autre'])
    expect(qc.getQueryState(facturationKeys.clouds())?.isInvalidated).toBe(true)
    expect(
      qc.getQueryState(facturationKeys.savoirEmetteur('brumaval'))
        ?.isInvalidated,
    ).toBe(true)
  })
})

describe('mots courants et voix', () => {
  it('relus après un tampon comme après une annulation', () => {
    const a = { doc, emetteur: 'brumaval', display: 'Brumaval' }
    for (const geste of [
      (qc: QueryClient) => patcherApresTampon(qc, a, entree()),
      (qc: QueryClient) => patcherApresOubli(qc, a, 'h'),
    ]) {
      const qc = new QueryClient()
      qc.setQueryData(facturationKeys.savoirGlobal(), {})
      geste(qc)
      expect(
        qc.getQueryState(facturationKeys.savoirGlobal())?.isInvalidated,
      ).toBe(true)
    }
  })
})
