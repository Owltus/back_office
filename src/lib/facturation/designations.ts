/*
 * Désignations des montants cliqués et lignes apprises (étape 3 du plan
 * `facturation-apprentissage-par-ligne-2026-12-09`, D3 et D9). Logique PURE.
 *
 * - Chaque montant cliqué porte la désignation lue à côté de lui (étape 2). Une
 *   désignation fausse se corrige (D9) : Alt + clic sur la bonne ligne du PDF la
 *   remplace pour le DERNIER montant cliqué de l'imputation active. Une
 *   correction est claire (c'est une personne qui l'a choisie).
 * - Au tampon, `lignesApprises` rend les lignes du journal : une par montant
 *   cliqué (provenance « clique », mots de sa désignation, claire ou non), une
 *   par montant tapé (« tape », sans mots), et le total pré-rempli d'une facture
 *   à une imputation (« facture », sans mots). Les termes cliqués et tapés se
 *   lisent dans la saisie : les montants cliqués (`choixMontants`) en retirent
 *   chacun un terme de même valeur, ce qui reste a été tapé.
 * - Facture à une imputation : ses autres lignes claires, lues sur le PDF, partent
 *   aussi (`lignesLues`, sans clic).
 */

import { codeDe } from '#/lib/facturation/cles.ts'
import type { LigneApprise } from '#/lib/facturation/cloudService.ts'
import {
  montantPreRempli,
  montantsEffectifs,
  totalHtLu,
} from '#/lib/facturation/imputations.ts'
import type { Boite, LignePdf } from '#/lib/facturation/lignes.ts'
import { union } from '#/lib/facturation/lignes.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import { normalize } from '#/lib/facturation/text.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import { imputationActive } from '#/lib/facturation/zonesMontants.ts'
import type {
  Designation,
  ZoneMontant,
} from '#/lib/facturation/zonesMontants.ts'

type AvecZones = Pick<
  InvoiceRecord,
  'previews' | 'choixMontants' | 'designationsCorrigees'
>

/** Zone d'une clé « page:rang ». */
export function zoneDe(
  previews: InvoiceRecord['previews'],
  cle: string,
): ZoneMontant | undefined {
  const [page, rang] = cle.split(':').map(Number)
  return previews[page]?.montants?.[rang]
}

/** Désignation d'un montant cliqué : la correction si elle existe, sinon celle
 *  lue sur le PDF. */
export function designationDe(
  r: AvecZones,
  cle: string,
): Designation | undefined {
  const corrigee = r.designationsCorrigees?.[cle]
  if (corrigee) return { ...corrigee, claire: true }
  return zoneDe(r.previews, cle)?.designation
}

const contient = (b: Boite, x: number, y: number, marge: number) =>
  x >= b.x - marge &&
  x <= b.x + b.w + marge &&
  y >= b.y - marge &&
  y <= b.y + b.h + marge

const croise = (a: Boite, b: Boite) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/** Ligne du PDF sous le point (points PDF) ; la plus proche verticalement si
 *  plusieurs, `-1` si aucune. */
export function ligneSous(lignes: LignePdf[], x: number, y: number): number {
  let meilleure = -1
  let ecart = Infinity
  lignes.forEach((l, i) => {
    if (!contient(l, x, y, 2)) return
    const e = Math.abs(l.y + l.h / 2 - y)
    if (e < ecart) {
      ecart = e
      meilleure = i
    }
  })
  return meilleure
}

/** Dernier montant cliqué pour `code` (ordre des clics). */
export function dernierChoix(
  choix: Record<string, string> | undefined,
  code: string,
): string | null {
  const cles = Object.entries(choix ?? {})
    .filter(([, c]) => c === code)
    .map(([cle]) => cle)
  return cles.at(-1) ?? null
}

/**
 * Alt + clic au point (x, y) de la page `page` : nouvelle table des
 * désignations corrigées, ou `null` quand le clic ne corrige rien (pas
 * d'imputation active, aucun montant cliqué pour elle sur cette page, pas de
 * ligne sous le clic, ligne déjà désignation d'un montant cliqué).
 */
