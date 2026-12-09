/*
 * Montants CLIQUABLES sur l'aperçu de la facture (demande utilisateur du
 * 2026-12-07 : « je sélectionne une imputation, puis je sélectionne des sommes
 * sur le PDF, ça les ajoute »). Logique PURE.
 *
 * Entrée : des fragments de texte positionnés (morceaux de pdf.js pour un PDF
 * natif, mots de l'OCR pour un scan), en points PDF, origine en haut à gauche.
 * Sortie : les montants trouvés (nombre à deux décimales) avec leur boîte.
 *
 * Les fragments sont rangés en lignes (`lignes.ts` : même hauteur, ou lignes de
 * Tesseract en OCR ; texte interlettré recollé), puis lus de gauche à droite :
 * « 1 234,56 » coupé en deux mots est recollé. Deux fragments éloignés (deux
 * colonnes, ex. quantité puis prix) ne sont JAMAIS recollés.
 *
 * Chaque montant porte sa DÉSIGNATION (étape 2 du plan
 * `facturation-apprentissage-par-ligne-2026-12-09`, D7) : les mots à sa gauche sur
 * sa ligne, plus au plus deux lignes juste au-dessus sans montant ni quantité.
 * Elle n'est `claire` (donc bonne à apprendre) que si : aucun montant à sa droite
 * sur la ligne, aucun autre à sa gauche sauf quantité × prix unitaire = total, au
 * moins deux mots utiles, pas de ligne voisine à la même hauteur, ligne pas
 * penchée, et (OCR) chaque mot utile lu avec assez de confiance.
 */

import {
  ECART_INTERLETTRE,
  preparerFragments,
  regrouperEnLignes,
  union,
} from '#/lib/facturation/lignes.ts'
import type { Boite } from '#/lib/facturation/lignes.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'

export interface Fragment {
  texte: string
  x: number
  y: number
  w: number
  h: number
  /** OCR : numéro de la ligne de Tesseract (unique dans la page). */
  ligne?: number
  /** OCR : confiance du mot (0-100). */
  confiance?: number
  /** Recollé depuis un texte interlettré (« O m b r e … ») : ses espaces de mots
   *  sont plus larges, `enSuites` les tolère. */
  interlettre?: boolean
}

/**
 * Désignation d'un montant (décision D7) : les mots à sa gauche sur sa ligne,
 * plus au plus deux lignes juste au-dessus sans montant ni quantité. `claire`
 * dit si elle peut servir à l'apprentissage ; sinon `raison` dit pourquoi.
 */
export interface Designation {
  texte: string
  /** Mots retenus par `countTokens` (ceux de l'apprentissage). */
  mots: Record<string, number>
  boite: Boite
  claire: boolean
  raison?: string
}

export interface ZoneMontant {
  x: number
  y: number
  w: number
  h: number
  valeur: number
  texte: string
  designation?: Designation
}

