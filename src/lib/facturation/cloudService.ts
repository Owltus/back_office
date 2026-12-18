import { supabase } from '#/lib/supabase.ts'
import { lireDonneesFacture } from '#/lib/facturation/facturXDonnees.ts'
import type { FactureNumerotee } from '#/lib/facturation/doublonNumero.ts'
import { FACTURES_MEMOIRE, memoireLignes } from '#/lib/facturation/rangement.ts'
import { log } from '#/lib/log.ts'
import type { EntreeApprise } from '#/lib/facturation/correction.ts'
import type {
  EnteteVersion,
  VersionFacture,
} from '#/lib/facturation/versions.ts'
import { codesPurs } from '#/lib/facturation/cles.ts'
import { STORAGE_TOP_K, type WordPool } from '#/lib/facturation/wordpool.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerDenylist } from '#/lib/facturation/issuerDenylist.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type { IssuerMemory } from '#/lib/facturation/issuerMemory.ts'
import { refusDeSuite } from '#/lib/facturation/connaissance.ts'
import type { SavoirEmetteur } from '#/lib/facturation/connaissance.ts'
import type { SavoirGlobal } from '#/lib/facturation/motsPertinents.ts'
import type { MotsCles } from '#/lib/facturation/motsCles.ts'
import type { EmplacementTampon } from '#/lib/facturation/emplacementTampon.ts'
import type {
  BudgetLine,
  CompteLine,
  JournalEntry,
  LigneDepense,
} from '#/lib/facturation/types.ts'

/*
 * Accès Supabase aux nuages de mots (table facturation_wordpool). Lecture = tout
 * le modèle agrégé (code, token, count), paginé pour dépasser 1000 lignes.
 * Écriture = JAMAIS en direct : la RPC SECURITY DEFINER `facturation_wordpool_learn`
 * incrémente les compteurs par delta, côté serveur (atomique, garde interne).
 * En l'absence de table (SQL pas encore exécuté) la lecture échoue →
 * dégradation gracieuse gérée par l'appelant.
 */

const TABLE = 'facturation_wordpool'

/** Taille d'une page de lecture (plafond PostgREST par défaut). */
const PAGE = 1000

/**
 * Lit TOUTES les lignes d'une table page par page. `page(from, to)` doit
 * appliquer un tri STABLE sur une clé UNIQUE avant `.range()` : sans tri,
 * PostgreSQL ne garantit aucun ordre d'une requête à l'autre, et la
 * pagination peut sauter ou doubler des lignes.
 */
async function readAllPages<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<T[]> {
  const all: T[] = []
  let from = 0
  for (;;) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as T[]
    all.push(...rows)
    if (rows.length < PAGE) break
    from += PAGE
  }
  return all
}

/** Lit tout le modèle serveur → WordPool. Propage l'erreur (table absente, etc.). */
export async function fetchClouds(): Promise<WordPool> {
  const perCode: WordPool['perCode'] = {}
  const rows = await readAllPages<{
    code: string
    token: string
    count: number
  }>((from, to) =>
    supabase
      .from(TABLE)
      .select('code, token, count')
      .order('code', { ascending: true })
      .order('token', { ascending: true })
      .range(from, to),
  )
  for (const r of rows) (perCode[r.code] ??= {})[r.token] = r.count
  return { perCode }
}

/**
 * MAINTENANCE de la rétention : retire les hapax (`count < p_min_count`) puis plafonne
 * à `p_top_k` tokens par code (RPC SECURITY DEFINER `facturation_wordpool_prune`, garde
 * de rôle interne). À appeler à un moment MAÎTRISÉ (action d'admin, jamais en boucle,
 * jamais par tamponnage) : `p_min_count = 2` supprimerait tout mot vu une seule fois,
 * or un mot rare peut devenir utile à la 2e occurrence. Purge lourde, occasionnelle.
 */
export async function pruneClouds(
  minCount = 2,
  topK = STORAGE_TOP_K,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_wordpool_prune', {
    p_min_count: minCount,
    p_top_k: topK,
  })
  if (error) throw error
}

/** Dictionnaire des émetteurs connus. Paginé : sans pagination, PostgREST
 * coupait en silence à 1 000 émetteurs. */
export async function fetchIssuers(): Promise<Issuer[]> {
  return readAllPages<Issuer>((from, to) =>
    supabase
      .from('facturation_issuers')
      .select('name, display, count, sans_mots')
      .order('name', { ascending: true })
      .range(from, to),
  )
}

// --- Référentiel des imputations (facturation_ref_imputations) ----------------
// Une ligne = un COUPLE (code_analytique, compte). Lecture ouverte aux authentifiés ;
// écritures via RPC (réimport en masse, cf. facturation_ref_imputations_rpc.sql).
const BUDGET_TABLE = 'facturation_ref_imputations'

/** Référentiel des imputations : une entrée par COUPLE (code + compte), ordonné par le plan
 *  analytique. Mappe les colonnes de la table vers BudgetLine (code_analytique→code,
 *  section→category, libelle→label, description→hint) ; les `tags` n'existent plus en base → [].
 *  Paginé par `range` (le couplage multiplie les lignes) ; tri secondaire pour une pagination
 *  déterministe. */
