import {
  placerParDistances,
  separationMin,
} from '#/lib/facturation/dispositionSystemes.ts'
import { avecGroupe } from '#/lib/facturation/systemeDepenses.ts'
import type { SystemeDepenses } from '#/lib/facturation/systemeDepenses.ts'
import { computeStats, rankWords } from '#/lib/facturation/wordpool.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * AFFINITÉ des comptes comptables (pur) : deux comptes sont proches si leur
 * VOCABULAIRE appris se ressemble, et un peu plus s'ils partagent des
 * fournisseurs. Sert à poser les systèmes solaires de la galaxie des dépenses
 * (« pour ne pas mélanger les choses »).
 *
 *  - Vecteur d'un code = ses mots pondérés comme au scoring (`rankWords` :
 *    saturation × discriminance, un mot présent partout pèse le plancher, un
 *    mot vu une seule fois ne compte pas), ramené à la norme 1.
 *  - Vecteur d'un compte = somme des vecteurs de ses codes au prorata du
 *    montant de chaque code dans ce compte (parts égales si tout est à 0).
 *  - Similarité = (1 − PART_FOURNISSEURS) × cosinus des vocabulaires
 *    + PART_FOURNISSEURS × recouvrement des fournisseurs (somme des minima
 *    des parts de montant).
 *  - La similarité est RELATIVE : rapportée à la plus forte entre deux
 *    comptes du jeu (un vocabulaire TF-IDF donne rarement plus de 0,5 entre
 *    deux comptes, même proches) ; s' = s / max.
 *  - Distance voulue entre deux systèmes = séparation minimale × (1 +
 *    ELOIGNEMENT × (1 − s')²) : les comptes les plus proches du jeu se
 *    touchent presque, des comptes sans rapport s'éloignent.
 *  - Les comptes SANS vocabulaire (aucun de leurs codes dans le nuage, ou
 *    nuage vide) restent à part, en couronne autour, triés par montant.
 *
 * O(n²) sur les comptes (n ≤ ~60), calculé UNE fois par jeu de données.
 */

export const PART_FOURNISSEURS = 0.3
export const ELOIGNEMENT = 2
/** Plancher du maximum : du bruit (similarités infimes) ne devient pas une
 *  parenté. */
export const SIMILARITE_MAX_MIN = 0.05

type Vecteur = Map<string, number>

function normer(v: Vecteur): Vecteur {
  let n = 0
  for (const x of v.values()) n += x * x
  n = Math.sqrt(n)
  if (!(n > 0)) return new Map()
  const r: Vecteur = new Map()
  for (const [k, x] of v) r.set(k, x / n)
  return r
}

function cosinus(a: Vecteur, b: Vecteur): number {
  if (a.size === 0 || b.size === 0) return 0
  const [p, g] = a.size <= b.size ? [a, b] : [b, a]
  let s = 0
  for (const [k, x] of p) {
    const y = g.get(k)
    if (y) s += x * y
  }
  return Math.max(0, Math.min(1, s))
}

export interface AffiniteComptes {
  /** Indices des soleils qui ont un vocabulaire (dans l'ordre des soleils). */
  avecVocabulaire: number[]
  /** Similarités entre ces soleils (k × k à plat, diagonale 1). */
  similarite: Float64Array
}

/** Similarités de vocabulaire (et de fournisseurs) entre comptes. */
export function affiniteComptes(
  sys: SystemeDepenses,
  pool: WordPool,
): AffiniteComptes {
  const stats = computeStats(pool)
  const vecCode = new Map<string, Vecteur>()
  const vecteurDuCode = (code: string): Vecteur => {
    let v = vecCode.get(code)
    if (!v) {
      const cell = pool.perCode[code] as Record<string, number> | undefined
      const brut: Vecteur = new Map()
      if (cell)
        for (const w of rankWords(cell, stats))
          if (w.weight > 0) brut.set(w.token, w.weight)
      v = normer(brut)
      vecCode.set(code, v)
    }
    return v
  }

  const avecVocabulaire: number[] = []
  const vecteurs: Vecteur[] = []
  const fournisseurs: Map<string, number>[] = []
  for (let si = 0; si < sys.nbSoleils; si++) {
    const s = sys.astres[si]
    const somme: Vecteur = new Map()
    const avecMots = s.enfants.filter(
      (p) => vecteurDuCode(sys.astres[p].cle).size > 0,
    )
    if (avecMots.length === 0) continue
    let total = 0
    for (const p of avecMots) total += sys.astres[p].montant
    for (const p of avecMots) {
      const w = total > 0 ? sys.astres[p].montant / total : 1 / avecMots.length
      if (!(w > 0)) continue
      for (const [t, x] of vecteurDuCode(sys.astres[p].cle))
        somme.set(t, (somme.get(t) ?? 0) + w * x)
    }
    const parts = new Map<string, number>()
    for (const p of s.enfants)
      for (const l of sys.astres[p].enfants) {
        const lune = sys.astres[l]
        if (!lune.cle) continue
        const part = s.montant > 0 ? lune.montant / s.montant : 0
        parts.set(lune.cle, (parts.get(lune.cle) ?? 0) + part)
      }
    avecVocabulaire.push(si)
    vecteurs.push(normer(somme))
    fournisseurs.push(parts)
  }

  const k = avecVocabulaire.length
  const similarite = new Float64Array(k * k)
  for (let i = 0; i < k; i++) {
    similarite[i * k + i] = 1
    for (let j = i + 1; j < k; j++) {
      const mots = cosinus(vecteurs[i], vecteurs[j])
      let communs = 0
      const [a, b] =
        fournisseurs[i].size <= fournisseurs[j].size
          ? [fournisseurs[i], fournisseurs[j]]
          : [fournisseurs[j], fournisseurs[i]]
      for (const [f, x] of a) {
        const y = b.get(f)
        if (y) communs += Math.min(x, y)
      }
      const s =
        (1 - PART_FOURNISSEURS) * mots +
        PART_FOURNISSEURS * Math.min(1, communs)
      similarite[i * k + j] = s
      similarite[j * k + i] = s
    }
  }
  return { avecVocabulaire, similarite }
}

/**
 * Le système avec ses soleils posés par affinité (mêmes astres, même
 * tableau : le rendu peut faire glisser les systèmes d'une disposition à
 * l'autre). Sans aucun compte doté de vocabulaire : couronnes par montant.
 */
export function disposerParAffinite(
  sys: SystemeDepenses,
  pool: WordPool,
): SystemeDepenses {
  const { avecVocabulaire, similarite } = affiniteComptes(sys, pool)
  const k = avecVocabulaire.length
  if (k === 0) return avecGroupe(sys, null)
  const etendues = avecVocabulaire.map((i) => sys.astres[i].etendue)
  let max = SIMILARITE_MAX_MIN
  for (let i = 0; i < k; i++)
    for (let j = i + 1; j < k; j++) max = Math.max(max, similarite[i * k + j])
  const cibles = new Float64Array(k * k)
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++)
      if (i !== j) {
        const ecart = 1 - Math.min(1, similarite[i * k + j] / max)
        cibles[i * k + j] =
          separationMin(etendues[i], etendues[j]) *
          (1 + ELOIGNEMENT * ecart * ecart)
      }
  const positions = placerParDistances(etendues, cibles)
  return avecGroupe(sys, { indices: avecVocabulaire, positions })
}
