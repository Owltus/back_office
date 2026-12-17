/*
 * Imputations d'une facture : montant obligatoire, pré-remplissage et couleurs
 * (étape 3 du plan `facturation-apprentissage-par-ligne-2026-12-09`). Logique PURE.
 *
 * - D2 : une facture à UNE imputation reçoit d'office le total HT lu sur la
 *   facture (zone désignée HT, jamais TTC), tant que rien n'a été saisi pour elle. Le pré-remplissage n'est pas
 *   écrit dans la facture : il se calcule (`montantsEffectifs`). Un second code
 *   ajouté le fait disparaître, aucun montant faux ne reste derrière.
 * - Couleurs stables : chaque code reçoit un rang de couleur à son arrivée et le
 *   garde tant qu'il est retenu. Retirer une imputation ne change plus la couleur
 *   des autres, ni à l'écran ni dans le PDF tamponné.
 * - Retirer une imputation retire aussi ses montants, ses montants cliqués et les
 *   désignations corrigées de ceux-ci (`accorderAuxCodes`, appliqué par le store).
 */

import { lireMontant } from '#/lib/facturation/montant.ts'
import { cleZone, termeMontant } from '#/lib/facturation/zonesMontants.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

/** Désignation d'un total hors taxes : « Total HT », « Montant H.T. », « Net HT ». */
const TOTAL_HT =
  /\b(?:total|montant|net)\b[^\d]*\bh\s?\.?\s?t\b\.?|\bhors\s+taxes?\b/i
const TTC = /\bt\s?\.?\s?t\s?\.?\s?c\b/i
/** Une ligne d'en-têtes « Montant HT · TVA · Net à payer » (relevée sur des
 *  factures réelles) : son montant est le net à payer, jamais le total HT.
 *  « Net HT à payer », sans TVA entre les deux, reste un total HT. */
const A_PAYER = /\bh\s?\.?\s?t\b.*\btva\b.*\s(?:a|à)\s+payer\b/i

/**
 * Total HT lu sur la facture : un montant dont la désignation dit « total HT »
 * (jamais TTC). Le plus grand ; sur un avoir (que des totaux négatifs), celui de
 * plus grande valeur absolue, signe gardé. Aucun repli sur le total repéré dans le
 * texte (`hints.amount`) : c'est le plus gros montant de la facture, souvent le
 * TTC. Sans total HT désigné, rien n'est pré-rempli : l'utilisateur clique.
 */
export function zoneTotalHt(
  r: Pick<InvoiceRecord, 'previews'>,
): { cle: string; valeur: number } | null {
  let positif: { cle: string; valeur: number } | null = null
  let negatif: { cle: string; valeur: number } | null = null
  r.previews.forEach((p, i) => {
    ;(p.montants ?? []).forEach((z, j) => {
      const t = z.designation?.texte ?? ''
      if (!TOTAL_HT.test(t) || TTC.test(t) || A_PAYER.test(t)) return
      if (!Number.isFinite(z.valeur) || z.valeur === 0) return
      const zone = { cle: cleZone(i, j), valeur: z.valeur }
      if (z.valeur > 0) {
        if (positif === null || z.valeur > positif.valeur) positif = zone
      } else if (negatif === null || z.valeur < negatif.valeur) negatif = zone
    })
  })
  return positif ?? negatif
}

export function totalHtLu(r: Pick<InvoiceRecord, 'previews'>): number | null {
  return zoneTotalHt(r)?.valeur ?? null
}

type AvecMontants = Pick<InvoiceRecord, 'codes' | 'montants' | 'previews'>

/** Montant pré-rempli (D2) : une seule imputation, rien saisi pour elle, et un
 *  total HT lu. `null` sinon. */
export function montantPreRempli(r: AvecMontants): string | null {
  if (r.codes.length !== 1) return null
  if (r.montants?.[r.codes[0]] !== undefined) return null
  const n = totalHtLu(r)
  return n === null ? null : termeMontant(n)
}

/** Zone du montant pré-rempli (D2), pour la surligner comme un montant cliqué :
 *  sa clé et le code qui la reçoit. `null` sans pré-remplissage. */
export function zonePreRemplie(
  r: AvecMontants,
): { cle: string; code: string } | null {
  if (montantPreRempli(r) === null) return null
  const z = zoneTotalHt(r)
  return z ? { cle: z.cle, code: r.codes[0] } : null
}

/** Montants surlignés d'une facture : ceux cliqués, plus le total HT
 *  pré-rempli (D2). UNE source pour l'aperçu et le PDF tamponné, pour que la
 *  couleur du tampon renvoie toujours à une valeur surlignée sur la facture. */
export function choixAffiches(
  r: AvecMontants & Pick<InvoiceRecord, 'choixMontants'>,
): Record<string, string> {
  const pre = zonePreRemplie(r)
  return pre
    ? { ...r.choixMontants, [pre.cle]: pre.code }
    : { ...r.choixMontants }
}

/** Saisies de montant telles qu'elles valent pour le tampon : celles de la
 *  facture, plus le pré-remplissage D2. */
export function montantsEffectifs(r: AvecMontants): Record<string, string> {
  const pre = montantPreRempli(r)
  const out = { ...(r.montants ?? {}) }
  if (pre !== null) out[r.codes[0]] = pre
  return out
}

/** Rang de couleur de chaque code retenu : un code déjà là garde le sien, un
 *  nouveau prend le plus petit rang libre (dans l'ordre de la liste). */
