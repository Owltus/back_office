/*
 * RECHERCHE DANS L'HISTORIQUE DES FACTURES (2026-12-17, demande utilisateur :
 * « une barre de recherche où on puisse marquer un émetteur, un numéro de
 * facture, un code d'imputation, enfin toutes les informations »). Logique
 * PURE : les libellés sont donnés par l'appelant.
 *
 * Une facture est trouvée quand CHAQUE mot tapé se retrouve quelque part
 * (« lavandieres 6061 » : les deux) :
 *  - dans son texte : fournisseur, fichier, numéro de facture, dates (« 10/12 »,
 *    « décembre 2026 »), codes et libellés d'imputation, comptes et leurs noms,
 *    mots des produits appris ;
 *    (un nombre seulement en début de mot : « 63 » ne trouve pas 606300) ;
 *  - ou, pour un montant tapé (« 52,50 », « 52.5 », « 1 234 »), égal à l'un de
 *    ses montants (imputations, total, total HT et TTC, lignes) ;
 *  - ou, pour un numéro, à la ponctuation et aux zéros de tête près
 *    (« 2631301 23221 » trouve « 2631301-23221 »).
 * Majuscules et accents ne comptent pas.
 */

import { normaliserNumero } from '#/lib/facturation/doublonNumero.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import { clesDuJournal, codeDe } from '#/lib/facturation/cles.ts'
import type { EnteteVersion } from '#/lib/facturation/versions.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'

/** Ce que l'écran sait d'une facture, pour la retrouver. */
export interface FicheHistorique {
  entree: JournalEntry
  /** Nom affiché du fournisseur. */
  emetteur: string
  /** En-tête de la dernière version (numéro, date, totaux), s'il est connu. */
  entete?: Pick<EnteteVersion, 'numero' | 'date' | 'ht' | 'ttc'> | null
}

/** Libellés à chercher avec les codes et les comptes. */
export interface Libelles {
  imputation: (code: string) => string
  compte: (compte: string) => string
}

/** Minuscules, sans accents, espaces simples. */
export function plat(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const MOIS = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  month: 'long',
  year: 'numeric',
})
const JOUR = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** « 10/12/2026 décembre 2026 » d'une date ISO (instant ou jour). */
function dates(iso: string | undefined | null): string {
  if (!iso) return ''
  // Un jour seul (« 2026-12-10 ») se lit à midi : jamais la veille.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${JOUR.format(d)} ${MOIS.format(d)}`
}

/** Tout le texte où chercher une facture, à plat. */
export function texteDe(f: FicheHistorique, l: Libelles): string {
  const e = f.entree
  const cles = clesDuJournal(e)
  const comptes = cles.map((c) => e.comptes?.[c] ?? '').filter(Boolean)
  const parts = [
    f.emetteur,
    e.nomFichier ?? '',
    f.entete?.numero ?? '',
    dates(f.entete?.date),
    dates(e.learnedAt),
    ...cles.map(codeDe),
    ...cles.map((c) => l.imputation(c)),
    ...comptes,
    ...comptes.map(l.compte),
    ...(e.lignes ?? []).flatMap((li) => Object.keys(li.mots)),
  ]
  return ` ${plat(parts.join(' '))} `
}

/** Les montants d'une facture, au centime. */
export function montantsDe(f: FicheHistorique): number[] {
  const e = f.entree
  const parImputation = clesDuJournal(e)
    .map((c) => e.montants?.[c])
    .filter((n): n is number => typeof n === 'number')
  const total = parImputation.reduce((a, b) => a + b, 0)
  const out = [
    ...parImputation,
    ...(parImputation.length > 1 ? [total] : []),
    f.entete?.ht,
    f.entete?.ttc,
    ...(e.lignes ?? []).map((li) => li.montant),
  ]
  return out
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    .map((n) => Math.round(n * 100) / 100)
}

/** Les mots de la recherche. Un montant écrit avec des espaces (« 1 234,50 »)
 *  reste un seul mot. */
export function motsDeRecherche(requete: string): string[] {
  return plat(requete)
    .replace(/(\d) (?=\d{3}(?:\D|$))/g, '$1')
    .split(' ')
    .filter(Boolean)
}

/** Un mot qui ressemble à un montant : des chiffres, au plus une virgule ou
 *  un point décimal, sans être un code (« 606100 » se cherche aussi en texte). */
function commeMontant(mot: string): number | null {
  if (!/^-?\d+(?:[.,]\d{1,2})?€?$/.test(mot)) return null
  return lireMontant(mot.replace('€', ''))
}

/** La facture contient-elle ce mot ? */
function contient(
  f: FicheHistorique,
  texte: string,
  montants: number[],
  mot: string,
): boolean {
  const m = commeMontant(mot)
  // Un nombre se cherche en début de mot (« 6063 » trouve le compte 606300,
  // « 63 » ne le trouve pas) ; le reste, n'importe où.
  if (m !== null ? texte.includes(` ${mot}`) : texte.includes(mot)) return true
  if (m !== null && montants.includes(m)) return true
  const numero = normaliserNumero(f.entete?.numero ?? undefined)
  const cherche = normaliserNumero(mot)
  return numero !== '' && cherche.length >= 3 && numero.includes(cherche)
}

/** Prépare les factures une fois, puis filtre à chaque frappe. */
export function rechercheur(fiches: FicheHistorique[], l: Libelles) {
  const index = fiches.map((f) => ({
    f,
    texte: texteDe(f, l),
    montants: montantsDe(f),
  }))
  return (requete: string): FicheHistorique[] => {
    const mots = motsDeRecherche(requete)
    if (mots.length === 0) return fiches
    // Un numéro tapé avec ses tirets ou espaces (« 2631301 23221 ») : aussi en entier.
    const entier = normaliserNumero(requete)
    return index
      .filter(
        ({ f, texte, montants }) =>
          mots.every((m) => contient(f, texte, montants, m)) ||
          (mots.length > 1 &&
            entier.length >= 3 &&
            normaliserNumero(f.entete?.numero ?? undefined).includes(entier)),
      )
      .map(({ f }) => f)
  }
}
