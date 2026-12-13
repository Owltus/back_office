import { allRules, ISSUER_ONLY_MAX } from '#/lib/facturation/detect.ts'
import type { EtatEmetteurs } from '#/lib/facturation/nuagesEmetteur.ts'
import { emetteurValide } from '#/lib/facturation/nuagesEmetteur.ts'
import { normalize } from '#/lib/facturation/text.ts'
import { tokenize } from '#/lib/facturation/wordpool.ts'

/*
 * Détection v2 — CHAQUE imputation jugée SEULE (logique pure, sans IA).
 * Plan : `plan/facturation-apprentissage-par-ligne-2026-12-09/6-moteur-par-imputation.md`.
 *
 * 1. L'émetteur dit ce qui est POSSIBLE : les imputations déjà vues chez lui (en
 *    factures), moins les interdites. Émetteur inconnu ou trop jeune (moins de
 *    `EMETTEUR_MUR` factures) : toutes les imputations connues, nuage global.
 * 2. Les mots disent ce qui est VRAI. Pour chaque imputation possible, et pour elle
 *    seule, un modèle de Bernoulli (présence des mots, « Naive Bayes ») :
 *      q = part des factures de l'imputation qui contiennent le mot ;
 *      b = part des AUTRES factures qui le contiennent (le bruit de fond).
 *    Les deux sont lus dans le nuage de l'émetteur × imputation, avec un REPLI pondéré
 *    vers le nuage global tant que l'émetteur × imputation a peu de factures (poids de
 *    l'émetteur = n / (n + REPLI)). Depuis 20261209130000, le nuage global suit les
 *    mêmes apports que par émetteur (lignes claires, une imputation sans ligne à
 *    moitié, rien pour plusieurs imputations sans ligne). L'apprentissage repart de
 *    zéro le 2026-12-09 (`11-depart-a-zero.md`) : plus aucune facture de l'ancien
 *    chemin (produit cartésien), d'où le retrait de la parade `transverses` (mots
 *    d'en-tête rangés sous toutes les imputations), sans effet mesuré sur un
 *    global propre.
 *    Le nuage global se compte en FOURNISSEURS, une voix chacun, et les MOTS
 *    COURANTS (vus chez 3 fournisseurs et sous 2 imputations) sont ignorés partout,
 *    présents comme absents (2026-12-13, `motsPertinents.ts`) : une seule facture de
 *    maintenance apprise en entier faisait proposer la maintenance à presque tout
 *    nouveau fournisseur, par ses mentions légales.
 *    - mot PRÉSENT plus fréquent dans l'imputation que dans le fond : + ln(q / b)
 *      (« présents » ; un mot présent qui ne la concerne pas ne compte pas contre
 *      elle : il appartient à une autre ligne de la facture) ;
 *    - mot ABSENT que l'imputation porte d'habitude : ln((1 − q) / (1 − b)), négatif
 *      (« absents » : un mot sur presque toutes ses factures, absent ici, pèse lourd) ;
 *    - COUVERTURE = présents / (présents − absents) : la part de ce que l'imputation
 *      montre d'habitude qui se retrouve dans cette facture. C'est le signal principal,
 *      sans échelle : il vaut autant pour une facture de 10 mots que de 300 ;
 *    - habitude de l'émetteur (part de ses factures qui portent l'imputation) en
 *      log-cote ; elle déplace le score d'UNE imputation, jamais le nombre proposé ;
 *    - refus (proposée puis retirée chez cet émetteur) : rien tant qu'ils ne
 *      dépassent pas les factures qui la portent, puis − 4 × ln(1 + refus en trop) ;
 *    - montant proche d'un montant habituel (± 3 %) : petit appoint borné, seulement
 *      si au moins un mot parle déjà pour l'imputation (jamais suffisant seul) ;
 *    - mot-clé d'une règle livrée (`SEED_RULES`) : couche prioritaire de l'ancien
 *      moteur, gardée (au moins `REGLE_PROBA`).
 * 3. Le score devient un pourcentage par une régression logistique (Platt) apprise sur
 *    le banc puis écrite en constantes (`REGLAGES_V2`) : une proposition à X % est
 *    juste environ X fois sur 100 au banc. Jamais 100 % : plafond `plafondProba`
 *    selon le nombre de factures de l'imputation chez l'émetteur.
 * 4. Est proposée CHAQUE imputation au-dessus du seuil et soutenue par au moins un mot
 *    (pas de comparaison au meilleur, pas de plafond à 3 ; borne `PROPOSITIONS_MAX`).
 * 5. Abstention : aucun mot parlant pour aucune imputation → rien, sauf un émetteur
 *    mûr (en factures) et concentré sur UNE imputation (une seule à `CONCENTRE_PART`
 *    ou plus), proposée à `ISSUER_ONLY_MAX` au plus. Plusieurs imputations
 *    habituelles à égalité : rien (pas de devinette).
 */

