import { describe, expect, it } from 'vitest'

import { countTokens, tokenize } from '#/lib/facturation/wordpool.ts'
import { zonesMontants } from '#/lib/facturation/zonesMontants.ts'
import {
  construireFacture,
  FOURNISSEURS,
  rendrePdf,
  scenarioUtilisateur,
  VARIANTES,
} from '#/lib/facturation/test/banc/factures.ts'
import { lirePdf } from '#/lib/facturation/test/banc/lirePdf.ts'
import { mesurer } from '#/lib/facturation/test/banc/mesures.ts'
import {
  apprendre,
  etatVide,
  moteurV2,
  moteurRien,
  moteurToutProposer,
  rejouer,
  texteDe,
} from '#/lib/facturation/test/banc/rejouer.ts'
import type { FactureBanc } from '#/lib/facturation/test/banc/rejouer.ts'
import { versBancV2 } from '#/lib/facturation/test/banc/versBanc.ts'

/*
 * Banc de mesure de la détection d'imputation (étape 1 du plan
 * `plan/facturation-apprentissage-par-ligne-2026-12-09/`) : le banc lui-même. Les
 * chiffres du moteur sont dans `detectV2.banc.test.ts` (ceux de l'ancien moteur,
 * retiré le 2026-12-13, dans `1-banc-de-mesure.md`).
 */

describe('rejeu', () => {
  it('le moteur ne voit que les factures d avant, puis apprend comme la base', () => {
    const vus: number[] = []
    const factures: FactureBanc[] = [
      {
        texte: 'bravolin castiron',
        emetteur: 'ombrelune',
        codes: ['A', 'B'],
        date: '2026-01-02',
      },
      {
        texte: 'fendrape molquin',
        emetteur: 'ombrelune',
        codes: ['A'],
        date: '2026-01-01',
      },
    ]
    const r = rejouer(factures, (_f, etat) => {
      vus.push(etat.vues)
      return { codes: [], probas: {} }
    })
    expect(vus).toEqual([0, 1])
    // Ordre des dates : la facture du 01/01 passe d'abord.
    expect(r.details[0].facture.codes).toEqual(['A'])
    // Nuage global (20261209130000) : la facture A+B sans ligne claire n'apporte
    // aucun mot ; la facture à une imputation apporte ses mots à moitié (arrondi
    // au-dessus).
    expect(r.etatFinal.pool.perCode.B).toBeUndefined()
    expect(r.etatFinal.pool.perCode.A).toEqual({ fendrape: 1, molquin: 1 })
    expect(r.etatFinal.issuerCodes.perIssuer.ombrelune).toEqual({ A: 2, B: 1 })
  })

  it('n apprend pas un émetteur de moins de 4 caractères (garde de la base)', () => {
    const e = apprendre(etatVide(), {
      texte: 'bravolin',
      emetteur: 'abc',
      codes: ['A'],
    })
    expect(e.issuerCodes.perIssuer).toEqual({})
  })

  it('un sac de mots du journal redonne le même sac par le texte reconstruit', () => {
    const deltas = { bravolin: 3, castiron: 1 }
    expect(countTokens(texteDe({ deltas, emetteur: null, codes: [] }))).toEqual(
      deltas,
    )
  })
})

