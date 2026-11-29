/*
 * Les pastilles de la liste des cases de l'aide : les VRAIES cartes de la
 * grille (`CarteShift`, `CarteStatut`), à la taille d'une case de la vue
 * semaine. Un changement d'aspect dans la grille se voit ici aussi.
 */

import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'

import {
  CarteShift,
  CarteStatut,
} from '#/components/planning/semaine/Cartes.tsx'
import type { ContenuCarte } from '#/components/planning/semaine/Cartes.tsx'
import { NEUTRE } from '#/components/planning/semaine/edition.ts'
import type { ContenuStatut } from '#/components/planning/semaine/edition.ts'
import type { Horaire } from '#/lib/planning/types.ts'
import type { PastilleId } from '#/components/planning/aide/contenu.ts'

/** Un horaire d'exemple pour les cartes (couleur du matin). */
function horaireExemple(
  debut: string,
  fin: string,
  pause: number,
  couleur: string,
): Horaire {
  return { id: 0, nom: '', debut, fin, pause, couleur, periode: null }
}

const MATIN = horaireExemple('07:00', '15:45', 45, '#0ea5e9')
const ETOILE = horaireExemple('07:00', '14:45', 45, '#0ea5e9')

function carte(maj: Partial<ContenuCarte>): ContenuCarte {
  return {
    debut: MATIN.debut,
    fin: MATIN.fin,
    duree: 8 * 60,
    horaire: MATIN,
    epinglee: false,
    etoile: false,
    role: null,
    alertes: [],
    ...maj,
  }
}

function statut(maj: Partial<ContenuStatut>): ContenuStatut {
  return {
    nom: 'Repos',
    couleur: NEUTRE,
    fixe: false,
    repos: true,
    genre: 'repos',
    ...maj,
  }
}

/** Une pastille à la taille d'une case de la vue semaine. */
export function Case({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="grid h-12 w-32 shrink-0">
      {children}
    </div>
  )
}

/** La case vide, comme dans la grille : rien de posé. */
function CaseVide() {
  return (
    <div className="grid place-items-center rounded-[7px] border border-dashed text-[11px] text-muted-foreground">
      Non attribué
    </div>
  )
}

/** La pastille d'une ligne de la liste des cases. */
export function Pastille({
  id,
  role,
}: {
  id: PastilleId
  role?: string
}): ReactNode {
  switch (id) {
    case 'proposee':
      return <CarteShift c={carte({})} />
    case 'validee':
      return <CarteShift c={carte({ epinglee: true })} />
    case 'verrouillee':
      return (
        <div className="relative grid">
          <CarteShift c={carte({ epinglee: true })} />
          <Lock
            className="absolute -top-1.5 -left-1.5 size-3.5 rounded-full bg-card p-0.5 text-muted-foreground"
            aria-hidden
          />
        </div>
      )
    case 'etoile':
      return (
        <CarteShift
          c={carte({
            debut: ETOILE.debut,
            fin: ETOILE.fin,
            duree: 7 * 60,
            horaire: ETOILE,
            etoile: true,
          })}
        />
      )
    case 'role':
      return <CarteShift c={carte({ role: role ?? null })} />
    case 'alerte':
      return (
        <CarteShift
          c={carte({
            alertes: [
              {
                regle: 'R-REPOS-QUOTIDIEN',
                message: 'repos trop court',
                nature: 'loi',
              },
            ],
          })}
        />
      )
    case 'repos_fixe':
      return <CarteStatut s={statut({ fixe: true })} />
    case 'repos_propose':
      return <CarteStatut s={statut({ proposition: true })} />
    case 'repos_pose':
      return (
        <CarteStatut
          s={statut({ repos: false, reposPose: true, genre: 'absence' })}
        />
      )
    case 'absence':
      return (
        <CarteStatut
          s={statut({
            nom: 'Congé payé',
            couleur: '#0ea5e9',
            repos: false,
            genre: 'absence',
          })}
        />
      )
    case 'jfr':
      return (
        <CarteStatut
          s={statut({
            nom: 'Jour férié rattrapé',
            couleur: '#c084fc',
            repos: false,
            proposition: true,
            jfr: true,
            genre: 'absence',
          })}
        />
      )
    case 'ecole':
      return (
        <CarteStatut
          s={statut({
            nom: 'École - CFA',
            couleur: '#a855f7',
            repos: false,
            genre: 'ecole',
          })}
        />
      )
    case 'hors':
      return (
        <CarteStatut
          s={statut({ nom: 'Hors contrat', fixe: true, genre: 'hors' })}
        />
      )
    case 'vide':
      return <CaseVide />
  }
}