/**
 * Ce que TOUS les fournisseurs disent ensemble, compté en FOURNISSEURS (une voix
 * chacun, `motsPertinents.ts`), numérateurs et dénominateurs. La liste livrée y vaut
 * une voix par mot-clé.
 */
export interface NuageGlobal {
  /** Imputation → mot → nombre de fournisseurs. */
  voix: Record<string, Record<string, number>>
  /** Mot → nombre de fournisseurs, toutes imputations (un fournisseur à deux
   *  imputations ne compte qu'une fois). */
  total: Record<string, number>
  /** Mots courants, ignorés partout (jamais un mot-clé livré). */
  courants: ReadonlySet<string>
  /** Imputation → nombre de fournisseurs qui la portent. */
  fournisseursCode: Record<string, number>
  /** Nombre de fournisseurs connus. */
  fournisseurs: number
}

export interface ConnaissanceV2 {
  emetteurs: EtatEmetteurs
  global: NuageGlobal
}

export interface EntreeV2 {
  texte: string
  emetteur: string | null
  /** Montants lus dans le PDF (euros), pour l'appoint « montant habituel ». */
  montants?: number[]
  /** Imputations interdites pour cet émetteur (denylist). */
  deny?: Set<string>
}

export interface ScoreV2 {
  code: string
  /** Pourcentage calibré, dans [0, 1]. */
  proba: number
  /** Mots présents qui ont parlé pour l'imputation (les plus forts d'abord). */
  mots: string[]
  /** Mots habituels de l'imputation absents de cette facture. */
  manquants: string[]
  /** Détail du score (explicabilité, et réglage au banc). */
  detail: Caracteristiques
}

export interface DetectionV2 {
  codes: string[]
  /** Toutes les imputations possibles, par pourcentage décroissant. */
  scores: ScoreV2[]
  abstention: boolean
  /** Vrai quand l'imputation proposée ne vient que de l'habitude de l'émetteur. */
  habitudeSeule: boolean
}

export interface Caracteristiques {
  /** Somme des ln(q / b) des mots présents qui parlent pour l'imputation. */
  presents: number
  /** Somme des ln((1 − q) / (1 − b)) des mots habituels absents (≤ 0). */
  absents: number
  /** Part des preuves qui est présente : presents / (presents − absents), dans [0, 1]. */
  couverture: number
  /** Log-cote de l'habitude (émetteur, replié vers le global). */
  habitude: number
  refus: number
  montant: boolean
  /** Factures de l'imputation chez l'émetteur. */
  facturesEmetteur: number
}

export interface ReglagesV2 {
  /** Poids de ln(1 + présents), de la couverture, de l'habitude, constante (Platt). */
  aPresents: number
  aCouverture: number
  aHabitude: number
  constante: number
  /** Retrait par refus en trop : refus × ln(1 + refus − factures), voir `retraitRefus`. */
  refus: number
  /** Appoint du montant habituel (log-cote). */
  montant: number
  /** Seuil de proposition (pourcentage calibré). */
  seuil: number
}

/**
 * Réglages du banc (plan, `6-moteur-par-imputation.md`, section Résultats).
 * Appris par régression logistique (Newton) sur la graine 20261209 du scénario
 * utilisateur, rejouée avec et sans lignes, puis vérifiés sur les graines 7 et 4242 :
 * `aPresents`, `aCouverture`, `constante`. Fixés à la main (le banc n'en a pas assez
 * pour les apprendre, ou les apprend à contresens) : `aHabitude` (laissée libre, elle
 * sortait NÉGATIVE, l'habitude aurait fait baisser une imputation fréquente),
 * `refus` (retrait 4 × ln(1 + refus en trop), `retraitRefus` : nul tant que les
 * refus ne dépassent pas les confirmations, décisif au-delà ; 8 refus pour 3
 * factures : plus proposée),
 * `montant` (appoint borné, sous l'effet d'un seul mot fort).
 * Seuil 0,5 : proposée si plus probable que non (0,4 et 0,6 font à peine mieux sur
 * une mesure et pire sur l'autre).
 */
