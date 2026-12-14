// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FacturationBoard } from '#/components/facturation/FacturationBoard.tsx'
import {
  addInvoices,
  clearFacturation,
  facturationStore,
  patchInvoice,
} from '#/lib/facturation/store.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

/*
 * Choisir le fournisseur à la main relance la détection avec SON histoire
 * (plan `facturation-mots-pertinents-2026-12-13`, étape 7). Vraie page, lectures
 * simulées : Dupont est toujours en CODED, Martin toujours en CODEM.
 */

const etat = vi.hoisted(() => ({ echec: new Set<string>() }))

vi.mock('#/components/auth/AuthContext.tsx', () => ({
  useAuth: () => ({ can: () => true, permsResolved: true }),
}))
vi.mock('#/components/facturation/InvoicePanel.tsx', () => ({
  InvoicePanel: () => null,
  EmptyImputation: () => null,
}))
vi.mock('#/components/facturation/GalaxyCard.tsx', () => ({
  GalaxyCard: () => null,
}))
vi.mock('#/components/facturation/StampPreview.tsx', () => ({
  StampPreview: () => null,
}))
vi.mock('#/components/facturation/HistoriqueDialog.tsx', () => ({
  HistoriqueDialog: () => null,
}))
vi.mock('#/components/facturation/BudgetLinesManager.tsx', () => ({
  BudgetLinesManager: () => null,
}))
vi.mock('#/lib/facturation/cloudService.ts', () => ({
  fetchClouds: () => Promise.resolve({ perCode: {} }),
  fetchBudgetLines: () => Promise.resolve([]),
  fetchComptes: () => Promise.resolve([]),
  fetchJournal: () => Promise.resolve({ entries: [] }),
  fetchIssuers: () =>
    Promise.resolve([
      { name: 'dupont', display: 'Dupont', count: 4 },
      { name: 'martin', display: 'Martin', count: 4 },
    ]),
  fetchIssuerCodes: () =>
    Promise.resolve({
      perIssuer: { dupont: { CODED: 4 }, martin: { CODEM: 4 } },
    }),
  fetchIssuerDenylist: () => Promise.resolve({ perIssuer: {} }),
  fetchReglesEmetteur: () => Promise.resolve({ perIssuer: {} }),
  fetchMotsCles: () => Promise.resolve({}),
  fetchIssuerMemory: () => Promise.resolve({ perIssuer: {} }),
  fetchSirensHotel: () => Promise.resolve([]),
  fetchSavoirGlobal: () =>
    Promise.resolve({ courants: [], voix: {}, total: {} }),
  fetchDepenses: () => Promise.resolve([]),
  fetchEmplacements: () => Promise.resolve({}),
  fetchHashesConnus: () => Promise.resolve(new Set()),
  fetchSavoirEmetteur: (e: string) =>
    etat.echec.has(e)
      ? Promise.reject(new Error('panne'))
      : Promise.resolve({ nuages: {}, refus: {} }),
}))

const facture = (id: string, text: string): InvoiceRecord => ({
  id,
  file: new File([], `${id}.pdf`),
  fileName: id,
  status: 'ready',
  method: 'native',
  pageCount: 1,
  text,
  detection: null,
  previews: [],
  position: null,
  stampScale: 1,
  codes: [],
  comptes: {},
  supplierName: '',
  learned: false,
  invoiceDate: '',
  processedDate: '2026-12-13',
  error: null,
})

const lire = (id: string) =>
  facturationStore.state.records.find((r) => r.id === id)!
const choisir = (id: string, supplierName: string) =>
  act(() => patchInvoice(id, { supplierName, emetteurSaisi: true }))
const ouvrir = async (...records: InvoiceRecord[]) => {
  addInvoices(records)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FacturationBoard />
    </QueryClientProvider>,
  )
  await vi.waitFor(() => expect(lire('B').codes).toEqual(['CODED']))
}

beforeEach(() => {
  clearFacturation()
  etat.echec.clear()
})
afterEach(cleanup)

describe('fournisseur choisi à la main', () => {
  it('ses imputations remplacent celles du fournisseur lu dans le texte', async () => {
    await ouvrir(facture('B', 'facture Dupont vis'))
    choisir('B', 'Martin')
    await vi.waitFor(() => expect(lire('B').codes).toEqual(['CODEM']))
    expect(lire('B').detection?.incomplet).toBeUndefined()
    expect(lire('B').supplierName).toBe('Martin')
  })

  it('des imputations choisies à la main ne bougent pas', async () => {
    await ouvrir(facture('B', 'facture Dupont vis'), facture('C', 'Dupont'))
    act(() => patchInvoice('B', { codes: ['MIEN'], userEdited: true }))
    choisir('B', 'Martin')
    choisir('C', 'Martin')
    await vi.waitFor(() => expect(lire('C').codes).toEqual(['CODEM']))
    expect(lire('B').codes).toEqual(['MIEN'])
  })

  it('histoire en échec, déjà demandée par une autre facture : jamais les codes d avant en silence', async () => {
    etat.echec.add('martin')
    await ouvrir(
      facture('A', 'facture Martin vis'),
      facture('B', 'facture Dupont vis'),
      facture('C', 'facture Dupont vis'),
    )
    await vi.waitFor(() => expect(lire('A').detection?.incomplet).toBe(true))
    choisir('B', 'Martin')
    await vi.waitFor(() => expect(lire('B').detection?.incomplet).toBe(true))
    expect(lire('B').codes).not.toContain('CODED')
  })
})
