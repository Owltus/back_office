import { normalize } from '#/lib/facturation/text.ts'

/*
 * Nuages de mots pour l'imputation comptable — logique PURE (aucun React/DOM/
 * Supabase), testable en Node. Chaque code d'imputation a un sac de mots
 * (fréquences). Les poids sont 100 % AUTOMATIQUES et APPRIS DES DONNÉES : le
 * « poids de discriminance » (disc) mesure à quel point un mot est CONCENTRÉ sur
 * une imputation plutôt qu'étalé sur toutes (idf normalisé au nombre de codes).
 * Un mot répandu partout tombe au PLANCHER (jamais 0 : « filtrer, pas ignorer »),
 * un mot concentré vaut ~1. Le scoring TF-IDF/cosinus produit une vraie
 * probabilité ; on s'abstient si la preuve est mince. Sans IA / sans embeddings —
 * que de la statistique de fréquences, comparée d'une imputation à l'autre.
 */

export interface WordPool {
  perCode: Record<string, Record<string, number>> // code → { token: count }
}

// Amorçage « à froid » — liste VOLONTAIREMENT TRÈS COURTE : uniquement la grammaire FR, le
// squelette universel d'une facture et l'identité de l'hôtel — des mots sans AUCUN pouvoir
// discriminant quel que soit le fournisseur. Tout le RESTE (paiement, mentions légales, adresse,
// nom du fournisseur, du client…) n'est PLUS listé en dur : c'est le poids de discriminance appris
// (disc, cf. computeStats) qui le dévalue tout seul à partir des données, à mesure que la base
// grandit. On n'efface donc qu'un socle minimal ; on ne « décide » plus du bruit à la main.
/**
 * Vocabulaire ADMINISTRATIF d'une facture (audit du 2026-12-14) : mentions légales,
 * paiement, adresse, formules. Jamais le produit ni le service. Mesuré : ces mots
 * faisaient 61 % des fausses propositions (une ligne « capital », « conditions de
 * règlement » lue comme un produit). Ignorés à l'apprentissage ET à la lecture.
 */
const ADMINISTRATIF =
  'siret siren rcs ape naf capital social societe sas sarl sasu eurl siege immatriculee registre commerce tribunal greffe intracommunautaire intracom iban bic swift banque bancaire bancaires domiciliation virement cheque prelevement mandat echeance echeances reglement reglements paiement paiements payer acompte solde penalite penalites retard interets taux legal legale indemnite forfaitaire recouvrement escompte conditions condition generales reserve propriete loi decret adresse ladresse telephone tel fax mail email courriel www http com contact facturation facturee factures emission emise emis periode designation description libelle quantite qte unite unites unit montants totaux base bases hors taxe taxes exigible debits encaissement encaissements rue avenue boulevard bis cedex france compte clients numeros nombre duplicata original copie merci cordialement madame monsieur votre vous nous tout toute tous toutes non oui soit selon suivant ainsi dont lors entre apres avant etc eco participation contribution'.split(
    ' ',
  )

const STOPWORDS = new Set([
  ...ADMINISTRATIF,
  // Squelette universel d'une facture (jamais discriminant)
  'facture',
  'total',
  'ttc',
  'ht',
  'tva',
  'montant',
  'date',
  'numero',
  'num',
  'commande',
  'client',
  'reference',
  'ref',
  'quantite',
  'prix',
  'unitaire',
  'net',
  'brut',
  'remise',
  'euro',
  'euros',
  'page',
  'code',
  'article',
  // Grammaire FR (mots vides)
  'de',
  'des',
  'du',
  'la',
  'le',
  'les',
  'un',
  'une',
  'et',
  'ou',
  'en',
  'au',
  'aux',
  'pour',
  'par',
  'sur',
  'avec',
  'sans',
  'sous',
  'dans',
  'chez',
  'vers',
  'nos',
  'vos',
  'votre',
  'notre',
  'ce',
  'cette',
  'ces',
  'son',
  'sa',
  'ses',
  'leur',
  'leurs',
  'que',
  'qui',
  'est',
  'sont',
  'plus',
  'moins',
  // Identité de l'hôtel : sur TOUTES les factures, jamais discriminant
  'okko',
  'nantes',
])

/** Plafond de tokens conservés par code (bornage — voir aussi l'élagage SQL). */
export const STORAGE_TOP_K = 300
const BM25_K = 1.5
/** PLANCHER du poids de discriminance : un mot totalement transverse (présent dans TOUTES les
 *  imputations) ne vaut PAS 0 mais ce plancher — il pèse peu, mais n'est jamais effacé. Incarne
 *  le choix « réduire le poids, jamais ignorer ». Réglable à l'usage. */
