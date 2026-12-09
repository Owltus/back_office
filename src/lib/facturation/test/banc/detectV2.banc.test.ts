import { describe, expect, it } from 'vitest'

import {
  scenarioQuatrePuisUne,
  scenarioUtilisateur,
} from '#/lib/facturation/test/banc/factures.ts'
import { mesurer, rendreTableau } from '#/lib/facturation/test/banc/mesures.ts'
import type { Mesures } from '#/lib/facturation/test/banc/mesures.ts'
import {
  moteurAncien,
  moteurCombine,
  moteurV2,
  rejouer,
} from '#/lib/facturation/test/banc/rejouer.ts'
import type {
  FactureBanc,
  Moteur,
  ResultatRejeu,
} from '#/lib/facturation/test/banc/rejouer.ts'
import { parPdfjsV2 } from '#/lib/facturation/test/banc/versBanc.ts'

/*
 * Étape 6 du plan `plan/facturation-apprentissage-par-ligne-2026-12-09/` : l'ancien
 * moteur contre `detectV2`, sur les MÊMES factures (lues par le vrai pdf.js), apprises
 * « à la ligne » (règles de la base v2 ; refus = imputations proposées puis retirées).
 * Les tableaux sortent en console (`--reporter=verbose`) et sont recopiés dans
 * `6-moteur-par-imputation.md`. Les bornes figées ici sont les CIBLES du plan.
 */

const GRAINES = [20261209, 7, 4242]

/** Mesures d'un sous-ensemble des factures rejouées. */
function sous(r: ResultatRejeu, garder: (f: FactureBanc) => boolean): Mesures {
  return mesurer(r.cas.filter((_, i) => garder(r.details[i].facture)))
}

const unePourOmbrelune = (f: FactureBanc) =>
  f.emetteur === 'ombrelune' && f.codes.length === 1

describe('ancien moteur contre detectV2 (factures lues par pdf.js)', () => {
  for (const graine of GRAINES)
    it(`scénario utilisateur, graine ${graine}`, async () => {
      const factures = await parPdfjsV2(scenarioUtilisateur(graine))
      const moteurs: [string, Moteur][] = [
        ['Ancien', moteurAncien],
        ['v2', moteurV2],
        ['Combiné', moteurCombine],
      ]
      const colonnes = []
      const res: Record<string, ResultatRejeu> = {}
      for (const [nom, m] of moteurs) {
        res[nom] = rejouer(factures, m)
        colonnes.push({ nom, mesures: mesurer(res[nom].cas) })
      }
      for (const [nom] of moteurs)
        for (const n of [1, 2, 3, 4])
          colonnes.push({
            nom: `${nom} ${n} imp.`,
            mesures: sous(
              res[nom],
              (f) => f.emetteur === 'ombrelune' && f.codes.length === n,
            ),
          })
      console.log(
        `\n[banc v2] Scénario utilisateur, graine ${graine} (${factures.length} factures) :\n${rendreTableau(colonnes)}`,
      )

      const ancien = mesurer(res.Ancien.cas)
      const v2 = mesurer(res.v2.cas)
      // Cible : factures entièrement justes « nettement » au-dessus des 18 % de départ.
      expect(v2.entierementJustes / v2.factures).toBeGreaterThan(0.5)
      expect(v2.entierementJustes).toBeGreaterThan(ancien.entierementJustes)
      // Cible : imputations en trop au moins divisées par deux (factures à une imputation).
      const enTropAncien = sous(res.Ancien, unePourOmbrelune).enTrop
      const enTropV2 = sous(res.v2, unePourOmbrelune).enTrop
      expect(enTropV2 * 2).toBeLessThanOrEqual(enTropAncien)
      // Pas de plafond à 3 : des factures à 4 imputations sont proposées entières.
      expect(Math.max(...res.v2.cas.map((c) => c.proposes.length))).toBe(4)
      // Pourcentage honnête : les propositions à 80 % et plus sont justes 8 fois sur 10.
      const hautes = v2.calibration.slice(8)
      const n = hautes.reduce((s, t) => s + t.propositions, 0)
      const ok = hautes.reduce((s, t) => s + t.justes, 0)
      expect(ok / n).toBeGreaterThan(0.8)
      // Étape 8 : le moteur combiné (v2 + repli) ne perd rien sur v2 et ne
      // réintroduit pas les imputations en trop de l'ancien.
      const combine = mesurer(res['Combiné'].cas)
      expect(combine.entierementJustes).toBeGreaterThanOrEqual(
        v2.entierementJustes,
      )
      expect(combine.enTrop).toBeLessThanOrEqual(v2.enTrop + 1)
    }, 120_000)

  it('25 factures à 4 imputations puis une seule : la seule bonne', async () => {
    const lignes: string[] = []
    const derniers = {
      Ancien: [] as string[][],
      v2: [] as string[][],
      Combiné: [] as string[][],
    }
    for (const derniere of ['IMP-A', 'IMP-B', 'IMP-C', 'IMP-D']) {
      const factures = await parPdfjsV2(scenarioQuatrePuisUne(derniere))
      for (const [nom, m] of [
        ['Ancien', moteurAncien],
        ['v2', moteurV2],
        ['Combiné', moteurCombine],
      ] as const) {
        const r = rejouer(factures, m)
        const fin = r.cas[r.cas.length - 1]
        derniers[nom].push(fin.proposes)
        lignes.push(
          `${nom} : attendu ${derniere} → ${fin.proposes.map((c) => `${c} ${Math.round((fin.probas[c] ?? 0) * 100)} %`).join(', ') || 'rien'}`,
        )
        if (derniere === 'IMP-A')
          lignes.push(
            `${nom} : factures 6 à 25 (4 imp.) entièrement justes ${mesurer(r.cas.slice(5, 25)).entierementJustes} / 20`,
          )
      }
    }
    console.log(`\n[banc v2] 25 × 4 puis 1 :\n  ${lignes.join('\n  ')}`)
    expect(derniers.v2).toEqual([['IMP-A'], ['IMP-B'], ['IMP-C'], ['IMP-D']])
    expect(derniers['Combiné']).toEqual(derniers.v2)
  }, 120_000)
})