/** Nombre à exactement deux décimales, milliers séparés ou non. */
const MONTANT =
  /(?<![\d.,])-?(?:\d{1,3}(?:[ \u00A0\u202F.,']\d{3})+|\d+)[.,]\d{2}(?![.,]?\d)/g

/** Écart au-delà duquel deux fragments ne sont pas recollés (× hauteur). */
const ECART_MAX = 0.6

/** Suites de fragments assez proches pour être lues d'un seul tenant. */
function enSuites(ligne: Fragment[]): Fragment[][] {
  const suites: Fragment[][] = []
  for (const f of ligne) {
    const s = suites.at(-1)
    const prec = s?.at(-1)
    const ecart =
      prec?.interlettre || f.interlettre ? ECART_INTERLETTRE : ECART_MAX
    if (s && prec && f.x - (prec.x + prec.w) <= ecart * Math.max(prec.h, f.h))
      s.push(f)
    else suites.push([f])
  }
  return suites
}

/** Boîte d'un extrait [debut, fin[ du texte d'une suite, au prorata des caractères. */
function boite(
  suite: Fragment[],
  debuts: number[],
  debut: number,
  fin: number,
): Boite {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  suite.forEach((f, i) => {
    const a = debuts[i]
    const b = a + f.texte.length
    if (b <= debut || a >= fin) return
    const n = f.texte.length || 1
    const da = Math.max(debut, a) - a
    const db = Math.min(fin, b) - a
    x0 = Math.min(x0, f.x + (f.w * da) / n)
    x1 = Math.max(x1, f.x + (f.w * db) / n)
    y0 = Math.min(y0, f.y)
    y1 = Math.max(y1, f.y + f.h)
  })
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Confiance minimale des fragments touchés par [debut, fin[ (undefined en natif). */
function confianceDe(
  suite: Fragment[],
  debuts: number[],
  debut: number,
  fin: number,
): number | undefined {
  let c: number | undefined
  suite.forEach((f, i) => {
    const a = debuts[i]
    if (a + f.texte.length <= debut || a >= fin) return
    if (f.confiance !== undefined) c = Math.min(c ?? 100, f.confiance)
  })
  return c
}

interface MotLu extends Boite {
  texte: string
  confiance?: number
  /** Fait partie d'un montant. */
  montant: boolean
  /** Sans lettre, avec un chiffre (quantité, numéro). */
  nombre: boolean
}

interface SuiteLue {
  mots: MotLu[]
  /** Aucune lettre : colonne de chiffres (quantité, prix, symbole). */
  chiffree: boolean
}

interface LigneLue {
  suites: SuiteLue[]
  zones: ZoneMontant[]
  /** Hauteur de texte de la ligne (médiane des fragments). */
  h: number
  /** Centre vertical. */
  cy: number
  ocr: boolean
}

const LETTRE = /[A-Za-zÀ-ÖØ-öø-ÿ]/
const NOMBRE = /^[^A-Za-zÀ-ÖØ-öø-ÿ]*\d[^A-Za-zÀ-ÖØ-öø-ÿ]*$/

function mediane(xs: number[]): number {
  const t = [...xs].sort((a, b) => a - b)
  return t[Math.floor(t.length / 2)] ?? 0
}

function lireLigne(ligne: Fragment[]): LigneLue {
  const zones: ZoneMontant[] = []
  const suites: SuiteLue[] = []
  for (const suite of enSuites(ligne)) {
    const debuts: number[] = []
    let texte = ''
    for (const f of suite) {
      if (texte) texte += ' '
      debuts.push(texte.length)
      texte += f.texte
    }
    const plages: [number, number][] = []
    for (const m of texte.matchAll(MONTANT)) {
      const valeur = lireMontant(m[0].replace(/[ \u00A0\u202F']/g, ''))
      if (valeur === null) continue
      const debut = m.index
      plages.push([debut, debut + m[0].length])
      zones.push({
        ...boite(suite, debuts, debut, debut + m[0].length),
        valeur,
        texte: m[0],
      })
    }
    const mots: MotLu[] = []
    for (const m of texte.matchAll(/\S+/g)) {
      const a = m.index
      const b = a + m[0].length
      const mot: MotLu = {
        ...boite(suite, debuts, a, b),
        texte: m[0],
        montant: plages.some(([p, q]) => a < q && b > p),
        nombre: NOMBRE.test(m[0]),
      }
      const c = confianceDe(suite, debuts, a, b)
      if (c !== undefined) mot.confiance = c
      mots.push(mot)
    }
    suites.push({ mots, chiffree: !LETTRE.test(texte) })
  }
  const h = mediane(ligne.map((f) => f.h))
  const cy = mediane(ligne.map((f) => f.y + f.h / 2))
  return {
    suites,
    zones,
    h,
    cy,
    ocr: ligne.every((f) => f.ligne !== undefined),
  }
}

/** Lignes au-dessus retenues au plus (D7). */
const LIGNES_AU_DESSUS = 2
/** Écart maximal entre centres de deux lignes d'une même désignation (× hauteur). */
const INTERLIGNE_MAX = 1.5
/** Deux lignes plus serrées que ça (× hauteur) : on ne sait plus à laquelle est le montant. */
const SERRE = 0.9
/** Dérive verticale tolérée le long d'une ligne (× hauteur), au-delà elle est penchée. */
const PENCHE_MAX = 1.2
/** Confiance OCR minimale d'un mot utile. */
export const CONFIANCE_MIN = 60
/** Écart toléré sur quantité × prix unitaire = total. */
const TOLERANCE_PRODUIT = 0.011

const recouvre = (a: Boite, b: Boite) => a.x < b.x + b.w && a.x + a.w > b.x

/** Quantité × prix unitaire = total : seul cas où plusieurs montants partagent
 *  la désignation de la ligne (le plus à droite la porte). */
function produitOk(l: LigneLue, total: ZoneMontant): boolean {
  const autres = l.zones.filter((z) => z !== total && z.x < total.x)
  if (autres.length > 2) return false
  // Quantités : chaque nombre seul, et chaque colonne de chiffres lue d'un tenant
  // (« 1 2 » d'un texte interlettré à deux chiffres vaut 12).
  const nombres = l.suites.flatMap((s) => {
    const mots = s.mots.filter((m) => m.nombre && !m.montant && m.x < total.x)
    const seuls = mots.map((m) => m.texte)
    return s.chiffree && mots.length > 1 ? [...seuls, seuls.join('')] : seuls
  })
  const quantites = nombres
    .map((t) => Number(t.replace(',', '.')))
    .filter((n) => Number.isFinite(n))
  return autres.some((pu) =>
    [
      1,
      ...quantites,
      ...autres.filter((z) => z !== pu).map((z) => z.valeur),
    ].some((q) => Math.abs(q * pu.valeur - total.valeur) <= TOLERANCE_PRODUIT),
  )
}

function designationDe(
  lues: LigneLue[],
  li: number,
  z: ZoneMontant,
): Designation | undefined {
  const l = lues[li]
  const tol = 0.1 * l.h
  // Mots de désignation sur la ligne : à gauche du montant, hors colonnes de
  // chiffres et hors montants.
  const gauche = l.suites
    .filter((s) => !s.chiffree)
    .flatMap((s) => s.mots)
    .filter((m) => !m.montant && m.x + m.w <= z.x + tol)
  // Colonnes de chiffres de la ligne : une ligne au-dessus qui y pose un mot
  // est un en-tête de tableau, pas une suite de désignation.
  const colonnes: Boite[] = [
    ...l.suites.filter((s) => s.chiffree).flatMap((s) => s.mots),
    ...l.zones,
  ]
  const span = gauche.length ? union(gauche) : null
  const dessus: MotLu[][] = []
  let haut = l
  for (let k = li - 1; k >= 0 && dessus.length < LIGNES_AU_DESSUS; k--) {
    const a = lues[k]
    if (haut.cy - a.cy > INTERLIGNE_MAX * Math.max(a.h, haut.h)) break
    const mots = a.suites.flatMap((s) => s.mots)
    if (
      a.zones.length ||
      a.suites.some((s) => s.chiffree) ||
      mots.some((m) => m.x + m.w > z.x + tol) ||
      mots.some((m) => colonnes.some((c) => recouvre(m, c))) ||
      (span && !recouvre(union(mots), span))
    )
      break
    dessus.unshift(mots)
    haut = a
  }
  const tous = [...dessus.flat(), ...gauche]
  if (!tous.length) return undefined
  const texte = [
    ...dessus.map((ms) => ms.map((m) => m.texte).join(' ')),
    gauche.map((m) => m.texte).join(' '),
  ]
    .filter(Boolean)
    .join(' ')
  const mots = countTokens(texte)
  const d: Designation = { texte, mots, boite: union(tous), claire: true }
  const douteuse = (raison: string): Designation => ({
    ...d,
    claire: false,
    raison,
  })
  if (l.zones.some((o) => o !== z && o.x > z.x))
    return douteuse('un autre montant est à sa droite')
  if (l.zones.some((o) => o !== z && o.x < z.x) && !produitOk(l, z))
    return douteuse('plusieurs montants sur la ligne')
  const utiles = Object.values(mots).reduce((s, n) => s + n, 0)
  if (utiles < 2) return douteuse('moins de deux mots')
  if (!l.ocr) {
    const voisines = [lues.at(li - 1), lues.at(li + 1)].filter(
      (v, i): v is LigneLue => v !== undefined && (i === 1 || li > 0),
    )
    const zc = z.y + z.h / 2
    if (
      voisines.some(
        (v) =>
          Math.abs(v.cy - zc) < SERRE * Math.max(v.h, l.h) &&
          v.suites.some((s) => s.mots.some((m) => m.x + m.w <= z.x + tol)),
      )
    )
      return douteuse('lignes trop serrées')
  }
  const centres = [...gauche, z].map((b) => b.y + b.h / 2)
  if (Math.max(...centres) - Math.min(...centres) > PENCHE_MAX * l.h)
    return douteuse('ligne penchée')
  const confiances = tous
    .filter((m) => Object.keys(countTokens(m.texte)).length > 0)
    .map((m) => m.confiance)
    .filter((c): c is number => c !== undefined)
  if (confiances.some((c) => c < CONFIANCE_MIN))
    return douteuse('lecture incertaine')
  return d
}

/**
 * Montants d'une page, rangés par ligne puis de gauche à droite, chacun avec sa
 * désignation quand il en a une. L'ordre (donc `cleZone`) ne dépend que des
 * positions : stable pour un même PDF.
 */
export function zonesMontants(fragments: Fragment[]): ZoneMontant[] {
  const lues = regrouperEnLignes(preparerFragments(fragments)).map(lireLigne)
  const zones: ZoneMontant[] = []
  lues.forEach((l, li) => {
    for (const z of l.zones) {
      const designation = designationDe(lues, li, z)
      zones.push(designation ? { ...z, designation } : z)
    }
  })
  return zones
}

/** Clé stable d'une zone dans la facture (page + rang). */
export const cleZone = (page: number, rang: number): string => `${page}:${rang}`

/** « 142,50 » : terme ajouté à la saisie d'un montant. */
export const termeMontant = (n: number): string =>
  n.toFixed(2).replace('.', ',')

/** Retire UN terme de valeur `valeur` d'une saisie « a + b + c ». */
function retirerTerme(saisie: string, valeur: number): string {
  const termes = saisie.split('+').map((t) => t.trim())
  const i = termes.findIndex((t) => lireMontant(t) === valeur)
  if (i < 0) return saisie
  termes.splice(i, 1)
  return termes.filter(Boolean).join(' + ')
}

export interface EtatMontants {
  /** Saisie par code (« 120 + 45,50 »). */
  montants: Record<string, string>
  /** Zone cliquée → code auquel elle est ajoutée. */
  choix: Record<string, string>
}

/**
 * Clic sur une zone avec l'imputation `code` active :
 * - zone libre → son montant s'ajoute à `code` ;
 * - zone déjà ajoutée à `code` → elle est retirée ;
 * - zone ajoutée à un autre code → elle passe à `code`.
 */
export function basculerZone(
  etat: EtatMontants,
  cle: string,
  valeur: number,
  code: string,
): EtatMontants {
  const montants = { ...etat.montants }
  const choix = { ...etat.choix }
  const avant = choix[cle]
  if (avant) {
    const reste = retirerTerme(montants[avant] ?? '', valeur)
    // Dernier terme retiré : la clé part, pour que le pré-remplissage d'une
    // facture à une imputation (D2) revienne. Une saisie vidée À LA MAIN reste ''.
    if (reste.trim()) montants[avant] = reste
    else delete montants[avant]
    delete choix[cle]
    if (avant === code) return { montants, choix }
  }
  const actuel = (montants[code] ?? '').trim()
  montants[code] = actuel
    ? `${actuel} + ${termeMontant(valeur)}`
    : termeMontant(valeur)
  choix[cle] = code
  return { montants, choix }
}

/** Imputation qui reçoit les montants cliqués : celle choisie si elle est encore
 *  retenue, sinon la première ; `null` sans imputation. */
export function imputationActive(r: {
  codes: string[]
  imputationActive?: string
}): string | null {
  if (r.imputationActive && r.codes.includes(r.imputationActive))
    return r.imputationActive
  return r.codes[0] ?? null
}

/** Teintes de surligneur, une par imputation (écran seulement, jamais imprimées). */
export const COULEURS_IMPUTATION = [
  // Pastels (nuances 300), posés à 60 % d'opacité : un surligneur léger.
  '#fde047',
  '#67e8f9',
  '#f9a8d4',
  '#86efac',
  '#fdba74',
  '#c4b5fd',
  '#93c5fd',
  '#bef264',
] as const

/** Couleur d'une imputation : le rang de couleur posé à son arrivée
 *  (`couleurs`, voir imputations.ts), sinon son rang dans la facture. Le lien
 *  carte / montants / désignation / tampon passe tous par ici. */
export function couleurImputation(
  codes: string[],
  code: string,
  couleurs?: Record<string, number>,
): string {
  const rang = couleurs?.[code]
  const i = rang ?? codes.indexOf(code)
  return COULEURS_IMPUTATION[(i < 0 ? 0 : i) % COULEURS_IMPUTATION.length]
}

/** `#rrggbb` + opacité → `rgba(…)`. */
export function teinte(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** Un montant surligné, prêt à être dessiné sur le PDF (points, origine en haut à
 *  gauche de sa page). */
export interface Surlignage {
  page: number
  x: number
  y: number
  w: number
  h: number
  couleur: string
}

/** Montants cliqués d'une facture, avec la couleur de leur imputation. Un choix
 *  dont l'imputation a été retirée, ou dont la zone n'existe plus, est ignoré. */
export function surlignagesDe(r: {
  codes: string[]
  couleursCodes?: Record<string, number>
  choixMontants?: Record<string, string>
  previews: { montants?: ZoneMontant[] }[]
}): Surlignage[] {
  const out: Surlignage[] = []
  for (const [cle, code] of Object.entries(r.choixMontants ?? {})) {
    if (!r.codes.includes(code)) continue
    const [page, rang] = cle.split(':').map(Number)
    const z = r.previews[page]?.montants?.[rang]
    if (!z) continue
    out.push({
      page,
      x: z.x,
      y: z.y,
      w: z.w,
      h: z.h,
      couleur: couleurImputation(r.codes, code, r.couleursCodes),
    })
  }
  return out
}
