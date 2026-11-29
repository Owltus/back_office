/*
 * Cadre commun des trois écrans de réglages (Postes, Horaires et absences,
 * Besoins) : en-tête (flèche du planning à gauche, titre, actions puis
 * engrenage à droite), mention de lecture seule, chargement et erreur de
 * lecture, et le brouillon d'une carte (enregistrement EXPLICITE, jamais à
 * la frappe : anomalie 12 de la spécification).
 */

import { useState } from 'react'
import type { ReactNode } from 'react'
import { RotateCw } from 'lucide-react'

import {
  MenuParametres,
  RetourPlanning,
} from '#/components/planning/EnTeteParametres.tsx'
import type { CheminParametre } from '#/components/planning/EnTeteParametres.tsx'
import { MentionLectureSeule } from '#/components/planning/parametres/reglages/controles.tsx'
import { memes } from '#/components/planning/parametres/reglages/validation.ts'
import { PageAvecEnTete } from '#/components/shared/PageAvecEnTete.tsx'
import { PageHeader } from '#/components/shared/PageHeader.tsx'
import { Button } from '#/components/ui/button.tsx'
import { FormeReglagesPlanning } from '#/components/shared/skeleton/PageShapes.tsx'

/** Largeur des écrans de réglages du planning : centrée et contrainte comme
 * RepJour, PDJ et Caisse (demande utilisateur du 2026-11-01) ; la grille du
 * planning, elle, garde toute la largeur. */
export const LARGEUR_REGLAGES = 'max-w-5xl'

export function CadreReglages({
  titre,
  actif,
  actions,
  modifiable,
  pret,
  chargement,
  erreur,
  onReessayer,
  children,
}: {
  titre: string
  actif: CheminParametre
  actions?: ReactNode
  modifiable: boolean
  pret: boolean
  chargement: boolean
  erreur: boolean
  onReessayer: () => void
  children: ReactNode
}) {
  return (
    // En-tête fixe, contenu qui défile avec sa barre au bord droit de la
    // fenêtre (même cadre que le Classeur, `PageAvecEnTete`).
    <PageAvecEnTete
      largeur={LARGEUR_REGLAGES}
      entete={
        <PageHeader
          leading={<RetourPlanning />}
          title={titre}
          actionsAlign="end"
          actions={
            <>
              {actions}
              <MenuParametres actif={actif} />
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-6">
        {/* Place réservée pendant la lecture des droits : même markup que le
         * bandeau (même hauteur, même retour à la ligne), rendu invisible
         * pour ne rien afficher de faux. Quand les droits sont lus, le
         * bandeau prend la place sans saut ; un utilisateur qui peut
         * modifier n'a pas de bandeau et la réserve disparaît. */}
        {!modifiable && !erreur && chargement && (
          <div aria-hidden="true" className="invisible">
            <MentionLectureSeule pret={false} />
          </div>
        )}
        {!modifiable && !erreur && !chargement && (
          <MentionLectureSeule pret={pret} />
        )}
        {erreur ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4 text-sm">
            Les réglages du planning n'ont pas pu être lus.
            <Button variant="outline" size="sm" onClick={onReessayer}>
              <RotateCw />
              Réessayer
            </Button>
          </div>
        ) : chargement ? (
          <div aria-busy="true">
            <FormeReglagesPlanning />
          </div>
        ) : (
          children
        )}
      </div>
    </PageAvecEnTete>
  )
}

/** Titre et texte d'une partie d'écran. */
export function EnTeteSection({
  titre,
  texte,
  actions,
  niveau = 2,
  id,
}: {
  titre: string
  texte?: ReactNode
  actions?: ReactNode
  niveau?: 2 | 3
  /** Id du titre (nom accessible de sa section, `aria-labelledby`). */
  id?: string
}) {
  const Titre = niveau === 2 ? 'h2' : 'h3'
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-3xl min-w-0">
        <Titre
          id={id}
          className={
            niveau === 2 ? 'text-lg font-semibold' : 'text-base font-semibold'
          }
        >
          {titre}
        </Titre>
        {texte != null && (
          <p className="mt-1 text-sm text-muted-foreground">{texte}</p>
        )}
      </div>
      {actions}
    </div>
  )
}

/**
 * Le brouillon d'une carte : modifié localement, envoyé par Enregistrer.
 * Tant qu'il n'est pas modifié, il suit les données relues (un collègue a
 * changé la ligne) ; modifié, il est gardé tel quel.
 */
export function useBrouillon<T extends object>(enregistre: T) {
  const [base, setBase] = useState(enregistre)
  const [brouillon, setBrouillon] = useState(enregistre)
  const modifie = !memes(brouillon, base)
  if (!memes(base, enregistre)) {
    setBase(enregistre)
    if (!modifie) setBrouillon(enregistre)
  }
  return {
    brouillon,
    modifie,
    changer: (maj: Partial<T>) => setBrouillon((b) => ({ ...b, ...maj })),
    annuler: () => setBrouillon(base),
    /** Après un enregistrement réussi : la saisie devient la référence. */
    adopter: (valeurs: T) => {
      setBase(valeurs)
      setBrouillon(valeurs)
    },
  }
}
