import type { Detection } from '#/lib/facturation/types.ts'
import type {
  ConnaissanceV2,
  DetectionV2,
  NuageGlobal,
} from '#/lib/facturation/detectV2.ts'
import { motsDeGraine } from '#/lib/facturation/detectV2.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import {
  apportsGlobal,
  apprendreDocument,
  emetteurValide,
  oublierDocument,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type {
  DocumentAppris,
  EtatEmetteurs,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { SavoirGlobal } from '#/lib/facturation/motsPertinents.ts'
import { seedPool } from '#/lib/facturation/wordpool.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Bascule vers le moteur v2 (étape 8 du plan
 * `plan/facturation-apprentissage-par-ligne-2026-12-09/`) — logique PURE.
 *
 * 1. CONNAISSANCE : l'écran lit, pour les seuls émetteurs des factures ouvertes,
 *    ce que l'apprentissage à la ligne sait d'eux (`SavoirEmetteur` : nuages,
 *    refus, montants tamponnés). Les comptes de factures viennent des lectures
 *    déjà faites (`facturation_issuer_codes`, `facturation_issuers.count`).
 * 2. `detectV2` SEUL décide. Le repli sur l'ancien moteur pour un émetteur jeune
 *    (règle F5 de l'étape 8) est RETIRÉ après relecture (2026-12-09) : sur des
 *    fournisseurs neufs mêlés, il devinait juste 4 fois et faux 15 fois, pour une
 *    seule facture gagnée sur le journal réel. Rien proposé vaut mieux qu'une
 *    devinette (`9-validation-globale.md`, « Relectures et correctifs »).
 * 3. ADAPTATEUR (`depuisV2`) : le résultat garde la forme
 *    `Detection` que l'écran affiche (`probaFor`, `scores`) ; indices de la
 *    facture, fournisseur et guidage par famille viennent de l'ancienne détection.
 * 4. PATCH OPTIMISTE (`appliquerAuSavoir`) : la règle de la base
 *    (`apprendreDocument` / `oublierDocument`) restreinte à un émetteur ;
 *    `appliquerAuPool` : la même règle pour le nuage global (`apportsGlobal`).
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

/** Voix et totaux augmentés de la liste livrée : une voix par mot-clé, en cache
 *  (la détection est relancée pour chaque facture ouverte). */
const grainesCache = new WeakMap<
  SavoirGlobal,
  Pick<NuageGlobal, 'voix' | 'total' | 'courants'>
>()
function avecGraine(
  savoir: SavoirGlobal,
): Pick<NuageGlobal, 'voix' | 'total' | 'courants'> {
  const deja = grainesCache.get(savoir)
  if (deja) return deja
  const voix: NuageGlobal['voix'] = { ...savoir.voix }
  const total = { ...savoir.total }
  for (const [code, mots] of Object.entries(seedPool().perCode)) {
    const cellule = (voix[code] = { ...(voix[code] ?? {}) })
    for (const mot of Object.keys(mots)) {
      cellule[mot] = (cellule[mot] ?? 0) + 1
      total[mot] = (total[mot] ?? 0) + 1
    }
  }
  const graine = motsDeGraine()
  const courants = new Set(savoir.courants.filter((m) => !graine.has(m)))
  const out = { voix, total, courants }
  grainesCache.set(savoir, out)
  return out
}

/** Nuage global de `detectV2` : voix (graine + appris) et comptes de fournisseurs. */
export function nuageGlobal(
  savoir: SavoirGlobal,
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
): NuageGlobal {
  const fournisseursCode: Record<string, number> = {}
  for (const cellule of Object.values(issuerCodes.perIssuer))
    for (const [code, n] of Object.entries(cellule))
      if (n > 0) fournisseursCode[code] = (fournisseursCode[code] ?? 0) + 1
  const fournisseurs = issuers.filter((i) => i.count > 0).length
  return { ...avecGraine(savoir), fournisseursCode, fournisseurs }
}

export function connaissance(
  savoir: SavoirGlobal,
  savoirs: Record<string, SavoirEmetteur>,
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
): ConnaissanceV2 {
  return {
    emetteurs: etatEmetteurs(savoirs, issuerCodes, issuers),
    global: nuageGlobal(savoir, issuerCodes, issuers),
  }
}

const borne = (p: number) => Math.min(1, Math.max(0, p))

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

/**
 * Nuage global après un tampon (`signe` 1) ou son annulation (`signe` -1) :
 * miroir de `facturation_learn_document_v2` / `learned_docs_forget` (nuage
 * global), par la MÊME définition des apports que la base (`apportsGlobal`).
 * Un compte qui tombe à 0 disparaît, une imputation sans mot aussi (aucune
 * ligne en base), si bien qu'apprendre puis oublier redonne le nuage de départ.
 */
export function appliquerAuPool(
  pool: WordPool,
  doc: DocumentAppris,
  signe: 1 | -1,
): WordPool {
  const perCode: WordPool['perCode'] = {}
  for (const [c, cellule] of Object.entries(pool.perCode))
    perCode[c] = { ...cellule }
  for (const [code, mots] of Object.entries(apportsGlobal(doc))) {
    if (signe === -1 && !Object.hasOwn(perCode, code)) continue
    const cellule = (perCode[code] ??= {})
    for (const [t, n] of Object.entries(mots)) {
      if (signe === -1 && !(t in cellule)) continue
      const reste = Math.max(0, (cellule[t] ?? 0) + signe * n)
      if (reste > 0) cellule[t] = reste
      else delete cellule[t]
    }
    if (Object.keys(cellule).length === 0) delete perCode[code]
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
