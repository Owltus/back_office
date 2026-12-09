import type { Detection } from '#/lib/facturation/types.ts'
import type {
  ConnaissanceV2,
  DetectionV2,
  NuageGlobal,
} from '#/lib/facturation/detectV2.ts'
import { EMETTEUR_MUR, REGLAGES_V2 } from '#/lib/facturation/detectV2.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import {
  apprendreDocument,
  emetteurValide,
  oublierDocument,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type {
  DocumentAppris,
  EtatEmetteurs,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Bascule vers le moteur v2 (étape 8 du plan
 * `plan/facturation-apprentissage-par-ligne-2026-12-09/`) — logique PURE.
 *
 * 1. CONNAISSANCE : l'écran lit, pour les seuls émetteurs des factures ouvertes,
 *    ce que l'apprentissage à la ligne sait d'eux (`SavoirEmetteur` : nuages,
 *    refus, montants tamponnés). Les comptes de factures viennent des lectures
 *    déjà faites (`facturation_issuer_codes`, `facturation_issuers.count`).
 * 2. MOTEUR COMBINÉ (`detecterCombine`) : `detectV2` d'abord. REPLI sur l'ancien
 *    moteur seulement quand v2 ne propose rien ET que l'émetteur a moins de
 *    `REPLI_FACTURES` factures (v2 n'en sait pas assez) ; du repli, on ne garde
 *    que la MEILLEURE imputation, et seulement à `REPLI_SEUIL` ou plus. Règle
 *    choisie au banc (8-bascule.md, « Fait ») : elle garde les chiffres de v2 sur
 *    les factures générées et gagne une facture juste sur le journal réel, sans
 *    les imputations en trop de l'ancien (un repli « sans nuage » les remettait
 *    toutes : 30 en trop sur 40 factures).
 * 3. ADAPTATEUR (`depuisV2`, `depuisRepli`) : le résultat garde la forme
 *    `Detection` que l'écran affiche (`probaFor`, `scores`) ; indices de la
 *    facture, fournisseur et guidage par famille viennent de l'ancienne détection.
 * 4. PATCH OPTIMISTE (`appliquerAuSavoir`) : la règle de la base
 *    (`apprendreDocument` / `oublierDocument`) restreinte à un émetteur.
 */

/** Ce que l'apprentissage à la ligne sait d'UN émetteur (miroir de la base). */
export interface SavoirEmetteur {
  /** Imputation → mot → compte (`facturation_wordpool_emetteur`). */
  nuages: Record<string, Record<string, number>>
  /** Imputation → refus (`facturation_refus`). */
  refus: Record<string, number>
  /** Imputation → montants tamponnés (journal `montants`). */
  montants: Record<string, number[]>
}

export const savoirVide = (): SavoirEmetteur => ({
  nuages: {},
  refus: {},
  montants: {},
})

/** Factures d'un émetteur sous lesquelles le repli vers l'ancien moteur reste permis. */
export const REPLI_FACTURES = EMETTEUR_MUR
/** Pourcentage minimal de l'imputation gardée du repli. */
export const REPLI_SEUIL = REGLAGES_V2.seuil
/** Imputations montrées avec leur pourcentage (hors proposées). */
export const SCORES_MONTRES = 6

/** État par émetteur attendu par `detectV2`. */
export function etatEmetteurs(
  savoirs: Record<string, SavoirEmetteur>,
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
): EtatEmetteurs {
  const etat: EtatEmetteurs = {
    nuages: {},
    refus: {},
    montants: {},
    facturesCode: {},
    factures: {},
  }
  for (const [e, s] of Object.entries(savoirs)) {
    etat.nuages[e] = s.nuages
    etat.refus[e] = s.refus
    etat.montants[e] = s.montants
  }
  for (const [e, cellule] of Object.entries(issuerCodes.perIssuer)) {
    const positifs = Object.entries(cellule).filter(([, n]) => n > 0)
    if (positifs.length) etat.facturesCode[e] = Object.fromEntries(positifs)
  }
  for (const i of issuers) if (i.count > 0) etat.factures[i.name] = i.count
  return etat
}

/** Nuage global de `detectV2` : nuages (graine + appris) et comptes de factures. */
export function nuageGlobal(
  pool: WordPool,
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
): NuageGlobal {
  const facturesCode: Record<string, number> = {}
  for (const cellule of Object.values(issuerCodes.perIssuer))
    for (const [code, n] of Object.entries(cellule))
      if (n > 0) facturesCode[code] = (facturesCode[code] ?? 0) + n
  const factures = issuers.reduce((s, i) => s + Math.max(0, i.count), 0)
  return { pool, facturesCode, factures }
}

export function connaissance(
  pool: WordPool,
  savoirs: Record<string, SavoirEmetteur>,
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
): ConnaissanceV2 {
  return {
    emetteurs: etatEmetteurs(savoirs, issuerCodes, issuers),
    global: nuageGlobal(pool, issuerCodes, issuers),
  }
}

/** Le repli vers l'ancien moteur est-il permis pour cette détection v2 ? */
export function repliPermis(
  v2: DetectionV2,
  facturesEmetteur: number,
): boolean {
  return v2.codes.length === 0 && facturesEmetteur < REPLI_FACTURES
}

const borne = (p: number) => Math.min(1, Math.max(0, p))

/** Pourcentage d'un code dans une ancienne détection (comme `probaFor`). */
function probaAncienne(code: string, d: Detection): number {
  const sc = d.scores?.find((s) => s.code === code)
  if (sc) return borne(sc.proba)
  return code === d.code ? borne(d.confidence) : 0
}

/** Adaptateur : détection v2 → forme `Detection` de l'écran. */
export function depuisV2(ancienne: Detection, v2: DetectionV2): Detection {
  const proposees = v2.scores.filter((s) => v2.codes.includes(s.code))
  const autres = v2.scores
    .filter((s) => !v2.codes.includes(s.code) && s.detail.presents > 0)
    .slice(0, SCORES_MONTRES)
  return {
    ...ancienne,
    code: v2.codes.length ? v2.codes[0] : null,
    codes: [...v2.codes],
    confidence: proposees.length ? borne(proposees[0].proba) : 0,
    scores: [...proposees, ...autres].map((s) => ({
      code: s.code,
      proba: borne(s.proba),
      words: [...s.mots],
      source:
        v2.habitudeSeule && v2.codes.includes(s.code)
          ? ('issuer' as const)
          : ('words' as const),
    })),
    abstained: v2.abstention,
    fromIssuerOnly: v2.habitudeSeule,
  }
}

/** Repli : la meilleure imputation de l'ancien moteur, si elle atteint le seuil. */
export function depuisRepli(ancienne: Detection): Detection {
  const codes = ancienne.codes
    .slice(0, 1)
    .filter((c) => probaAncienne(c, ancienne) >= REPLI_SEUIL)
  return {
    ...ancienne,
    code: codes.length ? codes[0] : ancienne.code,
    codes,
    abstained: codes.length === 0,
    fromIssuerOnly: codes.length > 0 && !!ancienne.fromIssuerOnly,
  }
}

/** Moteur combiné : v2, puis le repli réglé en tête. */
export function detecterCombine(
  ancienne: Detection,
  v2: DetectionV2,
  facturesEmetteur: number,
): Detection {
  return repliPermis(v2, facturesEmetteur)
    ? depuisRepli(ancienne)
    : depuisV2(ancienne, v2)
}

/**
 * Patch optimiste du savoir d'un émetteur après un tampon (`signe` 1) ou une
 * annulation (`signe` -1) : la règle de la base, restreinte à cet émetteur.
 * Rend le savoir inchangé pour un autre émetteur ou un émetteur invalide.
 */
export function appliquerAuSavoir(
  savoir: SavoirEmetteur,
  emetteur: string,
  doc: DocumentAppris,
  signe: 1 | -1,
): SavoirEmetteur {
  if (doc.emetteur !== emetteur || !emetteurValide(emetteur)) return savoir
  const etat: EtatEmetteurs = {
    nuages: { [emetteur]: savoir.nuages },
    refus: { [emetteur]: savoir.refus },
    montants: { [emetteur]: savoir.montants },
    facturesCode: {},
    factures: {},
  }
  const apres =
    signe === 1 ? apprendreDocument(etat, doc) : oublierDocument(etat, doc)
  return {
    nuages: apres.nuages[emetteur] ?? {},
    refus: apres.refus[emetteur] ?? {},
    montants: apres.montants[emetteur] ?? {},
  }
}

/** Nuages globaux après l'oubli d'une facture (miroir de `learned_docs_forget`, 1). */
export function oublierDuPool(
  pool: WordPool,
  codes: string[],
  deltas: Record<string, number>,
): WordPool {
  const perCode: WordPool['perCode'] = {}
  for (const [c, cellule] of Object.entries(pool.perCode))
    perCode[c] = { ...cellule }
  for (const c of new Set(codes)) {
    if (!Object.hasOwn(perCode, c)) continue
    const cellule = perCode[c]
    for (const [t, n] of Object.entries(deltas)) {
      if (!(t in cellule)) continue
      const reste = Math.max(0, cellule[t] - n)
      if (reste > 0) cellule[t] = reste
      else delete cellule[t]
    }
  }
  return { perCode }
}

/** Émetteur → codes après l'oubli d'une facture (miroir de `learned_docs_forget`, 2). */
export function oublierDesCodes(
  model: IssuerCodes,
  emetteur: string,
  codes: string[],
): IssuerCodes {
  const perIssuer: IssuerCodes['perIssuer'] = {}
  for (const [k, cellule] of Object.entries(model.perIssuer))
    perIssuer[k] = { ...cellule }
  if (!Object.hasOwn(perIssuer, emetteur)) return { perIssuer }
  const cellule = perIssuer[emetteur]
  for (const c of new Set(codes)) {
    if (!(c in cellule)) continue
    const reste = Math.max(0, cellule[c] - 1)
    if (reste > 0) cellule[c] = reste
    else delete cellule[c]
  }
  return { perIssuer }
}

/** Dictionnaire des émetteurs après l'oubli d'une facture (`learned_docs_forget`, 3). */
export function oublierEmetteur(issuers: Issuer[], emetteur: string): Issuer[] {
  return issuers
    .map((i) =>
      i.name === emetteur ? { ...i, count: Math.max(0, i.count - 1) } : i,
    )
    .filter((i) => i.name !== emetteur || i.count > 0)
}