export async function fetchBudgetLines(): Promise<BudgetLine[]> {
  const lines: BudgetLine[] = []
  let from = 0
  for (;;) {
    const { data, error } = await supabase
      .from(BUDGET_TABLE)
      .select(
        'code_analytique, compte, section, libelle, description, sort_order',
      )
      .order('sort_order', { ascending: true })
      .order('code_analytique', { ascending: true })
      .order('compte', { ascending: true })
      .range(from, from + 999)
    if (error) throw error
    const rows = (data ?? []) as {
      code_analytique: string
      compte: string | null
      section: string | null
      libelle: string | null
      description: string | null
      sort_order: number | null
    }[]
    for (const r of rows)
      lines.push({
        code: r.code_analytique,
        compte: r.compte ?? '',
        label: r.libelle ?? '',
        category: r.section ?? '',
        hint: r.description ?? '',
        tags: [],
      })
    if (rows.length < 1000) break
    from += 1000
  }
  return lines
}

// --- Dictionnaire des comptes (facturation_ref_comptes) ----------------------
// Une ligne = un COUPLE (compte, libellé humain). Lecture par page ; écritures via RPC.
const COMPTES_TABLE = 'facturation_ref_comptes'

/** Dictionnaire des comptes : numéro → nom humain, ordonné par numéro. Injecté dans
 *  budgetRegistry (setCompteLabels) pour l'accès synchrone `compteLabel`. */
export async function fetchComptes(): Promise<CompteLine[]> {
  const rows: CompteLine[] = []
  let from = 0
  for (;;) {
    const { data, error } = await supabase
      .from(COMPTES_TABLE)
      .select('compte, libelle')
      .order('compte', { ascending: true })
      .range(from, from + 999)
    if (error) throw error
    const batch = (data ?? []) as { compte: string; libelle: string | null }[]
    for (const r of batch)
      rows.push({ compte: r.compte, libelle: r.libelle ?? '' })
    if (batch.length < 1000) break
    from += 1000
  }
  return rows
}

/** Crée ou renomme un compte du dictionnaire (RPC `facturation_ref_comptes_upsert`, garde de
 *  rôle interne `gestion`). */
export async function upsertCompte(
  compte: string,
  libelle: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_ref_comptes_upsert', {
    p_compte: compte,
    p_libelle: libelle,
  })
  if (error) throw error
}

/** Supprime un compte du dictionnaire (RPC). Refuse (SQLSTATE 23503) si le compte est encore
 *  référencé par une imputation du référentiel couple. */
export async function deleteCompte(compte: string): Promise<void> {
  const { error } = await supabase.rpc('facturation_ref_comptes_delete', {
    p_compte: compte,
  })
  if (error) throw error
}

/** Réimport EN MASSE du dictionnaire (RPC additive `facturation_ref_comptes_reimport`).
 *  Renvoie le nombre de lignes traitées côté serveur. */
export async function reimportComptes(
  rows: { compte: string; libelle: string }[],
): Promise<number> {
  const { data, error } = await supabase.rpc(
    'facturation_ref_comptes_reimport',
    {
      p_rows: rows,
    },
  )
  if (error) throw error
  return (data as number | null) ?? 0
}

/** Crée ou met à jour une imputation au COUPLE (code + compte ; RPC, garde de rôle interne).
 *  `create:true` refuse d'écraser un couple déjà en base (unicité SERVEUR, SQLSTATE 23505).
 *  section/libelle/description sont portés PAR COUPLE ; le réimport reste le canal de masse. */
export async function upsertBudgetLine(
  line: BudgetLine,
  opts?: { sort?: number; create?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('facturation_ref_upsert', {
    p_code: line.code,
    p_compte: line.compte,
    p_section: line.category,
    p_libelle: line.label,
    p_description: line.hint ?? '',
    p_sort: opts?.sort ?? null,
    p_create: opts?.create ?? false,
  })
  if (error) throw error
}

/** Supprime une imputation (couple code + compte ; RPC). Refuse (SQLSTATE 23503) si c'est le
 *  DERNIER compte d'un code encore utilisé (sa suppression effacerait un libellé actif). */
export async function deleteBudgetLine(
  code: string,
  compte: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_ref_delete', {
    p_code: code,
    p_compte: compte,
  })
  if (error) throw error
}

/** Réimport EN MASSE du référentiel (RPC `facturation_ref_reimport`, upsert ADDITIF : jamais de
 *  suppression). Chaque ligne = un COUPLE (code_analytique + compte) et ses libellés. Propage
 *  l'erreur (droits, format), renvoie le nombre de lignes traitées côté serveur. Le mode
 *  « remplaçant » n'est pas exposé au client (réservé au SQL Editor). */
export async function reimportRefImputations(
  rows: {
    code_analytique: string
    compte: string
    section?: string
    libelle?: string
    description?: string
    sort_order?: number
  }[],
): Promise<number> {
  const { data, error } = await supabase.rpc('facturation_ref_reimport', {
    p_rows: rows,
  })
  if (error) throw error
  return (data as number | null) ?? 0
}

// --- Co-occurrence émetteur → codes (filtre fort par émetteur) ----------------
// Requiert facturation_issuer_codes.sql exécuté par l'utilisateur ; sinon la lecture
// échoue → modèle vide (dégradation gracieuse) et l'écriture est signalée à l'appelant.

const ISSUER_CODES_TABLE = 'facturation_issuer_codes'

/** Lit tout le modèle émetteur→codes. Propage l'erreur (table absente, etc.). */
export async function fetchIssuerCodes(): Promise<IssuerCodes> {
  const perIssuer: IssuerCodes['perIssuer'] = {}
  const rows = await readAllPages<{
    issuer: string
    code: string
    count: number
  }>((from, to) =>
    supabase
      .from(ISSUER_CODES_TABLE)
      .select('issuer, code, count')
      .order('issuer', { ascending: true })
      .order('code', { ascending: true })
      .range(from, to),
  )
  for (const r of rows) (perIssuer[r.issuer] ??= {})[r.code] = r.count
  return { perIssuer }
}

