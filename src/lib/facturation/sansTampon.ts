import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  PDFHexString,
  decodePDFRawStream,
} from 'pdf-lib'

/*
 * TAMPON RETIRÉ D'UN PDF TAMPONNÉ PAR L'APP (2026-12-17, demande utilisateur :
 * corriger une facture mal imputée dont on n'a plus que la version tamponnée).
 *
 * `buildStampedPdf` (stamp.ts) passe par pdf-lib, qui ne touche pas au contenu
 * d'origine d'une page : il l'entoure d'un flux « q » au début et d'un flux « Q »
 * après, puis AJOUTE ses propres flux à la fin (surlignages, puis le tampon dans
 * le calque « Tampon »). Une page tamponnée a donc pour contenu
 * `[q, …contenu d'origine…, Q, …ajouts…]`. Retirer le tampon = garder le contenu
 * d'origine seul, et retirer le calque « Tampon » de la liste des calques.
 *
 * Seulement si le document porte un calque nommé « Tampon » (posé par l'app) ;
 * sinon `null`, le fichier est gardé tel quel. Une page qui n'a pas cette forme
 * est gardée telle quelle. Les fichiers ajoutés (polices, image du dépoli)
 * restent dans le PDF, sans être dessinés.
 *
 * Mesuré sur les 24 factures tamponnées de la décade du 20/12 : le texte lu
 * après retrait est EXACTEMENT celui de la facture d'origine, donc la même
 * empreinte (`hashText`) : la facture est reconnue comme doublon.
 */

export const NOM_CALQUE_TAMPON = 'Tampon'

function nomDe(o: unknown): string | null {
  if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText()
  return null
}

function texteDuFlux(pdf: PDFDocument, ref: unknown): string | null {
  const s = ref instanceof PDFRef ? pdf.context.lookup(ref) : ref
  if (!(s instanceof PDFRawStream)) return null
  try {
    return new TextDecoder('latin1').decode(decodePDFRawStream(s).decode())
  } catch {
    return null
  }
}

/** Calques « Tampon » du document (références). */
function calquesTampon(pdf: PDFDocument): PDFRef[] {
  const props = pdf.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
  const ocgs = props?.lookupMaybe(PDFName.of('OCGs'), PDFArray)
  if (!ocgs) return []
  const out: PDFRef[] = []
  for (const r of ocgs.asArray()) {
    if (!(r instanceof PDFRef)) continue
    const g = pdf.context.lookup(r)
    if (
      g instanceof PDFDict &&
      nomDe(g.get(PDFName.of('Name'))) === NOM_CALQUE_TAMPON
    )
      out.push(r)
  }
  return out
}

/** Retire `refs` d'un tableau PDF (sur place). */
function retirerDe(tab: PDFArray | undefined, refs: readonly PDFRef[]) {
  if (!tab) return
  for (let i = tab.size() - 1; i >= 0; i--) {
    const v = tab.get(i)
    if (v instanceof PDFRef && refs.some((r) => r === v)) tab.remove(i)
  }
}

/** Contenu d'origine d'une page tamponnée, ou `null` si elle n'en a pas la forme. */
function contenuDOrigine(
  pdf: PDFDocument,
  contents: unknown,
): unknown[] | null {
  if (!(contents instanceof PDFArray)) return null
  const flux = contents.asArray()
  if (flux.length < 3 || texteDuFlux(pdf, flux[0])?.trim() !== 'q') return null
  // Le « Q » qui ferme le contenu d'origine : le PREMIER flux réduit à « Q »
  // après lui (un contenu d'origine en plusieurs flux est gardé entier).
  for (let i = 2; i < flux.length; i++) {
    if (texteDuFlux(pdf, flux[i])?.trim() === 'Q')
      return i < flux.length - 1 ? flux.slice(1, i) : null
  }
  return null
}

/** Le PDF sans tampon ni surlignages posés par l'app, ou `null` s'il n'en a pas. */
export async function retirerTampon(
  octets: ArrayBuffer | Uint8Array,
): Promise<Uint8Array | null> {
  let pdf: PDFDocument
  try {
    pdf = await PDFDocument.load(octets, { updateMetadata: false })
  } catch {
    return null // chiffré ou illisible : la lecture normale dira pourquoi
  }
  const calques = calquesTampon(pdf)
  if (!calques.length) return null
  let retire = false
  for (const page of pdf.getPages()) {
    const origine = contenuDOrigine(pdf, page.node.get(PDFName.of('Contents')))
    if (!origine) continue
    page.node.set(
      PDFName.of('Contents'),
      origine.length === 1
        ? (origine[0] as PDFRef)
        : pdf.context.obj(origine as PDFRef[]),
    )
    retire = true
  }
  if (!retire) return null
  const props = pdf.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)
  retirerDe(props?.lookupMaybe(PDFName.of('OCGs'), PDFArray), calques)
  const d = props?.lookupMaybe(PDFName.of('D'), PDFDict)
  for (const cle of ['ON', 'OFF', 'Order'])
    retirerDe(d?.lookupMaybe(PDFName.of(cle), PDFArray), calques)
  return pdf.save()
}

/** Nom du fichier d'origine : « X-tampon.pdf » → « X.pdf ». */
export function nomSansTampon(nom: string): string {
  return nom.replace(/-tampon(?=( [^/\\]*)?\.pdf$)/i, '')
}
