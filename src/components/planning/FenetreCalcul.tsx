import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Loader2, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '#/components/ui/button.tsx'
import { cn } from '#/lib/utils.ts'
import { lireAvancee, suivreAvancee } from '#/lib/planning/solveur.ts'
import { ajouterJours } from '#/lib/planning/temps.ts'
import { carteVide, colonneDuJour } from '#/components/planning/carteCalcul.ts'
import type { CarteCalcul } from '#/components/planning/carteCalcul.ts'

/**
 * Fenêtre du calcul du planning (demande utilisateur du 2026-11-03 : « une
 * barre de progression, un genre de modal statique en plein milieu avec un
 * bouton direct pour stop »). Montée par la vue mois (« Compléter le mois »)
 * et par la vue semaine (« Compléter », « Tout recalculer »).
 *
 * Statique : ni Échap ni un clic dehors ne la ferment. Elle disparaît à la
 * fin du calcul, ou après « Arrêter le calcul ».
 *
 * LE PLANNING EN SCHÉMA (demandes utilisateur du 2026-12-16, dans l'ordre :
 * « des barres pour chaque semaine, juste des couleurs » ; « comme une
 * défragmentation de disque dur, retire le côté date » ; « ce n'est pas une
 * simple animation » ; « une représentation de ce qui est déjà fait, le
 * pixel jaune comme la tête de lecture, un puzzle qui se monte » ; « quatre
 * paquets pour les semaines, des césures pour les jours, une couleur si
 * c'est ok ou pas ok » ; « pas tout le personnel : juste mais schématique,
 * sinon trop de pixels »). Les semaines sont des paquets séparés, chacune
 * coupée en 7 jours ; un jour est une colonne de `HAUTEUR` cases qui se
 * remplit de bas en haut selon la part TENUE du jour (`colonneDuJour` :
 * shifts posés, à la couleur de leur horaire, plus pâles en proposition ;
 * le reste, vide, est à pourvoir). Tout vient du planning réel : les pièces
 * déjà là sont montrées dès l'ouverture, et le résultat d'une semaine
 * apparaît dès qu'elle est finie. Dans la semaine en cours, la TÊTE DE
 * LECTURE (case orange) monte chaque jour puis passe au suivant, à la
 * vitesse réelle du calcul (`lireAvancee` : niveaux résolus, jamais en
 * arrière) ; les cases vides qu'elle a passées s'éclairent. Sous chaque
 * jour, un trait : vert quand toutes ses places sont tenues, orange quand
 * il en reste à pourvoir (semaine calculée) ; couleur de l'app pour les
 * jours déjà lus de la semaine en cours ; éteint sinon. Aucune date, aucune
 * phrase ; seul le temps écoulé de la semaine en cours est écrit.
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
  /** Le planning en miniature (sans lui : des lignes vides). */
  carte?: CarteCalcul | null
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

  const part = useSyncExternalStore(suivreAvancee, lireAvancee, lireAvancee)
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

              <Miniature
                carte={calcul.carte ?? carteVide(semaines)}
                calcul={calcul}
                visees={semaines}
                part={part}
                arret={arret}
              />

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

/** Un pas de la tête de lecture toutes les `PAS_MS` millisecondes. */
export const PAS_MS = 90

/** Case où doit être la tête pour une part faite (0 à 1), sur `total`
 * cases : jamais la dernière avant la fin. */
export function casePour(part: number, total: number): number {
  return Math.max(0, Math.min(total - 1, Math.floor(Math.max(0, part) * total)))
}

/** Cases d'un jour, de bas en haut. */
export const HAUTEUR = 6

type EtatSemaineCalcul = 'faite' | 'en-cours' | 'a-faire' | 'hors'

/**
 * Le planning en petit. Les semaines sont côte à côte ; dans celle qui se
 * calcule, la tête de lecture descend chaque jour, personne après personne,
 * puis passe au jour suivant, jusqu'à la case que donne l'avancée réelle.
 */
