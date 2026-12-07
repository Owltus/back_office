/*
 * Bibliothèque des imputations — logique PURE (aucun React/DOM/Supabase).
 * Demande utilisateur du 2026-12-07 : « une bibliothèque des imputations possibles, avec
 * les codes et tout, bien présentée ». Vue PUREMENT INFORMATIVE du référentiel
 * (facturation_ref_imputations + dictionnaire des comptes) : aucune donnée d'usage
 * (factures, fournisseurs), retirée à la demande de l'utilisateur le même jour.
 * Depuis le 2026-12-07 (demande utilisateur), la même fenêtre sert aussi à modifier
 * le référentiel : l'ancienne « Gérer les imputations » y est fusionnée.
 */

import type { BudgetLine, CompteLine } from '#/lib/facturation/types.ts'

export interface CompteBiblio {
  compte: string
  /** Nom du compte (dictionnaire), '' s'il n'y est pas. */
  libelle: string
  /** Description du couple code + compte. */
  description: string
  /** Ligne du référentiel (pour la modifier ou la supprimer). */
  ligne: BudgetLine
}

export interface CodeBiblio {
  code: string
  label: string
  tags: string[]
  comptes: CompteBiblio[]
  /** Lignes sans compte (référentiel ancien) : modifiables et supprimables aussi. */
  sansCompte: BudgetLine[]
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
): SectionBiblio[] {
  const nomCompte = new Map(comptes.map((c) => [c.compte, c.libelle.trim()]))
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
        sansCompte: [],
      }
      section.set(l.code, c)
    }
    if (!l.compte) c.sansCompte.push(l)
    else if (!c.comptes.some((x) => x.compte === l.compte)) {
      c.comptes.push({
        compte: l.compte,
        libelle: nomCompte.get(l.compte) ?? '',
        description: (l.hint ?? '').trim(),
        ligne: l,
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
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Texte où chercher pour un code : section, libellé, code, mots-clés, comptes. */
function texteDe(c: CodeBiblio, section: string): string {
  return plat(
    [
      section,
      c.code,
      c.label,
      ...c.tags,
      ...c.comptes.flatMap((x) => [x.compte, x.libelle, x.description]),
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
