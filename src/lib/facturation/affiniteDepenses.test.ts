import { describe, expect, it } from 'vitest'

import {
  affiniteComptes,
  disposerParAffinite,
} from '#/lib/facturation/affiniteDepenses.ts'
import { ECART_SYSTEMES } from '#/lib/facturation/dispositionSystemes.ts'
import {
  construireSysteme,
  hash01,
  positionsFixes,
} from '#/lib/facturation/systemeDepenses.ts'
import type {
  LigneDepense,
  SystemeDepenses,
} from '#/lib/facturation/systemeDepenses.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

const ligne = (
  compte: string,
  code: string,
  emetteur: string,
  totalHt: number,
): LigneDepense => ({
  compte,
  compteLibelle: `Compte ${compte}`,
  code,
  codeLibelle: `Poste ${code}`,
  section: 'RESTAURATION',
  emetteur,
  emetteurNom: `Fournisseur ${emetteur}`,
  totalHt,
  factures: 1,
  sansMontant: 0,
})

/** Nuage : chaque code reçoit ses mots, chacun vu 5 fois. */
const nuage = (mots: Record<string, string[]>): WordPool => ({
  perCode: Object.fromEntries(
    Object.entries(mots).map(([c, ts]) => [
      c,
      Object.fromEntries(ts.map((t) => [t, 5])),
    ]),
  ),
})

const distance = (s: SystemeDepenses, cleA: string, cleB: string) => {
  const ia = s.astres.findIndex((a) => a.niveau === 'compte' && a.cle === cleA)
  const ib = s.astres.findIndex((a) => a.niveau === 'compte' && a.cle === cleB)
  // Sans l'étirement horizontal (une distance d'affinité, pas d'écran).
  return Math.hypot(
    (s.soleils[ia].x - s.soleils[ib].x) / s.etirement,
    s.soleils[ia].y - s.soleils[ib].y,
  )
}

const sansRecouvrement = (s: SystemeDepenses) => {
  for (let i = 0; i < s.nbSoleils; i++)
    for (let j = i + 1; j < s.nbSoleils; j++) {
      const d = Math.hypot(
        s.soleils[i].x - s.soleils[j].x,
        s.soleils[i].y - s.soleils[j].y,
      )
      expect(d).toBeGreaterThanOrEqual(
        s.astres[i].etendue + s.astres[j].etendue + ECART_SYSTEMES - 1e-6,
      )
    }
}

// Alimentaire et boissons parlent de nourriture ; énergie et eau de fluides ;
// honoraires et abonnements de services. Montants volontairement mêlés.
const lignes = [
  ligne('6011', 'ALIM', 'metro', 4000),
  ligne('6012', 'BOIS', 'france-boissons', 2500),
  ligne('6061', 'ELEC', 'edf', 3500),
  ligne('6062', 'EAU', 'veolia', 1200),
  ligne('6226', 'HONO', 'cabinet', 3000),
  ligne('6156', 'ABON', 'logiciel', 900),
]
const pool = nuage({
  ALIM: ['viande', 'legumes', 'colis', 'frais', 'livraison', 'kg'],
  BOIS: ['biere', 'colis', 'frais', 'livraison', 'kg', 'fut'],
  ELEC: ['kwh', 'compteur', 'abonnement', 'consommation', 'releve'],
  EAU: ['m3', 'compteur', 'consommation', 'releve', 'assainissement'],
  HONO: ['mission', 'conseil', 'prestation', 'honoraires', 'mois'],
  ABON: ['licence', 'prestation', 'mois', 'conseil', 'utilisateur'],
})