export const REGLAGES_V2: ReglagesV2 = {
  aPresents: 0.17,
  aCouverture: 9.07,
  aHabitude: 0.3,
  constante: -4.78,
  refus: 4,
  montant: 0.4,
  seuil: 0.5,
}

/** Factures d'un émetteur avant qu'il restreigne les imputations possibles. */
export const EMETTEUR_MUR = 3
/** Poids du nuage de l'émetteur × imputation : n / (n + REPLI). */
export const REPLI = 2
/** Lissage : pseudo-factures vers le fond (q) et vers le plancher (b). */
const ALPHA = 1
const BETA = 1
/** Part de fond d'un mot jamais vu ailleurs. */
const FOND_MIN = 0.03
/** Bornes d'une part de présence. */
const Q_MIN = 0.005
const Q_MAX = 0.97
/** Bornes d'un mot (présent, absent). */
const MOT_MAX = 4
const ABSENT_MAX = 2.5
/** Écart relatif d'un montant « habituel ». */
const MONTANT_TOLERANCE = 0.03
/** Pourcentage plancher d'une imputation désignée par une règle livrée (comme `detect`). */
export const REGLE_PROBA = 0.6
/** Borne haute du nombre d'imputations proposées. */
export const PROPOSITIONS_MAX = 6
/** Émetteur « concentré » pour l'abstention : mûr et une imputation ≥ 80 % de ses factures. */
const CONCENTRE_MIN = 5
const CONCENTRE_PART = 0.8

const borner = (x: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(x) ? x : a))
/** Compte lu en base : entier positif ou nul (un compte négatif ou absent vaut 0). */
const compte = (x: number | undefined) =>
  x !== undefined && Number.isFinite(x) && x > 0 ? x : 0
/** Part stricte dans ]0, 1[, pour tout logarithme (comptes incohérents compris). */
const PART_MIN = 1e-4
const part = (x: number) => borner(x, PART_MIN, 1 - PART_MIN)
const sigmoide = (x: number) => 1 / (1 + Math.exp(-x))

/** Somme des comptes par mot sur toutes les imputations d'un nuage, en cache par objet. */
const totauxCache = new WeakMap<object, Record<string, number>>()
function totaux(
  parCode: Record<string, Record<string, number>>,
): Record<string, number> {
  const deja = totauxCache.get(parCode)
  if (deja) return deja
  const tot: Record<string, number> = {}
  for (const cellule of Object.values(parCode))
    for (const [t, n] of Object.entries(cellule)) tot[t] = (tot[t] ?? 0) + n
  totauxCache.set(parCode, tot)
  return tot
}

interface Source {
  /** Comptes de l'imputation. */
  cellule: Record<string, number>
  /** Comptes de toutes les imputations. */
  tot: Record<string, number>
  /** Factures de l'imputation, et des autres. */
  n: number
  autres: number
}

/**
 * Part de présence dans l'imputation (q) et dans le fond (b), lissées.
 *
 * ⚠ Mélange connu (relecture du 2026-12-09) : les nuages comptent des
 * OCCURRENCES (un mot répété sur trois lignes d'une même facture compte trois),
 * les dénominateurs des FACTURES. La présence 0/1 par facture exigerait de compter
 * autrement à l'écriture (`facturation_learn_document_v2`, base). q et b peuvent
 * donc dépasser leur sens de « part » ; `Q_MIN` / `Q_MAX` les bornent à l'usage,
 * et les réglages ont été appris avec ce biais. Borner les occurrences au nombre
 * de factures a été essayé : neutre au banc (+2 factures justes sur une graine,
 * +1 imputation en trop sur une autre) et +1 en trop sur le journal réel, donc
 * écarté. Les comptes négatifs (base incohérente) valent 0.
 */
