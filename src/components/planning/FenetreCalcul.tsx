import { useEffect, useRef, useState } from 'react'
import { Loader2, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '#/components/ui/button.tsx'
import { cn } from '#/lib/utils.ts'
import { ajouterJours } from '#/lib/planning/temps.ts'

/**
 * Fenêtre du calcul du planning (demande utilisateur du 2026-11-03 : « une
 * barre de progression, un genre de modal statique en plein milieu avec un
 * bouton direct pour stop »). Montée par la vue mois (« Compléter le mois »)
 * et par la vue semaine (« Compléter », « Tout recalculer »).
 *
 * Statique : ni Échap ni un clic dehors ne la ferment. Elle disparaît à la
 * fin du calcul, ou après « Arrêter le calcul ».
 *
 * UNE GRILLE DE CASES PAR SEMAINE, FAÇON DÉFRAGMENTATION (demandes
 * utilisateur du 2026-12-16 : « des barres pour chaque semaine, juste des
 * couleurs », puis « comme une défragmentation de disque dur : tu places
 * les pixels, tu les déplaces, tu avances ; retire le côté date »). Chaque
 * semaine à calculer est une bande de petites cases. À venir : cases
 * éteintes. En cours : des cases éparpillées sont lues une à une (orange)
 * et rangées à la suite (clair, puis couleur de l'app), passe après passe
 * tant que le calcul dure (`Defragmentation`). Faite : toute la bande en
 * vert. Aucune date, aucune phrase ; seul le temps écoulé de la semaine en
 * cours est écrit. Le solveur ne dit pas où il en est : le mouvement montre
 * qu'il travaille, il ne mesure rien.
 */

/** « 1:20 » : minutes et secondes écoulées. */
export function duree(secondes: number): string {
  const s = Math.max(0, Math.floor(secondes))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export interface CalculEnCours {
  /** Ce qui est demandé : « Compléter le mois », « Compléter la semaine »
   * (nom accessible de la fenêtre seulement, plus affiché). */
  titre: string
  /** Semaine calculée, 1 à `n`. */
  i: number
  n: number
  /** Lundi de la semaine calculée (AAAA-MM-JJ). */
  lundi: string
  /** Lundis de toutes les semaines à calculer, dans l'ordre (sans eux :
   * des semaines qui se suivent autour de `lundi`). */
  lundis?: readonly string[]
}

export function FenetreCalcul({
  calcul,
  onArreter,
  maintenant = () => Date.now(),
}: {
  /** `null` : fenêtre fermée. */
  calcul: CalculEnCours | null
  onArreter: () => void
  /** Horloge, injectable pour les tests. */
  maintenant?: () => number
}) {
  const [arret, setArret] = useState(false)
  const [ecoule, setEcoule] = useState(0)
  const bouton = useRef<HTMLButtonElement>(null)
  const ouverte = calcul !== null
  const cle = calcul ? `${calcul.lundi}:${calcul.i}` : ''

  // Un nouveau calcul repart d'un bouton actif.
  useEffect(() => {
    if (!ouverte) setArret(false)
  }, [ouverte])

  // Temps de la semaine en cours : remis à zéro à chaque semaine, et
  // seulement alors (l'horloge passe par une référence : une fonction neuve à
  // chaque rendu relançait le compte à 0:00 à chaque rendu).
  const horloge = useRef(maintenant)
  horloge.current = maintenant
  useEffect(() => {
    if (!cle) return
    const debut = horloge.current()
    setEcoule(0)
    const t = setInterval(
      () => setEcoule((horloge.current() - debut) / 1000),
      250,
    )
    return () => clearInterval(t)
  }, [cle])

  // Un seul arrêt : le bouton se désactive aussitôt.
  const arreter = () => {
    setArret(true)
    onArreter()
  }

  const semaines = calcul
    ? Array.from(
        { length: calcul.n },
        (_, k) =>
          calcul.lundis?.[k] ??
          ajouterJours(calcul.lundi, 7 * (k - (calcul.i - 1))),
      )
    : []

  return (
    <DialogPrimitive.Root open={ouverte}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="planning-calcul-voile fixed inset-0 z-50 bg-background/70 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 print:hidden" />
        <DialogPrimitive.Content
          role="alertdialog"
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            bouton.current?.focus()
          }}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 print:hidden"
        >
          {calcul && (
            <div className="flex flex-col gap-5">
              <DialogPrimitive.Title className="sr-only">
                {arret ? 'Arrêt en cours' : calcul.titre}
              </DialogPrimitive.Title>

              <div
                className="flex flex-col gap-2"
                role="progressbar"
                aria-label="Semaines calculées"
                aria-valuemin={0}
                aria-valuemax={calcul.n}
                aria-valuenow={calcul.i - 1}
                aria-valuetext={`${calcul.i - 1} sur ${calcul.n} terminée${calcul.i - 1 > 1 ? 's' : ''}`}
              >
                {semaines.map((l, k) => {
                  const etat =
                    k < calcul.i - 1
                      ? 'faite'
                      : k === calcul.i - 1
                        ? 'en-cours'
                        : 'a-faire'
                  return (
                    <div key={l} data-etat={etat}>
                      {etat === 'en-cours' ? (
                        <Defragmentation graine={l} arret={arret} />
                      ) : (
                        <Bande
                          cases={Array.from({ length: CASES }, () =>
                            etat === 'faite' ? 'faite' : 'vide',
                          )}
                        />
                      )}
                    </div>
                  )
                })}
              </div>

              <p
                data-avancee
                className="text-center text-xs tabular-nums text-muted-foreground"
              >
                {duree(ecoule)}
              </p>

              <Button
                ref={bouton}
                type="button"
                variant="outline"
                className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:ring-destructive/40"
                disabled={arret}
                onClick={arreter}
              >
                {arret ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Square className="size-3.5 fill-current" />
                )}
                {arret ? 'Arrêt en cours…' : 'Arrêter le calcul'}
              </Button>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

const COLONNES = 32
const LIGNES = 3
export const CASES = COLONNES * LIGNES
/** Un geste de rangement toutes les `PAS_MS` millisecondes. */
export const PAS_MS = 90

type Case = 'vide' | 'eparse' | 'lue' | 'posee' | 'rangee' | 'faite'

const COULEUR: Record<Case, string> = {
  vide: 'bg-muted',
  eparse: 'bg-primary/35',
  lue: 'bg-amber-400',
  posee: 'bg-foreground',
  rangee: 'bg-primary',
  faite: 'bg-emerald-500',
}

function Bande({ cases }: { cases: readonly Case[] }) {
  return (
    <div
      aria-hidden="true"
      className="grid gap-[2px]"
      style={{
        gridTemplateColumns: `repeat(${COLONNES}, minmax(0, 1fr))`,
      }}
    >
      {cases.map((c, k) => (
        <span
          key={k}
          data-case={c}
          className={cn('aspect-square rounded-[1px]', COULEUR[c])}
        />
      ))}
    </div>
  )
}

/** Tirage reproductible (une semaine donne toujours le même dessin). */
function tirage(graine: string) {
  let x = 2166136261
  for (const c of graine) x = Math.imul(x ^ c.charCodeAt(0), 16777619)
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 4294967296
  }
}

/** Une bande en désordre : un peu plus de la moitié des cases, éparpillées. */
export function eparpiller(hasard: () => number): Case[] {
  return Array.from({ length: CASES }, () =>
    hasard() < 0.55 ? 'eparse' : 'vide',
  )
}

/**
 * Un geste : la case posée au geste d'avant devient rangée, puis la
 * dernière case éparse est lue et posée à la première place libre du
 * début. Quand tout est rangé, `null` : la passe est finie.
 */
export function ranger(cases: readonly Case[]): Case[] | null {
  const suite: Case[] = cases.map((c) =>
    c === 'posee' ? 'rangee' : c === 'lue' ? 'vide' : c,
  )
  const libre = suite.findIndex((c) => c !== 'rangee')
  const depuis = suite.lastIndexOf('eparse')
  if (depuis === -1) return null
  if (libre === depuis) {
    suite[depuis] = 'posee'
    return suite
  }
  // La place libre porte peut-être une case éparse : elles s'échangent.
  suite[depuis] = suite[libre] === 'eparse' ? 'eparse' : 'lue'
  suite[libre] = 'posee'
  return suite
}

/**
 * La semaine en cours de calcul : des cases éparpillées, rangées une à une
 * vers le début, puis une nouvelle passe tant que le calcul dure. Immobile
 * à l'arrêt et quand le système demande moins d'animation.
 */
function Defragmentation({
  graine,
  arret,
}: {
  graine: string
  arret: boolean
}) {
  const hasard = useRef(tirage(graine))
  const [cases, setCases] = useState<Case[]>(() => eparpiller(hasard.current))
  useEffect(() => {
    if (arret) return
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const t = setInterval(
      () => setCases((c) => ranger(c) ?? eparpiller(hasard.current)),
      PAS_MS,
    )
    return () => clearInterval(t)
  }, [arret])
  return (
    <div className={cn(arret && 'opacity-50 grayscale')}>
      <Bande cases={cases} />
    </div>
  )
}