/** Oubli COMPLET d'un couple émetteur→code (supprime toute la co-occurrence apprise). */
export async function forgetIssuerCode(
  issuer: string,
  code: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_codes_forget', {
    p_issuer: issuer,
    p_code: code,
  })
  if (error) throw error
}

/** Réinitialise le nuage de mots d'un code (efface tout son vocabulaire appris). */
export async function forgetCloudCode(code: string): Promise<void> {
  const { error } = await supabase.rpc('facturation_wordpool_forget_code', {
    p_code: code,
  })
  if (error) throw error
}

// --- Denylist émetteur↔code (« ne va jamais sur ce code ») --------------------
// Requiert facturation_issuer_denylist.sql exécuté par l'utilisateur ; sinon la lecture
// échoue → denylist vide (dégradation gracieuse, aucun code exclu).

const ISSUER_DENYLIST_TABLE = 'facturation_issuer_denylist'

/** Lit toute la denylist → { perIssuer: { issuer: Set<code> } }. Propage l'erreur. */
export async function fetchIssuerDenylist(): Promise<IssuerDenylist> {
  const perIssuer: IssuerDenylist['perIssuer'] = {}
  const rows = await readAllPages<{ issuer: string; code: string }>(
    (from, to) =>
      supabase
        .from(ISSUER_DENYLIST_TABLE)
        .select('issuer, code')
        .order('issuer', { ascending: true })
        .order('code', { ascending: true })
        .range(from, to),
  )
  for (const r of rows) (perIssuer[r.issuer] ??= new Set()).add(r.code)
  return { perIssuer }
}

/** Pose une interdiction émetteur↔code (idempotent, RPC). */
export async function addIssuerDeny(
  issuer: string,
  code: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_denylist_add', {
    p_issuer: issuer,
    p_code: code,
  })
  if (error) throw error
}

/** Lève une interdiction émetteur↔code (undo, RPC). */
export async function removeIssuerDeny(
  issuer: string,
  code: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_denylist_remove', {
    p_issuer: issuer,
    p_code: code,
  })
  if (error) throw error
}

// --- Règles écrites par la personne (migration 20261214110000) ----------------
// « Toujours cette imputation pour ce fournisseur » : même forme que les
// interdictions (fournisseur → imputations). Tables courtes, lues bornées.

const LIMITE_REGLES = 5000

/** Imputations fixées par fournisseur. */
export async function fetchReglesEmetteur(): Promise<IssuerDenylist> {
  const { data, error } = await supabase
    .from('facturation_regles_emetteur')
    .select('issuer, code')
    .order('issuer', { ascending: true })
    .order('code', { ascending: true })
    .limit(LIMITE_REGLES)
  if (error) throw error
  const perIssuer: IssuerDenylist['perIssuer'] = {}
  for (const r of (data ?? []) as { issuer: string; code: string }[])
    (perIssuer[r.issuer] ??= new Set()).add(r.code)
  return { perIssuer }
}

/** Fixe une imputation pour un fournisseur (lève son interdiction). */
export async function addRegleEmetteur(
  issuer: string,
  code: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_regle_emetteur_add', {
    p_issuer: issuer,
    p_code: code,
  })
  if (error) throw error
}

/** Retire une imputation fixée. */
export async function removeRegleEmetteur(
  issuer: string,
  code: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_regle_emetteur_remove', {
    p_issuer: issuer,
    p_code: code,
  })
  if (error) throw error
}

/** Mots-clés écrits par imputation. */
export async function fetchMotsCles(): Promise<MotsCles> {
  const { data, error } = await supabase
    .from('facturation_mots_cles')
    .select('code, mot')
    .order('code', { ascending: true })
    .order('mot', { ascending: true })
    .limit(LIMITE_REGLES)
  if (error) throw error
  const out: MotsCles = {}
  for (const r of (data ?? []) as { code: string; mot: string }[])
    (out[r.code] ??= []).push(r.mot)
  return out
}

/** Remplace les mots-clés d'une imputation (liste vide : plus aucun). */
export async function setMotsCles(code: string, mots: string[]): Promise<void> {
  const { error } = await supabase.rpc('facturation_mots_cles_set', {
    p_code: code,
    p_mots: mots,
  })
  if (error) throw error
}

// --- Correction / désapprentissage (RPC de facturation_corrections.sql) -------
// Requièrent l'exécution préalable du SQL par l'utilisateur ; sinon l'appel échoue
// (propagé), l'appelant gère en best-effort (dégradation gracieuse).

/** Renomme un émetteur (corrige une faute de frappe sur la clé). */
export async function renameIssuer(
  oldName: string,
  newName: string,
  display: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_rename', {
    p_old_name: oldName,
    p_new_name: newName,
    p_display: display,
  })
  if (error) throw error
}

/** Fusionne deux émetteurs (doublon d'orthographe) vers `toName`. */
export async function mergeIssuer(
  fromName: string,
  toName: string,
  display: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_merge', {
    p_from_name: fromName,
    p_to_name: toName,
    p_display: display,
  })
  if (error) throw error
}

/** Supprime un émetteur erroné du dictionnaire. */
export async function deleteIssuer(name: string): Promise<void> {
  const { error } = await supabase.rpc('facturation_issuer_delete', {
    p_name: name,
  })
  if (error) throw error
}