export function corrigerDesignation(
  r: AvecZones & Pick<InvoiceRecord, 'codes' | 'imputationActive'>,
  page: number,
  x: number,
  y: number,
): NonNullable<InvoiceRecord['designationsCorrigees']> | null {
  const code = imputationActive(r)
  if (!code) return null
  const cle = dernierChoix(r.choixMontants, code)
  if (!cle || Number(cle.split(':')[0]) !== page) return null
  const pg = r.previews[page]
  const lignes = pg.lignes ?? []
  const i = ligneSous(lignes, x, y)
  if (i < 0) return null
  const ligne = lignes[i]
  // Déjà la désignation d'un montant cliqué de cette page : rien à corriger.
  for (const k of Object.keys(r.choixMontants ?? {})) {
    if (Number(k.split(':')[0]) !== page) continue
    const d = designationDe(r, k)
    if (d && croise(d.boite, ligne)) return null
  }
  // Les montants de la ligne ne font pas partie de la désignation.
  const montants = pg.montants ?? []
  const mots = ligne.mots.filter((m) => !montants.some((z) => croise(z, m)))
  if (!mots.length) return null
  const texte = mots.map((m) => m.texte).join(' ')
  return {
    ...(r.designationsCorrigees ?? {}),
    [cle]: { texte, mots: countTokens(texte), boite: union(mots) },
  }
}

const centimes = (n: number) => Math.round(n * 100)

/**
 * Désignation d'un récapitulatif (total, TVA, acompte, reste à payer) : jamais
 * une ligne de la facture, même quand le lecteur la dit claire.
 */
const RECAPITULATIF =
  /\b(?:sous[\s-]?)?total\b|\bt\.?v\.?a\b|\bt\.?t\.?c\b|\bhors\s+taxes?\b|\b(?:net|reste)\s+a\s+payer\b|\bacompte\b|\bsolde\b|\bescompte\b/

/**
 * MENTION LÉGALE (banc réel du 2026-12-17) : « SAS au capital de 13 467 € »,
 * « société par actions simplifiée », « conformément aux dispositions
 * applicables », l'indemnité de 40 € pour frais de recouvrement. Le lecteur les
 * dit claires et leur trouve un montant ; apprises comme un produit, leurs mots
 * restants (« simpli », « applicable ») faisaient proposer l'imputation à
 * d'autres fournisseurs (location de mobilier chez un fournisseur alimentaire).
 */
const MENTION_LEGALE =
  /\bcapital\b|\bactions?\s+simplif|\bsoci[eé]t[eé]\b|\bs\.?a\.?s\.?u?\b|\bsarl\b|\brcs\b|\bsir[eè]n|\bsiret\b|\bconform[eé]ment\b|\bdispositions?\b|\bapplicables?\b|\bindemnit[eé]\b|\brecouvrement\b|\bp[eé]nalit[eé]s?\b|\bint[eé]r[eê]ts?\b|\bconditions?\s+g[eé]n[eé]rales\b/

/** Bornes de la base (`learn_document_v2`) : 500 lignes, 10 000 mots en tout. */
const LIGNES_LUES_MAX = 300
const MOTS_LUS_MAX = 8000

/**
 * Facture à UNE imputation (2026-12-09, départ à zéro, `11-depart-a-zero.md`) :
 * toutes ses lignes portent cette imputation. Les désignations CLAIRES des
 * montants lus sur le PDF, hors montants cliqués et hors récapitulatifs, sont
 * donc apprises à la ligne sans aucun clic (provenance « facture »). Avant, une
 * telle facture n'apprenait que son texte entier à moitié (en-tête, adresses,
 * conditions de paiement compris) : au banc, 70 % de factures justes et 100
 * imputations en trop, contre 80 % et 9 avec ses lignes. Plusieurs imputations :
 * rien (on ne sait pas à laquelle va une ligne non cliquée).
 */
