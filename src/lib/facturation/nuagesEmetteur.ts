/*
 * Ce que l'apprentissage « à la ligne » sait de chaque ÉMETTEUR — logique PURE (aucun
 * React, aucune base), miroir EXACT de la base v2
 * (`supabase/migrations/20261209100000_facturation_apprentissage_ligne.sql`).
 *
 * Plan : `plan/facturation-apprentissage-par-ligne-2026-12-09/` (étapes 4 et 6).
 *
 * Par émetteur (clé normalisée, au moins 4 caractères, même garde que la base) :
 *  - `nuages`       : émetteur → imputation → mot → compte
 *                     (`facturation_wordpool_emetteur`) ;
 *  - `refus`        : émetteur → imputation → nombre de refus (`facturation_refus`) ;
 *  - `montants`     : émetteur → imputation → montants tamponnés (lus au journal,
 *                     `facturation_learned_docs.montants`) ;
 *  - `facturesCode` : émetteur → imputation → nombre de FACTURES qui la portent
 *                     (`facturation_issuer_codes`, +1 par imputation distincte) ;
 *  - `factures`     : émetteur → nombre de FACTURES (`facturation_issuers.count`).
 * Les comptes sont en FACTURES, jamais en couples (facture × imputation).
 *
 * Règle des APPORTS d'une facture (une seule, partagée par apprendre et oublier,
 * comme dans la base) :
 *  - émetteur valide (au moins 4 caractères) ; une facture de l'ancien chemin
 *    (`lignes === null`) n'apporte rien aux nuages ni aux refus ;
 *  - mots d'une ligne CLAIRE dont le code est une imputation de la facture → (émetteur,
 *    code de la ligne) ;
 *  - aucune ligne claire et UNE seule imputation → les mots de la facture entière
 *    pour cette imputation, à moitié : ceil(n / 2) ;
 *  - refus : +1 par code refusé DISTINCT qui n'est pas une imputation retenue.
 * Un compte qui tombe à 0 disparaît (comme `delete … where count <= 0`), si bien
 * qu'apprendre puis oublier redonne EXACTEMENT l'état de départ (propriété testée).
 */

/** Une ligne de facture apprise (même forme que `LigneApprise` de cloudService). */
export interface LigneNuage {
  code: string
  montant: number | null
  /** Mots de la désignation (mot normalisé → nombre d'occurrences). */
  mots: Record<string, number>
  /** `true` seulement : la ligne est sûre, ses mots vont à son code. */
  claire: boolean
}

/** Ce que le tampon envoie à `facturation_learn_document_v2`. */
export interface DocumentAppris {
  emetteur: string | null
  codes: string[]
  /** Sac de mots de la facture entière (`deltas`). */
  deltas: Record<string, number>
  /** `null` = facture de l'ancien chemin (rien par émetteur). */
  lignes: LigneNuage[] | null
  refus: string[]
  /** Imputation → montant HT tamponné (`null` ou `{}` : aucun). */
  montants: Record<string, number> | null
}

export interface EtatEmetteurs {
  nuages: Record<string, Record<string, Record<string, number>>>
  refus: Record<string, Record<string, number>>
  montants: Record<string, Record<string, number[]>>
  facturesCode: Record<string, Record<string, number>>
  factures: Record<string, number>
}

/** Longueur minimale d'une clé d'émetteur (miroir de la base). */
export const EMETTEUR_MIN_LONGUEUR = 4

export function etatEmetteursVide(): EtatEmetteurs {
  return { nuages: {}, refus: {}, montants: {}, facturesCode: {}, factures: {} }
}

export const emetteurValide = (e: string | null): e is string =>
  !!e && e.length >= EMETTEUR_MIN_LONGUEUR

/** Apports aux nuages de l'émetteur : code → mot → compte (règle en tête). */
export function apportsNuage(
  d: DocumentAppris,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  if (d.lignes === null) return out
  const codes = [...new Set(d.codes)]
  const ajouter = (code: string, mot: string, n: number) => {
    if (!(n > 0)) return
    const cellule = (out[code] ??= {})
    cellule[mot] = (cellule[mot] ?? 0) + n
  }
  const claires = d.lignes.filter(
    (l) => l.claire === true && codes.includes(l.code),
  )
  for (const l of claires)
    for (const [mot, n] of Object.entries(l.mots)) ajouter(l.code, mot, n)
  if (claires.length === 0 && codes.length === 1)
    for (const [mot, n] of Object.entries(d.deltas))
      ajouter(codes[0], mot, Math.ceil(n / 2))
  return out
}

