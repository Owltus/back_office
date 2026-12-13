import { bumpIssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'
import type { CasMesure } from '#/lib/facturation/test/banc/mesures.ts'
import {
  apprendreDocument,
  etatEmetteursVide,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type {
  DocumentAppris,
  EtatEmetteurs,
  LigneNuage,
} from '#/lib/facturation/nuagesEmetteur.ts'
import { detectV2, REGLAGES_V2 } from '#/lib/facturation/detectV2.ts'
import type { ConnaissanceV2, ReglagesV2 } from '#/lib/facturation/detectV2.ts'
import {
  appliquerAuPool,
  depuisV2,
  nuageGlobal,
} from '#/lib/facturation/connaissance.ts'
import {
  estFournisseurLivre,
  sansMots,
} from '#/lib/facturation/fournisseursLivres.ts'
import { savoirGlobal } from '#/lib/facturation/motsPertinents.ts'

/*
 * Banc de mesure — REJEU « une facture à la fois » (pur, en mémoire, rien n'est écrit).
 *
 * Pour chaque facture, dans l'ordre des dates : le moteur ne connaît QUE les factures
 * d'avant (apprises en mémoire), propose ses imputations, puis la facture est apprise
 * avec la MÊME règle que la base aujourd'hui (`private.facturation_learn_document_v2`) :
 *  - nuage global : les apports de la facture (`apportsGlobal`, migration
 *    20261209130000) : lignes claires vers leur code, une imputation sans ligne à
 *    moitié, rien pour plusieurs imputations sans ligne ; produit cartésien pour
 *    une facture de l'ancien chemin (`ancienChemin`) ;
 *  - émetteur : +1 par code retenu (`facturation_issuer_codes_learn`), seulement si la
 *    clé d'émetteur fait au moins 4 caractères (même garde que la base).
 * Non reproduit (sans effet sur la mesure ou volontairement hors banc) : l'élagage
 * manuel des nuages (`facturation_wordpool_prune`, bouton de la page), la denylist
 * d'émetteurs (vide au banc), le guidage par famille (informatif, ne change pas les codes).
 *
 * Le moteur est INJECTÉ : une variante se compare au moteur en place sur les mêmes
 * factures.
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
  /**
   * Lignes apprises « à la ligne » (v2). Absentes (journal) : aucune ligne, donc la
   * règle « une imputation = la facture entière à moitié » de la base.
   */
  lignes?: LigneNuage[]
  /** Montants tamponnés par imputation (journal `montants`). */
  montants?: Record<string, number>
  /**
   * Facture apprise par l'ANCIEN chemin (`facturation_learn_document`, journal
   * `lignes` nul) : rien par émetteur, comme les factures tamponnées avant la bascule.
   */
  ancienChemin?: boolean
}

export interface EtatAppris {
  /** Nuages appris (comme `facturation_wordpool`). */
  pool: WordPool
  /** Émetteur → codes (comme `facturation_issuer_codes`). */
  issuerCodes: IssuerCodes
  /** Factures déjà apprises. */
  vues: number
  /** Apprentissage à la ligne, par émetteur (miroir de la base v2). */
  emetteurs: EtatEmetteurs
  /** Journal des factures apprises (d'où viennent mots courants et voix). */
  docs: DocumentAppris[]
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
  return {
    pool: { perCode: {} },
    issuerCodes: { perIssuer: {} },
    vues: 0,
    emetteurs: etatEmetteursVide(),
    docs: [],
  }
}

/** Sac de mots d'une facture : celui du texte, sinon celui du journal. */
export function motsDe(f: FactureBanc): Record<string, number> {
  return f.texte !== undefined ? countTokens(f.texte) : { ...(f.deltas ?? {}) }
}

/**
 * Texte à donner à un moteur qui lit du texte, pour une facture du journal (sac de
 * mots seulement) : chaque mot répété autant de fois qu'il a été compté. `tokenize`
 * en redonne EXACTEMENT le même sac (les mots du journal sont déjà normalisés, sans
 * chiffre, de 3 à 24 lettres, hors mots vides). Limite : la liste livrée
 * (`fournisseurLivreDans`) n'y voit que ces mots.
 */
export function texteDe(f: FactureBanc): string {
  if (f.texte !== undefined) return f.texte
  return Object.entries(f.deltas ?? {})
    .map(([mot, n]) => Array.from({ length: n }, () => mot).join(' '))
    .join(' ')
}

/**
 * Apprentissage d'une facture, mêmes règles que la base (immuable) : l'ancien
 * (produit cartésien) ET le v2 (`facturation_learn_document_v2` : lignes claires,
 * refus = imputations proposées puis retirées, montants).
 */
export function apprendre(
  etat: EtatAppris,
  f: FactureBanc,
  refus: string[] = [],
): EtatAppris {
  const codes = [...new Set(f.codes)]
  if (codes.length === 0) return etat
  const mots = motsDe(f)
  const brut: DocumentAppris = {
    emetteur: f.emetteur,
    codes,
    deltas: mots,
    lignes: f.ancienChemin ? null : (f.lignes ?? []),
    refus,
    montants: f.montants ?? null,
  }
  // Liste livrée : aucun mot retenu, comme au tampon.
  const doc = estFournisseurLivre(f.emetteur) ? sansMots(brut) : brut
  // Nuage global : mêmes apports que par émetteur (`apportsGlobal`, miroir de
  // `private.facturation_apports_global`) ; produit cartésien pour l'ancien chemin.
  const pool = appliquerAuPool(etat.pool, doc, 1)
  const issuerCodes =
    f.emetteur && f.emetteur.length >= EMETTEUR_MIN
      ? bumpIssuerCodes(etat.issuerCodes, f.emetteur, codes)
      : etat.issuerCodes
  const emetteurs = apprendreDocument(etat.emetteurs, doc)
  return {
    pool,
    issuerCodes,
    vues: etat.vues + 1,
    emetteurs,
    docs: [...etat.docs, doc],
  }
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
    etat = apprendre(
      etat,
      f,
      proposition.codes.filter((c) => !f.codes.includes(c)),
    )
  }
  return { cas, details, etatFinal: etat }
}