// --- Journal d'apprentissage par document (empreinte / hash) ------------------
// Requiert facturation_learned_docs.sql exécuté par l'utilisateur ; sinon la lecture échoue
// → journal vide (dégradation gracieuse : aucun doublon détecté, aucune facture listée).

const JOURNAL_TABLE = 'facturation_learned_docs'

/** Lit tout le journal d'apprentissage → { entries }. Propage l'erreur (table absente, etc.). */
export async function fetchJournal(): Promise<{ entries: JournalEntry[] }> {
  const rows = await readAllPages<{
    hash: string
    issuer: string | null
    codes: string[] | null
    deltas: Record<string, number> | null
    comptes: Record<string, string> | null
    method: string
    created_at: string
    nom_fichier: string | null
    montants: Record<string, number> | null
  }>((from, to) =>
    supabase
      .from(JOURNAL_TABLE)
      .select(
        'hash, issuer, codes, deltas, comptes, method, created_at, nom_fichier, montants',
      )
      .order('hash', { ascending: true })
      .range(from, to),
  )
  const entries: JournalEntry[] = rows.map((r) => ({
    hash: r.hash,
    issuerKey: r.issuer,
    codes: r.codes ?? [],
    deltas: r.deltas ?? {},
    comptes: r.comptes ?? {},
    method: r.method === 'ocr' ? 'ocr' : 'native',
    learnedAt: r.created_at,
    nomFichier: r.nom_fichier,
    montants: r.montants ?? undefined,
  }))
  return { entries }
}

/** Taille d'un lot de hashes dans un filtre `in` (longueur d'URL). */
const LOT_HASHES = 50

/**
 * Les hashes DÉJÀ au journal parmi ceux donnés (détection de doublon au dépôt).
 * Une lecture par lot de `LOT_HASHES`, colonne `hash` seule : jamais le journal
 * complet pour un test de présence. Propage l'erreur : un doublon non vérifié
 * ne doit pas passer pour un fichier nouveau.
 */
export async function fetchHashesConnus(
  hashes: string[],
): Promise<Set<string>> {
  const uniques = [...new Set(hashes)]
  const connus = new Set<string>()
  for (let i = 0; i < uniques.length; i += LOT_HASHES) {
    const lot = uniques.slice(i, i + LOT_HASHES)
    const { data, error } = await supabase
      .from(JOURNAL_TABLE)
      .select('hash')
      .in('hash', lot)
    if (error) throw error
    for (const r of (data ?? []) as Array<{ hash: string }>) connus.add(r.hash)
  }
  return connus
}

/** Une ligne d'imputation telle qu'elle part au journal (`lignes`). */
export interface LigneApprise {
  code: string
  /** Montant HT de la ligne (euros), `null` s'il n'est pas connu. */
  montant: number | null
  /** Mots de la désignation (mot normalisé -> nombre d'occurrences). */
  mots: Record<string, number>
  /** `true` : la ligne est sûre, ses mots sont appris à son code. */
  claire: boolean
  provenance: 'clique' | 'tape' | 'facture'
}

/**
 * Apprentissage à la LIGNE (étape 4 du plan facturation-apprentissage-par-ligne).
 * Même transaction et même idempotence que `learnInvoiceDocument` (l'ancien
 * apprentissage est rejoué tel quel côté serveur), PUIS, seulement si la facture
 * est nouvelle : lignes, refus et montants au journal, mots des lignes claires
 * dans le nuage de l'émetteur, refus comptés. Renvoie `true` si la facture a été
 * réellement apprise.
 */
export async function learnInvoiceDocumentV2(entry: {
  hash: string
  issuer: string
  display: string
  codes: string[]
  deltas: Record<string, number>
  comptes: Record<string, string>
  method: 'native' | 'ocr'
  lignes: LigneApprise[]
  refus: string[]
  montants: Record<string, number>
}): Promise<boolean> {
  const { data, error } = await supabase.rpc('facturation_learn_document_v2', {
    p_hash: entry.hash,
    p_issuer: entry.issuer,
    p_display: entry.display,
    // Le journal garde les codes PURS : une imputation en plus d'un code
    // (`code#n`, voir cles.ts) n'existe que dans les clés des comptes et montants.
    p_codes: codesPurs(entry.codes),
    p_deltas: entry.deltas,
    p_comptes: entry.comptes,
    p_method: entry.method,
    p_lignes: entry.lignes,
    p_refus: entry.refus,
    p_montants: entry.montants,
  })
  if (error) throw error
  return data === true
}

/** Comme `learnInvoiceDocumentV2`, mais l'ancien apprentissage du même document
 *  est d'abord oublié, dans la même transaction (`facturation_reapprendre_document`) :
 *  le tampon d'une facture CORRIGÉE remplace ce qu'elle avait appris. */
export async function reapprendreDocument(
  entry: Parameters<typeof learnInvoiceDocumentV2>[0],
): Promise<boolean> {
  const { data, error } = await supabase.rpc(
    'facturation_reapprendre_document',
    {
      p_hash: entry.hash,
      p_issuer: entry.issuer,
      p_display: entry.display,
      p_codes: codesPurs(entry.codes),
      p_deltas: entry.deltas,
      p_comptes: entry.comptes,
      p_method: entry.method,
      p_lignes: entry.lignes,
      p_refus: entry.refus,
      p_montants: entry.montants,
    },
  )
  if (error) throw error
  return data === true
}

/** Ce que le journal a gardé d'UNE facture (pour la rouvrir et la corriger), ou
 *  `null` si elle n'y est plus. Propage l'erreur. */