function parts(s: Source, t: string): { q: number; b: number } {
  const nc = compte(s.cellule[t])
  const fond = Math.max(0, compte(s.tot[t]) - nc)
  const b = (fond + BETA * FOND_MIN) / (s.autres + BETA)
  const q = (nc + ALPHA * b) / (s.n + ALPHA)
  return { q, b }
}

/** Voix du nuage global moins celle d'un fournisseur (les mots de son nuage). */
const sansVoixCache = new WeakMap<
  object,
  WeakMap<object, Record<string, number>>
>()
function sansSaVoix(
  voix: Record<string, number>,
  siens: Record<string, number> | undefined,
): Record<string, number> {
  if (!siens) return voix
  let parVoix = sansVoixCache.get(siens)
  if (!parVoix) sansVoixCache.set(siens, (parVoix = new WeakMap()))
  const deja = parVoix.get(voix)
  if (deja) return deja
  const out = { ...voix }
  for (const t of Object.keys(siens)) {
    if (!Object.hasOwn(out, t) || compte(siens[t]) === 0) continue
    if (out[t] > 1) out[t] -= 1
    else delete out[t]
  }
  parVoix.set(voix, out)
  return out
}

/** Mots des règles livrées (graine du nuage global), calculés une fois. */
let grainePrete: Set<string> | null = null
export function motsDeGraine(): Set<string> {
  grainePrete ??= new Set(
    allRules().flatMap((r) => r.keywords.flatMap((k) => tokenize(k))),
  )
  return grainePrete
}

/** Ce qui ne dépend que de la facture (calculé une fois pour toutes les imputations). */
export interface ContexteFacture {
  mots: Set<string>
  /** Imputation → mot-clé d'une règle livrée trouvé dans le texte (`SEED_RULES`). */
  regles: Map<string, string>
  possibles: string[]
}

export function contexteFacture(
  entree: EntreeV2,
  c: ConnaissanceV2,
): ContexteFacture {
  const mots = new Set(tokenize(entree.texte))
  const texte = normalize(entree.texte)
  const regles = new Map<string, string>()
  for (const regle of allRules())
    for (const kw of regle.keywords)
      if (kw && !regles.has(regle.code) && texte.includes(kw))
        regles.set(regle.code, kw)
  return {
    mots,
    regles,
    possibles: imputationsPossibles(entree, c, [...regles.keys()]),
  }
}

