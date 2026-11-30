import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  fetchClouds,
  fetchIssuerCodes,
  fetchIssuerMemory,
  fetchIssuers,
  fetchHashesConnus,
  fetchJournal,
} from '#/lib/facturation/cloudService.ts'

/*
 * Client simulé : chaque table sert `rows[table]`, découpées par `.range()`.
 * On enregistre les tris demandés pour vérifier que toute lecture paginée
 * trie sur une clé UNIQUE (sinon lignes sautées ou doublées d'une page à
 * l'autre).
 */
const rows: Record<string, unknown[]> = {}
const orders: Record<string, string[]> = {}
const inCalls: Array<{ table: string; col: string; n: number }> = []

vi.mock('#/lib/supabase.ts', () => ({
  supabase: {
    from: (table: string) => {
      orders[table] = []
      const chain = {
        select: () => chain,
        order: (col: string) => {
          orders[table].push(col)
          return chain
        },
        range: (from: number, to: number) =>
          Promise.resolve({
            data: (rows[table] ?? []).slice(from, to + 1),
            error: null,
          }),
        // Filtre `in` : les lignes dont la colonne est dans la liste.
        in: (col: string, valeurs: string[]) => {
          inCalls.push({ table, col, n: valeurs.length })
          const data = (rows[table] ?? []).filter((r) =>
            valeurs.includes((r as Record<string, string>)[col]),
          )
          return Promise.resolve({ data, error: null })
        },
      }
      return chain
    },
  },
}))

describe('lectures paginées de la facturation', () => {
  beforeEach(() => {
    for (const k of Object.keys(rows)) delete rows[k]
    for (const k of Object.keys(orders)) delete orders[k]
    inCalls.length = 0
  })

  it('fetchIssuers lit au-delà de 1 000 émetteurs, trié par nom', async () => {
    rows.facturation_issuers = Array.from({ length: 2345 }, (_, i) => ({
      name: `e${String(i).padStart(4, '0')}`,
      display: `E${i}`,
      count: 1,
    }))
    const out = await fetchIssuers()
    expect(out).toHaveLength(2345)
    expect(orders.facturation_issuers).toEqual(['name'])
  })

  it('chaque lecture trie sur sa clé unique', async () => {
    await fetchClouds()
    await fetchIssuerCodes()
    await fetchJournal()
    await fetchIssuerMemory()
    expect(orders.facturation_wordpool).toEqual(['code', 'token'])
    expect(orders.facturation_issuer_codes).toEqual(['issuer', 'code'])
    expect(orders.facturation_learned_docs).toEqual(['hash'])
    expect(orders.facturation_issuer_memory).toEqual([
      'issuer',
      'code_analytique',
      'compte',
    ])
  })

  it('le journal paginé garde toutes les entrées', async () => {
    rows.facturation_learned_docs = Array.from({ length: 1500 }, (_, i) => ({
      hash: `h${i}`,
      issuer: null,
      codes: null,
      deltas: null,
      method: 'ocr',
      created_at: '2026-09-28',
    }))
    const { entries } = await fetchJournal()
    expect(entries).toHaveLength(1500)
    expect(entries[0]).toMatchObject({ codes: [], deltas: {}, method: 'ocr' })
  })
})

describe('détection de doublon : fetchHashesConnus', () => {
  beforeEach(() => {
    for (const k of Object.keys(rows)) delete rows[k]
    inCalls.length = 0
  })

  it('un fichier déjà appris est signalé, un nouveau ne l’est pas', async () => {
    rows.facturation_learned_docs = [
      {
        hash: 'aaa',
        issuer: 'x',
        codes: [],
        deltas: {},
        method: 'native',
        created_at: '2026-01-01',
      },
      {
        hash: 'bbb',
        issuer: 'y',
        codes: [],
        deltas: {},
        method: 'ocr',
        created_at: '2026-01-02',
      },
    ]
    const connus = await fetchHashesConnus(['aaa', 'zzz'])
    expect(connus.has('aaa')).toBe(true)
    expect(connus.has('zzz')).toBe(false)
    expect(connus.has('bbb')).toBe(false)
  })

  it('ne lit que les hashes demandés (filtre in, jamais le journal complet)', async () => {
    rows.facturation_learned_docs = []
    await fetchHashesConnus(['aaa', 'aaa', 'bbb'])
    expect(inCalls).toEqual([
      { table: 'facturation_learned_docs', col: 'hash', n: 2 },
    ])
  })

  it('aucun hash : aucune lecture', async () => {
    const connus = await fetchHashesConnus([])
    expect(connus.size).toBe(0)
    expect(inCalls).toEqual([])
  })
})
