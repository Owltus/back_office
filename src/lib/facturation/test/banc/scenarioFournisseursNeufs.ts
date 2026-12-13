import { hasard } from '#/lib/facturation/test/banc/factures.ts'
import type { FactureBanc } from '#/lib/facturation/test/banc/rejouer.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'

/*
 * Banc de mesure — FOURNISSEURS JAMAIS VUS sur une base déjà remplie
 * (plan `facturation-mots-pertinents-2026-12-13`, étape 1). Tout est FICTIF, à graine.
 *
 * Ce que les autres scénarios ne montraient pas (deux fournisseurs en tout) :
 *  - un fournisseur surreprésenté (`SURREPRESENTE`, 12 factures), dont une partie
 *    des factures n'a aucune ligne claire : la règle apprend alors la facture
 *    ENTIÈRE, mentions légales comprises ;
 *  - un socle de mentions légales que chaque fournisseur reprend en partie ;
 *  - 40 % environ de fournisseurs aux factures lisibles mais SANS ligne claire ;
 *  - trois quincailliers qui vendent les MÊMES produits sous la même imputation
 *    (`PARTAGEE`) : leurs mots sont vus chez trois fournisseurs et doivent rester ;
 *  - des fournisseurs qui arrivent tard, dont certains avec une imputation que
 *    personne n'a encore portée (bonne réponse : ne rien proposer) ;
 *  - un fournisseur de la liste livrée (`SEED_RULES`), dont les lignes citent des
 *    noms de personnes (inventés).
 */

export const SURREPRESENTE = 'IMP-SUR'
export const PARTAGEE = 'IMP-VIS'
/** Imputation d'un fournisseur de la liste livrée (mot-clé `dayuse`). */
export const LIVREE = 'HECOMMOTAo'

const LEGAL =
  'siret siren capital social societe immatriculee registre commerce naf intracommunautaire tribunal greffe banque iban bic domiciliation virement echeance reglement penalites retard indemnite forfaitaire recouvrement escompte conditions generales vente reserve propriete livraison client adresse telephone courriel facturation numero commande reference designation quantite unitaire montant taux exigible legal mentions siege juridiction competente litige'.split(
    ' ',
  )

const SYLLABES =
  'bra vol tor mi quel dan fro lin sar pu ked ros tav mel gor ni zub cal dre fos jal nor pim rud sev tal vor xan yol zim'.split(
    ' ',
  )

/** Mot inventé, jamais rendu deux fois. */
function fabrique(r: () => number) {
  const vus = new Set<string>()
  return () => {
    for (;;) {
      const n = 3 + Math.floor(r() * 2)
      let mot = ''
      for (let i = 0; i < n; i++)
        mot += SYLLABES[Math.floor(r() * SYLLABES.length)]
      if (vus.has(mot)) continue
      vus.add(mot)
      return mot
    }
  }
}

interface FournisseurNeuf {
  cle: string
  codes: string[]
  factures: number
  /** Rang d'arrivée dans [0, 1]. */
  arrivee: number
  /** Ses factures ont-elles des lignes claires ? */
  clair: boolean
  entete: string[]
  legal: string[]
}

export interface ScenarioNeufs {
  factures: FactureBanc[]
  /** Vocabulaire de produits de chaque imputation. */
  produits: Record<string, string[]>
  /** Noms de personnes inventés, cités par le fournisseur de la liste livrée. */
  personnes: string[]
  legal: string[]
}

export function scenarioFournisseursNeufs(graine: number): ScenarioNeufs {
  const r = hasard(graine)
  const mot = fabrique(r)
  const liste = (n: number) => Array.from({ length: n }, mot)
  const tirer = <T>(l: T[], n: number): T[] => {
    const reste = [...l]
    const out: T[] = []
    while (out.length < n && reste.length)
      out.push(reste.splice(Math.floor(r() * reste.length), 1)[0])
    return out
  }

  const codes = [
    SURREPRESENTE,
    PARTAGEE,
    ...'ABCDEFGH'.split('').map((x) => `IMP-${x}`),
  ]
  const produits = Object.fromEntries(codes.map((c) => [c, liste(10)]))
  const personnes = liste(40)
  // Deux imputations que seuls des fournisseurs tardifs portent.
  const jamaisVues = ['IMP-Y', 'IMP-Z']
  for (const c of jamaisVues) produits[c] = liste(10)

  const fournisseurs: FournisseurNeuf[] = []
  const ajouter = (
    cle: string,
    codesF: string[],
    factures: number,
    arrivee: number,
    clair = r() < 0.6,
  ) =>
    fournisseurs.push({
      cle,
      codes: codesF,
      factures,
      arrivee,
      clair,
      entete: [cle, ...liste(5)],
      legal: tirer(LEGAL, 22 + Math.floor(r() * 16)),
    })

  ajouter(mot(), [SURREPRESENTE], 12, 0, true)
  for (let i = 0; i < 3; i++) ajouter(mot(), [PARTAGEE], 2, i * 0.25, true)
  for (const [i, c] of codes.slice(2).entries()) {
    const deux = r() < 0.3 ? [c, codes[2 + ((i + 3) % 8)]] : [c]
    ajouter(mot(), deux, 1 + Math.floor(r() * 4), r() * 0.6)
  }
  // Tardifs : une imputation déjà connue pour moitié, jamais vue pour les autres.
  for (const c of tirer(codes.slice(1), 4))
    ajouter(mot(), [c], 1, 0.7 + r() * 0.3)
  for (const c of jamaisVues) ajouter(mot(), [c], 1, 0.8 + r() * 0.2)
  ajouter('dayuse', [LIVREE], 3, 0.2, true)

  const factures: (FactureBanc & { rang: number })[] = []
  for (const f of fournisseurs)
    for (let k = 0; k < f.factures; k++) {
      const portes =
        f.codes.length > 1 && r() < 0.5
          ? f.codes
          : [f.codes[k % f.codes.length]]
      // Le surreprésenté : une facture sur quatre sans ligne claire.
      const claire = f.cle === fournisseurs[0].cle ? k % 4 !== 1 : f.clair
      const lignes = portes.flatMap((code) =>
        Array.from({ length: 2 + Math.floor(r() * 3) }, () => {
          const mots =
            code === LIVREE
              ? tirer(personnes, 2)
              : tirer(produits[code], 1 + Math.floor(r() * 3))
          return { code, texte: mots.join(' ') }
        }),
      )
      const texte = [
        ...f.entete,
        ...tirer(f.legal, Math.ceil(f.legal.length * 0.9)),
        ...lignes.map((l) => l.texte),
        // Un mot de passage (référence, contact), différent à chaque facture.
        mot(),
      ].join(' ')
      factures.push({
        id: `${f.cle}-${k + 1}`,
        emetteur: f.cle,
        codes: portes,
        texte,
        lignes: claire
          ? lignes.map((l) => ({
              code: l.code,
              montant: null,
              mots: countTokens(l.texte),
              claire: true,
            }))
          : [],
        rang:
          f.arrivee +
          (f.factures > 1 ? (k / (f.factures - 1)) * (1 - f.arrivee) : 0),
      })
    }
  factures.sort((a, b) => a.rang - b.rang || (a.id! < b.id! ? -1 : 1))
  return {
    factures: factures.map(({ rang: _rang, ...f }) => f),
    produits,
    personnes,
    legal: LEGAL,
  }
}