function Miniature({
  carte,
  calcul,
  visees,
  part,
  arret,
}: {
  carte: CarteCalcul
  calcul: CalculEnCours
  visees: readonly string[]
  part: number
  arret: boolean
}) {
  const n = HAUTEUR
  const total = n * 7
  const cible = casePour(part, total)
  // La tête repart du début à chaque semaine.
  const [tete, setTete] = useState({ lundi: calcul.lundi, case: 0, tic: 0 })
  const ici = tete.lundi === calcul.lundi ? tete.case : 0
  const calme =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (arret || calme) return
    const t = setInterval(
      () =>
        setTete((e) => {
          const c = e.lundi === calcul.lundi ? e.case : 0
          return {
            lundi: calcul.lundi,
            case: c < cible ? c + 1 : c,
            tic: e.tic + 1,
          }
        }),
      PAS_MS,
    )
    return () => clearInterval(t)
  }, [arret, calme, cible, calcul.lundi])
  const position = calme ? cible : Math.min(ici, total - 1)
  // En route vers son palier, la tête reste allumée ; arrivée, elle clignote.
  const allumee =
    !arret && (calme || ici < cible || Math.floor(tete.tic / 5) % 2 === 0)
  const rang = visees.indexOf(calcul.lundi)

  return (
    <div
      className={cn('flex gap-3', arret && 'opacity-50 grayscale')}
      role="progressbar"
      aria-label="Semaines calculées"
      aria-valuemin={0}
      aria-valuemax={calcul.n}
      aria-valuenow={calcul.i - 1}
      aria-valuetext={`${calcul.i - 1} sur ${calcul.n} terminée${calcul.i - 1 > 1 ? 's' : ''}`}
    >
      {carte.lundis.map((l, s) => {
        const k = visees.indexOf(l)
        const etat: EtatSemaineCalcul =
          k === -1
            ? 'hors'
            : k < rang
              ? 'faite'
              : k === rang
                ? 'en-cours'
                : 'a-faire'
        return (
          <div
            key={l}
            data-etat={etat}
            data-part={etat === 'en-cours' ? part : undefined}
            className={cn(
              'flex min-w-0 flex-1 flex-col gap-1.5',
              etat === 'hors' && 'opacity-40',
            )}
          >
            <div aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => (
                <div
                  key={j}
                  data-colonne
                  className="flex min-w-0 flex-1 flex-col-reverse gap-[3px]"
                >
                  {colonneDuJour(carte.jours[s * 7 + j], n).map((p, r) => {
                    const rangCase = j * n + r
                    const lue =
                      etat === 'en-cours' && allumee && rangCase === position
                    const vue =
                      etat === 'en-cours' && rangCase < position && p === null
                    return (
                      <span
                        key={r}
                        data-pixel={
                          lue ? 'tete' : vue ? 'vue' : p ? 'shift' : 'vide'
                        }
                        className={cn(
                          'aspect-square rounded-[2px]',
                          lue
                            ? 'bg-amber-400 shadow-[0_0_6px_1px] shadow-amber-400/70'
                            : vue
                              ? 'bg-primary/25'
                              : p
                                ? p.couleur === null && 'bg-primary'
                                : 'bg-muted',
                        )}
                        style={
                          !lue && p
                            ? {
                                background: p.couleur ?? undefined,
                                opacity: p.proposition ? 0.55 : 1,
                              }
                            : undefined
                        }
                      />
                    )
                  })}
                </div>
              ))}
            </div>
            <div aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => {
                const manque = carte.jours[s * 7 + j].manque > 0
                const jour =
                  etat === 'faite'
                    ? manque
                      ? 'manque'
                      : 'ok'
                    : etat === 'en-cours' && (j + 1) * n <= position
                      ? 'lu'
                      : 'attente'
                return (
                  <span
                    key={j}
                    data-jour={jour}
                    className={cn(
                      'h-1 flex-1 rounded-full',
                      jour === 'ok'
                        ? 'bg-emerald-500'
                        : jour === 'manque'
                          ? 'bg-amber-500'
                          : jour === 'lu'
                            ? 'bg-primary'
                            : 'bg-muted',
                    )}
                  />
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