export const DISC_FLOOR = 0.12
/** Seuils de MATURITÉ du modèle APPRIS (serveur, hors graine). En dessous, la base
 *  manque de références fiables et le système ne doit pas se prononcer avec assurance.
 *  Heuristiques (pas un nombre de factures) à ajuster à l'usage. */
export const MATURITY_MIN_CODES = 3 // codes non vides pour sortir de « vide »
export const MATURITY_OK_TOKENS = 60 // volume de tokens appris pour être « ok »

export interface Maturity {
  codes: number // nb de codes alimentés dans l'appris serveur
  tokens: number // somme des count appris
  level: 'vide' | 'faible' | 'ok'
}

/**
 * Mesure heuristique de la richesse de l'appris SERVEUR (pas la graine) : plus il y a
 * de codes alimentés et de tokens, plus les suggestions sont fiables. Sert à afficher
 * un avertissement et à tempérer la confiance affichée quand la base est immature.
 */
export function maturity(serverPool: WordPool): Maturity {
  let codes = 0
  let tokens = 0
  for (const cell of Object.values(serverPool.perCode)) {
    const counts = Object.values(cell)
    if (counts.length === 0) continue
    codes++
    for (const n of counts) tokens += n
  }
  const level: Maturity['level'] =
    tokens === 0
      ? 'vide'
      : codes < MATURITY_MIN_CODES || tokens < MATURITY_OK_TOKENS
        ? 'faible'
        : 'ok'
  return { codes, tokens, level }
}

/** Saturation du TF (BM25) : 100 factures identiques ne noient pas un code. */
const satTf = (tf: number) => (tf * (BM25_K + 1)) / (tf + BM25_K)

/** Mot jamais retenu ni lu (squelette de facture, vocabulaire administratif). */
export const estMotVide = (t: string): boolean => STOPWORDS.has(t)

/**
 * Avant `normalize`, qui SUPPRIME tout caractère hors ASCII : ligatures défaites
 * (NFKC : « ﬁ » → « fi »), « œ » → « oe », apostrophes et espaces insécables en
 * espace. Sans cela « l’adresse » devenait « ladresse », « cœur » « cur » et
 * « conﬁture » « conture ».
 */
const lisible = (s: string): string =>
  s
    .normalize('NFKC')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .replace(/[\u2018\u2019\u02bc\u00a0\u202f]/g, ' ')

/**
 * normalize → découpe en mots → hygiène : longueur 3–24, PAS de chiffre (écarte
 * dates, montants, n° de facture, réfs = source principale de bruit), hors mots
 * vides. C'est ce filtre qui garde le vocabulaire propre à grande échelle.
 */
export function tokenize(rawText: string): string[] {
  return normalize(lisible(rawText))
    .split(/[^a-z0-9]+/)
    .filter(
      (t) =>
        t.length >= 3 && t.length <= 24 && !/\d/.test(t) && !STOPWORDS.has(t),
    )
}

export interface Stats {
  N: number
  cf: Record<string, number> // fréquence globale (anti-hapax)
  disc: Record<string, number> // poids de discriminance ∈ [DISC_FLOOR, 1], appris inter-codes
  codes: string[]
}

/**
 * Statistiques du pool : fréquence globale (cf) et surtout le POIDS DE DISCRIMINANCE (disc) de
 * chaque token, appris de sa répartition d'une imputation à l'autre — le cœur du « comparer les
 * pools d'une imputation à l'autre ». concentration = log(N/df)/log(N) ∈ [0,1] : 1 = le token
 * n'apparaît que dans UN code (signal fort), 0 = il est dans TOUS (transverse : adresse, paiement,
 * mentions…). disc = DISC_FLOOR + (1-DISC_FLOOR)·concentration → jamais 0. Avec un seul code (N≤1)
 * aucune discrimination possible → disc = 1 partout.
 */
export function computeStats(pool: WordPool): Stats {
  const codes = Object.keys(pool.perCode)
  const N = codes.length
  const df: Record<string, number> = {}
  const cf: Record<string, number> = {}
  for (const c of codes)
    for (const [t, n] of Object.entries(pool.perCode[c])) {
      df[t] = (df[t] ?? 0) + 1
      cf[t] = (cf[t] ?? 0) + n
    }
  const disc: Record<string, number> = {}
  const lnN = N > 1 ? Math.log(N) : 0
  for (const [t, d] of Object.entries(df)) {
    const conc = lnN > 0 ? Math.min(1, Math.max(0, Math.log(N / d) / lnN)) : 1
    disc[t] = DISC_FLOOR + (1 - DISC_FLOOR) * conc
  }
  return { N, cf, disc, codes }
}

