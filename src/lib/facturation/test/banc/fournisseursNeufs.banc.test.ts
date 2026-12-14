import { describe, expect, it } from 'vitest'

import { mesurerParAge } from '#/lib/facturation/test/banc/mesures.ts'
import { moteurV2, rejouer } from '#/lib/facturation/test/banc/rejouer.ts'
import {
  LIVREE,
  PARTAGEE,
  scenarioFournisseursNeufs,
  SURREPRESENTE,
} from '#/lib/facturation/test/banc/scenarioFournisseursNeufs.ts'

/*
 * Plan `facturation-mots-pertinents-2026-12-13` : le défaut signalé par l'utilisateur
 * (une imputation surreprésentée proposée à des fournisseurs jamais vus) et sa mesure.
 */
const GRAINES = [20261213, 7, 4242]
/** Jamais utilisées pour choisir une variante. */
const JUGEMENT = Array.from({ length: 10 }, (_, i) => 101 + i)

describe('scénario « fournisseurs neufs »', () => {
  it('même graine, mêmes factures', () => {
    expect(scenarioFournisseursNeufs(7)).toEqual(scenarioFournisseursNeufs(7))
  })

  it('a les propriétés annoncées', () => {
    for (const g of GRAINES) {
      const { factures, produits } = scenarioFournisseursNeufs(g)
      const ems = new Set(factures.map((f) => f.emetteur))
      expect(ems.size).toBe(19)
      const sans = factures.filter((f) => !f.lignes?.length).length
      expect(sans).toBeGreaterThan(3)
      const chez = (c: string) =>
        new Set(
          factures.filter((f) => f.codes.includes(c)).map((f) => f.emetteur),
        ).size
      expect(chez(SURREPRESENTE)).toBe(1)
      expect(chez(PARTAGEE)).toBeGreaterThanOrEqual(3)
      expect(chez(LIVREE)).toBe(1)
      expect(
        factures.filter((f) => f.codes.includes(SURREPRESENTE)),
      ).toHaveLength(12)
      // Vocabulaires disjoints : une confusion vient des mentions, pas des produits.
      const tous = Object.values(produits).flat()
      expect(new Set(tous).size).toBe(tous.length)
    }
  })

  /**
   * Avant les corrections (2026-12-13), sur ces dix graines qui n'ont PAS servi à
   * choisir les réglages : 137 premières factures sur 190 avec une imputation fausse,
   * dont 106 fausses à 80 % ou plus ; 67 avec une juste. La surreprésentée était
   * proposée à tort à 34 inconnus sur 54 (graines de réglage). Après : 32, 17 et 67.
   */
  it('un inconnu ne reçoit plus la surreprésentée', () => {
    const total = { factures: 0, juste: 0, fausse: 0, sures: 0, murRien: 0 }
    let touches = 0
    for (const g of JUGEMENT) {
      const r = rejouer(scenarioFournisseursNeufs(g).factures, moteurV2)
      const ages = mesurerParAge(
        r.cas.map((c, i) => ({
          ...c,
          emetteur: r.details[i].facture.emetteur,
        })),
      )
      total.factures += ages.neuf.factures
      total.juste += ages.neuf.avecJuste
      total.fausse += ages.neuf.avecFausse
      total.sures += ages.neuf.faussesSures
      total.murRien += ages.mur.factures - ages.mur.avecJuste
      for (const { facture: f, proposition } of r.details)
        if (
          !f.codes.includes(SURREPRESENTE) &&
          proposition.codes.includes(SURREPRESENTE)
        )
          touches++
    }
    console.log('[neufs]', JSON.stringify(total), 'surreprésentée', touches)
    expect(total.factures).toBe(190)
    // Porte des inconnus (2026-12-14 : une imputation, 60 %, 4 mots, 2 fournisseurs) :
    // 18 justes et 0 fausse, contre 67 et 25 avant. Le silence est voulu.
    expect(total.fausse).toBeLessThanOrEqual(3)
    expect(total.juste).toBeGreaterThanOrEqual(15)
    expect(total.sures).toBe(0)
    expect(total.murRien).toBe(0)
    // 22 sur 190 le 2026-12-13 ; avant, 6 inconnus sur 10 la recevaient.
    expect(touches / total.factures).toBeLessThan(0.15)
  })
})