describe('affinité des comptes', () => {
  const base = construireSysteme(lignes)
  const s = disposerParAffinite(base, pool)

  it('vocabulaire commun = plus proches qu’un compte disjoint', () => {
    expect(distance(s, '6011', '6012')).toBeLessThan(
      distance(s, '6011', '6061'),
    )
    expect(distance(s, '6011', '6012')).toBeLessThan(
      distance(s, '6011', '6226'),
    )
    expect(distance(s, '6061', '6062')).toBeLessThan(
      distance(s, '6061', '6011'),
    )
    expect(distance(s, '6061', '6062')).toBeLessThan(
      distance(s, '6061', '6156'),
    )
    expect(distance(s, '6226', '6156')).toBeLessThan(
      distance(s, '6226', '6012'),
    )
  })

  it('similarité : 1 sur la diagonale, plus forte entre familles', () => {
    const a = affiniteComptes(base, pool)
    const k = a.avecVocabulaire.length
    expect(k).toBe(6)
    const idx = (cle: string) =>
      a.avecVocabulaire.findIndex((i) => base.astres[i].cle === cle)
    const sim = (x: string, y: string) => a.similarite[idx(x) * k + idx(y)]
    for (let i = 0; i < k; i++) expect(a.similarite[i * k + i]).toBe(1)
    expect(sim('6011', '6012')).toBeGreaterThan(sim('6011', '6061'))
    expect(sim('6011', '6012')).toBe(sim('6012', '6011'))
  })

  it('un fournisseur partagé rapproche deux comptes', () => {
    const l = [
      ligne('1', 'X', 'commun', 1000),
      ligne('2', 'Y', 'commun', 1000),
      ligne('3', 'Z', 'autre', 1000),
    ]
    const p = nuage({ X: ['a1', 'a2'], Y: ['b1', 'b2'], Z: ['c1', 'c2'] })
    const sp = disposerParAffinite(construireSysteme(l), p)
    expect(distance(sp, '1', '2')).toBeLessThan(distance(sp, '1', '3'))
  })

  it('mêmes astres (le rendu peut glisser de l’une à l’autre)', () => {
    expect(s.astres).toBe(base.astres)
  })

  it('déterministe : mêmes données, mêmes places, ordre des lignes indifférent', () => {
    const b = disposerParAffinite(
      construireSysteme([...lignes].reverse()),
      pool,
    )
    expect(b.soleils).toEqual(s.soleils)
    expect(disposerParAffinite(base, pool).soleils).toEqual(s.soleils)
  })

  it('aucun recouvrement, positions finies', () => {
    sansRecouvrement(s)
    for (const v of positionsFixes(s)) expect(Number.isFinite(v)).toBe(true)
  })

  it('nuage vide : couronnes par montant, le plus gros au centre', () => {
    const v = disposerParAffinite(base, { perCode: {} })
    expect(v.soleils).toEqual(base.soleils)
    sansRecouvrement(v)
    // Le plus gros est le plus proche du centre de la scène.
    const d = v.soleils.map((c) => Math.hypot(c.x / v.etirement, c.y))
    const r0 = d[0] - v.astres[0].etendue
    for (let i = 1; i < v.nbSoleils; i++)
      expect(d[i] - v.astres[i].etendue).toBeGreaterThan(r0)
  })

  it('comptes sans vocabulaire : à part, autour du groupe', () => {
    const l = [...lignes, ligne('6999', 'MUET', 'inconnu', 5000)]
    const b = construireSysteme(l)
    const v = disposerParAffinite(b, pool)
    sansRecouvrement(v)
    const a = affiniteComptes(b, pool)
    const muet = b.astres.findIndex((x) => x.cle === '6999')
    expect(a.avecVocabulaire).not.toContain(muet)
    // Plus loin du barycentre des comptes dotés de vocabulaire qu'aucun d'eux.
    let gx = 0
    let gy = 0
    for (const i of a.avecVocabulaire) {
      gx += v.soleils[i].x / v.etirement
      gy += v.soleils[i].y
    }
    gx /= a.avecVocabulaire.length
    gy /= a.avecVocabulaire.length
    const dist = (i: number) =>
      Math.hypot(v.soleils[i].x / v.etirement - gx, v.soleils[i].y - gy)
    for (const i of a.avecVocabulaire)
      expect(dist(muet)).toBeGreaterThan(dist(i))
  })

  it('60 comptes, 200 codes : sans recouvrement, en moins de 20 ms', () => {
    const familles = 8
    const l: LigneDepense[] = []
    const mots: Record<string, string[]> = {}
    for (let c = 0; c < 200; c++) {
      const compte = `6${String(c % 60).padStart(3, '0')}`
      const f = (c % 60) % familles
      mots[`K${c}`] = [
        ...Array.from({ length: 6 }, (_, k) => `f${f}m${k}`),
        ...Array.from({ length: 3 }, (_, k) => `c${c}m${k}`),
        'commun',
      ]
      for (let e = 0; e < 3; e++)
        l.push(
          ligne(
            compte,
            `K${c}`,
            `E${(c * 7 + e) % 150}`,
            Math.round(hash01(`m${c}|${e}`) * 4000 * 100) / 100,
          ),
        )
    }
    const p = nuage(mots)
    const b = construireSysteme(l)
    expect(b.nbSoleils).toBe(60)
    disposerParAffinite(b, p) // échauffement
    // Le meilleur de plusieurs tours : la suite complète tourne en parallèle
    // et une moyenne mesurerait surtout les autres fichiers de test.
    let ms = Infinity
    let v = b
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now()
      v = disposerParAffinite(b, p)
      ms = Math.min(ms, performance.now() - t0)
    }
    expect(ms).toBeLessThan(20)
    sansRecouvrement(v)
  })
})
