/*
 * Montants CLIQUABLES sur l'aperçu de la facture (demande utilisateur du
 * 2026-12-07 : « je sélectionne une imputation, puis je sélectionne des sommes
 * sur le PDF, ça les ajoute »). Logique PURE.
 *
 * Entrée : des fragments de texte positionnés (morceaux de pdf.js pour un PDF
 * natif, mots de l'OCR pour un scan), en points PDF, origine en haut à gauche.
 * Sortie : les montants trouvés (nombre à deux décimales) avec leur boîte.
 *
 * Les fragments sont rangés en lignes (même hauteur), puis lus de gauche à
 * droite : « 1 234,56 » coupé en deux mots est recollé. Deux fragments éloignés
 * (deux colonnes, ex. quantité puis prix) ne sont JAMAIS recollés.
 */

import { lireMontant } from '#/lib/facturation/montant.ts'

export interface Fragment {
  texte: string
  x: number
  y: number
  w: number
  h: number
}

export interface ZoneMontant {
  x: number
  y: number
  w: number
  h: number
  valeur: number
  texte: string
}

/** Nombre à exactement deux décimales, milliers séparés ou non. */
const MONTANT =
  /(?<![\d.,])-?(?:\d{1,3}(?:[ \u00A0\u202F.,']\d{3})+|\d+)[.,]\d{2}(?![.,]?\d)/g

/** Écart au-delà duquel deux fragments ne sont pas recollés (× hauteur). */
const ECART_MAX = 0.6

function enLignes(fragments: Fragment[]): Fragment[][] {
  const tries = fragments
    .filter((f) => f.texte.trim() && f.w > 0 && f.h > 0)
    .sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x)
  const lignes: Fragment[][] = []
  for (const f of tries) {
    const cy = f.y + f.h / 2
    const ligne = lignes.find((l) => {
      const r = l[0]
      return Math.abs(r.y + r.h / 2 - cy) < Math.min(r.h, f.h) / 2
    })
    if (ligne) ligne.push(f)
    else lignes.push([f])
  }
  return lignes.map((l) => l.sort((a, b) => a.x - b.x))
}

/** Suites de fragments assez proches pour être lues d'un seul tenant. */
function enSuites(ligne: Fragment[]): Fragment[][] {
  const suites: Fragment[][] = []
  for (const f of ligne) {
    const s = suites.at(-1)
    const prec = s?.at(-1)
    if (
      s &&
      prec &&
      f.x - (prec.x + prec.w) <= ECART_MAX * Math.max(prec.h, f.h)
    )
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
): Omit<ZoneMontant, 'valeur' | 'texte'> {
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

export function zonesMontants(fragments: Fragment[]): ZoneMontant[] {
  const zones: ZoneMontant[] = []
  for (const ligne of enLignes(fragments)) {
    for (const suite of enSuites(ligne)) {
      const debuts: number[] = []
      let texte = ''
      for (const f of suite) {
        if (texte) texte += ' '
        debuts.push(texte.length)
        texte += f.texte
      }
      for (const m of texte.matchAll(MONTANT)) {
        const valeur = lireMontant(m[0].replace(/[ \u00A0\u202F']/g, ''))
        if (valeur === null) continue
        const debut = m.index
        zones.push({
          ...boite(suite, debuts, debut, debut + m[0].length),
          valeur,
          texte: m[0],
        })
      }
    }
  }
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
    montants[avant] = retirerTerme(montants[avant] ?? '', valeur)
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

/** Couleur d'une imputation : son rang dans la facture. Stable tant que la liste
 *  ne change pas ; le lien carte / montants / tampon passe tous par ici. */
export function couleurImputation(codes: string[], code: string): string {
  const i = codes.indexOf(code)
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
      couleur: couleurImputation(r.codes, code),
    })
  }
  return out
}
