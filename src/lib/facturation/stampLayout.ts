import { codeDe } from '#/lib/facturation/cles.ts'
import { imputationParts } from '#/lib/facturation/imputationFormat.ts'
import {
  choixAffiches,
  montantsEffectifs,
} from '#/lib/facturation/imputations.ts'
import { formatMontant, montantsDes } from '#/lib/facturation/montant.ts'
import {
  couleurImputation,
  surlignagesDe,
} from '#/lib/facturation/zonesMontants.ts'
import type {
  InvoiceRecord,
  StampData,
  StampPosition,
} from '#/lib/facturation/types.ts'

/*
 * Géométrie du cartouche de tampon — SOURCE UNIQUE partagée par l'aperçu HTML
 * déplaçable (StampPreview) et le rendu pdf-lib (stamp.ts). Tout est en POINTS
 * PDF : dimensions, position, tailles de texte. En passant par le même modèle,
 * ce qu'on voit à la souris est exactement ce qui est imprimé sur le PDF.
 */

export const STAMP_BOX_W = 236
export const STAMP_PAD = 12
export const STAMP_LINE_GAP = 6
export const STAMP_MARGIN = 24
/** Interligne (hauteur de ligne / taille de police). > 1 pour ne pas rogner le haut/bas
 *  des glyphes. Partagé par la hauteur de boîte, l'aperçu HTML et le PDF → placement
 *  identique et contenu qui tient toujours dans le cartouche. */
export const STAMP_LINE_H = 1.15

/** Bornes du facteur d'échelle du tampon (redimensionnement par les coins). */
export const STAMP_MIN_SCALE = 0.6
export const STAMP_MAX_SCALE = 2.5

/** Encre du tampon (hex) — MONOCHROME comme un vrai coup de tampon : une seule
 *  encre rouge, déclinée en pleine intensité et en version atténuée pour le secondaire.
 *  L'aperçu HTML les prend telles quelles ; pdf-lib les convertit. */
export const STAMP_COLORS = {
  red: '#b81c1c', // encre principale (titre, codes)
  ink: '#b81c1c', // même encre pour les codes (plus de noir)
  grey: '#c98a8a', // encre atténuée pour le secondaire (date)
} as const

/** Cadre « coup de tampon » : double filet aux coins arrondis (extérieur, puis
 *  un filet fin en retrait). Le filet intérieur suit l'arrondi de l'extérieur. */
export const STAMP_BORDER = 1.4
export const STAMP_INNER_GAP = 2.2
export const STAMP_INNER_BORDER = 0.6
export const STAMP_RADIUS = 7

/** Cartouche « dépoli » : voile blanc à 33 % sur un dessous flouté. Mêmes
 *  valeurs à l'écran (StampPreview, `backdrop-filter`) et dans le PDF
 *  (stamp.ts + depoli.ts). Le flou est l'écart type du flou gaussien en POINTS
 *  PDF : à l'écran, `blur(STAMP_FLOU_PT × échelle px)` sur une page affichée à
 *  `échelle` px CSS par point ; il ne suit pas la taille du tampon. */
export const STAMP_VOILE = 0.33
export const STAMP_FLOU_PT = 2

/** Rayon du filet intérieur : l'arrondi extérieur moins le retrait (concentrique). */
export const STAMP_INNER_RADIUS = Math.max(
  1,
  STAMP_RADIUS - STAMP_BORDER - STAMP_INNER_GAP,
)

/** Rectangle aux coins arrondis en chemin SVG (origine en haut à gauche, y vers
 *  le bas), pour `drawSvgPath` de pdf-lib. */
export function cheminArrondi(w: number, h: number, r: number): string {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  return [
    `M ${k} 0`,
    `L ${w - k} 0`,
    `Q ${w} 0 ${w} ${k}`,
    `L ${w} ${h - k}`,
    `Q ${w} ${h} ${w - k} ${h}`,
    `L ${k} ${h}`,
    `Q 0 ${h} 0 ${h - k}`,
    `L 0 ${k}`,
    `Q 0 0 ${k} 0`,
    'Z',
  ].join(' ')
}

export interface StampLine {
  text: string
  size: number
  bold: boolean
  color: keyof typeof STAMP_COLORS
  align?: 'left' | 'right' // défaut : gauche
  /** Texte calé à DROITE sur la même ligne (montant HT) ; le texte de gauche est
   *  tronqué avant lui s'il manque de place. */
  right?: string
  /** Deuxième colonne (compte), posée à `tab` points du bord gauche du texte :
   *  tous les comptes commencent au même endroit, comme après une tabulation. */
  col2?: string
  tab?: number
  /** Imputation portée par la ligne (surlignage de l'aperçu, jamais imprimé). */
  code?: string
}

/** Écart entre la colonne des codes et celle des comptes (points). */
export const STAMP_TAB_GAP = 10

