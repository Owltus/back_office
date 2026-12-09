import { describe, expect, it } from 'vitest'

import { countTokens, tokenize } from '#/lib/facturation/wordpool.ts'
import { zonesMontants } from '#/lib/facturation/zonesMontants.ts'
import {
  construireFacture,
  FOURNISSEURS,
  rendrePdf,
  scenarioQuatrePuisUne,
  scenarioUtilisateur,
  VARIANTES,
} from '#/lib/facturation/test/banc/factures.ts'
import type { FactureGeneree } from '#/lib/facturation/test/banc/factures.ts'
import { lirePdf } from '#/lib/facturation/test/banc/lirePdf.ts'
import {
  mesurer,
  rendreTableau,
  tranche,
} from '#/lib/facturation/test/banc/mesures.ts'
import {
  apprendre,
  etatVide,
  moteurAncien,
  moteurRien,
  moteurToutProposer,
  rejouer,
  texteDe,
} from '#/lib/facturation/test/banc/rejouer.ts'
import type { FactureBanc } from '#/lib/facturation/test/banc/rejouer.ts'

/*
 * Banc de mesure de la détection d'imputation (étape 1 du plan
 * `plan/facturation-apprentissage-par-ligne-2026-12-09/`). Les chiffres de départ
 * de l'ancien moteur sont AFFICHÉS (console) et recopiés dans `1-banc-de-mesure.md` ;
 * seules des bornes larges sont figées ici, pour que le banc reste un instrument et
 * non un verrou.
 */

const versBanc = (f: FactureGeneree, texte = f.texteConnu): FactureBanc => ({
  id: f.id,
  texte,
  emetteur: f.emetteur,
  codes: f.codes,
  date: f.date,
})

/** Lit chaque facture générée par le vrai pdf.js (texte comme `readNativeText`). */
async function parPdfjs(factures: FactureGeneree[]): Promise<FactureBanc[]> {
  const out: FactureBanc[] = []
  for (const [i, f] of factures.entries()) {
    const lu = await lirePdf(await rendrePdf(f, i + 1))
    out.push(versBanc(f, lu.texte))
  }
  return out
}

describe('mesures', () => {
  it('compte justes, en trop, manquantes, abstentions et factures exactes', () => {
    const m = mesurer([
      { attendus: ['A'], proposes: ['A'], probas: { A: 0.9 } },
      {
        attendus: ['A', 'B'],
        proposes: ['A', 'C'],
        probas: { A: 0.55, C: 0.5 },
      },
      { attendus: ['B'], proposes: [], probas: {} },
    ])
    expect(m).toMatchObject({
      factures: 3,
      attendus: 4,
      proposes: 3,
      justes: 2,
      enTrop: 1,
      manquantes: 2,
      entierementJustes: 1,
      abstentions: 1,
    })
    expect(m.precision).toBeCloseTo(2 / 3)
    expect(m.rappel).toBeCloseTo(0.5)
    // 0,9 → tranche 90-100 ; 0,55 et 0,5 → tranche 50-60 (une juste sur deux).
    expect(m.calibration[9]).toMatchObject({ propositions: 1, justes: 1 })
    expect(m.calibration[5]).toMatchObject({
      propositions: 2,
      justes: 1,
      part: 0.5,
    })
  })

  it('range 100 % et plus dans la dernière tranche, un négatif dans la première', () => {
    expect(tranche(1)).toBe(9)
    expect(tranche(1.15)).toBe(9)
    expect(tranche(-0.2)).toBe(0)
    expect(tranche(0.0999)).toBe(0)
    expect(tranche(0.1)).toBe(1)
  })

  it('rend un tableau lisible avec une colonne par moteur', () => {
    const m = mesurer([{ attendus: ['A'], proposes: ['A'], probas: { A: 1 } }])
    const t = rendreTableau([
      { nom: 'x', mesures: m },
      { nom: 'y', mesures: m },
    ])
    expect(t).toContain('| Justes')
    expect(t.split('\n')[0]).toMatch(/\| x +\| y +\|/)
  })
})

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
  it('« propose tout » et « ne propose rien » font nettement pire que l ancien moteur', () => {
    const factures = scenarioUtilisateur().map((f) => versBanc(f))
    const ancien = mesurer(rejouer(factures, moteurAncien).cas)
    const tout = mesurer(rejouer(factures, moteurToutProposer).cas)
    const rien = mesurer(rejouer(factures, moteurRien).cas)

    // « Propose tout » : rappel parfait (passé la première facture de chaque code),
    // mais précision effondrée et presque aucune facture entièrement juste.
    expect(tout.precision!).toBeLessThan(ancien.precision! - 0.2)
    expect(tout.enTrop).toBeGreaterThan(ancien.enTrop * 2)
    // « Rien » : zéro juste, tout manque, abstention partout.
    expect(rien.justes).toBe(0)
    expect(rien.abstentions).toBe(factures.length)
    expect(ancien.rappel!).toBeGreaterThan(0.3)
    // Les deux mutations ont moins de factures entièrement justes.
    expect(tout.entierementJustes).toBeLessThan(ancien.entierementJustes)
    expect(rien.entierementJustes).toBeLessThan(ancien.entierementJustes)
  })
})