/**
 * Apports au NUAGE GLOBAL (`facturation_wordpool`) : code → mot → compte, miroir
 * de `private.facturation_apports_global` (migration 20261209130000).
 *  - facture à la ligne (`lignes` non nul) : les MÊMES apports que par émetteur
 *    (`apportsNuage`), émetteur connu ou non ;
 *  - facture de l'ancien chemin (`lignes === null`) : le produit cartésien codes ×
 *    mots, exactement ce que l'ancien apprentissage a ajouté (son oubli le retire).
 */
export function apportsGlobal(
  d: DocumentAppris,
): Record<string, Record<string, number>> {
  if (d.lignes !== null) return apportsNuage(d)
  const out: Record<string, Record<string, number>> = {}
  const mots = Object.entries(d.deltas).filter(([, n]) => n > 0)
  for (const code of new Set(d.codes))
    if (mots.length) out[code] = Object.fromEntries(mots)
  return out
}

/** Codes refusés comptés (distincts, hors imputations retenues). */
export function refusComptes(d: DocumentAppris): string[] {
  if (d.lignes === null) return []
  const codes = new Set(d.codes)
  return [...new Set(d.refus)].filter((c) => !codes.has(c))
}

/** Copie profonde (l'état est immuable pour l'appelant). */
function copier(e: EtatEmetteurs): EtatEmetteurs {
  return structuredClone(e)
}

function ajouterCompte(
  table: Record<string, number>,
  cle: string,
  delta: number,
): void {
  const n = (table[cle] ?? 0) + delta
  if (n > 0) table[cle] = n
  else delete table[cle]
}

/** Retire les sous-objets devenus vides (miroir des `delete … count <= 0`). */
function nettoyer<T extends object>(table: Record<string, T>, cle: string) {
  const v = table[cle] as object | undefined
  if (v && Object.keys(v).length === 0) delete table[cle]
}

function appliquer(
  etat: EtatEmetteurs,
  d: DocumentAppris,
  signe: 1 | -1,
): EtatEmetteurs {
  if (!emetteurValide(d.emetteur)) return etat
  const e = d.emetteur
  const out = copier(etat)
  const codes = [...new Set(d.codes)]

  ajouterCompte(out.factures, e, signe)
  const fc = (out.facturesCode[e] ??= {})
  for (const c of codes) ajouterCompte(fc, c, signe)
  nettoyer(out.facturesCode, e)

  const nuagesE = (out.nuages[e] ??= {})
  for (const [code, mots] of Object.entries(apportsNuage(d))) {
    const cellule = (nuagesE[code] ??= {})
    for (const [mot, n] of Object.entries(mots))
      ajouterCompte(cellule, mot, signe * n)
    nettoyer(nuagesE, code)
  }
  nettoyer(out.nuages, e)

  const refusE = (out.refus[e] ??= {})
  for (const c of refusComptes(d)) ajouterCompte(refusE, c, signe)
  nettoyer(out.refus, e)

  const montantsE = (out.montants[e] ??= {})
  for (const [code, m] of Object.entries(d.montants ?? {})) {
    if (!Number.isFinite(m)) continue
    const liste = (montantsE[code] ??= [])
    if (signe === 1) liste.push(m)
    else {
      const i = liste.lastIndexOf(m)
      if (i >= 0) liste.splice(i, 1)
    }
    if (liste.length === 0) delete montantsE[code]
  }
  nettoyer(out.montants, e)
  return out
}

/** Apprend une facture (tampon), comme `facturation_learn_document_v2`. */
export function apprendreDocument(
  etat: EtatEmetteurs,
  d: DocumentAppris,
): EtatEmetteurs {
  return appliquer(etat, d, 1)
}

/** Oublie une facture déjà apprise, comme `facturation_learned_docs_forget`. */
export function oublierDocument(
  etat: EtatEmetteurs,
  d: DocumentAppris,
): EtatEmetteurs {
  return appliquer(etat, d, -1)
}
