/*
 * Pièce jointe XML d'une facture électronique (Factur-X), lue dans le PDF avec
 * pdf-lib. Le PDF n'est jamais modifié ici.
 */

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib'

import {
  choisirPieceXml,
  decoderXml,
  lireFactureXml,
} from '#/lib/facturation/facturX.ts'
import type { FactureXml } from '#/lib/facturation/facturX.ts'

/** Pièces jointes du document : nom → contenu. */
function piecesJointes(doc: PDFDocument): Map<string, PDFRawStream> {
  const out = new Map<string, PDFRawStream>()
  const racine = doc.catalog
    .lookupMaybe(PDFName.of('Names'), PDFDict)
    ?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
  const parcourir = (n: PDFDict | undefined, profondeur: number) => {
    if (!n || profondeur > 8) return
    const noms = n.lookupMaybe(PDFName.of('Names'), PDFArray)
    if (noms)
      for (let i = 0; i + 1 < noms.size(); i += 2) {
        const nom = noms.lookup(i)
        const spec = noms.lookup(i + 1)
        if (
          !(nom instanceof PDFString || nom instanceof PDFHexString) ||
          !(spec instanceof PDFDict)
        )
          continue
        const flux = spec
          .lookupMaybe(PDFName.of('EF'), PDFDict)
          ?.lookup(PDFName.of('F'))
        if (flux instanceof PDFRawStream) out.set(nom.decodeText(), flux)
      }
    const enfants = n.lookupMaybe(PDFName.of('Kids'), PDFArray)
    if (enfants)
      for (let i = 0; i < enfants.size(); i++) {
        const k = enfants.lookup(i)
        if (k instanceof PDFDict) parcourir(k, profondeur + 1)
      }
  }
  parcourir(racine, 0)
  return out
}

/** Le texte du XML de la facture électronique joint au PDF, ou `null` (pas de
 *  XML, PDF illisible ou chiffré). Ne lève jamais. */
export async function lireXmlPdf(
  octets: ArrayBuffer | Uint8Array,
): Promise<string | null> {
  try {
    const doc = await PDFDocument.load(octets, {
      ignoreEncryption: true,
      updateMetadata: false,
    })
    const pieces = piecesJointes(doc)
    const nom = choisirPieceXml([...pieces.keys()])
    if (!nom) return null
    return decoderXml(decodePDFRawStream(pieces.get(nom)!).decode())
  } catch {
    return null
  }
}

/** La facture électronique portée par le PDF, ou `null`. Ne lève jamais. */
export async function lireFacturXPdf(
  octets: ArrayBuffer | Uint8Array,
): Promise<FactureXml | null> {
  const xml = await lireXmlPdf(octets)
  return xml === null ? null : lireFactureXml(xml)
}
