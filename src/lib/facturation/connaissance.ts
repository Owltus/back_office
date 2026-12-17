import type { Detection } from '#/lib/facturation/types.ts'
import type { LigneMemoire } from '#/lib/facturation/rangement.ts'
import type {
  ConnaissanceV2,
  DetectionV2,
  NuageGlobal,
} from '#/lib/facturation/detectV2.ts'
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
import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Entre la base, le moteur (`detectV2`) et l'écran — logique PURE.
 *
 * 1. CONNAISSANCE : l'écran lit, pour les seuls émetteurs des factures ouvertes,
 *    ce que l'apprentissage à la ligne sait d'eux (`SavoirEmetteur` : nuages,
 *    refus). Les comptes de factures viennent des lectures déjà faites
 *    (`facturation_issuer_codes`, `facturation_issuers.count`).
 * 2. ADAPTATEUR (`depuisV2`) : le résultat du moteur dans la forme `Detection` que
 *    l'écran affiche (`probaFor`, `scores`).
 * 3. PATCH OPTIMISTE (`appliquerAuSavoir`) : la règle de la base
 *    (`apprendreDocument` / `oublierDocument`) restreinte à un émetteur ;
 *    `appliquerAuPool` : la même règle pour le nuage global (`apportsGlobal`).
 */

/** Ce que l'apprentissage à la ligne sait d'UN émetteur (miroir de la base). */
export interface SavoirEmetteur {
  /** Imputation → mot → compte (`facturation_wordpool_emetteur`). */
  nuages: Record<string, Record<string, number>>
  /** Imputation → refus (`facturation_refus`). */
  refus: Record<string, number>
  /** Imputation → refus de suite, sans confirmation depuis (`refusDeSuite`). */
  refusDeSuite?: Record<string, number>
  /** Lignes cliquées sur ses dernières factures (`rangement.ts`). */
  lignes?: LigneMemoire[]
}

/**
 * Refus DE SUITE par imputation, d'après les dernières factures d'un fournisseur,
 * la plus récente d'abord : on compte les factures où l'imputation a été retirée,
 * jusqu'à la première qui la confirme.
 */
export function refusDeSuite(
  recentes: { codes: string[]; refus: string[] }[],
): Record<string, number> {
  const suite: Record<string, number> = {}
  const confirmees = new Set<string>()
  for (const d of recentes) {
    for (const code of d.refus)
      if (!confirmees.has(code)) suite[code] = (suite[code] ?? 0) + 1
    for (const code of d.codes) confirmees.add(code)
  }
  return suite
}

export const savoirVide = (): SavoirEmetteur => ({
  nuages: {},
  refus: {},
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
    facturesCode: {},
    factures: {},
  }
  for (const [e, s] of Object.entries(savoirs)) {
    etat.nuages[e] = s.nuages
    etat.refus[e] = s.refus
    if (s.refusDeSuite) (etat.refusDeSuite ??= {})[e] = s.refusDeSuite
  }
  for (const [e, cellule] of Object.entries(issuerCodes.perIssuer)) {
    const positifs = Object.entries(cellule).filter(([, n]) => n > 0)
    if (positifs.length) etat.facturesCode[e] = Object.fromEntries(positifs)
  }
  for (const i of issuers) if (i.count > 0) etat.factures[i.name] = i.count
  return etat
}

/** Nuage global de `detectV2` : voix, mots courants et comptes de fournisseurs. */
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
  return {
    voix: savoir.voix,
    total: savoir.total,
    courants: new Set(savoir.courants),
    fournisseursCode,
    fournisseurs,
  }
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
/**
 * Pourquoi une imputation est proposée, en une ligne. Un pourcentage ne disait pas
 * d'où il venait : affiché à 80 % pour un fournisseur inconnu, il n'était juste
 * qu'une fois sur 42 (audit du 2026-12-14).
 */
export function raisonDe(
  v2: DetectionV2,
  code: string,
  factures: number,
): string | undefined {
  if (!v2.codes.includes(code)) return undefined
  if (v2.regle) return 'Votre règle pour ce fournisseur'
  if (v2.livre) return "Fournisseur connu d'avance"
  const n = v2.scores.find((s) => s.code === code)?.detail.facturesEmetteur ?? 0
  if (factures <= 0) return "D'après d'autres fournisseurs, à vérifier"
  if (n <= 0) return 'Nouveau pour ce fournisseur, à vérifier'
  return `Sur ${n} de ses ${factures} facture${factures > 1 ? 's' : ''}`
}

/** `factures` : nombre de factures déjà apprises du fournisseur (0 : inconnu). */
export function depuisV2(v2: DetectionV2, factures = 0): Detection {
  const proposees = v2.scores.filter((s) => v2.codes.includes(s.code))
  const autres = v2.scores
    .filter((s) => !v2.codes.includes(s.code) && s.detail.presents > 0)
    .slice(0, SCORES_MONTRES)
  return {
    codes: [...v2.codes],
    scores: [...proposees, ...autres].map((s) => ({
      code: s.code,
      proba: borne(s.proba),
      words: [...s.mots],
      raison: raisonDe(v2, s.code, factures),
      sure: !!v2.regle || s.detail.facturesEmetteur >= 2,
      source:
        v2.habitudeSeule && v2.codes.includes(s.code)
          ? ('issuer' as const)
          : ('words' as const),
    })),
    abstained: v2.abstention,
    fromIssuerOnly: v2.habitudeSeule,
    ...(v2.regle && { fromRule: true }),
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
    facturesCode: {},
    factures: {},
  }
  const apres =
    signe === 1 ? apprendreDocument(etat, doc) : oublierDocument(etat, doc)
  // Refus de suite : la facture tamponnée devient la plus récente. Une annulation
  // ne les refait pas (relus à la prochaine lecture du fournisseur).
  const suite = { ...(savoir.refusDeSuite ?? {}) }
  if (signe === 1) {
    for (const code of doc.refus) suite[code] = (suite[code] ?? 0) + 1
    for (const code of doc.codes) delete suite[code]
  }
  return {
    // Les lignes cliquées (`rangement.ts`) ne se déduisent pas du document :
    // gardées telles quelles, puis relues (`patcherApres*`).
    ...savoir,
    nuages: apres.nuages[emetteur] ?? {},
    refus: apres.refus[emetteur] ?? {},
    refusDeSuite: suite,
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