/** Chasses d'Helvetica-Bold (AFM, 1/1000 em) de l'espace (32) au tilde (126) :
 *  la police du tampon PDF ; Arial, sa jumelle, sert à l'aperçu. Permet de poser
 *  la tabulation au même endroit à l'écran et sur le PDF. */
const CHASSE_HELVETICA_GRAS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584,
  584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333,
  278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278,
  556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556,
  500, 389, 280, 389, 584,
]

/** Largeur d'un texte en Helvetica-Bold, en points. */
export function largeurGras(texte: string, taille: number): number {
  let total = 0
  for (const c of texte) {
    const i = c.charCodeAt(0) - 32
    total += CHASSE_HELVETICA_GRAS[i] ?? 611
  }
  return (total * taille) / 1000
}

/** Projection d'une facture vers les données du tampon (source unique, partagée
 *  par le board et le panneau d'imputation). Le libellé est dérivé du code. */
export function stampDataOf(record: InvoiceRecord): StampData {
  return {
    codes: record.codes,
    comptes: record.comptes,
    montants: montantsDes(record.codes, montantsEffectifs(record)).parCode,
    invoiceDate: record.invoiceDate,
    processedDate: record.processedDate,
    scale: record.stampScale,
    couleurs: Object.fromEntries(
      record.codes.map((c) => [
        c,
        couleurImputation(record.codes, c, record.couleursCodes),
      ]),
    ),
    surlignages: surlignagesDe({
      ...record,
      choixMontants: choixAffiches(record),
    }),
  }
}

/** jj/mm/aaaa à partir d'un aaaa-mm-jj (input date) ; renvoie l'entrée sinon. */
export function frDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

/** Lignes du cartouche, de haut en bas. Textes complets (la troncature au besoin
 *  est gérée à l'affichage : ellipsis en HTML, `fit()` en pdf-lib). */
export function stampLines(data: StampData): StampLine[] {
  const codes = data.codes.filter((c) => c.trim())
  const lines: StampLine[] = []
  // Une ligne par imputation : le CODE puis son COMPTE (précision du couple), sans libellé.
  // Placeholder si aucun code encore.
  if (codes.length === 0) {
    lines.push({ text: '— à imputer —', size: 10, bold: true, color: 'grey' })
  }
  // Tabulation commune : le code le plus large + un écart. Tous les comptes
  // commencent donc au même endroit, et les montants sont calés à droite.
  const tab =
    Math.max(0, ...codes.map((c) => largeurGras(codeDe(c), 10))) + STAMP_TAB_GAP
  for (const code of codes) {
    const { compte, hasCompte } = imputationParts(
      code,
      data.comptes[code] ?? '',
    )
    const montant = data.montants?.[code]
    lines.push({
      // Le code seul : deux imputations d'un même code se lisent par leur compte.
      text: codeDe(code),
      size: 10,
      bold: true,
      color: 'ink',
      code,
      ...(hasCompte && { col2: compte, tab }),
      ...(montant !== undefined && { right: formatMontant(montant) }),
    })
  }
  if (data.processedDate) {
    lines.push({
      text: `Traitée ${frDate(data.processedDate)}`,
      size: 8,
      bold: false,
      color: 'grey',
      align: 'right',
    })
  }
  return lines
}

/**
 * Dimensions du cartouche à l'échelle `data.scale` : largeur = `STAMP_BOX_W × s`,
 * hauteur dérivée des lignes présentes (elle aussi × s). Même facteur partout →
 * proportions conservées.
 */
export function stampBoxSize(data: StampData): {
  width: number
  height: number
} {
  const s = data.scale || 1
  const lines = stampLines(data)
  // Hauteur du texte : chaque ligne occupe `size × interligne`, plus un gap entre lignes.
  const textH =
    lines.reduce((h, l) => h + l.size * STAMP_LINE_H, 0) +
    Math.max(0, lines.length - 1) * STAMP_LINE_GAP
  // + padding haut/bas + les DEUX filets (le cadre grignote l'intérieur en box-border).
  const height = (textH + STAMP_PAD * 2 + STAMP_BORDER * 2) * s
  return { width: STAMP_BOX_W * s, height }
}

/** Position par défaut : première page, coin haut-droit, à `STAMP_MARGIN` des bords. */
export function defaultStampPosition(
  pageWidth: number,
  data: StampData,
): StampPosition {
  const { width } = stampBoxSize(data)
  return {
    page: 0,
    x: Math.max(STAMP_MARGIN, pageWidth - width - STAMP_MARGIN),
    y: STAMP_MARGIN,
  }
}

/** Borne x/y pour que le cartouche reste entier dans la page (la page est conservée). */
export function clampStampPosition(
  pos: StampPosition,
  pageWidth: number,
  pageHeight: number,
  data: StampData,
): StampPosition {
  const { width, height } = stampBoxSize(data)
  return {
    page: pos.page,
    x: Math.max(0, Math.min(pos.x, pageWidth - width)),
    y: Math.max(0, Math.min(pos.y, pageHeight - height)),
  }
}
