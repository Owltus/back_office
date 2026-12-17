/*
 * EN-TÊTE D'UNE FACTURE : numéro, date d'émission, total HT, total TTC
 * (2026-12-17, décisions utilisateur). Logique PURE.
 *
 * - Lu dans le XML de la facture électronique quand il y en a un (il fait
 *   foi), sinon PRÉ-REMPLI d'après ce qui est lu sur la page, toujours
 *   corrigeable à la main.
 * - Les quatre sont OBLIGATOIRES avant le tampon.
 * - Le TTC gardé est le total de la facture, même déjà payée (jamais le
 *   « reste à payer »).
 * - Gardés dans le journal et montrés dans l'Historique, jamais sur le tampon.
 * - Quand la somme des imputations ne tombe pas sur le total HT : un
 *   avertissement, jamais un blocage.
 */

import { estAvoir } from '#/lib/facturation/facturX.ts'
import type { FactureXml } from '#/lib/facturation/facturX.ts'
import { totalHtLu } from '#/lib/facturation/imputations.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import type { EnteteVersion } from '#/lib/facturation/versions.ts'
import { termeMontant } from '#/lib/facturation/zonesMontants.ts'

export interface Entete {
  numeroFacture: string
  invoiceDate: string
  totalHt: string
  totalTtc: string
  /** Lu dans le XML de la facture électronique. */
  enteteXml: boolean
  avoir: boolean
}

const TTC = /\bt\s?\.?\s?t\s?\.?\s?c\b|toutes?\s+taxes/i
const TOTAL = /\b(?:total|montant|net)\b/i

/** Total TTC lu sur la page : le plus grand montant désigné « total TTC ». */
export function totalTtcLu(r: Pick<InvoiceRecord, 'previews'>): number | null {
  let meilleur: number | null = null
  for (const p of r.previews)
    for (const z of p.montants ?? []) {
      const t = z.designation?.texte ?? ''
      if (!TTC.test(t) || !TOTAL.test(t) || !Number.isFinite(z.valeur)) continue
      if (meilleur === null || Math.abs(z.valeur) > Math.abs(meilleur))
        meilleur = z.valeur
    }
  return meilleur
}

/** Numéro de facture lu dans le texte : « Facture n° 01051068 », « N° de
 *  facture : FA-12 », « Invoice INV-4250 ». `null` sans certitude. */
export function numeroLu(texte: string): string | null {
  const re =
    /\b(?:facture|invoice|avoir)\s*(?:n\s?[°ºo]\.?|num[ée]ro|no\.?|#)?\s*[:.]?\s*([A-Z0-9][A-Z0-9/_.-]{2,29})\b|\bn\s?[°ºo]\.?\s*(?:de\s+)?(?:facture|pi[eè]ce)\s*[:.]?\s*([A-Z0-9][A-Z0-9/_.-]{2,29})\b/i
  const m = re.exec(texte)
  const n = (m?.[1] ?? m?.[2] ?? '').replace(/[.\-/_]+$/, '')
  // Un vrai numéro porte au moins un chiffre (jamais « Facture Date »).
  return /\d/.test(n) ? n : null
}

const enTexte = (n: number | null) => (n === null ? '' : termeMontant(n))

/** En-tête depuis le XML (il fait foi). */
export function enteteDepuisXml(x: FactureXml): Entete {
  return {
    numeroFacture: x.numero,
    invoiceDate: x.date ?? '',
    totalHt: enTexte(x.ht),
    totalTtc: enTexte(x.ttc),
    enteteXml: true,
    avoir: estAvoir(x.type),
  }
}

/** En-tête pré-rempli d'après la page, faute de XML. */
export function enteteLu(
  r: Pick<InvoiceRecord, 'previews' | 'text'>,
  date: string | null,
): Entete {
  return {
    numeroFacture: numeroLu(r.text ?? '') ?? '',
    invoiceDate: date ?? '',
    totalHt: enTexte(totalHtLu(r)),
    totalTtc: enTexte(totalTtcLu(r)),
    enteteXml: false,
    avoir: false,
  }
}

type AvecEntete = Partial<
  Pick<InvoiceRecord, 'numeroFacture' | 'totalHt' | 'totalTtc'>
> &
  Pick<InvoiceRecord, 'invoiceDate'>

/** Ce qui manque à l'en-tête, dans l'ordre de l'écran. */
export function enteteManquant(r: AvecEntete): string[] {
  const out: string[] = []
  if (!r.numeroFacture?.trim()) out.push('le numéro')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.invoiceDate ?? '')) out.push('la date')
  if (lireMontant(r.totalHt ?? '') === null) out.push('le total HT')
  if (lireMontant(r.totalTtc ?? '') === null) out.push('le total TTC')
  return out
}

/** Phrase de blocage du tampon, ou `null`. */
export function raisonEntete(r: AvecEntete): string | null {
  const m = enteteManquant(r)
  if (!m.length) return null
  const liste =
    m.length === 1 ? m[0] : `${m.slice(0, -1).join(', ')} et ${m.at(-1)}`
  return `Indiquez ${liste} de la facture.`
}

/** Écart entre la somme des imputations et le total HT de l'en-tête (au
 *  centime), `null` quand c'est juste ou qu'on ne peut pas le dire. */
export function ecartAuTotalHt(
  r: AvecEntete & Pick<InvoiceRecord, 'codes'>,
  saisies: Record<string, string>,
): number | null {
  const total = lireMontant(r.totalHt ?? '')
  if (total === null || !r.codes.length) return null
  let somme = 0
  for (const c of r.codes) {
    const m = lireMontant(saisies[c] ?? '')
    if (m === null) return null
    somme += m
  }
  const ecart = Math.round((total - somme) * 100) / 100
  return Math.abs(ecart) < 0.005 ? null : ecart
}

/** En-tête d'une facture déposée : celui du dernier passage au tampon (il a été
 *  vérifié), sinon le XML de la facture électronique, sinon ce qui est lu. */
export function enteteAuDepot(
  passe: EnteteVersion | null,
  xml: FactureXml | null,
  lu: Entete,
): Entete {
  if (passe)
    return {
      numeroFacture: passe.numero,
      invoiceDate: passe.date,
      totalHt: termeMontant(passe.ht),
      totalTtc: termeMontant(passe.ttc),
      enteteXml: passe.xml,
      avoir: xml ? estAvoir(xml.type) : false,
    }
  return xml ? enteteDepuisXml(xml) : lu
}

/** L'en-tête tel qu'il part en base, ou `null` s'il est incomplet. */
export function enteteAEnregistrer(
  r: AvecEntete & Partial<Pick<InvoiceRecord, 'enteteXml'>>,
): EnteteVersion | null {
  if (raisonEntete(r)) return null
  return {
    numero: r.numeroFacture!.trim(),
    date: r.invoiceDate,
    ht: lireMontant(r.totalHt)!,
    ttc: lireMontant(r.totalTtc)!,
    xml: r.enteteXml === true,
  }
}
