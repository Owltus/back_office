import { describe, expect, it } from 'vitest'
import {
  appliquerAuSavoir,
  raisonDe,
  refusDeSuite,
  savoirVide,
} from '#/lib/facturation/connaissance.ts'
import { detectV2 } from '#/lib/facturation/detectV2.ts'
import type { ConnaissanceV2 } from '#/lib/facturation/detectV2.ts'
import { tokenize } from '#/lib/facturation/wordpool.ts'

/* Corrections de l'audit du 2026-12-14 (plan mots pertinents, étape 8). */

describe('mots : lisibles et sans vocabulaire administratif', () => {
  it('apostrophe courbe, œ, ligature et espace insécable ne cassent plus un mot', () => {
    expect(tokenize('l’adresse du cœur')).toEqual(['coeur'])
    expect(tokenize('conﬁture main d’œuvre')).toEqual([
      'confiture',
      'main',
      'oeuvre',
    ])
    expect(tokenize('porte\u00a0automatique')).toEqual(['porte', 'automatique'])
  })

  it('une ligne de mentions ne laisse aucun mot', () => {
    expect(tokenize('SAS au capital de 260 000')).toEqual([])
    expect(tokenize('Conditions de règlement : virement BIC IBAN')).toEqual([])
  })
})

describe('refus de suite', () => {
  it('compte les retraits depuis la dernière confirmation', () => {
    const d = (codes: string[], refus: string[]) => ({ codes, refus })
    expect(
      refusDeSuite([d(['B'], ['A']), d(['B'], ['A']), d(['A'], [])]),
    ).toEqual({ A: 2 })
    // Une confirmation entre les deux : la suite repart.
    expect(
      refusDeSuite([d(['B'], ['A']), d(['A'], []), d(['B'], ['A'])]),
    ).toEqual({ A: 1 })
  })

  it('le patch en séance suit le tampon', () => {
    const doc = (codes: string[], refus: string[]) => ({
      emetteur: 'ombrelune',
      codes,
      deltas: {},
      lignes: [],
      refus,
      montants: null,
    })
    let s = savoirVide()
    s = appliquerAuSavoir(s, 'ombrelune', doc(['B'], ['A']), 1)
    s = appliquerAuSavoir(s, 'ombrelune', doc(['B'], ['A']), 1)
    expect(s.refusDeSuite).toEqual({ A: 2 })
    s = appliquerAuSavoir(s, 'ombrelune', doc(['A'], []), 1)
    expect(s.refusDeSuite).toEqual({})
  })

  it('le patch en séance garde la mémoire des lignes cliquées (rangement)', () => {
    const lignes = [{ mots: ['pomme'], code: 'A' }]
    const doc = {
      emetteur: 'ombrelune',
      codes: ['A'],
      deltas: {},
      lignes: [],
      refus: [],
      montants: null,
    }
    for (const signe of [1, -1] as const)
      expect(
        appliquerAuSavoir({ ...savoirVide(), lignes }, 'ombrelune', doc, signe)
          .lignes,
      ).toEqual(lignes)
  })

  /** 20 factures en A chez ce fournisseur, sans aucun mot retenu. */
  const habitue = (suite: number): ConnaissanceV2 => ({
    emetteurs: {
      nuages: { ombrelune: {} },
      refus: { ombrelune: { A: suite } },
      facturesCode: { ombrelune: { A: 20 } },
      factures: { ombrelune: 20 },
      refusDeSuite: { ombrelune: { A: suite } },
    },
    global: {
      voix: {},
      total: {},
      fournisseursCode: { A: 1 },
      fournisseurs: 1,
      courants: new Set(),
    },
  })

  it('deux refus de suite : l ancienne habitude n est plus proposée', () => {
    const entree = { texte: 'bravolin', emetteur: 'ombrelune' }
    expect(detectV2(entree, habitue(1)).codes).toEqual(['A'])
    expect(detectV2(entree, habitue(2)).codes).toEqual([])
  })
})

describe('raison affichée', () => {
  const v2 = (n: number, livre = false) =>
    ({
      codes: ['A'],
      livre: livre ? {} : undefined,
      scores: [{ code: 'A', detail: { facturesEmetteur: n } }],
    }) as unknown as Parameters<typeof raisonDe>[0]

  it('dit d où vient la proposition', () => {
    expect(raisonDe(v2(9), 'A', 10)).toBe('Sur 9 de ses 10 factures')
    expect(raisonDe(v2(0), 'A', 0)).toBe(
      "D'après d'autres fournisseurs, à vérifier",
    )
    expect(raisonDe(v2(0, true), 'A', 0)).toBe("Fournisseur connu d'avance")
    expect(raisonDe(v2(9), 'B', 10)).toBeUndefined()
  })
})
