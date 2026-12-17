import {
  fournisseurLivre,
  fournisseurLivreDans,
} from '#/lib/facturation/fournisseursLivres.ts'
import type { FournisseurLivre } from '#/lib/facturation/fournisseursLivres.ts'
import type { EtatEmetteurs } from '#/lib/facturation/nuagesEmetteur.ts'
import { emetteurValide } from '#/lib/facturation/nuagesEmetteur.ts'
import { estMotVide, tokenize } from '#/lib/facturation/wordpool.ts'

/*
 * LE moteur d'imputation (logique pure, sans IA). Trois cas, dans cet ordre :
 *
 * A. FOURNISSEUR CONNU (au moins une facture) : SON HISTOIRE décide.
 *    Chaque imputation est jugée SEULE d'après les mots (voir plus bas). Si les mots
 *    ne désignent rien, son imputation HABITUELLE est proposée (une seule, sur au
 *    moins 80 % de ses factures), à `HABITUDE_PROBA`. Exception : dès `EMETTEUR_MUR`
 *    factures, son vocabulaire est connu ; des mots qui parlent mais ne suffisent pas
 *    disent alors « facture inhabituelle » : rien n'est proposé. Un fournisseur dont
 *    on ne retient AUCUN mot (Expedia… ou factures sans ligne claire) est jugé sur son
 *    habitude d'abord : les mots des autres ne disent rien de lui.
 * B. INCONNU DE LA LISTE LIVRÉE (Expedia, Coriolis…) : son imputation, rien d'autre.
 *    La liste ne parle JAMAIS pour un fournisseur connu : s'il a été rangé ailleurs,
 *    c'est l'utilisateur qui a raison.
 * C. INCONNU : les mots appris chez les AUTRES fournisseurs, sinon rien
 *    (décision utilisateur : rien plutôt qu'une devinette).
 *
 * AVANT TOUT (2026-12-14) : la RÈGLE écrite par la personne, « toujours cette
 * imputation pour ce fournisseur » (`EntreeV2.regle`). Elle passe avant ce qui est
 * appris et avant la liste livrée ; seule une interdiction la retire.
 *
 * LES MOTS. Pour une imputation, un modèle de Bernoulli (présence des mots) :
 *      q = part des factures de l'imputation qui contiennent le mot ;
 *      b = part des AUTRES factures qui le contiennent (le bruit de fond).
 *    Lus dans le nuage du fournisseur × imputation, avec un REPLI pondéré vers le
 *    nuage global tant qu'il a peu de factures (poids = n / (n + REPLI)). Le nuage
 *    global se compte en FOURNISSEURS, une voix chacun, sans celle du fournisseur
 *    jugé ; les MOTS COURANTS sont ignorés partout (`motsPertinents.ts`).
 *    - mot PRÉSENT plus fréquent ici que dans le fond : + ln(q / b). Un mot présent
 *      qui ne la concerne pas ne compte pas contre elle (il est à une autre ligne) ;
 *    - mot ABSENT que l'imputation porte d'habitude : ln((1 − q) / (1 − b)) ;
 *    - COUVERTURE = présents / (présents − absents) : la part de ce que l'imputation
 *      montre d'habitude, retrouvée ici. C'est le signal principal, sans échelle ;
 *    - habitude (part de ses factures qui portent l'imputation), en log-cote ;
 *    - refus (proposée puis retirée) : voir `retraitRefus`.
 *    Le score devient un pourcentage par une régression logistique apprise au banc
 *    (`REGLAGES_V2`), plafonné (`plafondProba`) : jamais 100 %. Est proposée CHAQUE
 *    imputation au-dessus du seuil et soutenue par au moins un mot.
 *
 * MESURÉ PUIS ÉCARTÉ le 2026-12-13 (34 factures réelles, 10 bases de 19
 * fournisseurs, 686 PDF générés), à ne pas réessayer sans mesure neuve :
 *    - montant habituel (± 3 %) : aucun effet, retiré ;
 *    - liste livrée aussi semée dans le nuage global : doublon de B, retiré ;
 *    - descriptions du plan analytique comme premier savoir : deux fois plus
 *      d'imputations fausses chez les inconnus ;
 *    - « comme la facture la plus ressemblante du fournisseur » : 187 factures
 *      exactes sur 393 contre 323 (fournisseurs à plusieurs imputations).
 */

