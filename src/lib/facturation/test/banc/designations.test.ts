import { describe, expect, it } from 'vitest'

import { hashText } from '#/lib/facturation/hash.ts'
import { lignesDe } from '#/lib/facturation/lignes.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import { zonesMontants } from '#/lib/facturation/zonesMontants.ts'
import {
  construireFacture,
  FOURNISSEURS,
  hasard,
  rendrePdf,
  scenarioQuatrePuisUne,
  scenarioUtilisateur,
  VARIANTES,
  VOCABULAIRE,
} from '#/lib/facturation/test/banc/factures.ts'
import type {
  FactureGeneree,
  Variante,
} from '#/lib/facturation/test/banc/factures.ts'
import { lirePdf } from '#/lib/facturation/test/banc/lirePdf.ts'

/*
 * Étape 2 du plan `facturation-apprentissage-par-ligne-2026-12-09` : la désignation
 * de chaque montant, mesurée sur des factures GÉNÉRÉES (pdf-lib) lues par le VRAI
 * pdf.js. Oracle = la vérité de chaque ligne (`LigneVerite`), jamais la sortie
 * observée. Critère : aucune désignation claire fausse, ≥ 95 % des claires justes,
 * tous les montants de ligne cliquables, y compris en texte interlettré.
 */

interface Compte {
  lignes: number
  cliquables: number
  justes: number
  fausses: number
  douteuses: number
  /** Montants hors lignes (totaux, TVA) dont la désignation se dit claire. */
  autresClaires: number
}

const vide = (): Compte => ({
  lignes: 0,
  cliquables: 0,
  justes: 0,
  fausses: 0,
  douteuses: 0,
  autresClaires: 0,
})

const egaux = (a: Record<string, number>, b: Record<string, number>) =>
  JSON.stringify(Object.entries(a).sort()) ===
  JSON.stringify(Object.entries(b).sort())

/** Colonne du total de ligne, selon la mise en page (voir `colonnes` du générateur). */
const colTotal = (v: Variante) => (v === 'prixEloignes' ? 525 : 440)

async function compter(
  factures: FactureGeneree[],
  c: Compte,
  graine = 1,
): Promise<void> {
  for (const [i, f] of factures.entries()) {
    const lu = await lirePdf(await rendrePdf(f, graine + i))
    const zones = zonesMontants(lu.pages[0].fragments)
    const utilisees = new Set<number>()
    for (const l of f.lignes) {
      c.lignes++
      const k = zones.findIndex(
        (z, j) =>
          !utilisees.has(j) &&
          Math.abs(z.valeur - l.montant) < 0.005 &&
          Math.abs(z.x - colTotal(f.variante)) < 2,
      )
      if (k < 0) continue
      utilisees.add(k)
      c.cliquables++
      const d = zones[k].designation
      if (!d?.claire) c.douteuses++
      else if (egaux(d.mots, countTokens(l.designation))) c.justes++
      else c.fausses++
    }
    zones.forEach((z, j) => {
      if (!utilisees.has(j) && z.designation?.claire) c.autresClaires++
    })
  }
}

/** Factures d'une seule mise en page, lignes tirées au hasard (graine fixe). */
function facturesDe(variante: Variante, n: number, graine: number) {
  const r = hasard(graine)
  const codes = Object.keys(VOCABULAIRE)
  const out: FactureGeneree[] = []
  for (let i = 0; i < n; i++) {
    const lignes = Array.from({ length: 1 + Math.floor(r() * 6) }, () => {
      const code = codes[Math.floor(r() * codes.length)]
      const mots = [...VOCABULAIRE[code]]
        .sort(() => r() - 0.5)
        .slice(0, 2 + Math.floor(r() * 3))
      if (r() < 0.5) mots.unshift('lot')
      return {
        imputation: code,
        designation: mots.join(' ').replace(/^./, (x) => x.toUpperCase()),
        qte: 1 + Math.floor(r() * 12),
        pu: Math.round(200 + r() * 199800) / 100,
      }
    })
    out.push(
      construireFacture({
        id: `${variante}-${i}`,
        fournisseur: FOURNISSEURS.ombrelune,
        date: '2026-02-01',
        numero: i + 1,
        lignes,
        variante,
      }),
    )
  }
  return out
}

const ligneTableau = (nom: string, c: Compte) =>
  `| ${nom} | ${c.lignes} | ${c.cliquables} | ${c.justes} | ${c.fausses} | ${c.douteuses} | ${c.autresClaires} |`

