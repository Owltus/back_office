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

import { datesLues } from '#/lib/facturation/datesLues.ts'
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
  /** Facultative : jamais un blocage du tampon. */
  dateEcheance: string
  totalHt: string
  totalTtc: string
  /** Ce que dit le XML de la facture électronique (gardé même quand une case
   *  est retouchée), `null` sans XML. */
  enteteXmlOrigine: EnteteXmlOrigine | null
  avoir: boolean
}

/** Les quatre valeurs telles que le XML les donne. */
export interface EnteteXmlOrigine {
  numeroFacture: string
  invoiceDate: string
  totalHt: string
  totalTtc: string
}

export type ChampEntete = keyof EnteteXmlOrigine

/**
 * Saisie d'un total en euros : chiffres seuls, une virgule (le point devient
 * une virgule), deux décimales au plus, un signe moins en tête (avoir). Tout
 * autre caractère (lettres, €, espaces, « + ») est retiré à la frappe.
 */
export function saisieEuros(v: string): string {
  const neg = /^\s*-/.test(v)
  const s = v.replace(/\./g, ',').replace(/[^0-9,]/g, '')
  const i = s.indexOf(',')
  const ent = (i < 0 ? s : s.slice(0, i)).slice(0, 12)
  const dec =
    i < 0
      ? null
      : s
          .slice(i + 1)
          .replace(/,/g, '')
          .slice(0, 2)
  return `${neg ? '-' : ''}${ent}${dec === null ? '' : `,${dec}`}`
}

/** Une saisie en euros mise au propre à la sortie du champ (« 309,4 » →
 *  « 309,40 »), inchangée si elle est illisible ou vide. */
export function euroPropre(v: string): string {
  const n = lireMontant(v)
  return n === null ? v : termeMontant(n)
}

const egal = (c: ChampEntete, a: string, b: string) =>
  c === 'totalHt' || c === 'totalTtc'
    ? lireMontant(a) !== null && lireMontant(a) === lireMontant(b)
    : a.trim() === b.trim()

/** D'où vient la valeur d'une case : `xml` (celle de la facture électronique),
 *  `modifie` (retouchée, le XML dit autre chose), `null` (pas de XML). */
export function sourceChamp(
  r: Partial<Pick<InvoiceRecord, ChampEntete | 'enteteXmlOrigine'>>,
  c: ChampEntete,
): 'xml' | 'modifie' | null {
  const o = r.enteteXmlOrigine
  if (!o || !o[c]) return null
  return egal(c, r[c] ?? '', o[c]) ? 'xml' : 'modifie'
}

const TTC = /\bt\s?\.?\s?t\s?\.?\s?c\b|toutes?\s+taxes/i
const TOTAL = /\b(?:total|montant|net)\b/i

const A_PAYER = /\bnet\s+(?:a|à)\s+payer\b/i

/** Total TTC lu sur la page : le plus grand montant désigné « total TTC » ;
 *  sans aucun, le « net à payer » (des fournisseurs n'écrivent que lui,
 *  relevé sur les factures réelles du 20/12). */
export function totalTtcLu(r: Pick<InvoiceRecord, 'previews'>): number | null {
  const plusGrand = (garde: (t: string) => boolean): number | null => {
    let meilleur: number | null = null
    for (const p of r.previews)
      for (const z of p.montants ?? []) {
        const t = z.designation?.texte ?? ''
        if (!garde(t) || !Number.isFinite(z.valeur)) continue
        if (meilleur === null || Math.abs(z.valeur) > Math.abs(meilleur))
          meilleur = z.valeur
      }
    return meilleur
  }
  return (
    plusGrand((t) => TTC.test(t) && TOTAL.test(t)) ??
    plusGrand((t) => A_PAYER.test(t))
  )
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

/** Un mot cliqué sur la page, en numéro de facture : sans la ponctuation qui
 *  l'entoure (« n°12-3 : » → « 12-3 »), et sans « n° » collé devant. */
export function numeroDuMot(mot: string): string {
  return mot
    .trim()
    .replace(/^n\s?[°º]\s*/i, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .slice(0, 80)
}

const enTexte = (n: number | null) => (n === null ? '' : termeMontant(n))

/** En-tête depuis le XML (il fait foi). */
export function enteteDepuisXml(x: FactureXml): Entete {
  return {
    numeroFacture: x.numero,
    invoiceDate: x.date ?? '',
    dateEcheance: x.echeance ?? '',
    totalHt: enTexte(x.ht),
    totalTtc: enTexte(x.ttc),
    enteteXmlOrigine: origineXml(x),
    avoir: estAvoir(x.type),
  }
}

function origineXml(x: FactureXml): EnteteXmlOrigine {
  return {
    numeroFacture: x.numero,
    invoiceDate: x.date ?? '',
    totalHt: enTexte(x.ht),
    totalTtc: enTexte(x.ttc),
  }
}

/** En-tête pré-rempli d'après la page, faute de XML : dates lues par
 *  `datesLues` (tous formats, désignées par leur libellé). */
export function enteteLu(r: Pick<InvoiceRecord, 'previews' | 'text'>): Entete {
  const dates = datesLues(r.text ?? '')
  return {
    numeroFacture: numeroLu(r.text ?? '') ?? '',
    invoiceDate: dates.emission ?? '',
    dateEcheance: dates.echeance ?? '',
    totalHt: enTexte(totalHtLu(r)),
    totalTtc: enTexte(totalTtcLu(r)),
    enteteXmlOrigine: null,
    avoir: false,
  }
}

type AvecEntete = Partial<
  Pick<InvoiceRecord, 'numeroFacture' | 'totalHt' | 'totalTtc' | 'dateEcheance'>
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
  // L'échéance, facultative, se complète de la source suivante quand la
  // première ne l'a pas (une version d'avant cette lecture, un XML sans elle).
  const echeance = passe?.echeance || xml?.echeance || lu.dateEcheance || ''
  if (passe)
    return {
      numeroFacture: passe.numero,
      invoiceDate: passe.date,
      dateEcheance: echeance,
      totalHt: termeMontant(passe.ht),
      totalTtc: termeMontant(passe.ttc),
      enteteXmlOrigine: xml ? origineXml(xml) : null,
      avoir: xml ? estAvoir(xml.type) : false,
    }
  return xml ? { ...enteteDepuisXml(xml), dateEcheance: echeance } : lu
}

/** L'en-tête tel qu'il part en base, ou `null` s'il est incomplet. */
export function enteteAEnregistrer(
  r: AvecEntete & Partial<Pick<InvoiceRecord, 'enteteXmlOrigine'>>,
): EnteteVersion | null {
  if (raisonEntete(r)) return null
  return {
    numero: r.numeroFacture!.trim(),
    date: r.invoiceDate,
    ht: lireMontant(r.totalHt)!,
    ttc: lireMontant(r.totalTtc)!,
    ...(/^\d{4}-\d{2}-\d{2}$/.test(r.dateEcheance ?? '') && {
      echeance: r.dateEcheance,
    }),
    // « Lu dans la facture électronique » : les quatre valeurs sont celles du XML.
    xml: CHAMPS.every((c) => sourceChamp(r, c) === 'xml'),
  }
}

const CHAMPS: ChampEntete[] = [
  'numeroFacture',
  'invoiceDate',
  'totalHt',
  'totalTtc',
]