function lignesLues(
  r: AvecZones & Pick<InvoiceRecord, 'codes'>,
  dejaMots: number,
): LigneApprise[] {
  if (r.codes.length !== 1) return []
  const code = codeDe(r.codes[0])
  const out: LigneApprise[] = []
  let mots = dejaMots
  for (const { cle, zone: z } of zonesProduits(r)) {
    if (r.choixMontants?.[cle] !== undefined) continue
    const d = z.designation!
    const n = Object.keys(d.mots).length
    if (!n || out.length >= LIGNES_LUES_MAX || mots + n > MOTS_LUS_MAX) continue
    mots += n
    out.push({
      code,
      montant: z.valeur,
      mots: d.mots,
      claire: true,
      provenance: 'facture',
    })
  }
  return out
}

/**
 * Lignes de PRODUIT d'une facture, dans l'ordre de lecture : un montant dont la
 * désignation lue est claire, qui n'est ni un récapitulatif (total, TVA) ni une
 * mention légale, et qui ne dépasse pas le total HT. Seules elles s'apprennent
 * sans clic (`lignesLues`) et se rangent d'office (`rangement.ts`).
 */
export function zonesProduits(
  r: Pick<InvoiceRecord, 'previews'>,
): { cle: string; zone: ZoneMontant }[] {
  // Une ligne de produit ne dépasse jamais le total HT de la facture.
  const plafond = totalHtLu(r)
  const out: { cle: string; zone: ZoneMontant }[] = []
  r.previews.forEach((p, page) =>
    (p.montants ?? []).forEach((z, rang) => {
      const d = z.designation
      if (!d?.claire) return
      const texte = normalize(d.texte)
      if (RECAPITULATIF.test(texte) || MENTION_LEGALE.test(texte)) return
      if (plafond !== null && Math.abs(z.valeur) > Math.abs(plafond) + 0.005)
        return
      out.push({ cle: `${page}:${rang}`, zone: z })
    }),
  )
  return out
}

/**
 * Lignes du journal au tampon (étape 8 : `learnInvoiceDocumentV2`), une par
 * terme de montant, imputation par imputation, puis, pour une facture à une
 * imputation, les lignes lues sans clic (`lignesLues`).
 */
export function lignesApprises(
  r: AvecZones & Pick<InvoiceRecord, 'codes' | 'montants' | 'detection'>,
): LigneApprise[] {
  const saisies = montantsEffectifs(r)
  const pre = montantPreRempli(r)
  const out: LigneApprise[] = []
  for (const code of r.codes) {
    // Facture à une imputation, total pré-rempli (D2) : pas une ligne cliquée.
    if (pre !== null) {
      out.push({
        // La ligne apprend le CODE, jamais la clé d'une imputation en plus.
        code: codeDe(code),
        montant: lireMontant(pre),
        mots: {},
        claire: false,
        provenance: 'facture',
      })
      continue
    }
    const termes = (saisies[code] ?? '')
      .split('+')
      .map((t) => lireMontant(t))
      .filter((n): n is number => n !== null)
    for (const [cle, c] of Object.entries(r.choixMontants ?? {})) {
      if (c !== code) continue
      const z = zoneDe(r.previews, cle)
      if (!z) continue
      // Un montant cliqué puis effacé de la saisie à la main ne compte plus.
      const i = termes.findIndex((t) => centimes(t) === centimes(z.valeur))
      if (i < 0) continue
      termes.splice(i, 1)
      const d = designationDe(r, cle)
      out.push({
        // La ligne apprend le CODE, jamais la clé d'une imputation en plus.
        code: codeDe(code),
        montant: z.valeur,
        mots: d?.mots ?? {},
        claire: d?.claire ?? false,
        provenance: 'clique',
      })
    }
    for (const t of termes)
      out.push({
        // La ligne apprend le CODE, jamais la clé d'une imputation en plus.
        code: codeDe(code),
        montant: t,
        mots: {},
        claire: false,
        provenance: 'tape',
      })
  }
  const deja = out.reduce((s, l) => s + Object.keys(l.mots).length, 0)
  return [...out, ...lignesLues(r, deja)]
}
