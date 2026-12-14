import { describe, expect, it } from 'vitest'
import { depuisV2, raisonDe } from '#/lib/facturation/connaissance.ts'
import { detectV2, REGLE_PROBA } from '#/lib/facturation/detectV2.ts'
import type { ConnaissanceV2 } from '#/lib/facturation/detectV2.ts'
import {
  lireMotsCles,
  motCleUtile,
  PISTES_MAX,
  pistesMotsCles,
} from '#/lib/facturation/motsCles.ts'

/* Règles écrites par la personne (2026-12-14) : imputation fixée pour un
 * fournisseur, mots-clés par imputation. */

/** 20 factures en A chez ce fournisseur, sans aucun mot retenu. */
const habitue = (): ConnaissanceV2 => ({
  emetteurs: {
    nuages: { ombrelune: {} },
    refus: {},
    facturesCode: { ombrelune: { A: 20 } },
    factures: { ombrelune: 20 },
  },
  global: {
    voix: {},
    total: {},
    fournisseursCode: { A: 1 },
    fournisseurs: 1,
    courants: new Set(),
  },
})

const vide = (): ConnaissanceV2 => ({
  emetteurs: { nuages: {}, refus: {}, facturesCode: {}, factures: {} },
  global: {
    voix: {},
    total: {},
    fournisseursCode: {},
    fournisseurs: 0,
    courants: new Set(),
  },
})

describe('imputation fixée pour un fournisseur', () => {
  it('passe avant l habitude apprise', () => {
    const entree = { texte: 'bravolin', emetteur: 'ombrelune' }
    expect(detectV2(entree, habitue()).codes).toEqual(['A'])
    const v2 = detectV2({ ...entree, regle: ['B'] }, habitue())
    expect(v2.codes).toEqual(['B'])
    expect(v2.regle).toBe(true)
    expect(v2.scores).toHaveLength(1)
    expect(v2.scores[0].proba).toBe(REGLE_PROBA)
  })

  it('vaut pour un fournisseur jamais vu, et pour plusieurs imputations', () => {
    const v2 = detectV2(
      { texte: 'bravolin', emetteur: null, regle: ['B', 'A', 'B'] },
      vide(),
    )
    expect(v2.codes).toEqual(['B', 'A'])
    expect(v2.abstention).toBe(false)
  })

  it('une interdiction retire l imputation fixée', () => {
    const entree = {
      texte: 'bravolin',
      emetteur: 'ombrelune',
      regle: ['B'],
      deny: new Set(['B']),
    }
    const v2 = detectV2(entree, habitue())
    expect(v2.regle).toBeUndefined()
    expect(v2.codes).toEqual(['A'])
  })

  it('sans règle, rien ne change', () => {
    const entree = { texte: 'bravolin', emetteur: 'ombrelune' }
    expect(detectV2({ ...entree, regle: [] }, habitue())).toEqual(
      detectV2(entree, habitue()),
    )
  })

  it('la carte dit que c est la règle, en sûr', () => {
    const v2 = detectV2({ texte: 'x', emetteur: null, regle: ['B'] }, vide())
    expect(raisonDe(v2, 'B', 0)).toBe('Votre règle pour ce fournisseur')
    const d = depuisV2(v2, 0)
    expect(d.fromRule).toBe(true)
    expect(d.scores?.[0].sure).toBe(true)
  })
})

describe('mots-clés par imputation', () => {
  const motsCles = {
    SECU: ['extincteur', 'alarme incendie'],
    ELEC: ['ampoule'],
    PAIN: ['baguette', 'croissant', 'pain'],
  }

  it('lit une saisie libre : virgules, retours, doublons, casse', () => {
    expect(
      lireMotsCles(' Extincteur, ampoule ;\nEAU   chaude, a, ampoule'),
    ).toEqual(['ampoule', 'eau chaude', 'extincteur'])
  })

  it('montre l imputation dont un mot-clé est lu, pluriel compris', () => {
    expect(
      pistesMotsCles('Vérification annuelle de 12 extincteurs', motsCles),
    ).toEqual([{ code: 'SECU', mots: ['extincteur'] }])
  })

  it('un mot-clé de plusieurs mots demande tous ses mots', () => {
    expect(pistesMotsCles('contrat alarme intrusion', motsCles)).toEqual([])
    expect(
      pistesMotsCles('maintenance alarme et détection incendie', motsCles),
    ).toEqual([{ code: 'SECU', mots: ['alarme incendie'] }])
  })

  it('le plus de mots-clés lus d abord, imputations exclues retirées', () => {
    const texte = '40 baguettes, 20 croissants, 2 ampoules'
    expect(pistesMotsCles(texte, motsCles).map((p) => p.code)).toEqual([
      'PAIN',
      'ELEC',
    ])
    expect(
      pistesMotsCles(texte, motsCles, new Set(['PAIN'])).map((p) => p.code),
    ).toEqual(['ELEC'])
  })

  it('rien sans mot-clé lu, et jamais plus de pistes que la borne', () => {
    expect(pistesMotsCles('location de nacelle', motsCles)).toEqual([])
    expect(pistesMotsCles('', motsCles)).toEqual([])
    const beaucoup = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`C${i}`, ['nacelle']]),
    )
    expect(pistesMotsCles('location de nacelle', beaucoup)).toHaveLength(
      PISTES_MAX,
    )
  })

  it('signale un mot-clé sans effet', () => {
    expect(motCleUtile('extincteur')).toBe(true)
    expect(motCleUtile('12')).toBe(false)
    expect(motCleUtile('facture')).toBe(false)
  })
})
