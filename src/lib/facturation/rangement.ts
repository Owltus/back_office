/*
 * RANGEMENT DES LIGNES D'UNE FACTURE À PLUSIEURS IMPUTATIONS (2026-12-17, demande
 * utilisateur : « si une facture a plusieurs imputations, tu dois pouvoir les
 * surligner et les imputer comme il faut »). Logique PURE.
 *
 * Chaque ligne de produit de la facture (`zonesProduits`) est rangée là où la
 * personne a rangé la MÊME ligne chez ce fournisseur : sa mémoire, ce sont les
 * montants qu'elle a CLIQUÉS sur ses factures tamponnées (journal, `lignes`,
 * provenance « clique »). Deux désignations sont la même ligne quand elles
 * partagent au moins `RESSEMBLANCE_MIN` de leurs mots (« pomme gala cat 1 » et
 * « pomme gala cat 2 »).
 *
 * LA MAJORITÉ DÉCIDE (2026-12-17, signalement utilisateur : les jus du Fourgon
 * rangés en Achats PDJ le 10/12 puis cliqués en Food ALC le 16/12, et toutes les
 * factures suivantes en Food ALC) : chaque fois que la ligne a été rangée compte
 * pour une voix ; l'imputation qui en a le plus gagne. À égalité, la ligne n'est
 * PAS rangée (`aTrancher`) et l'écran le dit : une seule facture mal rangée ne
 * se recopie plus sur les suivantes, et ce qu'on tranche ensuite fait la
 * majorité. Corriger la facture fautive (« Corriger cette facture ») retire sa
 * voix.
 *
 * Le rangement s'écrit EXACTEMENT comme des clics (`basculerZone`) : surligné à
 * la couleur de son imputation, montant ajouté, corrigeable d'un clic, appris au
 * tampon comme un clic. Il ne sert qu'à une facture qui a PLUSIEURS imputations :
 * à une seule, le total HT pré-rempli reste (plus sûr qu'une somme de lignes).
 * Ce qui n'est rangé nulle part reste à cliquer, et l'écran le dit
 * (`resteARanger`).
 *
 * Mesuré sur les 59 factures de la prod (banc du 2026-12-17, factures à plusieurs
 * imputations de fournisseurs connus) : 40 % des euros rangés juste, 6 % faux, le
 * reste à cliquer. Les erreurs sont des produits rangés différemment d'une
 * facture à l'autre (pommes au snack puis au petit-déjeuner).
 */

import { codeDe } from '#/lib/facturation/cles.ts'
import { zonesProduits } from '#/lib/facturation/designations.ts'
import { REFUS_DE_SUITE } from '#/lib/facturation/detectV2.ts'
import { totalHtLu } from '#/lib/facturation/imputations.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import { basculerZone } from '#/lib/facturation/zonesMontants.ts'

/** Part des mots en commun (sur tous les mots des deux désignations) à partir de
 *  laquelle deux lignes sont la même. Mesuré : à 0,6, 32 lignes justes pour 8
 *  fausses ; à 0,5, 33 pour 10 ; à 1 (mots identiques), 28 pour 8. */
export const RESSEMBLANCE_MIN = 0.6
/** Factures du fournisseur lues pour sa mémoire, la plus récente d'abord. */
export const FACTURES_MEMOIRE = 40

/** Une ligne cliquée par la personne : les mots de sa désignation, son code. */
export interface LigneMemoire {
  mots: string[]
  code: string
}

interface LigneJournal {
  code?: unknown
  mots?: unknown
  provenance?: unknown
  claire?: unknown
}

/** Mémoire d'un fournisseur depuis ses dernières factures du journal (la plus
 *  récente d'abord) : ses lignes CLIQUÉES, claires, qui ont des mots, au code (jamais la
 *  clé d'une imputation en plus). */
