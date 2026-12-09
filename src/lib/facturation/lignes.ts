/*
 * LIGNES d'une page de facture, reconstituées depuis ses fragments de texte
 * positionnés (étape 2 du plan `facturation-apprentissage-par-ligne-2026-12-09`).
 * Logique PURE, sans pdf.js ni Tesseract : les fragments viennent de
 * `fragmentsNatifs` (PDF natif) ou `fragmentsOcr` (scan) dans `extract.ts`.
 *
 * Trois gestes, dans cet ordre :
 *  1. `preparerFragments` répare l'INTERLETTRAGE. Un PDF écrit lettre par lettre
 *     avec un espacement (ex. 1,5 pt à 9 pt) est rendu par pdf.js « O m b r e l u n e » :
 *     une espace synthétique entre chaque lettre. Un fragment fait UNIQUEMENT de
 *     caractères isolés séparés par une espace (au moins 3) est recollé sans espace
 *     et marqué `interlettre`. Deux fragments d'un seul caractère presque collés
 *     (écart < `COLLE_MAX` × hauteur : une espace de mot vaut ≈ 0,28 em, un
 *     interlettrage ≈ 0,1-0,2 em) sont recollés eux aussi.
 *     Limite connue : une espace de mot qu'pdf.js a fondue DANS un fragment
 *     interlettré (« F a c t u r e n ° … ») est perdue (« Facturen°… ») : pdf.js ne
 *     donne pas la position de chaque lettre. Les désignations de ligne, écrites à
 *     9 pt, sont bien découpées mot par mot (mesuré au banc).
 *  2. `regrouperEnLignes` : en OCR, les lignes de TESSERACT font foi (champ
 *     `ligne` du fragment ; un scan penché ne casse plus le regroupement) ; sinon
 *     regroupement par hauteur, à l'identique de l'ancien `enLignes` (ordre des
 *     zones de montants inchangé, donc `cleZone` aussi).
 *  3. `lignesDe` : texte, boîte et mots (avec boîte et confiance OCR) de chaque
 *     ligne. C'est ce qui est GARDÉ par page (`PagePreview.lignes`).
 *
 * Ne touche jamais au texte de la facture (`readNativeText`) : l'empreinte d'un
 * PDF natif en dépend.
 */

import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

export interface Boite {
  x: number
  y: number
  w: number
  h: number
}

export interface MotPdf extends Boite {
  texte: string
  /** Confiance de l'OCR (0-100), absente pour un PDF natif. */
  confiance?: number
}

export interface LignePdf extends Boite {
  texte: string
  mots: MotPdf[]
}

/** Écart (× hauteur) sous lequel deux caractères isolés sont recollés sans espace. */
export const COLLE_MAX = 0.2

/** « O m b r e l u n e » : au moins 3 caractères isolés, une espace entre chacun. */
const INTERLETTRE = /^\S(?: \S){2,}$/

/** « H T », « 2 3 » : deux caractères isolés. */
const DEUX_LETTRES = /^\S \S$/
/** Espace de mot d'un texte interlettré, au plus (× hauteur) : voir `enSuites`. */
export const ECART_INTERLETTRE = 0.9

const interlettre = (f: Fragment): Fragment => ({
  ...f,
  texte: f.texte.replaceAll(' ', ''),
  interlettre: true,
})

const centre = (f: Boite) => f.y + f.h / 2

const valide = (f: Fragment) => f.texte.trim() !== '' && f.w > 0 && f.h > 0

/**
 * Fragments valides (texte non vide, boîte non nulle), interlettrage réparé.
 * Sans interlettrage ni caractère isolé collé, rend les MÊMES fragments dans le
 * MÊME ordre (garantie testée : les zones d'un PDF ordinaire ne bougent pas).
 */
export function preparerFragments(fragments: Fragment[]): Fragment[] {
  const nets = fragments
    .filter(valide)
    .map((f) => (INTERLETTRE.test(f.texte) ? interlettre(f) : f))
  // « H T », « 2 3 », « d u » : deux lettres seulement, recollées quand elles
  // touchent un texte interlettré de la même ligne (sinon on ne peut pas savoir).
  for (let change = true; change;) {
    change = false
    nets.forEach((f, i) => {
      if (!DEUX_LETTRES.test(f.texte)) return
      const voisin = nets.some(
        (g) =>
          g.interlettre &&
          Math.abs(centre(g) - centre(f)) < Math.min(g.h, f.h) / 2 &&
          Math.max(g.x - (f.x + f.w), f.x - (g.x + g.w)) <=
            ECART_INTERLETTRE * Math.max(g.h, f.h),
      )
      if (voisin) {
        nets[i] = interlettre(f)
        change = true
      }
    })
  }
  // Caractères isolés presque collés (un fragment par lettre) : recollés, de
  // gauche à droite, s'ils sont sur la même ligne et la même hauteur de texte.
  const seuls = nets.filter((f) => f.texte.trim().length === 1)
  if (seuls.length < 2) return nets
  // Suites de caractères isolés, lues de gauche à droite.
  const suites: Fragment[][] = []
  for (const f of [...seuls].sort((a, b) => a.x - b.x)) {
    const suite = suites.find((s) => {
      const fin = s[s.length - 1]
      const h = Math.min(f.h, fin.h)
      return (
        f.ligne === fin.ligne &&
        Math.abs(f.y - fin.y) < h * 0.25 &&
        Math.abs(f.h - fin.h) < h * 0.25 &&
        f.x >= fin.x + fin.w - 0.01 * h &&
        f.x - (fin.x + fin.w) < COLLE_MAX * Math.max(f.h, fin.h)
      )
    })
    if (suite) suite.push(f)
    else suites.push([f])
  }
  const absorbes = new Set<Fragment>()
  const remplace = new Map<Fragment, Fragment>()
  for (const s of suites) {
    if (s.length < 2) continue
    const b = union(s)
    const recolle: Fragment = {
      ...s[0],
      ...b,
      texte: s.map((f) => f.texte.trim()).join(''),
      interlettre: true,
    }
    const confiances = s.flatMap((f) =>
      f.confiance === undefined ? [] : [f.confiance],
    )
    if (confiances.length) recolle.confiance = Math.min(...confiances)
    remplace.set(s[0], recolle)
    for (const f of s.slice(1)) absorbes.add(f)
  }
  if (!remplace.size) return nets
  return nets.filter((f) => !absorbes.has(f)).map((f) => remplace.get(f) ?? f)
}

