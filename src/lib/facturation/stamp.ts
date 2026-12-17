import {
  BlendMode,
  EncryptedPDFError,
  PDFArray,
  PDFDocument,
  PDFDict,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  StandardFonts,
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib'
import type { PDFFont, PDFRef } from 'pdf-lib'

import { log } from '#/lib/log.ts'

import {
  cheminArrondi,
  STAMP_BORDER,
  STAMP_COLORS,
  STAMP_INNER_BORDER,
  STAMP_INNER_GAP,
  STAMP_INNER_RADIUS,
  STAMP_LINE_GAP,
  STAMP_LINE_H,
  STAMP_PAD,
  STAMP_RADIUS,
  STAMP_VOILE,
  clampStampPosition,
  defaultStampPosition,
  stampBoxSize,
  stampLines,
} from '#/lib/facturation/stampLayout.ts'
import type { StampData, StampPosition } from '#/lib/facturation/types.ts'
import {
  obtenirDepoli,
  rendreDepoli,
  rendreDepoliFichier,
} from '#/lib/facturation/depoli.ts'
import type { ImageDepoli, RenduDepoli } from '#/lib/facturation/depoli.ts'

/*
 * Apposition du « tampon » sur le PDF, en vectoriel, côté navigateur (pdf-lib).
 * La géométrie (dimensions, lignes, position par défaut) vient de stampLayout,
 * partagée avec l'aperçu déplaçable : le cartouche est dessiné exactement là où
 * l'utilisateur l'a posé. Aucune altération du reste du document.
 */

/** Convertit un hex '#rrggbb' en couleur pdf-lib (composantes 0–1). */
function hex(color: string) {
  const n = parseInt(color.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

const COLOR_RGB = {
  red: hex(STAMP_COLORS.red),
  ink: hex(STAMP_COLORS.ink),
  grey: hex(STAMP_COLORS.grey),
}

/** Tronque `text` avec « … » pour tenir dans `maxWidth` à la taille donnée. */
function fit(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text
  let s = text
  while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > maxWidth) {
    s = s.slice(0, -1)
  }
  return s + '…'
}

/** Déclenche le téléchargement d'un PDF (octets) sous le nom donné. */
function download(bytes: Uint8Array, name: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Révocation DIFFÉRÉE : révoquer juste après click() peut annuler le
  // téléchargement avant que le navigateur n'ait lu le blob (Firefox, Safari).
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Message affiché quand le PDF est chiffré (protégé par mot de passe). */
export const ENCRYPTED_PDF_MESSAGE =
  'Ce PDF est protégé par mot de passe : le tampon ne peut pas y être posé. Enregistrez-en une copie non protégée, puis réessayez.'

/**
 * Ajoute l'OCG du tampon aux calques DÉJÀ déclarés par le document, au lieu
 * d'écraser `OCProperties` (ce qui rendait orphelins les calques existants et
 * les faisait disparaître des lecteurs).
 */
function registerOcg(pdf: PDFDocument, ocg: PDFRef): void {
  const key = PDFName.of('OCProperties')
  const existing = pdf.catalog.lookupMaybe(key, PDFDict)
  if (!existing) {
    pdf.catalog.set(
      key,
      pdf.context.obj({
        OCGs: [ocg],
        D: pdf.context.obj({ Order: [ocg], ON: [ocg] }),
      }),
    )
    return
  }
  const ocgs = existing.lookupMaybe(PDFName.of('OCGs'), PDFArray)
  if (ocgs) ocgs.push(ocg)
  else existing.set(PDFName.of('OCGs'), pdf.context.obj([ocg]))
  let d = existing.lookupMaybe(PDFName.of('D'), PDFDict)
  if (!d) {
    d = pdf.context.obj({})
    existing.set(PDFName.of('D'), d)
  }
  // Visible par défaut (même si l'état de base du document est OFF).
  const on = d.lookupMaybe(PDFName.of('ON'), PDFArray)
  if (on) on.push(ocg)
  else d.set(PDFName.of('ON'), pdf.context.obj([ocg]))
  // Order absent = le lecteur liste tous les calques : rien à ajouter.
  d.lookupMaybe(PDFName.of('Order'), PDFArray)?.push(ocg)
}

/** Premier nom `MC<n>` libre dans le dictionnaire `Properties` de la page :
 * une ressource `/MC0` existante n'est jamais écrasée. */
function freePropertyName(properties: PDFDict): PDFName {
  for (let i = 0; ; i++) {
    const name = PDFName.of(`MC${i}`)
    if (!properties.has(name)) return name
  }
}

/** `instanceof EncryptedPDFError` ne suffit pas : pdf-lib est compilé en ES5,
 * où une sous-classe d'`Error` perd son prototype (l'erreur levée n'est alors
 * qu'une `Error`). On reconnaît aussi son message. */
function isEncryptedPdfError(e: unknown): boolean {
  return (
    e instanceof EncryptedPDFError ||
    (e instanceof Error && /PDFDocument\.load`? is encrypted/.test(e.message))
  )
}

async function loadPdf(src: ArrayBuffer | Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(src)
  } catch (e) {
    if (isEncryptedPdfError(e)) throw new Error(ENCRYPTED_PDF_MESSAGE)
    throw e
  }
}

/**
 * Construit les octets du PDF tamponné (première page) — SANS téléchargement,
 * pour être exécutable/testable hors navigateur. `position` = coin haut-gauche du
 * cartouche en points PDF (origine EN HAUT) ; par défaut le coin haut-droit.
 */
/**
 * Les polices standard de pdf-lib (Helvetica) n'encodent que WinAnsi : un emoji
 * ou un idéogramme dans le commentaire faisait lever `WinAnsi cannot encode`
 * et le tamponnage échouait (audit 2026-09-06). On remplace l'inencodable par
 * « ? » plutôt que d'échouer.
 */
function toWinAnsi(text: string): string {
  return text.replace(
    /[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u0152\u0153]/g,
    '?',
  )
}

/** `#rrggbb` → couleur pdf-lib. */
function couleurRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/**
 * Contour aux coins arrondis en opérateurs PDF (espace utilisateur, (x, y) =
 * coin BAS-gauche), pour une découpe. Même courbe que `cheminArrondi` : chaque
 * quadratique (coin) est écrite en cubique exacte (points de contrôle aux 2/3).
 */
export function contourArrondi(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): PDFOperator[] {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  const c = k / 3 // distance coin → point de contrôle d'une quadratique en cubique
  const x1 = x + w
  const y1 = y + h
  return [
    moveTo(x + k, y1),
    lineTo(x1 - k, y1),
    appendBezierCurve(x1 - c, y1, x1, y1 - c, x1, y1 - k),
    lineTo(x1, y + k),
    appendBezierCurve(x1, y + c, x1 - c, y, x1 - k, y),
    lineTo(x + k, y),
    appendBezierCurve(x + c, y, x, y + c, x, y + k),
    lineTo(x, y1 - k),
    appendBezierCurve(x, y1 - c, x + c, y1, x + k, y1),
    closePath(),
  ]
}

/** Réglages de la génération (tests). */
export interface OptionsTampon {
  /** Rendu du dessous flouté ; null = voile seul. Par défaut : pdf.js dans un
   *  navigateur, rien ailleurs (tests sous Node). */
  depoli?: RenduDepoli | null
}

export async function buildStampedPdf(
  src: ArrayBuffer | Uint8Array,
  data: StampData,
  position?: StampPosition | null,
  options: OptionsTampon = {},
): Promise<Uint8Array> {
  const rendu =
    options.depoli !== undefined
      ? options.depoli
      : typeof document !== 'undefined'
        ? rendreDepoli
        : null
  // Copie AVANT toute lecture : le rendu (pdf.js) ne doit jamais voir un
  // tampon que pdf-lib aurait détaché ou modifié.
  const copie = rendu
    ? src instanceof Uint8Array
      ? src.slice()
      : new Uint8Array(src.slice(0))
    : null
  const pdf = await loadPdf(src)
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

  const pages = pdf.getPages()
  const first = pages[0]
  // Position par défaut sur la 1re page ; on borne l'index à une page existante.
  const wanted = position ?? defaultStampPosition(first.getSize().width, data)
  const pageIndex = Math.max(0, Math.min(wanted.page, pages.length - 1))
  const page = pages[pageIndex]
  const { width: pageW, height: pageH } = page.getSize()
  const box = stampBoxSize(data)

  // Position (origine haut-gauche) → coordonnées pdf-lib (origine bas-gauche).
  const topLeft = clampStampPosition(wanted, pageW, pageH, data)
  const x = topLeft.x
  const y = pageH - topLeft.y - box.height

  // Même facteur d'échelle que la boîte, appliqué aux marges/tailles de texte.
  const s = data.scale || 1

  // Dessous flouté du cartouche (rendu pendant la suite ; repli : voile seul).
  const depoli: Promise<ImageDepoli | null> =
    rendu && copie
      ? obtenirDepoli(rendu, copie, pageIndex, {
          x,
          y,
          w: box.width,
          h: box.height,
        })
      : Promise.resolve(null)

  // Montants surlignés (couleur de leur imputation), SOUS le texte : mode « produit »,
  // le blanc du papier prend la couleur, l'encre reste noire. Hors du calque du
  // tampon : ils peuvent être sur une autre page.
  for (const z of data.surlignages ?? []) {
    const p = pages[z.page]
    if (!p) continue
    const hauteur = p.getSize().height
    p.drawRectangle({
      x: z.x - 1,
      y: hauteur - z.y - z.h - 1,
      width: z.w + 2,
      height: z.h + 2,
      color: couleurRgb(z.couleur),
      opacity: 0.6,
      blendMode: BlendMode.Multiply,
    })
  }

  // --- Calque optionnel « Tampon » (OCG) --------------------------------------
  // Le tampon est posé dans une couche de contenu optionnel : un lecteur PDF qui
  // gère les calques (Acrobat…) peut la MASQUER / la retirer sans toucher au reste.
  // pdf-lib n'a pas d'API dédiée → on construit l'OCG à la main puis on enveloppe
  // tout le dessin du tampon dans une séquence marquée `/OC … BDC … EMC`.
  const ocg = pdf.context.register(
    pdf.context.obj({ Type: 'OCG', Name: PDFString.of('Tampon') }),
  )
  registerOcg(pdf, ocg)
  let resources = page.node.Resources()
  if (!resources) {
    resources = pdf.context.obj({})
    page.node.set(PDFName.of('Resources'), resources)
  }
  let properties = resources.lookupMaybe(PDFName.of('Properties'), PDFDict)
  if (!properties) {
    properties = pdf.context.obj({})
    resources.set(PDFName.of('Properties'), properties)
  }
  const propName = freePropertyName(properties)
  properties.set(propName, ocg)
  page.pushOperators(
    PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
      PDFName.of('OC'),
      propName,
    ]),
  )

  // Tampon vectoriel : fond blanc dépoli + double filet rouge (cadre extérieur épais,
  // cadre intérieur fin décalé) + texte rouge (une ligne par code, date à droite).
  // Coins arrondis : même géométrie que l'aperçu HTML (bordure intérieure à la
  // boîte, filet fin en retrait de bordure + écart). Un trait pdf-lib est centré
  // sur son chemin, d'où le décalage d'une demi-épaisseur.
  const bw = STAMP_BORDER * s
  // Dépoli fidèle à l'écran : le dessous flouté, découpé au contour EXTÉRIEUR
  // du cartouche (le `backdrop-filter` de l'aperçu couvre la boîte bordure
  // comprise), puis le voile et le texte par-dessus.
  const flou = await depoli
  if (flou) {
    try {
      const image =
        flou.format === 'png'
          ? await pdf.embedPng(flou.octets)
          : await pdf.embedJpg(flou.octets)
      page.pushOperators(
        pushGraphicsState(),
        ...contourArrondi(x, y, box.width, box.height, STAMP_RADIUS * s),
        clip(),
        endPath(),
      )
      page.drawImage(image, {
        x: flou.pose.x,
        y: flou.pose.y,
        width: flou.pose.w,
        height: flou.pose.h,
      })
      page.pushOperators(popGraphicsState())
    } catch (err) {
      log.warn('facturation', 'image floutée non posée (voile seul)', err)
    }
  }
  page.drawSvgPath(
    cheminArrondi(
      box.width - bw,
      box.height - bw,
      (STAMP_RADIUS - STAMP_BORDER / 2) * s,
    ),
    {
      x: x + bw / 2,
      y: y + box.height - bw / 2,
      color: rgb(1, 1, 1),
      opacity: STAMP_VOILE,
      borderColor: COLOR_RGB.red,
      borderWidth: bw,
    },
  )
  const ib = STAMP_INNER_BORDER * s
  const off = (STAMP_BORDER + STAMP_INNER_GAP) * s + ib / 2
  page.drawSvgPath(
    cheminArrondi(
      box.width - off * 2,
      box.height - off * 2,
      (STAMP_INNER_RADIUS - STAMP_INNER_BORDER / 2) * s,
    ),
    {
      x: x + off,
      y: y + box.height - off,
      borderColor: COLOR_RGB.red,
      borderWidth: ib,
    },
  )
  const innerW = box.width - STAMP_PAD * 2 * s
  // Interligne partagé (STAMP_LINE_H) + prise en compte du filet, comme l'aperçu HTML :
  // chaque ligne occupe un pavé de hauteur `size × interligne`, la baseline au 4/5.
  let top = y + box.height - (STAMP_PAD + STAMP_BORDER) * s
  stampLines(data).forEach((line, i) => {
    const f = line.bold ? bold : font
    const size = line.size * s
    if (i > 0) top -= STAMP_LINE_GAP * s
    const baseline = top - (0.8 + (STAMP_LINE_H - 1) / 2) * size
    // Montant calé à droite : il est toujours entier, le texte de gauche cède la place.
    const droite = line.right ? toWinAnsi(line.right) : ''
    const largeurDroite = droite ? f.widthOfTextAtSize(droite, size) : 0
    // Seul le MONTANT d'une imputation est surligné de sa couleur (sous le texte).
    const fond = line.code ? data.couleurs?.[line.code] : undefined
    if (fond && droite)
      page.drawRectangle({
        x: x + STAMP_PAD * s + innerW - largeurDroite - 2 * s,
        y: top - size * STAMP_LINE_H,
        width: largeurDroite + 4 * s,
        height: size * STAMP_LINE_H,
        color: couleurRgb(fond),
        opacity: 0.6,
        blendMode: BlendMode.Multiply,
      })
    if (droite)
      page.drawText(droite, {
        x: x + STAMP_PAD * s + innerW - largeurDroite,
        y: baseline,
        size,
        font: f,
        color: COLOR_RGB[line.color],
      })
    const place = droite ? innerW - largeurDroite - 6 * s : innerW
    // Deuxième colonne (compte) à la tabulation commune, tronquée avant le montant.
    if (line.col2 && line.tab !== undefined) {
      const xTab = line.tab * s
      const col2 = fit(toWinAnsi(line.col2), f, size, place - xTab)
      page.drawText(col2, {
        x: x + STAMP_PAD * s + xTab,
        y: baseline,
        size,
        font: f,
        color: COLOR_RGB[line.color],
      })
    }
    const placeTexte =
      line.col2 && line.tab !== undefined ? line.tab * s - 2 * s : place
    const txt = fit(toWinAnsi(line.text), f, size, placeTexte)
    const xText =
      line.align === 'right'
        ? x + STAMP_PAD * s + (innerW - f.widthOfTextAtSize(txt, size))
        : x + STAMP_PAD * s
    page.drawText(txt, {
      x: xText,
      y: baseline,
      size,
      font: f,
      color: COLOR_RGB[line.color],
    })
    top -= size * STAMP_LINE_H
  })

  // Ferme le calque optionnel : tout ce qui précède depuis le BDC en fait partie.
  page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent))

  return pdf.save()
}

/**
 * Tamponne la première page du PDF et déclenche son téléchargement (navigateur).
 * `baseName` = nom du fichier source (l'extension .pdf est retirée/rajoutée).
 */
export async function stampAndDownload(
  file: File,
  data: StampData,
  baseName: string,
  position?: StampPosition | null,
): Promise<Uint8Array> {
  const out = await buildStampedPdf(await file.arrayBuffer(), data, position, {
    depoli: typeof document !== 'undefined' ? rendreDepoliFichier(file) : null,
  })
  telechargerTamponne(out, baseName)
  return out
}

/** Télécharge à nouveau un PDF déjà tamponné (mêmes octets, même nom). */
export function telechargerTamponne(bytes: Uint8Array, baseName: string): void {
  const stem = baseName.replace(/\.pdf$/i, '')
  download(bytes, `${stem}-tampon.pdf`)
}