export async function fetchEntreeApprise(
  hash: string,
): Promise<EntreeApprise | null> {
  const { data, error } = await supabase
    .from(JOURNAL_TABLE)
    .select('issuer, codes, comptes, montants, lignes')
    .eq('hash', hash)
    .limit(1)
  if (error) throw error
  const r = (data ?? [])[0] as
    | {
        issuer: string | null
        codes: string[] | null
        comptes: Record<string, string> | null
        montants: Record<string, number> | null
        lignes: unknown[] | null
      }
    | undefined
  if (!r) return null
  return {
    emetteur: r.issuer || null,
    codes: r.codes ?? [],
    comptes: r.comptes ?? {},
    montants: r.montants ?? {},
    lignes: Array.isArray(r.lignes) ? r.lignes : null,
  }
}

/** Empreinte (octets) du PDF tamponné, rattachée à la dernière version de la
 *  facture (`facturation_version_pdf`) : rend le numéro de version, ou `null`. */
export async function noterVersionPdf(
  hash: string,
  empreinte: string,
): Promise<number | null> {
  const { data, error } = await supabase.rpc('facturation_version_pdf', {
    p_hash: hash,
    p_empreinte: empreinte,
  })
  if (error) throw error
  return typeof data === 'number' ? data : null
}

/** Versions d'UNE facture, de la première à la dernière. */
export async function fetchVersions(hash: string): Promise<VersionFacture[]> {
  const { data, error } = await supabase
    .from('facturation_versions')
    .select(
      'version, nature, codes, comptes, montants, created_at, numero, date_facture, total_ht, total_ttc, entete_xml, date_echeance',
    )
    .eq('hash', hash)
    .order('version', { ascending: true })
    .limit(200)
  if (error) throw error
  return (
    (data ?? []) as {
      version: number
      nature: string
      codes: string[] | null
      comptes: Record<string, string> | null
      montants: Record<string, number> | null
      created_at: string
      numero: string | null
      date_facture: string | null
      total_ht: number | string | null
      total_ttc: number | string | null
      entete_xml: boolean | null
      date_echeance: string | null
    }[]
  ).map((r) => ({
    version: r.version,
    nature: r.nature === 'copie' ? 'copie' : 'apprentissage',
    codes: r.codes ?? [],
    comptes: r.comptes ?? {},
    montants: r.montants ?? {},
    createdAt: r.created_at,
    entete:
      r.numero && r.date_facture && r.total_ht !== null && r.total_ttc !== null
        ? {
            numero: r.numero,
            date: r.date_facture,
            ht: Number(r.total_ht),
            ttc: Number(r.total_ttc),
            ...(r.date_echeance && { echeance: r.date_echeance }),
            xml: r.entete_xml === true,
          }
        : undefined,
  }))
}

/** En-tête de la facture posé sur sa dernière version
 *  (`facturation_version_entete`) : rend le numéro de version, ou `null`. */
export async function noterEntete(
  hash: string,
  e: EnteteVersion,
): Promise<number | null> {
  const { data, error } = await supabase.rpc('facturation_version_entete', {
    p_hash: hash,
    p_numero: e.numero,
    p_date: e.date,
    p_ht: e.ht,
    p_ttc: e.ttc,
    p_xml: e.xml,
  })
  if (error) throw error
  return typeof data === 'number' ? data : null
}

/** Échéance de l'en-tête sur la dernière version (`null` l'efface). Posée
 *  APRÈS `noterXml`, qui y recopie celle du XML : l'en-tête fait foi. */
export async function noterEcheance(
  hash: string,
  echeance: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_version_echeance', {
    p_hash: hash,
    p_echeance: echeance,
  })
  if (error) throw error
}

/** La facture et la version dont ce PDF est le PDF tamponné, ou `null`. */
export async function fetchVersionParPdf(
  empreinte: string,
): Promise<{ hash: string; version: number } | null> {
  const { data, error } = await supabase
    .from('facturation_versions')
    .select('hash, version')
    .eq('empreinte_pdf', empreinte)
    .order('version', { ascending: false })
    .limit(1)
  if (error) throw error
  const r = (data ?? [])[0] as { hash: string; version: number } | undefined
  return r ?? null
}

/** Taille d'un lot d'émetteurs dans un filtre `in` (longueur d'URL). */
const LOT_EMETTEURS = 50

/** Émetteurs uniques non vides, découpés en lots pour `.in('issuer', …)`. */
function lotsEmetteurs(issuers: string[]): string[][] {
  const uniques = [...new Set(issuers.filter((i) => i !== ''))]
  const lots: string[][] = []
  for (let i = 0; i < uniques.length; i += LOT_EMETTEURS)
    lots.push(uniques.slice(i, i + LOT_EMETTEURS))
  return lots
}

/** Nuages de mots par émetteur : émetteur -> code -> mot -> compte. */
export type NuagesEmetteurs = Record<
  string,
  Record<string, Record<string, number>>
>

/**
 * Nuages de mots des SEULS émetteurs donnés (jamais la table entière). Lecture
 * par lot d'émetteurs, paginée sur la clé primaire (issuer, code, token).
 */
export async function fetchNuagesEmetteurs(
  issuers: string[],
): Promise<NuagesEmetteurs> {
  const nuages: NuagesEmetteurs = {}
  for (const lot of lotsEmetteurs(issuers)) {
    const rows = await readAllPages<{
      issuer: string
      code: string
      token: string
      count: number
    }>((from, to) =>
      supabase
        .from('facturation_wordpool_emetteur')
        .select('issuer, code, token, count')
        .in('issuer', lot)
        .order('issuer', { ascending: true })
        .order('code', { ascending: true })
        .order('token', { ascending: true })
        .range(from, to),
    )
    for (const r of rows)
      ((nuages[r.issuer] ??= {})[r.code] ??= {})[r.token] = r.count
  }
  return nuages
}