/** Poids d'un token au scoring = sa DISCRIMINANCE apprise (disc). SEUL effacement : l'hapax global
 *  (cf < 2 = vu une unique fois dans TOUTE la base → bruit OCR/typo, jamais un signal) ne vote pas.
 *  Aucun autre poids nul : un mot transverse pèse le PLANCHER, il n'est pas ignoré. */
function tokenWeight(t: string, s: Stats): number {
  if ((s.cf[t] ?? 0) < 2) return 0
  return s.disc[t] ?? DISC_FLOOR
}

function l2(vec: Record<string, number>): number {
  let sum = 0
  for (const v of Object.values(vec)) sum += v * v
  return Math.sqrt(sum)
}

/** Vecteur TF-IDF (avec saturation TF) d'un sac de tokens comptés. */
function vectorize(
  counts: Record<string, number>,
  s: Stats,
): Record<string, number> {
  const v: Record<string, number> = {}
  for (const [t, n] of Object.entries(counts)) {
    const w = satTf(n) * tokenWeight(t, s)
    if (w > 0) v[t] = w
  }
  return v
}

/** Compte les tokens d'une facture (pour l'apprentissage delta). */
export function countTokens(rawText: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of tokenize(rawText)) out[t] = (out[t] ?? 0) + 1
  return out
}

export interface RankedWord {
  token: string
  count: number
  /** Pouvoir votant RÉEL = satTf(count) × discriminance. 0 = hapax (bruit) ; faible = transverse
   *  (adresse, paiement…) ; fort = discriminant. Sert à la fois à trier l'affichage et il reflète
   *  EXACTEMENT ce qui pèse au scoring. */
  weight: number
}

/**
 * Mots d'un code CLASSÉS par pouvoir discriminant réel (fort d'abord). RIEN n'est masqué : un mot
 * transverse descend et pèse le plancher, il n'est jamais retiré. Le poids se JUGE sur TOUT le pool
 * (`stats = computeStats(pool)`), donc en comparant les imputations entre elles — pas sur la seule
 * cellule. Source UNIQUE partagée par l'affichage (galaxie, revue) et fidèle au scoring.
 */
export function rankWords(
  cell: Record<string, number>,
  stats: Stats,
): RankedWord[] {
  return Object.entries(cell)
    .map(([token, count]) => ({
      token,
      count,
      weight: satTf(count) * tokenWeight(token, stats),
    }))
    .sort((a, b) => b.weight - a.weight || b.count - a.count)
}

/** Cosinus minimal entre deux nuages de codes pour les juger CONFUSABLES (candidats à la
 *  revue). À affiner : sous TF-IDF, deux codes très proches plafonnent car les tokens
 *  partagés voient leur idf baisser. */
export const CONFUSABLE_MIN = 0.6

export interface CodePair {
  a: string
  b: string
  cosine: number
}

/** Cosinus TF-IDF entre les nuages de deux codes (même métrique que le scoring, mais
 *  nuage-vs-nuage). 0 si l'un est vide. */
export function codeCosine(pool: WordPool, a: string, b: string): number {
  const s = computeStats(pool)
  const va = vectorize(pool.perCode[a] ?? {}, s)
  const vb = vectorize(pool.perCode[b] ?? {}, s)
  const na = l2(va)
  const nb = l2(vb)
  if (na === 0 || nb === 0) return 0
  let dot = 0
  for (const [t, x] of Object.entries(va)) {
    const y = vb[t]
    if (y) dot += x * y
  }
  return dot / (na * nb)
}

/** Paires de codes dont le cosinus ≥ `minCosine`, triées décroissant — « codes qui se
 *  ressemblent trop » (à inspecter). Un seul `computeStats` partagé. */
export function confusableCodes(
  pool: WordPool,
  minCosine = CONFUSABLE_MIN,
): CodePair[] {
  const s = computeStats(pool)
  const codes = s.codes
  const vecs = new Map(codes.map((c) => [c, vectorize(pool.perCode[c], s)]))
  const norms = new Map(codes.map((c) => [c, l2(vecs.get(c)!)]))
  const out: CodePair[] = []
  for (let i = 0; i < codes.length; i++) {
    for (let j = i + 1; j < codes.length; j++) {
      const a = codes[i]
      const b = codes[j]
      const na = norms.get(a)!
      const nb = norms.get(b)!
      if (na === 0 || nb === 0) continue
      const va = vecs.get(a)!
      const vb = vecs.get(b)!
      let dot = 0
      for (const [t, x] of Object.entries(va)) {
        const y = vb[t]
        if (y) dot += x * y
      }
      const cosine = dot / (na * nb)
      if (cosine >= minCosine) out.push({ a, b, cosine })
    }
  }
  return out.sort((x, y) => y.cosine - x.cosine)
}
