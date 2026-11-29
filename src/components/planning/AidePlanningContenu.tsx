/*
 * Paramètres du Planning : Comment ça marche (demande utilisateur du
 * 2026-11-02 : une page qui explique explicitement comment l'application
 * fonctionne, pour tous les statuts, les horaires et tout le reste).
 *
 * Lecture seule, ouverte à qui voit la page planning. Rien n'est lu en base.
 * Le texte est dans `aide/contenu.ts` (données), la mise en page dans
 * `aide/RenduAide.tsx`, les pastilles des cases dans `aide/Pastilles.tsx`.
 * Ce fichier ne garde que l'en-tête, le sommaire et les gestes de la vue.
 */

import { Fragment } from 'react'

import { RenduBloc, Section } from '#/components/planning/aide/RenduAide.tsx'
import {
  SECTIONS_FONCTIONNEMENT,
  contenuAide,
} from '#/components/planning/aide/contenu.ts'
import type { IdSection } from '#/components/planning/aide/contenu.ts'
import { REGLES_PAR_DEFAUT } from '#/lib/planning/reglesEtablissement.ts'
import type { RegleEtablissement } from '#/lib/planning/reglesEtablissement.ts'
import type { Horaire, Poste } from '#/lib/planning/types.ts'

export { SECTIONS_FONCTIONNEMENT }

function Sommaire() {
  const aller = (id: IdSection) =>
    document
      .getElementById(`fonctionnement-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <nav aria-label="Sommaire" className="rounded-xl border bg-card p-4 md:p-5">
      <p className="text-sm font-semibold">Sommaire</p>
      <ol className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {SECTIONS_FONCTIONNEMENT.map((s, i) => (
          <li key={s.id} className="flex gap-2">
            <span className="w-5 text-right text-muted-foreground tabular-nums">
              {i + 1}.
            </span>
            <a
              href={`#fonctionnement-${s.id}`}
              className="text-primary underline-offset-4 hover:underline"
              onClick={(e) => {
                e.preventDefault()
                aller(s.id)
              }}
            >
              {s.titre}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** Corps de l'aide du planning (bouton « ? » des vues mois et semaine,
 * `AideGestes`), comme l'aide des autres pages : les gestes de la vue
 * ouverte, puis tout le fonctionnement de l'application. Lecture seule. */
export function AidePlanningContenu({
  gestes = [],
  regles: R = REGLES_PAR_DEFAUT,
  postes = [],
  horaires = [],
}: {
  /** Les horaires : qui tient le jour, qui tient la nuit. */
  horaires?: readonly Horaire[]
  /** Les gestes de la vue ouverte (mois ou semaine), en tête. */
  gestes?: readonly string[]
  /** Les règles de l'établissement (`lireRegles`) ; absent : les défauts. */
  regles?: RegleEtablissement
  /** Les postes de l'établissement : l'aide dit leurs noms (2026-11-06,
   * aucun nom de poste écrit dans le code). */
  postes?: readonly Poste[]
}) {
  const contenu = contenuAide({ gestes, regles: R, postes, horaires })
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        {contenu.presentation}
      </p>
      {gestes.length > 0 && (
        <section
          aria-label={contenu.gestes.titre}
          className="rounded-xl border bg-card p-4 md:p-5"
        >
          <h2 className="text-lg font-semibold">{contenu.gestes.titre}</h2>
          <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
            {contenu.gestes.items.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      )}
      <Sommaire />
      {contenu.sections.map((s) => (
        <Section key={s.id} id={s.id} intro={s.intro}>
          {s.blocs.map((b, i) => (
            <Fragment key={i}>
              <RenduBloc bloc={b} />
            </Fragment>
          ))}
        </Section>
      ))}
    </div>
  )
}