export function memoireLignes(
  recentes: { lignes?: unknown }[],
): LigneMemoire[] {
  const out: LigneMemoire[] = []
  for (const r of recentes) {
    if (!Array.isArray(r.lignes)) continue
    for (const l of r.lignes as LigneJournal[]) {
      // Cliquée ET claire : une désignation douteuse (lignes serrées) peut porter
      // les mots de la ligne voisine.
      if (l.provenance !== 'clique' || l.claire === false) continue
      if (typeof l.code !== 'string') continue
      if (!l.mots || typeof l.mots !== 'object') continue
      const mots = Object.keys(l.mots)
      if (mots.length) out.push({ mots, code: codeDe(l.code) })
    }
  }
  return out
}

/** Part des mots en commun de deux désignations (indice de Jaccard). */
export function ressemblance(a: readonly string[], b: readonly string[]) {
  const sa = new Set(a)
  const sb = new Set(b)
  let communs = 0
  for (const m of sa) if (sb.has(m)) communs++
  const tous = sa.size + sb.size - communs
  return tous ? communs / tous : 0
}

/** Avis de la mémoire sur une ligne : les lignes de la mémoire qui lui
 *  ressemblent le plus (au moins `RESSEMBLANCE_MIN`) votent pour leur code, la
 *  majorité gagne. `code` est `null` sans voix ou à égalité ; `partages` liste alors les
 *  codes à égalité (la ligne a été rangée différemment selon les factures).
 *  `permis` écarte une imputation interdite AVANT le vote. */
export function avisLigne(
  mots: Record<string, number>,
  memoire: readonly LigneMemoire[],
  permis: (code: string) => boolean = () => true,
): { code: string | null; partages: string[] } {
  const cles = Object.keys(mots)
  const voix = new Map<string, number>()
  if (!cles.length) return { code: null, partages: [] }
  // Seules les lignes LES PLUS ressemblantes votent : « pomme gala » ne prend
  // pas la voix de « pomme gala catégorie ».
  const scores = memoire
    .filter((l) => permis(l.code))
    .map((l) => ({ code: l.code, s: ressemblance(cles, l.mots) }))
  const meilleur = Math.max(0, ...scores.map((x) => x.s))
  if (meilleur >= RESSEMBLANCE_MIN)
    for (const x of scores)
      if (x.s >= meilleur - 1e-9) voix.set(x.code, (voix.get(x.code) ?? 0) + 1)
  if (!voix.size) return { code: null, partages: [] }
  const max = Math.max(...voix.values())
  const tete = [...voix].filter(([, n]) => n === max).map(([c]) => c)
  return tete.length === 1
    ? { code: tete[0], partages: [] }
    : { code: null, partages: tete.sort() }
}

/** Code que la mémoire donne à une ligne (majorité des voix), ou `null`. */
export function codeDeLigne(
  mots: Record<string, number>,
  memoire: readonly LigneMemoire[],
): string | null {
  return avisLigne(mots, memoire).code
}

/** Imputations que le rangement peut donner chez ce fournisseur : les mêmes
 *  limites que la détection (une interdiction, `REFUS_DE_SUITE` retraits de
 *  suite) et, quand la personne a fixé une règle, ses imputations seulement. */
export function permisRangement(o: {
  deny?: ReadonlySet<string>
  refusDeSuite?: Record<string, number>
  regle?: ReadonlySet<string>
}): (code: string) => boolean {
  return (code) =>
    !o.deny?.has(code) &&
    (o.refusDeSuite?.[code] ?? 0) < REFUS_DE_SUITE &&
    (!o.regle?.size || o.regle.has(code))
}

export interface Rangement {
  /** Imputations de la facture : celles des lignes rangées (la plus grosse
   *  d'abord), puis celles proposées par la détection s'il reste des lignes. */
  codes: string[]
  montants: Record<string, string>
  choixMontants: Record<string, string>
  /** Montants rangés d'office : clé → imputation reçue. */
  rangees: Record<string, string>
  /** Lignes laissées à ranger parce que le fournisseur les a rangées
   *  différemment selon les factures : clé → imputations à égalité. */
  aTrancher: Record<string, string[]>
}

