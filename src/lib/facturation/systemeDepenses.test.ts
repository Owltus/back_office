import { describe, expect, it } from 'vitest'

import {
  construireSysteme,
  formatPart,
  hash01,
  NOM_SANS_COMPTE,
  NOM_SANS_FOURNISSEUR,
  positionsFixes,
  SECTEUR_LIBELLE,
  type LigneDepense,
} from '#/lib/facturation/systemeDepenses.ts'

const ligne = (
  compte: string,
  code: string,
  emetteur: string,
  totalHt: number,
  autre: Partial<LigneDepense> = {},
): LigneDepense => ({
  compte,
  compteLibelle: compte ? `Compte ${compte}` : '',
  code,
  codeLibelle: `Poste ${code}`,
  section: 'RESTAURATION',
  emetteur,
  emetteurNom: emetteur ? `Fournisseur ${emetteur}` : '',
  totalHt,
  factures: 1,
  sansMontant: 0,
  ...autre,
})

/** Jeu fictif déterministe de n lignes. */
function jeuFictif(n: number): LigneDepense[] {
  const sections = [
    'RESTAURATION',
    'HEBERGEMENT',
    'REDEVANCES',
    'FRAIS DE PERSO',
  ]
  return Array.from({ length: n }, (_, i) =>
    ligne(
      `60${i % 12}`,
      `C${i % 40}`,
      `E${i}`,
      Math.round(hash01(`m${i}`) * 5000 * 100) / 100,
      {
        section: sections[i % 4],
        factures: 1 + (i % 3),
        sansMontant: i % 7 === 0 ? 1 : 0,
      },
    ),
  )
}

const proche = (a: number, b: number) => Math.abs(a - b) < 1e-6