/** Savoir global (mots courants, voix), recalculé comme la base après chaque facture. */
const savoirsGlobaux = new WeakMap<EtatAppris, ConnaissanceV2>()
export function connaissanceDe(etat: EtatAppris): ConnaissanceV2 {
  const deja = savoirsGlobaux.get(etat)
  if (deja) return deja
  const out: ConnaissanceV2 = {
    emetteurs: etat.emetteurs,
    global: nuageGlobal(
      savoirGlobal(etat.docs),
      etat.issuerCodes,
      Object.entries(etat.emetteurs.factures).map(([name, count]) => ({
        name,
        display: name,
        count,
      })),
    ),
  }
  savoirsGlobaux.set(etat, out)
  return out
}

/** Moteur v2 (`detectV2`), réglages injectables (mutations, réglage au banc). */
export function moteurV2Avec(r: ReglagesV2 = REGLAGES_V2): Moteur {
  return (f, etat) => {
    const d = detectV2(
      { texte: texteDe(f), emetteur: f.emetteur },
      connaissanceDe(etat),
      r,
    )
    const probas: Record<string, number> = {}
    for (const s of d.scores)
      if (d.codes.includes(s.code)) probas[s.code] = s.proba
    return { codes: d.codes, probas }
  }
}

export const moteurV2: Moteur = moteurV2Avec()

/** Moteur tel que l'ÉCRAN l'affiche : `detectV2` passé par l'adaptateur `depuisV2`.
 *  Doit proposer exactement ce que propose `moteurV2`, aux mêmes pourcentages. */
export const moteurEcran: Moteur = (f, etat) => {
  const d = depuisV2(
    detectV2({ texte: texteDe(f), emetteur: f.emetteur }, connaissanceDe(etat)),
  )
  const probas: Record<string, number> = {}
  for (const s of d.scores ?? [])
    if (d.codes.includes(s.code)) probas[s.code] = s.proba
  return { codes: d.codes, probas }
}

/** Mutation grossière : propose tous les codes déjà vus, à 100 %. */
export const moteurToutProposer: Moteur = (_f, etat) => {
  const codes = Object.keys(etat.pool.perCode)
  return { codes, probas: Object.fromEntries(codes.map((c) => [c, 1])) }
}

/** Mutation grossière : ne propose jamais rien. */
export const moteurRien: Moteur = () => ({ codes: [], probas: {} })