describe('chiffres de départ de l ancien moteur (factures lues par pdf.js)', () => {
  it('scénario utilisateur : fournisseur à 6 imputations', async () => {
    const generees = scenarioUtilisateur()
    const factures = await parPdfjs(generees)
    const r = rejouer(factures, moteurAncien)
    const tout = mesurer(r.cas)
    // Par nombre d'imputations attendues, chez Ombrelune seulement.
    const colonnes = [{ nom: 'Toutes', mesures: tout }]
    for (const n of [1, 2, 3, 4]) {
      const cas = r.cas.filter(
        (c, i) =>
          r.details[i].facture.emetteur === 'ombrelune' &&
          c.attendus.length === n,
      )
      colonnes.push({ nom: `Ombrelune ${n} imp.`, mesures: mesurer(cas) })
    }
    // Après apprentissage (les 20 premières factures écartées de la mesure).
    colonnes.push({ nom: 'Après 20', mesures: mesurer(r.cas.slice(20)) })
    console.log(
      `\n[banc] Ancien moteur, scénario utilisateur (${factures.length} factures, pdf.js) :\n${rendreTableau(colonnes)}`,
    )

    // Bornes larges : le banc reste un instrument, pas un verrou.
    expect(tout.factures).toBe(generees.length)
    expect(tout.rappel!).toBeGreaterThan(0.2)
    expect(tout.precision!).toBeGreaterThan(0.2)
    // Plafond structurel de l'ancien moteur : au plus 3 imputations proposées.
    expect(
      Math.max(...r.cas.map((c) => c.proposes.length)),
    ).toBeLessThanOrEqual(3)
  }, 120_000)

  it('25 factures à 4 imputations puis une facture à une seule', async () => {
    const lignes: string[] = []
    const derniers = []
    for (const derniere of ['IMP-A', 'IMP-B', 'IMP-C', 'IMP-D']) {
      const factures = await parPdfjs(scenarioQuatrePuisUne(derniere))
      const r = rejouer(factures, moteurAncien)
      const fin = r.cas[r.cas.length - 1]
      derniers.push(fin)
      lignes.push(
        `attendu ${derniere} → proposé ${fin.proposes.map((c) => `${c} ${Math.round((fin.probas[c] ?? 0) * 100)} %`).join(', ') || 'rien'}`,
      )
      if (derniere === 'IMP-A') {
        const quatre = mesurer(r.cas.slice(5, 25))
        console.log(
          `\n[banc] Ancien moteur, factures 6 à 25 aux 4 mêmes imputations :\n${rendreTableau([{ nom: '4 imp.', mesures: quatre }])}`,
        )
      }
    }
    const m = mesurer(derniers)
    console.log(
      `\n[banc] Ancien moteur, la 26e facture (une seule imputation) :\n  ${lignes.join('\n  ')}\n${rendreTableau([{ nom: '26e facture', mesures: m }])}`,
    )
    expect(m.factures).toBe(4)
  }, 120_000)
})
