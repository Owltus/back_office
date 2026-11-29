/*
 * Rendu des blocs de l'aide du planning (`contenu.ts`) : mise en page seule,
 * aucun texte écrit ici. Les titres de section et le sommaire sont dans
 * `AidePlanningContenu.tsx`.
 */

import { Fragment } from 'react'
import type { ReactNode } from 'react'

import { Case, Pastille } from '#/components/planning/aide/Pastilles.tsx'
import type {
  Bloc,
  Contenu,
  IdSection,
} from '#/components/planning/aide/contenu.ts'
import { SECTIONS_FONCTIONNEMENT } from '#/components/planning/aide/contenu.ts'
import type { StatutAide } from '#/components/planning/aide/contenu.ts'

export const titreDe = (id: IdSection) =>
  SECTIONS_FONCTIONNEMENT.find((s) => s.id === id)?.titre ?? id

/** Les morceaux d'un contenu : texte nu, ou mot en gras. */
function Morceaux({ contenu }: { contenu: Contenu }): ReactNode {
  const l = Array.isArray(contenu) ? contenu : [contenu]
  return l.map((m, i) =>
    typeof m === 'string' ? (
      <Fragment key={i}>{m}</Fragment>
    ) : (
      <span key={i} className="font-medium text-foreground">
        {m.gras}
      </span>
    ),
  )
}

export function Section({
  id,
  intro,
  children,
}: {
  id: IdSection
  intro?: string
  children: ReactNode
}) {
  return (
    <section
      id={`fonctionnement-${id}`}
      aria-labelledby={`fonctionnement-${id}-titre`}
      className="scroll-mt-4 rounded-xl border bg-card p-4 md:p-5"
    >
      <h2 id={`fonctionnement-${id}-titre`} className="text-lg font-semibold">
        {titreDe(id)}
      </h2>
      {intro && (
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{intro}</p>
      )}
      <div className="mt-4 flex flex-col gap-4 text-sm">{children}</div>
    </section>
  )
}

function Sous({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-semibold">{titre}</h3>
      {children}
    </div>
  )
}

function Exemple({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border-l-2 border-primary/50 bg-muted/40 px-3 py-2 text-muted-foreground">
      <span className="font-medium text-foreground">Exemple : </span>
      {children}
    </p>
  )
}

/** Tableau à deux colonnes : un terme, son explication. */
function Tableau({
  entetes,
  lignes,
}: {
  entetes: readonly [string, string]
  lignes: ReadonlyArray<readonly [Contenu, Contenu]>
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">{entetes[0]}</th>
            <th className="px-3 py-2 font-medium">{entetes[1]}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map(([a, b], i) => (
            <tr key={i} className="border-t align-top">
              <td className="px-3 py-2 font-medium whitespace-nowrap">
                <Morceaux contenu={a} />
              </td>
              <td className="px-3 py-2 text-muted-foreground">
                <Morceaux contenu={b} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Statuts({ items }: { items: readonly StatutAide[] }) {
  return (
    <ul className="flex flex-col divide-y">
      {items.map((s) => (
        <li
          key={s.nom}
          className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4"
        >
          <Case>
            <Pastille id={s.pastille} role={s.role} />
          </Case>
          <div className="min-w-0">
            <p className="font-medium">{s.nom}</p>
            <p className="text-muted-foreground">{s.texte}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Un bloc, rendu selon son type. */
export function RenduBloc({ bloc }: { bloc: Bloc }): ReactNode {
  switch (bloc.type) {
    case 'p':
      return (
        <p className={bloc.muted ? 'text-muted-foreground' : undefined}>
          <Morceaux contenu={bloc.contenu} />
        </p>
      )
    case 'liste':
      return bloc.numerotee ? (
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">
          {bloc.items.map((x, i) => (
            <li key={i}>
              <Morceaux contenu={x} />
            </li>
          ))}
        </ol>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground marker:text-muted-foreground/60">
          {bloc.items.map((x, i) => (
            <li key={i}>
              <Morceaux contenu={x} />
            </li>
          ))}
        </ul>
      )
    case 'exemple':
      return (
        <Exemple>
          <Morceaux contenu={bloc.contenu} />
        </Exemple>
      )
    case 'tableau':
      return <Tableau entetes={bloc.entetes} lignes={bloc.lignes} />
    case 'sous':
      return (
        <Sous titre={bloc.titre}>
          {bloc.blocs.map((b, i) => (
            <RenduBloc key={i} bloc={b} />
          ))}
        </Sous>
      )
    case 'statuts':
      return <Statuts items={bloc.items} />
  }
}
