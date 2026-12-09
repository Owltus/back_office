import { detect } from '#/lib/facturation/detect.ts'
import type { IssuerHint } from '#/lib/facturation/detect.ts'
import {
  bumpIssuerCodes,
  issuerMaturity,
  issuerPrior,
} from '#/lib/facturation/issuerCodes.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import {
  countTokens,
  mergePools,
  seedPool,
} from '#/lib/facturation/wordpool.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'
import type { CasMesure } from '#/lib/facturation/test/banc/mesures.ts'

/*
 * Banc de mesure — REJEU « une facture à la fois » (pur, en mémoire, rien n'est écrit).
 *
 * Pour chaque facture, dans l'ordre des dates : le moteur ne connaît QUE les factures
 * d'avant (apprises en mémoire), propose ses imputations, puis la facture est apprise
 * avec la MÊME règle que la base aujourd'hui (`private.facturation_learn_document`) :
 *  - nuages : le sac de mots de la facture ajouté au nuage de CHAQUE code retenu
 *    (produit cartésien codes × mots, `facturation_wordpool_learn`) ;
 *  - émetteur : +1 par code retenu (`facturation_issuer_codes_learn`), seulement si la
 *    clé d'émetteur fait au moins 4 caractères (même garde que la base).
 * Non reproduit (sans effet sur la mesure ou volontairement hors banc) : l'élagage
 * manuel des nuages (`facturation_wordpool_prune`, bouton de la page), la denylist
 * d'émetteurs (vide au banc), le guidage par famille (informatif, ne change pas les codes).
 *
 * Le moteur est INJECTÉ : l'étape 6 branchera le nouveau moteur à côté de l'ancien et
 * comparera sur les mêmes factures.
 */

export interface FactureBanc {
  id?: string
  /** Texte lu dans le PDF (comme `readNativeText`). Prioritaire sur `deltas`. */
  texte?: string
  /** Sac de mots figé au tampon (journal) quand le texte n'est plus disponible. */
  deltas?: Record<string, number>
  /** Clé d'émetteur (normalisée, comme en base) ; null = inconnu. */
  emetteur: string | null
  /** Imputations tamponnées (la vérité). */
  codes: string[]
  /** Date ISO, sert à l'ordre du rejeu. */
  date?: string
}

export interface EtatAppris {
  /** Nuages appris (comme `facturation_wordpool`, sans la graine). */
  pool: WordPool
  /** Émetteur → codes (comme `facturation_issuer_codes`). */
  issuerCodes: IssuerCodes
  /** Factures déjà apprises. */
  vues: number
}

export interface Proposition {
  codes: string[]
  /** Pourcentage affiché (0..1) par code proposé. */
  probas: Record<string, number>
}

export type Moteur = (facture: FactureBanc, etat: EtatAppris) => Proposition

export interface ResultatRejeu {
  cas: CasMesure[]
  /** Détail par facture, dans l'ordre du rejeu (pour enquêter sur un cas). */
  details: { facture: FactureBanc; proposition: Proposition }[]
  etatFinal: EtatAppris
}

/** Longueur minimale d'une clé d'émetteur pour qu'elle soit apprise (miroir de la base). */
const EMETTEUR_MIN = 4

export function etatVide(): EtatAppris {
  return { pool: { perCode: {} }, issuerCodes: { perIssuer: {} }, vues: 0 }
}

/** Sac de mots d'une facture : celui du texte, sinon celui du journal. */
export function motsDe(f: FactureBanc): Record<string, number> {
  return f.texte !== undefined ? countTokens(f.texte) : { ...(f.deltas ?? {}) }
}

/**
 * Texte à donner à un moteur qui lit du texte, pour une facture du journal (sac de
 * mots seulement) : chaque mot répété autant de fois qu'il a été compté. `tokenize`
 * en redonne EXACTEMENT le même sac (les mots du journal sont déjà normalisés, sans
 * chiffre, de 3 à 24 lettres, hors mots vides). Limite : les règles à mots-clés
 * (`SEED_RULES`, recherche de sous-chaîne) n'y voient que ces mots.
 */
