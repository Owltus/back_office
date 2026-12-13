import { SEED_RULES } from '#/lib/facturation/constants.ts'
import { motsDuTexte } from '#/lib/facturation/issuers.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type {
  DocumentAppris,
  LigneNuage,
} from '#/lib/facturation/nuagesEmetteur.ts'

/*
 * Fournisseurs de la liste livrée (`SEED_RULES` : Expedia, Booking, Coriolis, KPMG…)
 * — logique PURE. L'app les reconnaît à leur nom : leurs factures n'ont rien à
 * apprendre de leurs mots, et celles des sites de réservation portent des NOMS DE
 * CLIENTS. Décision utilisateur du 2026-12-13 (D2) : aucun mot retenu, pour toute la
 * liste (plan `facturation-mots-pertinents-2026-12-13`, étape 5).
 *
 * Deux questions, deux réponses :
 *  - `fournisseurLivre(nom)` : le NOM d'un fournisseur. Seul juge de « aucun mot
 *    retenu » : une facture d'un autre peut citer « booking » ou « amex » ;
 *  - `fournisseurLivreDans(texte)` : qui facture, quand personne ne l'a dit (moteur).
 */

/** Marques écrites en deux mots (« OTA Insight », « Day Use ») : seuls ces
 *  mots-clés se cherchent à cheval sur des mots voisins (« Am Ex » n'est pas Amex). */
const COMPOSES = [
  'otainsight',
  'dayuse',
  'bnetwork',
  'loungeup',
  'lightspeed',
  'backyou',
  'olakala',
]
/** Mêmes fournisseurs sous leur nom complet ou celui de leur société. */
const NOMS_COMPLETS: Record<string, string> = {
  'american express': 'FACOMMENCo',
  'cheques vacances': 'FACOMMENCo',
  travelscape: 'HECOMMOTAo',
  'lodging partner services': 'HECOMMOTAo',
}
/** Mot-clé assez long pour commencer un mot (« ExpediaGroup », « bookingcom »)
 *  sans confusion (« Locamat » n'est pas Locam). */
const PREFIXE_MIN = 7

export interface FournisseurLivre {
  code: string
  motCle: string
}

/** Fournisseur de la liste reconnu à son nom, sinon null. */
export function fournisseurLivre(
  nom: string | null | undefined,
): FournisseurLivre | null {
  // Découpé AVANT de retirer quoi que ce soit : une espace insécable ou un tiret
  // long sépare deux mots.
  const mots = (nom ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  const phrase = ` ${mots.join(' ')} `
  for (const [complet, code] of Object.entries(NOMS_COMPLETS))
    if (phrase.includes(` ${complet} `)) return { code, motCle: complet }
  const est = (k: string) =>
    mots.some(
      (m, i) =>
        m === k ||
        (k.length >= PREFIXE_MIN && m.startsWith(k)) ||
        (COMPOSES.includes(k) &&
          (m + (mots[i + 1] ?? '') === k ||
            m + (mots[i + 1] ?? '') + (mots[i + 2] ?? '') === k)),
    )
  for (const r of SEED_RULES) {
    const motCle = r.keywords.find(est)
    if (motCle) return { code: r.code, motCle }
  }
  return null
}

export const estFournisseurLivre = (nom: string | null | undefined): boolean =>
  fournisseurLivre(nom) !== null

/**
 * Fournisseur de la liste lu dans le TEXTE d'une facture dont le fournisseur n'a
 * jamais été vu, en mots entiers (`dansTexte`). Deux imputations différentes dans le
 * même texte : aucun (on ne sait pas lequel facture).
 */
export function fournisseurLivreDans(texte: string): FournisseurLivre | null {
  const mots = motsDuTexte(texte)
  const lus = SEED_RULES.flatMap((r) =>
    (r.dansTexte ?? r.keywords)
      .filter((k) => mots.includes(` ${k} `))
      .map((motCle) => ({ code: r.code, motCle })),
  )
  return new Set(lus.map((l) => l.code)).size === 1 ? lus[0] : null
}

/** Ce fournisseur ne retient aucun mot : marqué en base, ou reconnu à son nom.
 *  La marque compte autant que le nom, réécrit à chaque tampon (« Expedia » puis
 *  « Travelscape », même SIREN). */
export const sansMotsRetenus = (
  f: Pick<Issuer, 'display' | 'sans_mots'> | undefined,
): boolean => !!f && (f.sans_mots === true || estFournisseurLivre(f.display))

/**
 * Le document sans AUCUN mot ; imputations, montants, refus et lignes restent.
 * `deltas` part avec les mots des lignes : sans ligne claire, la règle des apports
 * apprendrait la facture entière (pire que les lignes).
 */
export function sansMots<
  TLigne extends LigneNuage,
  TDoc extends Pick<DocumentAppris, 'deltas'> & { lignes: TLigne[] | null },
>(doc: TDoc): TDoc {
  return {
    ...doc,
    deltas: {},
    lignes: doc.lignes && doc.lignes.map((l) => ({ ...l, mots: {} })),
  }
}
