import { tokenize } from '#/lib/facturation/wordpool.ts'

/*
 * MOTS-CLÉS PAR IMPUTATION, écrits par la personne (logique pure, sans IA).
 *
 * Décision utilisateur du 2026-12-14. Un fournisseur jamais vu n'a souvent aucune
 * proposition : deux fournisseurs de la même imputation n'ont presque aucun mot en
 * commun, donc aucun calcul n'y change rien. La personne écrit quelques mots sûrs
 * par imputation (« extincteur », « ampoule »). Quand RIEN n'est proposé, les
 * imputations dont un mot-clé est lu sur la facture sont montrées comme des PISTES :
 * jamais pré-sélectionnées, un clic les retient. L'apprentissage ne les lit pas.
 *
 * Mesure du 2026-12-14 (liste écrite sans voir les factures) : 57 pistes justes pour
 * 11 fausses. C'est pourquoi une piste ne devient jamais une proposition.
 */

/** Imputation → ses mots-clés (miroir de `facturation_mots_cles`). */
export type MotsCles = Record<string, string[]>

export interface Piste {
  code: string
  /** Mots-clés de l'imputation lus sur la facture (tels qu'écrits par la personne). */
  mots: string[]
}

/** Pistes montrées au plus. */
export const PISTES_MAX = 3
/** Bornes d'un mot-clé et de la liste d'une imputation (miroir de la base). */
export const MOT_CLE_MIN = 2
export const MOT_CLE_MAX = 40
export const MOTS_CLES_MAX = 40

/** Liste propre depuis une saisie libre (virgules, points-virgules, retours). */
export function lireMotsCles(saisie: string): string[] {
  const mots = saisie
    .split(/[,;\n]+/)
    .map((m) => m.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter((m) => m.length >= MOT_CLE_MIN && m.length <= MOT_CLE_MAX)
  return [...new Set(mots)].sort().slice(0, MOTS_CLES_MAX)
}

/** Même mot au singulier et au pluriel (« extincteurs » = « extincteur »). */
const racine = (t: string): string =>
  t.length > 3 && /[sx]$/.test(t) ? t.slice(0, -1) : t

/** Mots lus d'un mot-clé (un mot-clé peut en compter plusieurs : « eau chaude »). */
export const motsDuMotCle = (motCle: string): string[] =>
  tokenize(motCle).map(racine)

/**
 * Un mot-clé ne sert à rien s'il ne contient aucun mot lisible : trop court, un
 * chiffre, ou un mot que la lecture ignore (« facture », « total »).
 */
export const motCleUtile = (motCle: string): boolean =>
  motsDuMotCle(motCle).length > 0

/**
 * Pistes d'une facture : les imputations dont au moins un mot-clé est lu en entier
 * (tous ses mots présents), celles qui en ont le plus d'abord. `exclues` : les
 * imputations interdites pour ce fournisseur ou déjà retenues.
 */
export function pistesMotsCles(
  texte: string,
  motsCles: MotsCles,
  exclues?: ReadonlySet<string>,
): Piste[] {
  const lus = new Set(tokenize(texte).map(racine))
  if (lus.size === 0) return []
  const pistes: Piste[] = []
  for (const [code, liste] of Object.entries(motsCles)) {
    if (exclues?.has(code)) continue
    const mots = liste.filter((m) => {
      const parts = motsDuMotCle(m)
      return parts.length > 0 && parts.every((t) => lus.has(t))
    })
    if (mots.length) pistes.push({ code, mots })
  }
  return pistes
    .sort((a, b) => b.mots.length - a.mots.length || (a.code < b.code ? -1 : 1))
    .slice(0, PISTES_MAX)
}
