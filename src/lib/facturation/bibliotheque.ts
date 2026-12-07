/*
 * Bibliothèque des imputations — logique PURE (aucun React/DOM/Supabase).
 * Demande utilisateur du 2026-12-07 : « une bibliothèque des imputations possibles, avec
 * les codes et tout, bien présentée ». Vue en LECTURE du référentiel
 * (facturation_ref_imputations + dictionnaire des comptes), enrichie de ce que l'app a
 * appris : sur combien de factures chaque code a servi, et chez quels fournisseurs.
 * L'édition reste dans « Gérer les imputations ».
 */

import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type {
  BudgetLine,
  CompteLine,
  JournalEntry,
} from '#/lib/facturation/types.ts'

export interface CompteBiblio {
  compte: string
  /** Nom du compte (dictionnaire), '' s'il n'y est pas. */
  libelle: string
  /** Description du couple code + compte (exemples, fournisseurs). */
  description: string
  /** Factures apprises avec ce couple. */
  factures: number
}

export interface CodeBiblio {
  code: string
  label: string
  tags: string[]
  comptes: CompteBiblio[]
  /** Factures apprises avec ce code (tous comptes). */
  factures: number
  /** Fournisseurs qui ont reçu ce code, le plus fréquent d'abord. */
  fournisseurs: { nom: string; fois: number }[]
}

export interface SectionBiblio {
  nom: string
  codes: CodeBiblio[]
}

const SANS_SECTION = 'Autres'

/** Construit la bibliothèque, dans l'ordre du plan (sections et codes). */
export function construireBibliotheque(
  lignes: BudgetLine[],
  comptes: CompteLine[],
  issuerCodes: IssuerCodes,
  issuers: Issuer[],
  journal: JournalEntry[],
): SectionBiblio[] {
  const nomCompte = new Map(comptes.map((c) => [c.compte, c.libelle.trim()]))
  const affichage = new Map(issuers.map((i) => [i.name, i.display]))

  // Usage dans l'historique : par code, et par couple.
  const parCode = new Map<string, number>()
  const parCouple = new Map<string, number>()
  for (const e of journal) {
    for (const code of new Set(e.codes)) {
      parCode.set(code, (parCode.get(code) ?? 0) + 1)
      const compte = e.comptes?.[code]
      if (compte) {
        const k = `${code}|${compte}`
        parCouple.set(k, (parCouple.get(k) ?? 0) + 1)
      }
    }
  }

  // Fournisseurs par code.
  const fournisseurs = new Map<string, { nom: string; fois: number }[]>()
  for (const [cle, codes] of Object.entries(issuerCodes.perIssuer)) {
    const nom = affichage.get(cle) ?? cle
    for (const [code, fois] of Object.entries(codes)) {
      if (fois <= 0) continue
      const liste = fournisseurs.get(code) ?? []
      liste.push({ nom, fois })
      fournisseurs.set(code, liste)
    }
  }

  const sections = new Map<string, Map<string, CodeBiblio>>()
  for (const l of lignes) {
    const nomSection = l.category.trim() || SANS_SECTION
    let section = sections.get(nomSection)
    if (!section) {
      section = new Map()
      sections.set(nomSection, section)
    }
    let c = section.get(l.code)
    if (!c) {
      c = {
        code: l.code,
        label: l.label,
        tags: l.tags.filter((t) => t.trim() !== ''),
        comptes: [],
        factures: parCode.get(l.code) ?? 0,
        fournisseurs: [...(fournisseurs.get(l.code) ?? [])].sort(
          (a, b) => b.fois - a.fois || a.nom.localeCompare(b.nom, 'fr'),
        ),
      }
      section.set(l.code, c)
    }
    if (l.compte && !c.comptes.some((x) => x.compte === l.compte)) {
      c.comptes.push({
        compte: l.compte,
        libelle: nomCompte.get(l.compte) ?? '',
        description: (l.hint ?? '').trim(),
        factures: parCouple.get(`${l.code}|${l.compte}`) ?? 0,
      })
    }
  }

  return [...sections].map(([nom, codes]) => ({
    nom,
    codes: [...codes.values()],
  }))
}

/** Texte sans accents ni casse, pour la recherche. */
const plat = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Texte où chercher pour un code : libellé, code, mots-clés, comptes, descriptions,
 *  fournisseurs. */
function texteDe(c: CodeBiblio, section: string): string {
  return plat(
    [
      section,
      c.code,
      c.label,
      ...c.tags,
      ...c.comptes.flatMap((x) => [x.compte, x.libelle, x.description]),
      ...c.fournisseurs.map((f) => f.nom),
    ].join(' '),
  )
}

/** Garde les codes qui contiennent TOUS les mots cherchés ; sections vides retirées. */
export function filtrerBibliotheque(
  sections: SectionBiblio[],
  recherche: string,
): SectionBiblio[] {
  const mots = plat(recherche).split(/\s+/).filter(Boolean)
  if (mots.length === 0) return sections
  return sections
    .map((s) => ({
      nom: s.nom,
      codes: s.codes.filter((c) => {
        const t = texteDe(c, s.nom)
        return mots.every((m) => t.includes(m))
      }),
    }))
    .filter((s) => s.codes.length > 0)
}