/** Refus par émetteur : émetteur -> code -> nombre de refus. */
export type RefusEmetteurs = Record<string, Record<string, number>>

/** Refus des SEULS émetteurs donnés (imputation proposée puis retirée). */
export async function fetchRefus(issuers: string[]): Promise<RefusEmetteurs> {
  const refus: RefusEmetteurs = {}
  for (const lot of lotsEmetteurs(issuers)) {
    const rows = await readAllPages<{
      issuer: string
      code: string
      count: number
    }>((from, to) =>
      supabase
        .from('facturation_refus')
        .select('issuer, code, count')
        .in('issuer', lot)
        .order('issuer', { ascending: true })
        .order('code', { ascending: true })
        .range(from, to),
    )
    for (const r of rows) (refus[r.issuer] ??= {})[r.code] = r.count
  }
  return refus
}

/** Emplacement du tampon par fournisseur : clé émetteur -> emplacement. */
export type EmplacementsTampon = Record<string, EmplacementTampon>

/**
 * Emplacements du tampon des SEULS fournisseurs donnés (ceux des factures
 * ouvertes), en proportion de la page (voir emplacementTampon.ts). Une ligne
 * par fournisseur : lecture par lot, triée sur la clé primaire.
 */
export async function fetchEmplacements(
  issuers: string[],
): Promise<EmplacementsTampon> {
  const out: EmplacementsTampon = {}
  for (const lot of lotsEmetteurs(issuers)) {
    const { data, error } = await supabase
      .from('facturation_tampon_emplacements')
      .select('issuer_key, page, x, y, echelle')
      .in('issuer_key', lot)
      .order('issuer_key', { ascending: true })
    if (error) throw error
    for (const r of data as {
      issuer_key: string
      page: number
      x: number
      y: number
      echelle: number
    }[])
      out[r.issuer_key] = { page: r.page, x: r.x, y: r.y, echelle: r.echelle }
  }
  return out
}

/**
 * Retient, au tampon, l'emplacement du tampon pour ce fournisseur (il devient
 * celui de ses prochaines factures) et les SIREN lus sur la facture (celui vu
 * chez au moins 3 fournisseurs est celui de l'hôtel). Gestion seulement.
 */
export async function retenirEmplacementTampon(entry: {
  issuer: string
  emplacement: EmplacementTampon
  sirens: string[]
}): Promise<void> {
  const { error } = await supabase.rpc('facturation_tampon_retenir', {
    p_issuer: entry.issuer,
    p_page: entry.emplacement.page,
    p_x: entry.emplacement.x,
    p_y: entry.emplacement.y,
    p_echelle: entry.emplacement.echelle,
    p_sirens: entry.sirens,
  })
  if (error) throw error
}

const estObjet = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Mots courants et voix par fournisseur, calculés dans la base (un seul objet). */
export async function fetchSavoirGlobal(): Promise<SavoirGlobal> {
  const { data, error } = await supabase.rpc('facturation_savoir_global')
  if (error) throw error
  const d: unknown = data
  if (!estObjet(d) || !Array.isArray(d.courants) || !estObjet(d.voix))
    throw new Error('Savoir global illisible')
  return {
    courants: d.courants as string[],
    voix: d.voix as SavoirGlobal['voix'],
    total: (estObjet(d.total) ? d.total : {}) as SavoirGlobal['total'],
  }
}

/** Efface DÉFINITIVEMENT les mots retenus des factures `hashes` et de toutes celles
 *  des fournisseurs `issuers` (montants, imputations et dates restent). Rend le
 *  nombre de factures vidées. */
export async function viderMots(cible: {
  hashes?: string[]
  issuers?: string[]
}): Promise<number> {
  const { data, error } = await supabase.rpc('facturation_vider_mots', {
    p_hashes: cible.hashes ?? [],
    p_issuers: cible.issuers ?? [],
  })
  if (error) throw error
  return typeof data === 'number' ? data : 0
}

/** Marque un fournisseur « sans mots » : plus rien n'est retenu de ses factures,
 *  même si son nom affiché change. N'efface rien de ce qui est déjà appris. */
export async function marquerSansMots(issuer: string): Promise<void> {
  const { error } = await supabase.rpc('facturation_marquer_sans_mots', {
    p_issuer: issuer,
  })
  if (error) throw error
}

/** SIREN vus sur les factures d'au moins 3 fournisseurs différents (l'hôtel). */
export async function fetchSirensHotel(): Promise<string[]> {
  const { data, error } = await supabase.rpc('facturation_sirens_hotel')
  if (error) throw error
  return Array.isArray(data)
    ? data.filter((s): s is string => typeof s === 'string')
    : []
}

/**
 * Totaux HT par compte, code et fournisseur, calculés dans la base sur les
 * factures tamponnées entre `du` et `au` (dates 'YYYY-MM-DD' de Paris, incluses ;
 * `null` = pas de borne). Seuls les totaux voyagent.
 */
