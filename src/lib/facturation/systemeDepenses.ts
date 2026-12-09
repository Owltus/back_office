import { formatSection } from '#/lib/facturation/imputationFormat.ts'
import type { LigneDepense } from '#/lib/facturation/types.ts'

/*
 * Modèle PUR du « système des dépenses » (plan facturation-galaxie-depenses,
 * étape 2) : lignes de dépenses → astres positionnés. Aucun React, aucun DOM,
 * aucun canvas : testable en Node, dessiné par `GalaxieDepenses2D`.
 *
 * Hiérarchie (D1) : comptes comptables = SOLEILS, codes analytiques =
 * PLANÈTES, fournisseurs = LUNES.
 *
 * Tailles : rayon ∝ √montant (l'AIRE suit l'argent), UNE échelle pour tout le
 * système (deux soleils se comparent, deux planètes aussi), réduite par niveau
 * (une planète est dessinée plus petite que son soleil), bornée en bas (un
 * astre sans montant reste visible) et en haut.
 *
 * Disposition SANS simulation, en temps linéaire (plus des tris) :
 *  - planètes sur orbites concentriques autour de leur soleil, triées par
 *    montant (la plus grosse au plus près), écartement dérivé des tailles ;
 *  - lunes sur orbites concentriques autour de leur planète, même règle ;
 *  - soleils sur une spirale d'Archimède triée par montant (le plus gros au
 *    centre), pas d'une spire supérieur au plus grand système : deux systèmes
 *    ne se recouvrent jamais ;
 *  - planètes réparties à l'angle d'or autour de leur soleil (jamais deux
 *    dans la même direction), décalage de départ tiré d'un hachage stable
 *    (FNV-1a) : mêmes données = même dessin, aucun Math.random.
 *
 * La scène est IMMOBILE (retour utilisateur du 2026-12-09 : « ça bouge dans
 * tous les sens, c'est illisible ») : `positionsFixes(systeme)` rend (x, y)
 * pour tous les astres, parents avant enfants (soleils, planètes, lunes).
 */

export type { LigneDepense }

export type NiveauAstre = 'compte' | 'code' | 'fournisseur'

export interface Astre {
  id: string
  niveau: NiveauAstre
  /** Nom affiché (libellé du compte, du code, nom du fournisseur). */
  nom: string
  /** Précision (numéro de compte, code analytique, section). */
  detail: string
  section: string
  couleur: string
  /** Index du parent dans `astres`, -1 pour un soleil. */
  parent: number
  /** Index du soleil du système (lui-même pour un soleil). */
  soleil: number
  montant: number
  /** Part du total de la période (0..1). */
  part: number
  /** Part du parent (0..1), 1 pour un soleil. */
  partParent: number
  /** Somme des factures des triplets (une facture à plusieurs codes du même
   *  compte y compte plusieurs fois : c'est un nombre d'imputations). */
  factures: number
  sansMontant: number
  rayon: number
  /** Rayon de l'orbite autour du parent (0 pour un soleil). */
  orbite: number
  /** Angle sur l'orbite (rad). */
  angle0: number
  /** Rayon du système de l'astre (lui et tout ce qui tourne autour). */
  etendue: number
  /** Indices des enfants (planètes d'un soleil, lunes d'une planète). */
  enfants: number[]
}

export interface SystemeSoleil {
  /** Centre du soleil. */
  x: number
  y: number
}

export interface SystemeDepenses {
  astres: Astre[]
  /** Un par soleil, dans l'ordre des soleils (indices 0..nbSoleils-1). */
  soleils: SystemeSoleil[]
  nbSoleils: number
  nbPlanetes: number
  total: number
  factures: number
  sansMontant: number
  /** Rayon englobant toute la scène (centre en 0, 0). */
  rayonScene: number
  /** Demi-largeur et demi-hauteur de la boîte englobante (centrée en 0, 0). */
  demiLargeur: number
  demiHauteur: number
}