/** Caractéristiques d'une imputation pour une facture (le cœur du moteur). */
export function caracteristiques(
  code: string,
  ctx: ContexteFacture,
  entree: EntreeV2,
  c: ConnaissanceV2,
): {
  detail: Caracteristiques
  parlants: [string, number][]
  manquants: [string, number][]
} {
  const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
  const E = c.emetteurs
  // Comptes lus en base : jamais négatifs, et une imputation n'a jamais plus de
  // factures que son émetteur (deux tables écrites ensemble, mais lues à part).
  const totalBrutE = e ? compte(E.factures[e]) : 0
  const nE = e ? compte(E.facturesCode[e]?.[code]) : 0
  const totalE = Math.max(totalBrutE, nE)
  const nuagesE = e ? (E.nuages[e] ?? {}) : {}
  const sourceE: Source = {
    cellule: nuagesE[code] ?? {},
    tot: totaux(nuagesE),
    n: nE,
    autres: Math.max(0, totalE - nE),
  }
  const g = c.global
  // Le nuage global est l'avis des AUTRES : la voix du fournisseur jugé en est
  // retirée (il parle déjà par son propre nuage). Sans cela, chacun de ses mots de
  // passage pesait une voix entière, et plus on apprenait, moins il était reconnu.
  const nG = Math.max(0, compte(g.fournisseursCode[code]) - (nE > 0 ? 1 : 0))
  const totalG = Math.max(compte(g.fournisseurs) - (totalE > 0 ? 1 : 0), nG)
  const celluleG = sansSaVoix(g.voix[code] ?? {}, nuagesE[code])
  const sourceG: Source = {
    cellule: celluleG,
    tot: sansSaVoix(g.total, sourceE.tot),
    // Une imputation semée sans fournisseur compte pour un.
    n: Math.max(nG, Object.keys(celluleG).length ? 1 : 0),
    autres: Math.max(0, totalG - nG),
  }
  const w = nE / (nE + REPLI)

  const partsMot = (t: string) => {
    const pe = parts(sourceE, t)
    const pg = parts(sourceG, t)
    return {
      q: borner(w * pe.q + (1 - w) * pg.q, Q_MIN, Q_MAX),
      b: borner(w * pe.b + (1 - w) * pg.b, Q_MIN, Q_MAX),
    }
  }

  const parlants: [string, number][] = []
  let presents = 0
  const mots = ctx.mots
  for (const t of mots) {
    if (g.courants.has(t)) continue
    if (!(t in sourceE.cellule) && !(t in celluleG)) continue
    const { q, b } = partsMot(t)
    const llr = Math.log(q / b)
    if (llr <= 0) continue
    const v = Math.min(llr, MOT_MAX)
    presents += v
    parlants.push([t, v])
  }
  // Mot-clé d'une règle livrée (sous-chaîne, comme l'ancien moteur) : un mot fort.
  const kw = ctx.regles.get(code)
  if (kw !== undefined && !parlants.some(([t]) => t === kw)) {
    presents += MOT_MAX
    parlants.push([kw, MOT_MAX])
  }

  const manquants: [string, number][] = []
  let absents = 0
  const graine = motsDeGraine()
  const vocabulaire = new Set([
    ...Object.keys(sourceE.cellule),
    ...(w < 1 ? Object.keys(celluleG) : []),
  ])
  for (const t of vocabulaire) {
    // Un mot-clé livré désigne UN fournisseur parmi d'autres : son absence ne dit rien.
    if (mots.has(t) || graine.has(t) || g.courants.has(t)) continue
    const { q, b } = partsMot(t)
    if (q <= b) continue
    const v = Math.max(Math.log((1 - q) / (1 - b)), -ABSENT_MAX)
    absents += v
    manquants.push([t, v])
  }

  // Habitude : part (lissée) des factures de l'émetteur qui portent l'imputation,
  // repliée vers la part globale tant que l'émetteur est jeune.
  const pE = part((nE + 0.5) / (totalE + 1))
  const pG = part((nG + 0.5) / (totalG + 1))
  const wE = totalE / (totalE + REPLI)
  const p = part(wE * pE + (1 - wE) * pG)
  const habitude = Math.log(p / (1 - p))

  const refus = e ? compte(E.refus[e]?.[code]) : 0
  const habituels = e ? (E.montants[e]?.[code] ?? []) : []
  const montant =
    presents > 0 &&
    (entree.montants ?? []).some((m) =>
      habituels.some(
        (h) =>
          Math.abs(h) > 0 && Math.abs(m - h) <= MONTANT_TOLERANCE * Math.abs(h),
      ),
    )

  return {
    detail: {
      presents,
      absents,
      couverture: presents > 0 ? presents / (presents - absents) : 0,
      habitude,
      refus,
      montant,
      facturesEmetteur: nE,
    },
    parlants: parlants.sort((a, b) => b[1] - a[1]),
    manquants: manquants.sort((a, b) => a[1] - b[1]),
  }
}

/**
 * Retrait des refus (log-cote) : RIEN tant que les refus ne dépassent pas les
 * confirmations (factures de l'imputation chez l'émetteur), puis
 * `r.refus × ln(1 + refus en trop)`. Un refus isolé ne fait donc jamais tomber
 * une imputation confirmée autant ou plus souvent ; 3 refus pour 2 factures
 * retirent 2,8 ; 8 refus pour 3 factures 7,2 (plus proposée).
 */
export function retraitRefus(
  refus: number,
  confirmations: number,
  r: Pick<ReglagesV2, 'refus'>,
): number {
  const enTrop = compte(refus) - compte(confirmations)
  return enTrop > 0 ? r.refus * Math.log1p(enTrop) : 0
}

/** Log-cote calibrée d'une imputation (Platt sur les caractéristiques). */
export function logitV2(d: Caracteristiques, r: ReglagesV2): number {
  return (
    r.constante +
    r.aPresents * Math.log1p(d.presents) +
    r.aCouverture * d.couverture +
    r.aHabitude * d.habitude -
    retraitRefus(d.refus, d.facturesEmetteur, r) +
    (d.montant ? r.montant : 0)
  )
}