export async function fetchDepenses(
  du: string | null,
  au: string | null,
): Promise<LigneDepense[]> {
  const { data, error } = await supabase.rpc('facturation_depenses', {
    p_du: du,
    p_au: au,
  })
  if (error) throw error
  if (!Array.isArray(data)) return []
  return data.map((r: Record<string, unknown>) => ({
    compte: String(r.compte ?? ''),
    compteLibelle: String(r.compte_libelle ?? ''),
    code: String(r.code ?? ''),
    codeLibelle: String(r.code_libelle ?? ''),
    section: String(r.section ?? ''),
    emetteur: String(r.emetteur ?? ''),
    emetteurNom: String(r.emetteur_nom ?? ''),
    totalHt: Number(r.total_ht ?? 0),
    factures: Number(r.factures ?? 0),
    sansMontant: Number(r.sans_montant ?? 0),
  }))
}

/** Factures lues pour les refus de suite d'un émetteur (les plus récentes). */
const DECISIONS_LUES = 12

/** Dernières décisions d'un émetteur (imputations gardées et retirées), la plus
 *  récente d'abord. Une erreur de lecture ne bloque rien : aucun refus de suite. */
async function fetchDernieresDecisions(
  issuer: string,
): Promise<{ codes: string[]; refus: string[]; lignes: unknown }[]> {
  const { data, error } = await supabase
    .from(JOURNAL_TABLE)
    .select('codes, refus, lignes')
    .eq('issuer', issuer)
    .order('created_at', { ascending: false })
    .order('hash', { ascending: true })
    .limit(Math.max(DECISIONS_LUES, FACTURES_MEMOIRE))
  if (error) {
    log.warn('facturation', error)
    return []
  }
  return (data ?? []).map((r) => ({
    codes: (r.codes as string[] | null) ?? [],
    refus: (r.refus as string[] | null) ?? [],
    lignes: r.lignes as unknown,
  }))
}

/** Les deux fournisseurs dont l'empreinte couvre le plus de ces mots
 *  (`facturation_empreinte_emetteur`). Une erreur de lecture rend [] : la facture
 *  reste à un fournisseur inconnu, rien n'est bloqué. */
export async function fetchEmpreinteEmetteur(
  mots: string[],
): Promise<{ issuer: string; mots: number }[]> {
  const { data, error } = await supabase.rpc('facturation_empreinte_emetteur', {
    p_mots: mots,
  })
  if (error) {
    log.warn('facturation', error)
    return []
  }
  return ((data ?? []) as { issuer: string; mots: number }[]).map((r) => ({
    issuer: r.issuer,
    mots: Number(r.mots),
  }))
}

/** Ce que l'apprentissage à la ligne sait d'UN émetteur (nuages, refus). */
export async function fetchSavoirEmetteur(
  issuer: string,
): Promise<SavoirEmetteur> {
  const [nuages, refus, recentes] = await Promise.all([
    fetchNuagesEmetteurs([issuer]),
    fetchRefus([issuer]),
    fetchDernieresDecisions(issuer),
  ])
  return {
    nuages: nuages[issuer] ?? {},
    refus: refus[issuer] ?? {},
    refusDeSuite: refusDeSuite(recentes.slice(0, DECISIONS_LUES)),
    lignes: memoireLignes(recentes),
  }
}

/**
 * Corrige une facture de l'historique sans le PDF : le serveur retire exactement ce
 * qu'elle avait appris, puis la réapprend avec ce nouvel émetteur et ces nouvelles
 * imputations, à partir des mots figés au tampon (même transaction). `issuer` vide =
 * sans émetteur. Date, nom de fichier, montants, lignes et refus conservés (un
 * remplacement un pour un d'imputation fait suivre lignes et montant).
 */
export async function corrigerLearnedDoc(entry: {
  hash: string
  issuer: string
  display: string
  codes: string[]
  comptes: Record<string, string>
}): Promise<void> {
  const { error } = await supabase.rpc('facturation_learned_docs_corriger', {
    p_hash: entry.hash,
    p_issuer: entry.issuer,
    p_display: entry.display,
    p_codes: codesPurs(entry.codes),
    p_comptes: entry.comptes,
  })
  if (error) throw error
}

/** Range tout ce qui est appris sous l'émetteur `source` sous `cible`, puis retire
 *  `source` (même fournisseur enregistré deux fois). */
export async function regrouperEmetteurs(
  source: string,
  cible: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_emetteurs_regrouper', {
    p_source: source,
    p_cible: cible,
  })
  if (error) throw error
}

/** Résumé d'une reconstruction des nuages (par émetteur et global). */
export interface ResumeReconstruction {
  /** Factures du journal qui apportent au moins un mot. */
  facturesUtilisees: number
  /** Factures laissées de côté (plusieurs imputations sans lignes, aucun mot). */
  facturesIgnorees: number
  /** Factures de l'ancien chemin reprises par cette reconstruction. */
  facturesReprises: number
  /** Lignes (émetteur, imputation, mot) écrites. */
  lignesNuages: number
  /** Lignes (émetteur, imputation) de refus écrites. */
  lignesRefus: number
  /** Lignes (imputation, mot) du nuage global écrites. */
  lignesGlobal: number
  /** Couples (imputation, mot) du global sans facture au journal, retirés. */
  globalRetires: number
  /** Somme des comptes du nuage global avant la reconstruction. */
  globalCompteAvant: number
  /** Somme des comptes du nuage global après la reconstruction. */
  globalCompteApres: number
}

/**
 * Reconstruit les nuages de mots PAR ÉMETTEUR, les refus et le nuage GLOBAL
 * depuis le journal (gestion seule, idempotent) : factures à une imputation et
 * lignes claires, jamais une facture à plusieurs imputations sans lignes.
 */