/**
 * Ce que TOUS les fournisseurs disent ensemble, compté en FOURNISSEURS (une voix
 * chacun, `motsPertinents.ts`), numérateurs et dénominateurs.
 */
export interface NuageGlobal {
  /** Imputation → mot → nombre de fournisseurs. */
  voix: Record<string, Record<string, number>>
  /** Mot → nombre de fournisseurs, toutes imputations (un fournisseur à deux
   *  imputations ne compte qu'une fois). */
  total: Record<string, number>
  /** Mots courants, ignorés partout. */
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
  /** Nom du fournisseur CHOISI à la main : c'est lui qu'on cherche dans la liste
   *  livrée, plus le texte. */
  nomChoisi?: string
  emetteur: string | null
  /** Imputations interdites pour cet émetteur (denylist). */
  deny?: Set<string>
  /** Imputations FIXÉES par la personne pour ce fournisseur (sa règle). */
  regle?: readonly string[]
}

export interface ScoreV2 {
  code: string
  /** Pourcentage calibré, dans [0, 1]. */
  proba: number
  /** Mots présents qui ont parlé pour l'imputation (les plus forts d'abord). */
  mots: string[]
  /** Nombre de mots présents qui ont parlé (absent : fournisseur livré). */
  parlants?: number
  /** Parmi eux, ceux que plusieurs fournisseurs ont appris pour cette imputation
   *  (un mot d'un seul fournisseur peut venir de ses conditions générales). */
  partages?: number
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
  /** Cas B : fournisseur de la liste livrée. */
  livre?: FournisseurLivre
  /** Vrai quand les imputations viennent de la règle écrite par la personne. */
  regle?: boolean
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
 * factures : plus proposée).
 * Seuil 0,5 : proposée si plus probable que non (0,4 et 0,6 font à peine mieux sur
 * une mesure et pire sur l'autre).
 */
export const REGLAGES_V2: ReglagesV2 = {
  aPresents: 0.17,
  aCouverture: 9.07,
  aHabitude: 0.3,
  constante: -4.78,
  refus: 4,
  seuil: 0.5,
}

/** Factures d'un émetteur avant que son vocabulaire soit tenu pour connu : il ne
 *  propose plus que ses imputations, et des mots insuffisants valent un doute. */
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
/** Pourcentage affiché d'un fournisseur de la liste livrée, jamais vu (cas B). */
export const LIVRE_PROBA = 0.9
/** Pourcentage affiché d'une imputation fixée par la règle de la personne. */
export const REGLE_PROBA = 0.99
/** Pourcentage au plus d'une imputation proposée par la SEULE habitude : l'histoire du
 *  fournisseur ne prouve rien sur le contenu de CETTE facture. */
export const HABITUDE_PROBA = 0.6
/** Part de ses factures qui fait d'une imputation l'habituelle. */
const HABITUDE_PART = 0.8
/** Borne haute du nombre d'imputations proposées. */
export const PROPOSITIONS_MAX = 6
/** Refus DE SUITE (sans confirmation depuis) à partir desquels une imputation n'est
 *  plus proposée chez ce fournisseur : un changement d'habitude est pris à la 2e
 *  correction, au lieu de 28 à 45 (audit du 2026-12-14). */
export const REFUS_DE_SUITE = 2
/** Fournisseur INCONNU (et imputation qu'un fournisseur connu n'a jamais eue) :
 *  les mots des autres ne proposent qu'UNE imputation, à ce pourcentage, portée
 *  par ce nombre de fournisseurs, et sur au moins `INCONNU_MOTS_PARTAGES` mots que
 *  PLUSIEURS fournisseurs ont appris pour elle (un mot d'un seul fournisseur peut
 *  venir de ses conditions générales).
 *  Mesuré le 2026-12-14 : sans cette porte, 14 justes pour 83 fausses. Banc réel
 *  du 2026-12-17 (59 factures de la prod) : l'ancienne porte (4 mots parlants)
 *  laissait 4 propositions fausses à des inconnus, toutes sur des mots de contrat
 *  d'un seul fournisseur ; celle-ci 0, et 17 justes pour 0 fausse au banc des
 *  neufs (18 et 0 avant). */
export const INCONNU_PROBA = 0.6
export const INCONNU_FOURNISSEURS = 2
export const INCONNU_MOTS_PARTAGES = 2

/** Imputation que la personne a retirée deux fois de suite chez ce fournisseur. */
const stoppee = (c: ConnaissanceV2, e: string | null, code: string): boolean =>
  !!e && compte(c.emetteurs.refusDeSuite?.[e]?.[code]) >= REFUS_DE_SUITE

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

/** Caractéristiques d'une imputation pour une facture (le cœur du moteur). */
export function caracteristiques(
  code: string,
  mots: ReadonlySet<string>,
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
    n: nG,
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
  const manquants: [string, number][] = []
  let absents = 0
  const vocabulaire = new Set([
    ...Object.keys(sourceE.cellule),
    ...(w < 1 ? Object.keys(celluleG) : []),
  ])
  for (const t of vocabulaire) {
    if (mots.has(t) || g.courants.has(t) || estMotVide(t)) continue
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
  return {
    detail: {
      presents,
      absents,
      couverture: presents > 0 ? presents / (presents - absents) : 0,
      habitude,
      refus,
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
    retraitRefus(d.refus, d.facturesEmetteur, r)
  )
}

/**
 * Plafond du pourcentage selon les factures de l'imputation chez l'émetteur : 90 %
 * sans aucune, 95 % à trois, 99 % (jamais « 100 % » à l'écran) à partir de 27.
 */
export const plafondProba = (n: number): number =>
  Math.min(0.99, 1 - 0.1 / (1 + Math.max(0, n) / 3))

/** Imputations que ce fournisseur peut porter : les siennes dès qu'il est mûr, toutes
 *  celles déjà apprises avant ; jamais une interdite. */
export function imputationsPossibles(
  entree: EntreeV2,
  c: ConnaissanceV2,
): string[] {
  const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
  const vues = e ? Object.keys(c.emetteurs.facturesCode[e] ?? {}) : []
  const mur = e ? compte(c.emetteurs.factures[e]) >= EMETTEUR_MUR : false
  const toutes = mur
    ? vues
    : [
        ...vues,
        ...Object.keys(c.global.fournisseursCode),
        ...Object.keys(c.global.voix),
      ]
  return [...new Set(toutes)].filter(
    (code) => !entree.deny?.has(code) && !stoppee(c, e, code),
  )
}

/** L'imputation habituelle d'un fournisseur connu : UNE seule sur au moins
 *  `HABITUDE_PART` de ses factures (deux toujours ensemble : en choisir une serait une
 *  devinette), ni interdite, ni plus souvent refusée que retenue. */
function imputationHabituelle(
  entree: EntreeV2,
  c: ConnaissanceV2,
): { code: string; part: number } | null {
  const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
  const total = e ? compte(c.emetteurs.factures[e]) : 0
  if (!e || total === 0) return null
  const fortes = Object.entries(c.emetteurs.facturesCode[e] ?? {})
    .map(([code, n]) => ({ code, n: compte(n), part: compte(n) / total }))
    .filter((x) => x.part >= HABITUDE_PART)
  if (fortes.length !== 1) return null
  const [{ code, n, part: p }] = fortes
  if (entree.deny?.has(code) || stoppee(c, e, code)) return null
  if (compte(c.emetteurs.refus[e]?.[code]) > n) return null
  return { code, part: p }
}

export function detectV2(
  entree: EntreeV2,
  c: ConnaissanceV2,
  r: ReglagesV2 = REGLAGES_V2,
): DetectionV2 {
  const e = emetteurValide(entree.emetteur) ? entree.emetteur : null
  const factures = e ? compte(c.emetteurs.factures[e]) : 0

  // La règle de la personne : ses imputations, rien d'autre.
  const fixees = [...new Set(entree.regle ?? [])].filter(
    (code) => !entree.deny?.has(code),
  )
  if (fixees.length)
    return {
      codes: fixees,
      scores: fixees.map((code) => ({
        code,
        proba: REGLE_PROBA,
        mots: [],
        manquants: [],
        detail: {
          presents: 0,
          absents: 0,
          couverture: 0,
          habitude: 0,
          refus: 0,
          facturesEmetteur: e ? compte(c.emetteurs.facturesCode[e]?.[code]) : 0,
        },
      })),
      abstention: false,
      habitudeSeule: false,
      regle: true,
    }

  // B. Jamais vu, mais de la liste livrée : son imputation, rien d'autre.
  const livre =
    factures > 0
      ? null
      : entree.nomChoisi === undefined
        ? fournisseurLivreDans(entree.texte)
        : fournisseurLivre(entree.nomChoisi)
  if (livre && !entree.deny?.has(livre.code))
    return {
      codes: [livre.code],
      scores: [
        {
          code: livre.code,
          proba: LIVRE_PROBA,
          mots: [livre.motCle],
          manquants: [],
          detail: {
            presents: MOT_MAX,
            absents: 0,
            couverture: 1,
            habitude: 0,
            refus: 0,
            facturesEmetteur: 0,
          },
        },
      ],
      abstention: false,
      habitudeSeule: false,
      livre,
    }

  // A et C. Les mots, imputation par imputation.
  const mots = new Set(tokenize(entree.texte))
  const scores: ScoreV2[] = imputationsPossibles(entree, c).map((code) => {
    const k = caracteristiques(code, mots, entree, c)
    return {
      code,
      proba: borner(
        Math.min(
          sigmoide(logitV2(k.detail, r)),
          plafondProba(k.detail.facturesEmetteur),
        ),
        0,
        1,
      ),
      parlants: k.parlants.length,
      partages: k.parlants.filter(
        ([t]) => compte(c.global.voix[code]?.[t]) >= INCONNU_FOURNISSEURS,
      ).length,
      mots: k.parlants.slice(0, 4).map(([t]) => t),
      manquants: k.manquants.slice(0, 4).map(([t]) => t),
      detail: k.detail,
    }
  })
  scores.sort((a, b) => b.proba - a.proba || (a.code < b.code ? -1 : 1))
  const habituelle = imputationHabituelle(entree, c)
  const sansSesMots =
    !!e &&
    Object.values(c.emetteurs.nuages[e] ?? {}).every(
      (m) => Object.keys(m).length === 0,
    )
  // C. Inconnu : une seule imputation, et seulement si plusieurs mots et plusieurs
  // fournisseurs la désignent. Sinon rien.
  // Fournisseur connu (banc réel du 2026-12-17) : une imputation qu'il n'a JAMAIS
  // eue demande les mêmes preuves que pour un inconnu. Un seul mot partagé
  // (« col », « fournisseur ») faisait proposer l'électricité à un grossiste.
  const inconnu = factures === 0
  const preuveForte = (s: ScoreV2) =>
    s.proba >= INCONNU_PROBA &&
    (s.partages ?? 0) >= INCONNU_MOTS_PARTAGES &&
    compte(c.global.fournisseursCode[s.code]) >= INCONNU_FOURNISSEURS
  const codes = scores
    .filter((s) => s.proba >= r.seuil && s.detail.presents > 0)
    .filter((s) =>
      inconnu || s.detail.facturesEmetteur === 0 ? preuveForte(s) : true,
    )
    .slice(0, inconnu ? 1 : PROPOSITIONS_MAX)
    .map((s) => s.code)
  if (codes.length && !(sansSesMots && habituelle))
    return { codes, scores, abstention: false, habitudeSeule: false }

  // A. Les mots ne désignent rien : l'habitude, sauf vocabulaire connu qui dit non.
  const doute =
    !sansSesMots &&
    factures >= EMETTEUR_MUR &&
    scores.some((s) => s.detail.presents > 0)
  if (doute || !habituelle)
    return { codes: [], scores, abstention: true, habitudeSeule: false }
  return {
    codes: [habituelle.code],
    scores: scores
      .map((s) =>
        s.code === habituelle.code
          ? { ...s, proba: Math.min(habituelle.part, HABITUDE_PROBA) }
          : s,
      )
      .sort((a, b) => b.proba - a.proba || (a.code < b.code ? -1 : 1)),
    abstention: false,
    habitudeSeule: true,
  }
}