/**
 * Plafond du pourcentage selon les factures de l'imputation chez l'émetteur : 90 %
 * sans aucune, 95 % à trois, 99 % (jamais « 100 % » à l'écran) à partir de 27.
 */
export const plafondProba = (n: number): number =>
  Math.min(0.99, 1 - 0.1 / (1 + Math.max(0, n) / 3))

/** Imputations possibles pour l'émetteur (règle 1 en tête). */
export function imputationsPossibles(
  entree: EntreeV2,
  c: ConnaissanceV2,
  /**
   * Imputations d'une règle livrée trouvée dans le texte. Hors mur de l'émetteur,
   * elles sont possibles même quand aucune facture ne les a encore apprises : une
   * base repartie de zéro (2026-12-09, `11-depart-a-zero.md`) n'a plus de nuage
   * global qui les contienne toutes, et les règles livrées ne servaient plus.
   */
  regles: string[] = [],
): string[] {
  const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
  const vues = e ? Object.keys(c.emetteurs.facturesCode[e] ?? {}) : []
  const mur = e ? (c.emetteurs.factures[e] ?? 0) >= EMETTEUR_MUR : false
  const toutes = mur
    ? vues
    : [
        ...vues,
        ...Object.keys(c.global.fournisseursCode),
        ...Object.keys(c.global.voix),
        ...regles,
      ]
  return [...new Set(toutes)].filter((code) => !entree.deny?.has(code))
}

export function detectV2(
  entree: EntreeV2,
  c: ConnaissanceV2,
  r: ReglagesV2 = REGLAGES_V2,
): DetectionV2 {
  const ctx = contexteFacture(entree, c)
  const scores: ScoreV2[] = []
  for (const code of ctx.possibles) {
    const k = caracteristiques(code, ctx, entree, c)
    // Règle livrée (mot-clé d'un fournisseur connu) : couche prioritaire de l'ancien
    // moteur, gardée telle quelle (au moins `REGLE_PROBA`, jamais diluée par les nuages).
    const proba = Math.max(
      Math.min(
        sigmoide(logitV2(k.detail, r)),
        plafondProba(k.detail.facturesEmetteur),
      ),
      ctx.regles.has(code) ? REGLE_PROBA : 0,
    )
    scores.push({
      code,
      proba: borner(proba, 0, 1),
      mots: k.parlants.slice(0, 4).map(([t]) => t),
      manquants: k.manquants.slice(0, 4).map(([t]) => t),
      detail: k.detail,
    })
  }
  scores.sort((a, b) => b.proba - a.proba || (a.code < b.code ? -1 : 1))

  const parlant = scores.some((s) => s.detail.presents > 0)
  if (!parlant) {
    // Aucun mot parlant : l'habitude d'un émetteur concentré, plafonnée, sinon rien.
    const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
    const total = e ? compte(c.emetteurs.factures[e]) : 0
    // UNE imputation, et une seule, au-dessus de `CONCENTRE_PART` : un émetteur
    // dont plusieurs imputations le sont porte d'habitude plusieurs imputations
    // ensemble, et choisir l'une d'elles serait une devinette (ex. 25 factures à
    // 4 imputations puis une à une seule, sans mot parlant).
    const concentrees = e
      ? Object.entries(c.emetteurs.facturesCode[e] ?? {}).filter(
          ([code, n]) =>
            !entree.deny?.has(code) &&
            total > 0 &&
            compte(n) / total >= CONCENTRE_PART,
        )
      : []
    const habituelle = concentrees.length === 1 ? concentrees[0] : undefined
    if (habituelle && total >= CONCENTRE_MIN) {
      const proba = Math.min(habituelle[1] / total, ISSUER_ONLY_MAX)
      const autres = scores.filter((s) => s.code !== habituelle[0])
      const sienne = scores.find((s) => s.code === habituelle[0])
      return {
        codes: [habituelle[0]],
        scores: sienne ? [{ ...sienne, proba }, ...autres] : autres,
        abstention: false,
        habitudeSeule: true,
      }
    }
    return { codes: [], scores, abstention: true, habitudeSeule: false }
  }

  const codes = scores
    .filter((s) => s.proba >= r.seuil && s.detail.presents > 0)
    .slice(0, PROPOSITIONS_MAX)
    .map((s) => s.code)
  return { codes, scores, abstention: codes.length === 0, habitudeSeule: false }
}