/**
 * Rangement d'une facture d'après la mémoire de son fournisseur, ou `null` quand
 * il n'y a pas lieu : aucune ligne reconnue, ou une seule imputation au bout du
 * compte (le total HT pré-rempli s'en charge). `permis(code)` écarte une
 * imputation interdite chez ce fournisseur.
 */
export function rangerLignes(
  r: Pick<InvoiceRecord, 'previews'>,
  proposes: readonly string[],
  memoire: readonly LigneMemoire[],
  permis: (code: string) => boolean = () => true,
  /** Ranger même si la facture finit à une seule imputation (la rouvrir dans
   *  l'état appris : ses lignes cliquées resurlignées). */
  uneSuffit = false,
): Rangement | null {
  if (!memoire.length) return null
  const produits = zonesProduits(r)
  const ranges: { cle: string; valeur: number; code: string }[] = []
  const aTrancher: Record<string, string[]> = {}
  for (const { cle, zone } of produits) {
    const avis = avisLigne(zone.designation?.mots ?? {}, memoire, permis)
    if (avis.code) ranges.push({ cle, valeur: zone.valeur, code: avis.code })
    else if (avis.partages.length) aTrancher[cle] = avis.partages
  }
  if (!ranges.length && !Object.keys(aTrancher).length) return null
  const somme = new Map<string, number>()
  for (const x of ranges)
    somme.set(x.code, (somme.get(x.code) ?? 0) + Math.abs(x.valeur))
  const codes = [...somme.keys()].sort(
    (a, b) => somme.get(b)! - somme.get(a)! || a.localeCompare(b),
  )
  // Une ligne à trancher : ses imputations sont prêtes, il reste à cliquer.
  for (const cs of Object.values(aTrancher))
    for (const c of cs) if (!codes.includes(c)) codes.push(c)
  // Des lignes restent : les imputations proposées peuvent les recevoir.
  if (ranges.length < produits.length)
    for (const c of proposes.map(codeDe))
      if (!codes.includes(c) && permis(c)) codes.push(c)
  if (codes.length < (uneSuffit ? 1 : 2)) return null
  let etat = { montants: {} as Record<string, string>, choix: {} }
  for (const x of ranges) etat = basculerZone(etat, x.cle, x.valeur, x.code)
  return {
    codes,
    montants: etat.montants,
    choixMontants: etat.choix,
    rangees: { ...etat.choix },
    aTrancher,
  }
}

const arrondi = (n: number) => Math.round(n * 100) / 100

/**
 * Ce qui manque à une facture à plusieurs imputations, `null` à une imputation
 * ou quand rien ne manque :
 * - `lignes` / `montant` : lignes de produit encore sans imputation ;
 * - `manque` : écart entre le total HT lu et la somme des montants saisis
 *   (une ligne que le lecteur n'a pas su lire, « Port 15,00 », n'est pas une
 *   ligne de produit mais manque quand même). Des montants tapés à la main qui
 *   atteignent le total HT : rien ne manque, quelles que soient les lignes.
 */
export function resteARanger(
  r: Pick<InvoiceRecord, 'previews' | 'codes' | 'choixMontants' | 'montants'>,
): { lignes: number; montant: number; manque: number | null } | null {
  if (r.codes.length < 2) return null
  const total = totalHtLu(r)
  const saisi = r.codes.reduce(
    (s, c) => s + (lireMontant(r.montants?.[c] ?? '') ?? 0),
    0,
  )
  const manque = total === null ? null : arrondi(total - saisi)
  if (manque !== null && manque <= 0.005) return null
  const reste = zonesProduits(r).filter(
    ({ cle }) => r.choixMontants?.[cle] === undefined,
  )
  const montant = arrondi(reste.reduce((s, { zone }) => s + zone.valeur, 0))
  if (!reste.length && manque === null) return null
  return { lignes: reste.length, montant, manque }
}

/** Montants rangés d'office encore à l'imputation qui les a reçus. */
export function rangeesEnPlace(
  r: Pick<InvoiceRecord, 'rangees' | 'choixMontants'>,
): number {
  return Object.entries(r.rangees ?? {}).filter(
    ([cle, code]) => r.choixMontants?.[cle] === code,
  ).length
}