describe('construireSysteme', () => {
  it('trois niveaux : comptes, codes, fournisseurs', () => {
    const s = construireSysteme([
      ligne('606', 'A', 'x', 100),
      ligne('606', 'A', 'y', 50),
      ligne('606', 'B', 'x', 30),
      ligne('615', 'A', 'z', 400),
    ])
    expect(s.nbSoleils).toBe(2)
    expect(s.nbPlanetes).toBe(3)
    expect(s.astres).toHaveLength(2 + 3 + 4)
    // Plus gros d'abord.
    expect(s.astres[0].nom).toBe('Compte 615')
    expect(s.astres[0].niveau).toBe('compte')
    expect(s.total).toBe(580)
  })

  it('la somme des enfants vaut le parent (montants, factures, sans montant)', () => {
    const s = construireSysteme(jeuFictif(300))
    let somme = 0
    for (const a of s.astres) {
      if (a.niveau === 'compte') somme += a.montant
      if (a.enfants.length === 0) continue
      const enfants = a.enfants.map((i) => s.astres[i])
      expect(
        proche(
          enfants.reduce((t, e) => t + e.montant, 0),
          a.montant,
        ),
      ).toBe(true)
      expect(enfants.reduce((t, e) => t + e.factures, 0)).toBe(a.factures)
      expect(enfants.reduce((t, e) => t + e.sansMontant, 0)).toBe(a.sansMontant)
      for (const e of enfants) expect(s.astres[e.parent]).toBe(a)
    }
    expect(proche(somme, s.total)).toBe(true)
    const parts = s.astres
      .filter((a) => a.niveau === 'compte')
      .reduce((t, a) => t + a.part, 0)
    expect(proche(parts, 1)).toBe(true)
  })

  it('les lignes en double s’additionnent', () => {
    const s = construireSysteme([
      ligne('606', 'A', 'x', 10),
      ligne('606', 'A', 'x', 5),
    ])
    expect(s.astres).toHaveLength(3)
    expect(s.astres[2].montant).toBe(15)
    expect(s.astres[2].factures).toBe(2)
  })

  it('compte et fournisseur absents ont un nom', () => {
    const s = construireSysteme([
      ligne('', 'A', '', 0, { sansMontant: 1, factures: 1 }),
    ])
    expect(s.astres[0].nom).toBe(NOM_SANS_COMPTE)
    expect(s.astres[2].nom).toBe(NOM_SANS_FOURNISSEUR)
    // Sans montant : rayon minimal, jamais nul.
    for (const a of s.astres) expect(a.rayon).toBeGreaterThan(0)
    expect(s.sansMontant).toBe(1)
  })

  it('montant invalide traité comme 0', () => {
    const s = construireSysteme([
      ligne('606', 'A', 'x', Number.NaN),
      ligne('606', 'A', 'y', -4),
    ])
    expect(s.total).toBe(0)
  })

  it('rayon ∝ √montant à l’intérieur des bornes', () => {
    const s = construireSysteme([
      ligne('1', 'A', 'x', 10000),
      ligne('2', 'B', 'y', 2500),
    ])
    expect(proche(s.astres[0].rayon / s.astres[1].rayon, 2)).toBe(true)
  })

  it('déterministe : mêmes données, même dessin, ordre des lignes indifférent', () => {
    const l = jeuFictif(120)
    const a = construireSysteme(l)
    const b = construireSysteme([...l].reverse())
    expect(b.astres.map((x) => [x.id, x.orbite, x.angle0, x.rayon])).toEqual(
      a.astres.map((x) => [x.id, x.orbite, x.angle0, x.rayon]),
    )
    expect(b.soleils).toEqual(a.soleils)
  })

  it('positions fixes : finies, dans la scène, enfant à son orbite', () => {
    const s = construireSysteme(jeuFictif(400))
    const pos = positionsFixes(s)
    for (const v of pos) expect(Number.isFinite(v)).toBe(true)
    for (let i = 0; i < s.astres.length; i++) {
      expect(Math.hypot(pos[i * 2], pos[i * 2 + 1])).toBeLessThanOrEqual(
        s.rayonScene + 1e-6,
      )
      const a = s.astres[i]
      if (a.parent < 0) continue
      const d = Math.hypot(
        pos[i * 2] - pos[a.parent * 2],
        pos[i * 2 + 1] - pos[a.parent * 2 + 1],
      )
      expect(proche(d, a.orbite)).toBe(true)
    }
    // Immobile : deux appels, mêmes positions.
    expect([...positionsFixes(s)]).toEqual([...pos])
  })

  it('aucune planète dans le secteur du libellé, sous son soleil', () => {
    const s = construireSysteme(jeuFictif(400))
    const pos = positionsFixes(s)
    for (let i = s.nbSoleils; i < s.nbSoleils + s.nbPlanetes; i++) {
      const p = s.astres[i].parent
      const ang = Math.atan2(
        pos[i * 2 + 1] - pos[p * 2 + 1],
        pos[i * 2] - pos[p * 2],
      )
      const d = Math.abs(
        ((ang + Math.PI / 2 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI,
      )
      expect(d).toBeGreaterThanOrEqual(SECTEUR_LIBELLE - 1e-9)
    }
  })

  it('boîte englobante : chaque système y tient', () => {
    const s = construireSysteme(jeuFictif(400))
    for (let i = 0; i < s.nbSoleils; i++) {
      const e = s.astres[i].etendue
      expect(Math.abs(s.soleils[i].x) + e).toBeLessThanOrEqual(
        s.demiLargeur + 1e-9,
      )
      expect(Math.abs(s.soleils[i].y) + e).toBeLessThanOrEqual(
        s.demiHauteur + 1e-9,
      )
    }
  })

  it('les planètes d’un soleil partent dans des directions différentes', () => {
    const s = construireSysteme(jeuFictif(400))
    for (let si = 0; si < s.nbSoleils; si++) {
      const angles = s.astres[si].enfants.map(
        (i) =>
          ((s.astres[i].angle0 % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
      )
      angles.sort((a, b) => a - b)
      for (let k = 1; k < angles.length; k++)
        expect(angles[k] - angles[k - 1]).toBeGreaterThan(0.05)
    }
  })

  it('deux systèmes solaires ne se recouvrent jamais', () => {
    const s = construireSysteme(jeuFictif(400))
    for (let i = 0; i < s.nbSoleils; i++)
      for (let j = i + 1; j < s.nbSoleils; j++) {
        const d = Math.hypot(
          s.soleils[i].x - s.soleils[j].x,
          s.soleils[i].y - s.soleils[j].y,
        )
        expect(d).toBeGreaterThan(s.astres[i].etendue + s.astres[j].etendue)
      }
  })

  it('un enfant reste dans l’étendue de son parent', () => {
    const s = construireSysteme(jeuFictif(200))
    for (const a of s.astres)
      if (a.parent >= 0)
        expect(a.orbite + a.etendue).toBeLessThanOrEqual(
          s.astres[a.parent].etendue + 1e-9,
        )
  })

  it('500 astres en moins de 5 ms', () => {
    const l = jeuFictif(440) // 12 comptes, ~40 × 12 codes, 440 lunes ≈ 500+ astres
    construireSysteme(l) // échauffement
    const n = construireSysteme(l).astres.length
    expect(n).toBeGreaterThanOrEqual(500)
    const t0 = performance.now()
    const tours = 20
    for (let i = 0; i < tours; i++) construireSysteme(l)
    const ms = (performance.now() - t0) / tours
    expect(ms).toBeLessThan(5)
  })

  it('aucune ligne : système vide', () => {
    const s = construireSysteme([])
    expect(s.astres).toHaveLength(0)
    expect(s.total).toBe(0)
    expect(positionsFixes(s)).toHaveLength(0)
  })
})

describe('formatPart', () => {
  it('écrit une part lisible', () => {
    expect(formatPart(0.1234)).toBe('12,3 %')
    expect(formatPart(0.00001)).toBe('< 0,1 %')
    expect(formatPart(0)).toBe('0 %')
  })
})
