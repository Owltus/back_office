/*
 * Usage des motifs d'absence (prototype `HorairesPage.tsx`, « Utilisé par N
 * personnes ») : la semaine type ET les jours d'absence posés.
 *
 * Le référentiel ne porte pas les jours posés. Ils se comptent dans la base
 * (RPC `planning_usage_motifs`, migration 20261130120000) : UNE ligne par
 * motif, au lieu de toute la table `planning_absences` lue par pages. Lecture
 * seule, rien d'écrit.
 *
 * Exception assumée à la règle « tout passe par `lib/planning/service.ts` »
 * (demande du chantier) : lecture seule.
 */

import { supabase } from '#/lib/supabase.ts'
import type { Salarie } from '#/lib/planning/types.ts'

/** Un motif et ses jours posés (sortie de la RPC `planning_usage_motifs`). */
export interface UsageAbsence {
  motif_id: number
  /** Jours d'absence posés avec ce motif. */
  jours: number
  /** Personnes qui ont ce motif sur au moins un jour posé. */
  salaries_absents: number[]
}

/** Usage de chaque motif qui a au moins un jour posé. */
export async function compterAbsencesParMotif(): Promise<UsageAbsence[]> {
  const { data, error } = await supabase.rpc('planning_usage_motifs')
  if (error) throw error
  return (
    (data ?? []) as Array<{
      motif_id: number | string
      jours: number | string
      salaries_absents: Array<number | string> | null
    }>
  ).map((r) => ({
    motif_id: Number(r.motif_id),
    jours: Number(r.jours),
    salaries_absents: (r.salaries_absents ?? []).map(Number),
  }))
}

export interface UsageMotif {
  /** Personnes qui l'ont dans leur semaine type OU un jour posé. */
  personnes: number
  /** Jours d'absence posés avec ce motif (effacés à la suppression). */
  jours: number
}

/** Usage d'un motif, d'après les fiches et les jours posés (pur). */
export function usageMotif(
  motifId: number,
  salaries: Salarie[],
  absences: UsageAbsence[],
): UsageMotif {
  const personnes = new Set<number>()
  for (const s of salaries) {
    if (s.semaine_type.some((e) => e.type_absence_id === motifId))
      personnes.add(s.id)
  }
  let jours = 0
  for (const a of absences) {
    if (a.motif_id !== motifId) continue
    jours += a.jours
    for (const id of a.salaries_absents) personnes.add(id)
  }
  return { personnes: personnes.size, jours }
}