// Palette par SECTION (famille du plan analytique), clé en MAJUSCULES : tolère la
// casse hétérogène du référentiel. Reprise de l'ancienne galaxie.
const SECTION_HEX: Record<string, string> = {
  'FRAIS EXPLOITATION / OPERATION': '#f59e0b',
  RESTAURATION: '#fb923c',
  HEBERGEMENT: '#38bdf8',
  'FRAIS ADMINISTRATIFS ET GENERAUX': '#a1a1aa',
  'FRAIS COMMERCIAUX ET MARKETING': '#f472b6',
  'FRAIS DE PERSO': '#2dd4bf',
  REDEVANCES: '#34d399',
  "LOCATION D'ESPACES": '#a3e635',
  'REVENUS ANNEXES': '#fb7185',
}
export const COULEUR_NEUTRE = '#94a3b8'

export function couleurSection(section: string): string {
  return SECTION_HEX[(section ?? '').trim().toUpperCase()] ?? COULEUR_NEUTRE
}

export const NOM_SANS_COMPTE = 'Compte non choisi'
export const NOM_SANS_FOURNISSEUR = 'Sans fournisseur'

/** Hachage FNV-1a → [0, 1). */
export function hash01(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

const TAU = Math.PI * 2

/** Rayon du plus gros soleil (unités de scène). */
const RAYON_MAX = 6
/** Facteur de taille par niveau (une planète < son soleil). */
const FACTEUR: Record<NiveauAstre, number> = {
  compte: 1,
  code: 0.55,
  fournisseur: 0.32,
}
const RAYON_MIN: Record<NiveauAstre, number> = {
  compte: 1.4,
  code: 0.55,
  fournisseur: 0.22,
}
/** Écart entre deux orbites voisines, relatif au rayon du parent. */
const ECART_ORBITE = { code: 1.4 }
const ECART_SYSTEMES = 4
/** Angle d'or (rad) : répartit les planètes sans alignement. */
const ANGLE_OR = Math.PI * (3 - Math.sqrt(5))
/** Demi-ouverture du secteur sous un soleil gardé libre pour son libellé. */
export const SECTEUR_LIBELLE = 0.95

/**
 * Ramène un angle dans l'arc qui évite le secteur sous le soleil
 * (−π/2 ± SECTEUR_LIBELLE), par une compression linéaire : deux angles
 * distincts le restent. Le nom et le montant du compte s'écrivent sous le
 * soleil sans couvrir de planète.
 */
export function horsSecteurLibelle(angle: number): number {
  const f = (((angle % TAU) + TAU) % TAU) / TAU
  return -Math.PI / 2 + SECTEUR_LIBELLE + f * (TAU - 2 * SECTEUR_LIBELLE)
}

interface Groupe<T> {
  cle: string
  montant: number
  factures: number
  sansMontant: number
  enfants: Map<string, T>
}

interface Lune {
  cle: string
  nom: string
  montant: number
  factures: number
  sansMontant: number
}
interface Planete extends Groupe<Lune> {
  nom: string
  code: string
  section: string
}
interface Soleil extends Groupe<Planete> {
  nom: string
  compte: string
}

const parMontant = (
  a: { montant: number; cle: string },
  b: { montant: number; cle: string },
) => b.montant - a.montant || (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0)

const finiPositif = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)

/**
 * Étirement horizontal de la spirale des soleils par défaut : les écrans sont
 * plus larges que hauts. Étirer en x ne fait qu'ÉLOIGNER deux soleils : la
 * garantie « deux systèmes ne se recouvrent jamais » tient toujours.
 */
export const ETIREMENT_DEFAUT = 1.5