export function attribuerCouleurs(
  codes: string[],
  avant: Record<string, number> | undefined,
): Record<string, number> {
  const out: Record<string, number> = {}
  const pris = new Set<number>()
  for (const c of codes) {
    const r: number | undefined = avant?.[c]
    if (r !== undefined && !pris.has(r)) {
      out[c] = r
      pris.add(r)
    }
  }
  for (const c of codes) {
    if (Object.hasOwn(out, c)) continue
    // Au-delà de huit imputations, les couleurs se répètent (rang modulo 8,
    // voir `couleurImputation`).
    let r = 0
    while (pris.has(r)) r++
    out[c] = r
    pris.add(r)
  }
  return out
}

const garder = <T>(
  o: Record<string, T> | undefined,
  ok: (cle: string, v: T) => boolean,
): Record<string, T> | undefined =>
  o && Object.fromEntries(Object.entries(o).filter(([k, v]) => ok(k, v)))

/**
 * Remet la facture d'accord avec ses codes : couleurs posées, et plus rien
 * d'une imputation retirée (montant, montants cliqués, désignations corrigées,
 * refus d'un code de nouveau retenu). Appliqué par le store à chaque changement
 * des codes ou des montants cliqués.
 */
export function accorderAuxCodes(r: InvoiceRecord): Partial<InvoiceRecord> {
  const retenu = new Set(r.codes)
  const choixMontants = garder(r.choixMontants, (_, code) => retenu.has(code))
  const out: Partial<InvoiceRecord> = {
    couleursCodes: attribuerCouleurs(r.codes, r.couleursCodes),
  }
  if (r.montants) out.montants = garder(r.montants, (c) => retenu.has(c))
  if (choixMontants) out.choixMontants = choixMontants
  if (r.designationsCorrigees)
    out.designationsCorrigees = garder(
      r.designationsCorrigees,
      (cle) => choixMontants?.[cle] !== undefined,
    )
  if (r.refuses) out.refuses = r.refuses.filter((c) => !retenu.has(c))
  return out
}

/**
 * UNE SOMME, UNE IMPUTATION (2026-12-17, demande utilisateur : « interdire
 * qu'une ligne, une somme, soit sélectionnée à deux endroits en même temps »).
 * Une zone cliquée ne va déjà qu'à une imputation (`choixMontants`) ; une
 * somme peut encore compter deux fois quand elle est TAPÉE (ou reprise d'un
 * apprentissage) dans une imputation alors que sa ligne est cliquée dans une
 * autre. Une valeur est en double quand elle apparaît, tapée et cliquée, plus
 * de fois que la facture ne la porte : deux produits à 6,20 € cliqués dans deux
 * imputations restent permis. Le total HT tapé dans une imputation alors
 * qu'une autre a un montant compte aussi toutes les lignes deux fois.
 */
export function sommesEnDouble(
  r: Pick<InvoiceRecord, 'codes' | 'montants' | 'previews'> &
    Partial<Pick<InvoiceRecord, 'choixMontants'>>,
): { valeur: number; codes: string[] }[] {
  if (r.codes.length < 2) return []
  const cent = (n: number) => Math.round(n * 100)
  const zones = new Map<number, number>()
  const valeurDe = new Map<string, number>()
  r.previews.forEach((p, page) =>
    (p.montants ?? []).forEach((z, rang) => {
      zones.set(cent(z.valeur), (zones.get(cent(z.valeur)) ?? 0) + 1)
      valeurDe.set(cleZone(page, rang), z.valeur)
    }),
  )
  // Occurrences de chaque valeur : clics, puis termes tapés (ceux qu'aucun clic
  // de la même imputation n'explique).
  const vu = new Map<number, Set<string>>()
  const compte = new Map<number, number>()
  const noter = (v: number, code: string) => {
    compte.set(cent(v), (compte.get(cent(v)) ?? 0) + 1)
    vu.set(cent(v), (vu.get(cent(v)) ?? new Set()).add(code))
  }
  const tapes: Record<string, number[]> = {}
  for (const c of r.codes) {
    const termes = (r.montants?.[c] ?? '')
      .split('+')
      .map((t) => lireMontant(t.trim()))
      .filter((n): n is number => n !== null)
    for (const [cle, code] of Object.entries(r.choixMontants ?? {})) {
      if (code !== c) continue
      const v = valeurDe.get(cle)
      if (v === undefined) continue
      noter(v, c)
      const i = termes.findIndex((t) => cent(t) === cent(v))
      if (i >= 0) termes.splice(i, 1)
    }
    tapes[c] = termes
    for (const t of termes) noter(t, c)
  }
  const out: { valeur: number; codes: string[] }[] = []
  for (const [v, n] of compte) {
    const surFacture = zones.get(v) ?? 0
    const codes = [...(vu.get(v) ?? [])]
    if (surFacture > 0 && n > surFacture) out.push({ valeur: v / 100, codes })
  }
  // Le total HT tapé dans une imputation, et une autre qui a un montant.
  const total = totalHtLu(r)
  if (total !== null && cent(total) !== 0)
    for (const c of r.codes)
      if (tapes[c]?.some((t) => cent(t) === cent(total))) {
        const autres = r.codes.filter(
          (o) => o !== c && (lireMontant(r.montants?.[o] ?? '') ?? 0) !== 0,
        )
        if (autres.length && !out.some((x) => cent(x.valeur) === cent(total)))
          out.push({ valeur: total, codes: [c, ...autres] })
      }
  return out
}