export async function reconstruireEmetteurs(): Promise<ResumeReconstruction> {
  const { data, error } = await supabase.rpc(
    'facturation_reconstruire_emetteurs',
  )
  if (error) throw error
  const r = (data ?? {}) as Record<string, unknown>
  const n = (k: string): number => {
    const v = r[k]
    return typeof v === 'number' ? v : 0
  }
  return {
    facturesUtilisees: n('factures_utilisees'),
    facturesIgnorees: n('factures_ignorees'),
    facturesReprises: n('factures_reprises'),
    lignesNuages: n('lignes_nuages'),
    lignesRefus: n('lignes_refus'),
    lignesGlobal: n('lignes_global'),
    globalRetires: n('global_retires'),
    globalCompteAvant: n('global_compte_avant'),
    globalCompteApres: n('global_compte_apres'),
  }
}

/** Pose le nom du fichier d'une facture apprise (une seule fois, jamais réécrit). */
export async function nommerLearnedDoc(
  hash: string,
  nom: string,
): Promise<void> {
  const { error } = await supabase.rpc('facturation_learned_docs_nommer', {
    p_hash: hash,
    p_nom: nom,
  })
  if (error) throw error
}

/** Mémoire émetteur → (code, compte) dérivée de l'historique (vue facturation_issuer_memory).
 *  Alimente la pré-sélection du compte habituel d'un émetteur. Propage l'erreur (vue absente
 *  → modèle vide côté appelant, dégradation gracieuse). */
export async function fetchIssuerMemory(): Promise<IssuerMemory> {
  const perIssuer: IssuerMemory['perIssuer'] = {}
  // Clé unique de la vue = son GROUP BY (issuer, code, compte).
  const rows = await readAllPages<{
    issuer: string
    code_analytique: string
    compte: string
    n: number
  }>((from, to) =>
    supabase
      .from('facturation_issuer_memory')
      .select('issuer, code_analytique, compte, n')
      .order('issuer', { ascending: true })
      .order('code_analytique', { ascending: true })
      .order('compte', { ascending: true })
      .range(from, to),
  )
  for (const r of rows) {
    const byCode = (perIssuer[r.issuer] ??= {})
    const byCompte = (byCode[r.code_analytique] ??= {})
    byCompte[r.compte] = r.n
  }
  return { perIssuer }
}

/** Désapprend EXACTEMENT le document `hash` (rejeu serveur des deltas) puis retire
 *  l'entrée. Rend `true` / `false` si la base dit si quelque chose a été oublié,
 *  `null` si elle ne le dit pas (fonction `void`) : l'appelant relit alors. */
export async function forgetLearnedDoc(hash: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc(
    'facturation_learned_docs_forget',
    {
      p_hash: hash,
    },
  )
  if (error) throw error
  const v: unknown = data
  return typeof v === 'boolean' ? v : null
}

/** Factures déjà tamponnées d'UN fournisseur qui portent un numéro (dernière
 *  version de chacune), pour le doublon par numéro. Propage l'erreur. */
export async function fetchNumerosEmetteur(
  issuer: string,
): Promise<FactureNumerotee[]> {
  const { data, error } = await supabase
    .from('facturation_versions')
    .select('hash, version, issuer, numero, created_at, nom_fichier')
    .eq('issuer', issuer)
    .not('numero', 'is', null)
    .order('version', { ascending: false })
    .limit(500)
  if (error) throw error
  const vu = new Set<string>()
  const out: FactureNumerotee[] = []
  for (const r of (data ?? []) as {
    hash: string
    issuer: string
    numero: string
    created_at: string
    nom_fichier: string | null
  }[]) {
    if (vu.has(r.hash)) continue
    vu.add(r.hash)
    out.push({
      hash: r.hash,
      issuer: r.issuer,
      numero: r.numero,
      tamponneeLe: r.created_at,
      nomFichier: r.nom_fichier,
    })
  }
  return out
}

/** Le XML de la facture électronique et ses données rangées, gardés pour plus
 *  tard (`facturation_xml`, une ligne par facture, remplacée au tampon
 *  suivant). Rien ne les lit encore. */
export async function noterXml(hash: string, xml: string): Promise<void> {
  const donnees = lireDonneesFacture(xml)
  if (!donnees) return
  const { error } = await supabase.rpc('facturation_noter_xml', {
    p_hash: hash,
    p_donnees: donnees,
    p_xml: xml,
  })
  if (error) throw error
}

/** En-tête (numéro, date, totaux) de la DERNIÈRE version de chaque facture qui
 *  en a un, pour la recherche de l'historique. Une lecture, bornée. */
export async function fetchEntetesHistorique(): Promise<
  Record<string, EnteteVersion & { echeance: string }>
> {
  const { data, error } = await supabase
    .from('facturation_versions')
    .select(
      'hash, version, numero, date_facture, total_ht, total_ttc, entete_xml, date_echeance',
    )
    .not('numero', 'is', null)
    .order('version', { ascending: false })
    .limit(5000)
  if (error) throw error
  const out: Record<string, EnteteVersion & { echeance: string }> = {}
  for (const r of (data ?? []) as {
    hash: string
    date_echeance: string | null
    numero: string
    date_facture: string | null
    total_ht: number | string | null
    total_ttc: number | string | null
    entete_xml: boolean | null
  }[]) {
    if (Object.hasOwn(out, r.hash)) continue
    out[r.hash] = {
      numero: r.numero,
      date: r.date_facture ?? '',
      ht: Number(r.total_ht ?? 0),
      ttc: Number(r.total_ttc ?? 0),
      xml: r.entete_xml === true,
      // Lue dans le XML de la facture électronique, sinon vide.
      echeance: r.date_echeance ?? '',
    }
  }
  return out
}