export function texteDe(f: FactureBanc): string {
  if (f.texte !== undefined) return f.texte
  return Object.entries(f.deltas ?? {})
    .map(([mot, n]) => Array.from({ length: n }, () => mot).join(' '))
    .join(' ')
}

/** Apprentissage d'une facture, même règle que la base (immuable). */
export function apprendre(etat: EtatAppris, f: FactureBanc): EtatAppris {
  const codes = [...new Set(f.codes)]
  if (codes.length === 0) return etat
  const mots = motsDe(f)
  const pool = mergePools(etat.pool, {
    perCode: Object.fromEntries(codes.map((c) => [c, mots])),
  })
  const issuerCodes =
    f.emetteur && f.emetteur.length >= EMETTEUR_MIN
      ? bumpIssuerCodes(etat.issuerCodes, f.emetteur, codes)
      : etat.issuerCodes
  return { pool, issuerCodes, vues: etat.vues + 1 }
}

/** Rejoue les factures (triées par date si elles en ont, sinon dans l'ordre donné). */
export function rejouer(
  factures: FactureBanc[],
  moteur: Moteur,
  depart: EtatAppris = etatVide(),
): ResultatRejeu {
  const ordre = factures
    .map((f, i) => ({ f, i }))
    .sort((a, b) =>
      a.f.date && b.f.date && a.f.date !== b.f.date
        ? a.f.date < b.f.date
          ? -1
          : 1
        : a.i - b.i,
    )
    .map((x) => x.f)
  let etat = depart
  const cas: CasMesure[] = []
  const details: ResultatRejeu['details'] = []
  for (const f of ordre) {
    const t0 = performance.now()
    const proposition = moteur(f, etat)
    const ms = performance.now() - t0
    cas.push({
      attendus: [...new Set(f.codes)],
      proposes: [...new Set(proposition.codes)],
      probas: proposition.probas,
      ms,
    })
    details.push({ facture: f, proposition })
    etat = apprendre(etat, f)
  }
  return { cas, details, etatFinal: etat }
}

/**
 * Indice émetteur tel que `issuerHintFor` (FacturationBoard.tsx) le construit, sans
 * denylist ni famille : l'émetteur doit être connu (déjà appris), et ne pèse qu'une fois
 * « fort » (`ISSUER_STRONG_MIN` confirmations). Sinon `undefined` : mots seuls.
 * (`issuerHintFor` rend aussi un indice à prior vide quand seule la famille est prête :
 * sans effet sur les codes, donc équivalent ici.)
 */
export function indiceEmetteurAncien(
  emetteur: string | null,
  issuerCodes: IssuerCodes,
): IssuerHint | undefined {
  if (!emetteur || !(emetteur in issuerCodes.perIssuer)) return undefined
  const mat = issuerMaturity(issuerCodes, emetteur)
  if (!mat.strong) return undefined
  return {
    prior: issuerPrior(issuerCodes, emetteur),
    concentrated: mat.concentrated,
  }
}

/**
 * Adaptateur de l'ANCIEN moteur (`detect`, tel qu'appelé par `processInvoice`) : règles
 * livrées, nuages = graine + appris, indice émetteur. Le pourcentage d'un code proposé
 * est sa proba dans `scores` (celle que l'écran affiche), sinon la confiance globale
 * (règle, ou émetteur seul).
 */
export const moteurAncien: Moteur = (f, etat) => {
  const pool = mergePools(seedPool(), etat.pool)
  const d = detect(
    texteDe(f),
    undefined,
    pool,
    indiceEmetteurAncien(f.emetteur, etat.issuerCodes),
  )
  const probas: Record<string, number> = {}
  for (const code of d.codes)
    probas[code] = d.scores?.find((s) => s.code === code)?.proba ?? d.confidence
  return { codes: d.codes, probas }
}

/** Mutation grossière : propose tous les codes déjà vus, à 100 %. */
export const moteurToutProposer: Moteur = (_f, etat) => {
  const codes = Object.keys(etat.pool.perCode)
  return { codes, probas: Object.fromEntries(codes.map((c) => [c, 1])) }
}

/** Mutation grossière : ne propose jamais rien. */
export const moteurRien: Moteur = () => ({ codes: [], probas: {} })