/** Construit le système. Les lignes en double (même triplet) s'additionnent. */
export function construireSysteme(
  lignes: readonly LigneDepense[],
  options: { etirement?: number } = {},
): SystemeDepenses {
  const etirement = Math.max(1, options.etirement ?? ETIREMENT_DEFAUT)
  // 1. Regroupement compte > code > fournisseur (Maps : linéaire).
  const soleils = new Map<string, Soleil>()
  for (const l of lignes) {
    // En centimes (entiers) : la somme ne dépend pas de l'ordre des lignes.
    const montant = Math.round(finiPositif(l.totalHt) * 100)
    const factures = finiPositif(l.factures)
    const sansMontant = finiPositif(l.sansMontant)
    const compte = (l.compte ?? '').trim()
    let s = soleils.get(compte)
    if (!s) {
      s = {
        cle: compte,
        compte,
        nom: compte
          ? (l.compteLibelle ?? '').trim() || compte
          : NOM_SANS_COMPTE,
        montant: 0,
        factures: 0,
        sansMontant: 0,
        enfants: new Map(),
      }
      soleils.set(compte, s)
    }
    let p = s.enfants.get(l.code)
    if (!p) {
      p = {
        cle: l.code,
        code: l.code,
        nom: (l.codeLibelle ?? '').trim() || l.code,
        section: (l.section ?? '').trim(),
        montant: 0,
        factures: 0,
        sansMontant: 0,
        enfants: new Map(),
      }
      s.enfants.set(l.code, p)
    }
    const cleL = (l.emetteur ?? '').trim()
    let lune = p.enfants.get(cleL)
    if (!lune) {
      lune = {
        cle: cleL,
        nom: cleL ? (l.emetteurNom ?? '').trim() || cleL : NOM_SANS_FOURNISSEUR,
        montant: 0,
        factures: 0,
        sansMontant: 0,
      }
      p.enfants.set(cleL, lune)
    }
    lune.montant += montant
    lune.factures += factures
    lune.sansMontant += sansMontant
    p.montant += montant
    p.factures += factures
    p.sansMontant += sansMontant
    s.montant += montant
    s.factures += factures
    s.sansMontant += sansMontant
  }

  // Retour en euros, une fois.
  for (const s of soleils.values()) {
    s.montant /= 100
    for (const p of s.enfants.values()) {
      p.montant /= 100
      for (const l of p.enfants.values()) l.montant /= 100
    }
  }
  const listeSoleils = [...soleils.values()].sort(parMontant)
  let total = 0
  let factures = 0
  let sansMontant = 0
  let maxMontant = 0
  for (const s of listeSoleils) {
    total += s.montant
    factures += s.factures
    sansMontant += s.sansMontant
    if (s.montant > maxMontant) maxMontant = s.montant
  }
  const k = maxMontant > 0 ? RAYON_MAX / Math.sqrt(maxMontant) : 0
  const rayonDe = (niveau: NiveauAstre, m: number) =>
    Math.min(
      RAYON_MAX * FACTEUR[niveau],
      Math.max(RAYON_MIN[niveau], k * Math.sqrt(m) * FACTEUR[niveau]),
    )
  const part = (m: number, de: number) => (de > 0 ? m / de : 0)

  // 2. Astres, ordre : soleils, planètes, lunes (parents avant enfants).
  const astresSoleils: Astre[] = []
  const astresPlanetes: Astre[] = []
  const astresLunes: Astre[] = []
  // Index provisoires dans chaque niveau, convertis à la fin.
  const planetesDe: number[][] = []
  const lunesDe: number[][] = []

  for (let si = 0; si < listeSoleils.length; si++) {
    const s = listeSoleils[si]
    const idS = `c:${s.cle}`
    const rS = rayonDe('compte', s.montant)
    const planetes = [...s.enfants.values()].sort(parMontant)
    // Section du soleil : celle de sa plus grosse planète.
    const sectionS = planetes[0]?.section ?? ''
    const indicesP: number[] = []
    const departP = hash01(idS) * TAU
    let orbiteP = rS
    for (const p of planetes) {
      const idP = `p:${s.cle}|${p.cle}`
      const rP = rayonDe('code', p.montant)
      const lunes = [...p.enfants.values()].sort(parMontant)
      const indicesL: number[] = []
      // Lunes sur des ANNEAUX partagés (une ceinture, pas une orbite par lune) :
      // un anneau en porte autant que sa circonférence le permet, réparties
      // régulièrement.
      let rLmax = 0
      for (const l of lunes)
        rLmax = Math.max(rLmax, rayonDe('fournisseur', l.montant))
      const pasLune = rLmax * 2.6
      let anneau = rP + rLmax * 1.6 + 0.35
      let orbiteL = rP
      let j = 0
      while (j < lunes.length) {
        const capacite = Math.max(1, Math.floor((TAU * anneau) / pasLune))
        const surAnneau = Math.min(capacite, lunes.length - j)
        const idAnneau = `a:${s.cle}|${p.cle}|${anneau.toFixed(3)}`
        const decalage = hash01(idAnneau) * TAU
        for (let k = 0; k < surAnneau; k++, j++) {
          const l = lunes[j]
          const rL = rayonDe('fournisseur', l.montant)
          const idL = `l:${s.cle}|${p.cle}|${l.cle}`
          indicesL.push(astresLunes.length)
          astresLunes.push({
            id: idL,
            niveau: 'fournisseur',
            nom: l.nom,
            detail: formatSection(p.section),
            section: p.section,
            couleur: couleurSection(p.section),
            parent: astresPlanetes.length, // provisoire (index planète)
            soleil: si,
            montant: l.montant,
            part: part(l.montant, total),
            partParent: part(l.montant, p.montant),
            factures: l.factures,
            sansMontant: l.sansMontant,
            rayon: rL,
            orbite: anneau,
            angle0: decalage + (TAU * k) / surAnneau,
            etendue: rL,
            enfants: [],
          })
        }
        orbiteL = anneau + rLmax
        anneau += pasLune
      }
      const etendueP = lunes.length > 0 ? orbiteL : rP
      const orbite =
        orbiteP + ECART_ORBITE.code * Math.max(rS * 0.22, 0.8) + etendueP
      orbiteP = orbite + etendueP
      indicesP.push(astresPlanetes.length)
      lunesDe.push(indicesL)
      astresPlanetes.push({
        id: idP,
        niveau: 'code',
        nom: p.nom,
        detail: p.code,
        section: p.section,
        couleur: couleurSection(p.section),
        parent: si,
        soleil: si,
        montant: p.montant,
        part: part(p.montant, total),
        partParent: part(p.montant, s.montant),
        factures: p.factures,
        sansMontant: p.sansMontant,
        rayon: rP,
        orbite,
        angle0: horsSecteurLibelle(departP + indicesP.length * ANGLE_OR),
        etendue: etendueP,
        enfants: [],
      })
    }
    planetesDe.push(indicesP)
    astresSoleils.push({
      id: idS,
      niveau: 'compte',
      nom: s.nom,
      detail: s.compte,
      section: sectionS,
      couleur: couleurSection(sectionS),
      parent: -1,
      soleil: si,
      montant: s.montant,
      part: part(s.montant, total),
      partParent: 1,
      factures: s.factures,
      sansMontant: s.sansMontant,
      rayon: rS,
      orbite: 0,
      angle0: 0,
      etendue: planetes.length > 0 ? orbiteP : rS,
      enfants: [],
    })
  }

  // 3. Index définitifs.
  const nbS = astresSoleils.length
  const nbP = astresPlanetes.length
  for (let si = 0; si < nbS; si++)
    astresSoleils[si].enfants = planetesDe[si].map((i) => nbS + i)
  for (let pi = 0; pi < nbP; pi++)
    astresPlanetes[pi].enfants = lunesDe[pi].map((i) => nbS + nbP + i)
  for (const l of astresLunes) l.parent = nbS + l.parent
  const astres = astresSoleils.concat(astresPlanetes, astresLunes)

  // 4. Soleils sur une spirale d'Archimède r = b·θ, triés par montant.
  let maxEtendue = 0
  for (const s of astresSoleils) maxEtendue = Math.max(maxEtendue, s.etendue)
  const pas = 2 * maxEtendue + ECART_SYSTEMES // distance radiale par spire
  const b = pas / TAU
  const centres: SystemeSoleil[] = []
  let theta = 0
  let rayonScene = 0
  for (let si = 0; si < nbS; si++) {
    const e = astresSoleils[si].etendue
    if (si === 0) {
      theta = 0
    } else {
      const ePrec = astresSoleils[si - 1].etendue
      const d = e + ePrec + ECART_SYSTEMES
      const rPrec = b * theta
      if (si === 1 || rPrec < d) {
        // Premier pas : on s'écarte du centre d'au moins d.
        theta = Math.max(theta + 0.5, (rPrec + d) / b)
      } else {
        // Corde d'au moins d sur la spirale (angle borné à un demi-tour).
        theta += Math.min(Math.PI, 2 * Math.asin(Math.min(1, d / (2 * rPrec))))
      }
    }
    // Jamais sur le système central.
    if (si > 0)
      theta = Math.max(
        theta,
        (astresSoleils[0].etendue + e + ECART_SYSTEMES) / b,
      )
    const r = b * theta
    const a = theta + 0.6 // orientation d'ensemble
    const x = r * Math.cos(a) * etirement
    const y = r * Math.sin(a)
    rayonScene = Math.max(rayonScene, r + e)
    centres.push({ x, y })
  }

  // Recentrage : la spirale est décentrée (le plus gros soleil en son cœur) ;
  // on centre la boîte englobante sur l'origine pour cadrer au plus juste.
  if (nbS > 1) {
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (let si = 0; si < nbS; si++) {
      const e = astresSoleils[si].etendue
      x0 = Math.min(x0, centres[si].x - e)
      x1 = Math.max(x1, centres[si].x + e)
      y0 = Math.min(y0, centres[si].y - e)
      y1 = Math.max(y1, centres[si].y + e)
    }
    const mx = (x0 + x1) / 2
    const my = (y0 + y1) / 2
    rayonScene = 0
    for (let si = 0; si < nbS; si++) {
      centres[si].x -= mx
      centres[si].y -= my
      rayonScene = Math.max(
        rayonScene,
        Math.hypot(centres[si].x, centres[si].y) + astresSoleils[si].etendue,
      )
    }
  }

  let demiLargeur = RAYON_MAX
  let demiHauteur = RAYON_MAX
  for (let si = 0; si < nbS; si++) {
    const e = astresSoleils[si].etendue
    demiLargeur = Math.max(demiLargeur, Math.abs(centres[si].x) + e)
    demiHauteur = Math.max(demiHauteur, Math.abs(centres[si].y) + e)
  }

  return {
    astres,
    soleils: centres,
    demiLargeur,
    demiHauteur,
    nbSoleils: nbS,
    nbPlanetes: nbP,
    total,
    factures,
    sansMontant,
    rayonScene: Math.max(rayonScene, RAYON_MAX),
  }
}

/**
 * Positions (x, y) de tous les astres dans `sortie` (longueur ≥ 2 × astres),
 * parents avant enfants. Linéaire. La scène est immobile : calculées une fois.
 */
export function positionsFixes(
  sys: SystemeDepenses,
  sortie: Float64Array = new Float64Array(sys.astres.length * 2),
): Float64Array {
  const { astres, soleils } = sys
  for (let i = 0; i < astres.length; i++) {
    const a = astres[i]
    const o = i * 2
    if (a.parent < 0) {
      sortie[o] = soleils[i].x
      sortie[o + 1] = soleils[i].y
      continue
    }
    const po = a.parent * 2
    sortie[o] = sortie[po] + a.orbite * Math.cos(a.angle0)
    sortie[o + 1] = sortie[po + 1] + a.orbite * Math.sin(a.angle0)
  }
  return sortie
}

/** Part en pourcentage lisible : « 12,4 % », « < 0,1 % ». */
export function formatPart(p: number): string {
  if (!(p > 0)) return '0 %'
  if (p < 0.001) return '< 0,1 %'
  return `${(p * 100).toFixed(1).replace('.', ',')} %`
}