/**
 * Lignes de fragments, chacune lue de gauche à droite, rangées de haut en bas.
 * OCR (tous les fragments portent `ligne`) : lignes de Tesseract. Sinon : même
 * hauteur (centre à moins d'une demi-hauteur du premier fragment de la ligne).
 */
export function regrouperEnLignes(fragments: Fragment[]): Fragment[][] {
  const nets = fragments.filter(valide)
  if (nets.length && nets.every((f) => f.ligne !== undefined)) {
    const parLigne = new Map<number, Fragment[]>()
    for (const f of nets) {
      const l = parLigne.get(f.ligne as number) ?? []
      l.push(f)
      parLigne.set(f.ligne as number, l)
    }
    const moyenne = (l: Fragment[]) =>
      l.reduce((s, f) => s + centre(f), 0) / l.length
    return [...parLigne.values()]
      .map((l) => l.sort((a, b) => a.x - b.x))
      .sort((a, b) => moyenne(a) - moyenne(b) || a[0].x - b[0].x)
  }
  const tries = [...nets].sort((a, b) => centre(a) - centre(b) || a.x - b.x)
  const lignes: Fragment[][] = []
  for (const f of tries) {
    const cy = centre(f)
    const ligne = lignes.find((l) => {
      const r = l[0]
      return Math.abs(centre(r) - cy) < Math.min(r.h, f.h) / 2
    })
    if (ligne) ligne.push(f)
    else lignes.push([f])
  }
  return lignes.map((l) => l.sort((a, b) => a.x - b.x))
}

/** Boîte qui englobe toutes les boîtes données. */
export function union(boites: Boite[]): Boite {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const b of boites) {
    x0 = Math.min(x0, b.x)
    x1 = Math.max(x1, b.x + b.w)
    y0 = Math.min(y0, b.y)
    y1 = Math.max(y1, b.y + b.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Mots d'un fragment (coupés aux espaces), boîte au prorata des caractères. */
export function motsDuFragment(f: Fragment): MotPdf[] {
  const n = f.texte.length || 1
  const out: MotPdf[] = []
  for (const m of f.texte.matchAll(/\S+/g)) {
    const mot: MotPdf = {
      texte: m[0],
      x: f.x + (f.w * m.index) / n,
      y: f.y,
      w: (f.w * m[0].length) / n,
      h: f.h,
    }
    if (f.confiance !== undefined) mot.confiance = f.confiance
    out.push(mot)
  }
  return out
}

/** Lignes d'une page : texte (mots joints par une espace), boîte, mots. */
export function lignesDe(fragments: Fragment[]): LignePdf[] {
  return regrouperEnLignes(preparerFragments(fragments)).map((l) => {
    // Positions arrondies au centième de point : gardées en mémoire par page,
    // la précision au-delà ne sert à rien et double la taille.
    const mots = l
      .flatMap(motsDuFragment)
      .map((m) => ({ ...m, ...arrondie(m) }))
    return {
      ...arrondie(union(mots)),
      texte: mots.map((m) => m.texte).join(' '),
      mots,
    }
  })
}

const centieme = (n: number) => Math.round(n * 100) / 100
const arrondie = (b: Boite): Boite => ({
  x: centieme(b.x),
  y: centieme(b.y),
  w: centieme(b.w),
  h: centieme(b.h),
})

interface BoiteOcr {
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface BlocOcr {
  paragraphs: {
    lines: {
      words: { text: string; bbox: BoiteOcr; confidence?: number }[]
    }[]
  }[]
}

/**
 * Mots reconnus par l'OCR (blocs de Tesseract) sur un canvas rendu à `echelle`,
 * ramenés en points. Chaque mot garde sa LIGNE de Tesseract (numérotée dans la
 * page) et sa confiance : les lignes ne sont plus devinées par la hauteur, qui
 * casse sur un scan penché.
 */
export function fragmentsOcr(
  blocs: BlocOcr[] | null,
  echelle: number,
): Fragment[] {
  const out: Fragment[] = []
  let ligne = 0
  for (const b of blocs ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        for (const w of l.words) {
          const f: Fragment = {
            texte: w.text,
            x: w.bbox.x0 / echelle,
            y: w.bbox.y0 / echelle,
            w: (w.bbox.x1 - w.bbox.x0) / echelle,
            h: (w.bbox.y1 - w.bbox.y0) / echelle,
            ligne,
          }
          if (typeof w.confidence === 'number') f.confiance = w.confidence
          out.push(f)
        }
        ligne++
      }
  return out
}