describe('factures générées', () => {
  it('sont reproductibles (graine fixe) et fictives', () => {
    const a = scenarioUtilisateur()
    const b = scenarioUtilisateur()
    expect(a.map((f) => f.texteConnu)).toEqual(b.map((f) => f.texteConnu))
    // Majorité à une imputation, régulièrement 2 à 4, jamais plus de 6 chez Ombrelune.
    const ombre = a.filter((f) => f.emetteur === 'ombrelune')
    const parNombre = [1, 2, 3, 4].map(
      (n) => ombre.filter((f) => f.codes.length === n).length,
    )
    expect(parNombre[0]).toBeGreaterThan(ombre.length / 2)
    expect(parNombre[1] + parNombre[2] + parNombre[3]).toBeGreaterThan(
      ombre.length / 5,
    )
    expect(new Set(ombre.flatMap((f) => f.codes)).size).toBe(6)
    // Toutes les variantes de mise en page sont représentées.
    expect(new Set(a.map((f) => f.variante))).toEqual(new Set(VARIANTES))
  })

  it('la vérité de chaque ligne colle au texte : montant et mots présents', () => {
    for (const f of scenarioUtilisateur().slice(0, 20)) {
      const mots = new Set(tokenize(f.texteConnu))
      for (const l of f.lignes) {
        for (const m of l.mots) expect(mots.has(m)).toBe(true)
        expect(l.montant).toBeGreaterThan(0)
      }
    }
  })

  it('pdf.js (vrai, en Node) relit chaque mise en page', async () => {
    const lignes = [
      {
        imputation: 'IMP-A',
        designation: 'Lot bravolin castiron',
        qte: 2,
        pu: 12.5,
      },
      {
        imputation: 'IMP-B',
        designation: 'Fendrape molquin ostrabel',
        qte: 1,
        pu: 1234.56,
      },
    ]
    const constats: string[] = []
    for (const variante of VARIANTES) {
      const f = construireFacture({
        id: variante,
        fournisseur: FOURNISSEURS.ombrelune,
        date: '2026-03-04',
        numero: 7,
        lignes,
        variante,
      })
      const lu = await lirePdf(await rendrePdf(f, 3))
      expect(lu.pages).toHaveLength(1)
      expect(lu.pages[0].largeur).toBeCloseTo(595)
      const attendus = new Set(tokenize(f.texteConnu))
      const obtenus = new Set(tokenize(lu.texte))
      const perdus = [...attendus].filter((m) => !obtenus.has(m))
      // Montants des lignes retrouvés comme zones cliquables (ce que l'étape 2 reprendra).
      const zones = zonesMontants(lu.pages[0].fragments)
      const cliquables = f.lignes.filter((l) =>
        zones.some((z) => Math.abs(z.valeur - l.montant) < 0.005),
      ).length
      constats.push(
        `${variante}: ${lu.pages[0].fragments.length} fragments, ${perdus.length} mot(s) perdu(s) sur ${attendus.size}${perdus.length ? ` (${perdus.slice(0, 6).join(', ')})` : ''}, montants de ligne cliquables ${cliquables}/${f.lignes.length}`,
      )
      if (variante === 'lettreParLettre' || variante === 'lettresEspacees')
        continue
      // Hors écriture lettre par lettre, pdf.js rend tous les mots écrits.
      expect(perdus).toEqual([])
      expect(lu.texte).toContain('1 234,56 €')
    }
    console.log(
      `\n[banc] Lecture pdf.js par mise en page :\n  ${constats.join('\n  ')}`,
    )
  }, 30_000)
})

describe('le banc voit une mutation grossière', () => {
  it('« propose tout » et « ne propose rien » font nettement pire que le moteur', () => {
    const factures = scenarioUtilisateur().map((f) => versBancV2(f))
    const moteur = mesurer(rejouer(factures, moteurV2).cas)
    const tout = mesurer(rejouer(factures, moteurToutProposer).cas)
    const rien = mesurer(rejouer(factures, moteurRien).cas)

    // « Propose tout » : rappel parfait (passé la première facture de chaque code),
    // mais précision effondrée et presque aucune facture entièrement juste.
    expect(tout.precision!).toBeLessThan(moteur.precision! - 0.2)
    expect(tout.enTrop).toBeGreaterThan(moteur.enTrop * 2)
    // « Rien » : zéro juste, tout manque, abstention partout.
    expect(rien.justes).toBe(0)
    expect(rien.abstentions).toBe(factures.length)
    expect(moteur.rappel!).toBeGreaterThan(0.3)
    // Les deux mutations ont moins de factures entièrement justes.
    expect(tout.entierementJustes).toBeLessThan(moteur.entierementJustes)
    expect(rien.entierementJustes).toBeLessThan(moteur.entierementJustes)
  })
})
