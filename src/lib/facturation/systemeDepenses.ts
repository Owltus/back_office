import { disposerSystemes } from '#/lib/facturation/dispositionSystemes.ts'
import type { Point } from '#/lib/facturation/dispositionSystemes.ts'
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
 PHILOSOPHIE (retour utilisateur du 2026-12-10 : « plus ou moins proches en
 * fonction des mots et de leur affinité, pour ne pas mélanger les choses ; le
 * côté spirale c'est étrange ») : la TAILLE dit l'argent, la PROXIMITÉ dit
 * l'affinité. Deux comptes dont le vocabulaire appris se ressemble (et qui
 * partagent des fournisseurs) sont voisins ; deux comptes sans rapport sont
 * loin l'un de l'autre.
 *
 * Disposition, sans simulation continue :
 *  - planètes sur orbites concentriques autour de leur soleil, triées par
 *    montant (la plus grosse au plus près), écartement dérivé des tailles ;
 *  - lunes sur des anneaux autour de leur planète, même règle ;
 *  - soleils : ici, en COURONNES autour du plus gros, triés par montant (le
 *    dessin du premier affichage, avant que le vocabulaire ne soit lu) ; puis
 *    `disposerParAffinite` (`affiniteDepenses.ts`) les rapproche selon leur
 *    vocabulaire. Dans les deux cas, deux systèmes ne se recouvrent jamais ;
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
  /** Clé métier : numéro de compte, code analytique ou clé du fournisseur
   *  ('' = sans compte / sans fournisseur). */
  cle: string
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
  /** Étirement horizontal appliqué aux centres des soleils. */
  etirement: number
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
 * Étirement horizontal de la disposition des soleils par défaut : les écrans
 * sont plus larges que hauts. Étirer en x ne fait qu'ÉLOIGNER deux soleils :
 * la garantie « deux systèmes ne se recouvrent jamais » tient toujours.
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
            cle: l.cle,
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
        cle: p.code,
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
      cle: s.compte,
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

  // 4. Soleils en couronnes autour du plus gros (premier dessin).
  const d = disposerSystemes(
    astresSoleils.map((a) => a.etendue),
    null,
    { etirement, rayonMin: RAYON_MAX },
  )
  return {
    astres,
    soleils: d.centres,
    demiLargeur: d.demiLargeur,
    demiHauteur: d.demiHauteur,
    rayonScene: d.rayonScene,
    etirement,
    nbSoleils: nbS,
    nbPlanetes: nbP,
    total,
    factures,
    sansMontant,
  }
}

/**
 * Le même système (MÊMES astres, même tableau) avec ses soleils reposés :
 * `groupe` = indices de soleils placés entre eux et leurs positions (avant
 * étirement) ; les autres en couronnes autour.
 */
export function avecGroupe(
  sys: SystemeDepenses,
  groupe: { indices: readonly number[]; positions: readonly Point[] } | null,
): SystemeDepenses {
  const etendues: number[] = []
  for (let i = 0; i < sys.nbSoleils; i++) etendues.push(sys.astres[i].etendue)
  const d = disposerSystemes(etendues, groupe, {
    etirement: sys.etirement,
    rayonMin: RAYON_MAX,
  })
  return {
    ...sys,
    soleils: d.centres,
    demiLargeur: d.demiLargeur,
    demiHauteur: d.demiHauteur,
    rayonScene: d.rayonScene,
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

/** Une ligne d'une répartition (fiche d'un fournisseur). */
export interface LigneRepartition {
  /** Astre où aller (soleil d'un compte, planète d'un code). */
  index: number
  nom: string
  detail: string
  couleur: string
  montant: number
  /** Part du total du fournisseur (0..1). */
  part: number
  factures: number
  sansMontant: number
}

export interface FicheFournisseur {
  cle: string
  nom: string
  montant: number
  /** Part du total de la période (0..1). */
  part: number
  factures: number
  sansMontant: number
  /** Indices de ses lunes (une par rattachement compte × code). */
  rattachements: number[]
  parCompte: LigneRepartition[]
  parCode: LigneRepartition[]
}

/**
 * Fiche d'un FOURNISSEUR, depuis l'une de ses lunes : toutes ses imputations
 * confondues (toutes les lunes de même clé), puis réparties par compte
 * comptable et par code analytique (une planète = un code dans un compte).
 * Calcul pur sur le système déjà construit, aucune lecture.
 */
export function ficheFournisseur(
  sys: SystemeDepenses,
  index: number,
): FicheFournisseur | null {
  const lune = sys.astres.at(index)
  if (!lune || lune.niveau !== 'fournisseur' || index < 0) return null
  const rattachements: number[] = []
  const parSoleil = new Map<number, LigneRepartition>()
  const parPlanete = new Map<number, LigneRepartition>()
  let centimes = 0
  let factures = 0
  let sansMontant = 0
  const cumuler = (
    m: Map<number, LigneRepartition>,
    i: number,
    l: Astre,
    detail: string,
  ) => {
    const a = sys.astres[i]
    let r = m.get(i)
    if (!r) {
      r = {
        index: i,
        nom: a.nom,
        detail,
        couleur: a.couleur,
        montant: 0,
        part: 0,
        factures: 0,
        sansMontant: 0,
      }
      m.set(i, r)
    }
    r.montant += Math.round(l.montant * 100)
    r.factures += l.factures
    r.sansMontant += l.sansMontant
  }
  for (let i = sys.nbSoleils + sys.nbPlanetes; i < sys.astres.length; i++) {
    const l = sys.astres[i]
    if (l.cle !== lune.cle) continue
    rattachements.push(i)
    centimes += Math.round(l.montant * 100)
    factures += l.factures
    sansMontant += l.sansMontant
    cumuler(parSoleil, l.soleil, l, sys.astres[l.soleil].detail)
    const p = sys.astres[l.parent]
    const compte = sys.astres[l.soleil]
    cumuler(
      parPlanete,
      l.parent,
      l,
      [p.detail, compte.detail || compte.nom].filter(Boolean).join(' · '),
    )
  }
  const montant = centimes / 100
  const finir = (m: Map<number, LigneRepartition>) =>
    [...m.values()]
      .map((r) => {
        const e = r.montant / 100
        return { ...r, montant: e, part: montant > 0 ? e / montant : 0 }
      })
      .sort((a, b) => b.montant - a.montant || a.index - b.index)
  return {
    cle: lune.cle,
    nom: lune.nom,
    montant,
    part: sys.total > 0 ? montant / sys.total : 0,
    factures,
    sansMontant,
    rattachements,
    parCompte: finir(parSoleil),
    parCode: finir(parPlanete),
  }
}

/** Part en pourcentage lisible : « 12,4 % », « < 0,1 % ». */
export function formatPart(p: number): string {
  if (!(p > 0)) return '0 %'
  if (p < 0.001) return '< 0,1 %'
  return `${(p * 100).toFixed(1).replace('.', ',')} %`
}