describe('désignations sur les factures générées (vrai pdf.js)', () => {
  it('six mises en page : aucune claire fausse, ≥ 95 % justes, tout cliquable', async () => {
    const lignes: string[] = []
    const total = vide()
    for (const v of VARIANTES) {
      const c = vide()
      await compter(facturesDe(v, 25, 20261209 + v.length), c)
      lignes.push(ligneTableau(v, c))
      for (const k of Object.keys(total) as (keyof Compte)[]) total[k] += c[k]
      expect(c.cliquables, v).toBe(c.lignes)
      expect(c.fausses, v).toBe(0)
      expect(c.autresClaires, v).toBe(0)
      expect(c.justes / (c.justes + c.fausses), v).toBeGreaterThanOrEqual(0.95)
      // Les cas pièges sont douteux, pas les lignes ordinaires.
      expect(c.justes / c.lignes, v).toBeGreaterThanOrEqual(0.9)
    }
    lignes.push(ligneTableau('**toutes**', total))
    console.log(
      `\n[étape 2] Désignations par mise en page (25 factures chacune) :\n| Mise en page | Lignes | Cliquables | Claires justes | Claires fausses | Douteuses | Autres montants dits clairs |\n| --- | --- | --- | --- | --- | --- | --- |\n${lignes.join('\n')}`,
    )
  }, 60_000)

  it('scénarios du banc (utilisateur, 4 puis 1) : aucune claire fausse', async () => {
    const c = vide()
    await compter(scenarioUtilisateur(), c)
    await compter(scenarioQuatrePuisUne(), c, 500)
    console.log(
      `\n[étape 2] Scénarios du banc :\n${ligneTableau('scénarios', c)}`,
    )
    expect(c.fausses).toBe(0)
    expect(c.autresClaires).toBe(0)
    expect(c.cliquables).toBe(c.lignes)
    expect(c.justes / c.lignes).toBeGreaterThanOrEqual(0.9)
  }, 60_000)

  it('empreinte d’un PDF natif inchangée (texte de readNativeText)', async () => {
    // Empreintes relevées AVANT l'étape 2 : le texte appris et son ordre ne bougent pas.
    const attendu: Partial<Record<Variante, string>> = {
      simple:
        'a0a4e76c46711e780da0d06d5256d685407dcf0e81526550567903520f29707a',
      deuxLignes:
        'a0a4e76c46711e780da0d06d5256d685407dcf0e81526550567903520f29707a',
      lettresEspacees:
        '98ce9bd3219efa37e2dcbbcdbafb11d05c7bf97dc0dc36a88016769255228f93',
      desordre:
        'fa467960cf64d888501fe3d8c426d7d3d288fc4f2fe007f46a654fcc23e0d765',
    }
    for (const [variante, empreinte] of Object.entries(attendu)) {
      const f = construireFacture({
        id: 'x',
        fournisseur: FOURNISSEURS.ombrelune,
        date: '2026-01-05',
        numero: 1,
        variante: variante as Variante,
        lignes: [
          {
            imputation: 'IMP-A',
            designation: 'Lot bravolin castiron',
            qte: 3,
            pu: 12.5,
          },
          {
            imputation: 'IMP-B',
            designation: 'Fendrape molquin',
            qte: 1,
            pu: 1234.5,
          },
        ],
      })
      const lu = await lirePdf(await rendrePdf(f))
      expect(await hashText(lu.texte), variante).toBe(empreinte)
    }
  })

  it('mémoire des lignes gardées par page (mesure)', async () => {
    const tailles: string[] = []
    for (const n of [2, 12]) {
      const [f] = facturesDe('simple', 1, 7 + n)
      const g = construireFacture({
        id: 'm',
        fournisseur: FOURNISSEURS.ombrelune,
        date: '2026-02-01',
        numero: 1,
        variante: 'simple',
        lignes: Array.from({ length: n }, (_, i) => ({
          imputation: f.lignes[0].imputation,
          designation: `${f.lignes[0].designation} ${i}`,
          qte: 2,
          pu: 10,
        })),
      })
      const lu = await lirePdf(await rendrePdf(g))
      const lignes = lignesDe(lu.pages[0].fragments)
      const octets = JSON.stringify(lignes).length
      tailles.push(
        `${n} lignes d'articles : ${lignes.length} lignes, ${octets} octets (JSON)`,
      )
      expect(octets).toBeLessThan(20_000)
    }
    console.log(
      `\n[étape 2] Mémoire des lignes par page :\n  ${tailles.join('\n  ')}`,
    )
  })
})
