import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Loader2, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '#/components/ui/button.tsx'
import { cn } from '#/lib/utils.ts'
import {
  lireAvancee,
  lireMesures,
  remettreMesures,
  suivreAvancee,
} from '#/lib/planning/solveur.ts'
import { ajouterJours } from '#/lib/planning/temps.ts'
import { carteVide, colonneDuJour } from '#/components/planning/carteCalcul.ts'
import type {
  CarteCalcul,
  JourCarte,
} from '#/components/planning/carteCalcul.ts'
import type { MesuresCalcul } from '#/lib/planning/modele.ts'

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
 * LECTURE (case BLANCHE, aucune couleur d'horaire : décision du même jour) monte chaque jour puis passe au suivant, à la
 * vitesse réelle du calcul (`lireAvancee` : niveaux résolus, jamais en
 * arrière) ; les cases vides qu'elle a passées s'éclairent. Chaque case
 * dit ce qu'elle est au survol (`title`). Sous chaque
 * jour, un trait : vert quand toutes ses places sont tenues, orange quand
 * il en reste à pourvoir (semaine calculée) ; couleur de l'app pour les
 * jours déjà lus de la semaine en cours ; éteint sinon. Aucune date, aucune
 * phrase ; seul le temps écoulé de la semaine en cours est écrit.
 *
 * Même jour, suite : fenêtre PLUS GRANDE, cases TOUTES de la même taille
 * (le repère d'un jour est une case comme les autres, sous sa colonne),
 * seules les semaines CALCULÉES sont montrées (pas les verrouillées ni les
 * passées), et la fenêtre NE SE FERME PLUS SEULE : à la fin, elle montre le
 * résultat, le temps total et ce que le calcul a examiné (`lireMesures` :
 * shifts possibles comparés, pistes explorées par le solveur), avec un
 * bouton Fermer. Après « Arrêter le calcul », elle se ferme comme avant.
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

interface Bilan {
  dernier: CalculEnCours
  secondes: number
  mesures: MesuresCalcul
}

const nombre = (n: number) => n.toLocaleString('fr-FR')

export function FenetreCalcul({
  calcul,
  carte = null,
  onArreter,
  maintenant = () => Date.now(),
}: {
  /** `null` : plus de calcul en cours (la fenêtre montre alors son bilan,
   * jusqu'à « Fermer »). */
  calcul: CalculEnCours | null
  /** Le planning en schéma, À JOUR (pendant le calcul comme au bilan). Sans
   * lui : des jours vides. */
  carte?: CarteCalcul | null
  onArreter: () => void
  /** Horloge, injectable pour les tests. */
  maintenant?: () => number
}) {
  const [arret, setArret] = useState(false)
  const [ecoule, setEcoule] = useState(0)
  const [bilan, setBilan] = useState<Bilan | null>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const cle = calcul ? `${calcul.lundi}:${calcul.i}` : ''

  // L'horloge passe par une référence : une fonction neuve à chaque rendu
  // relançait le compte à 0:00 à chaque rendu.
  const horloge = useRef(maintenant)
  horloge.current = maintenant

  // Une séance de calcul : du premier `calcul` reçu au retour à `null`.
  // Finie d'elle-même : le bilan. Arrêtée : la fenêtre se ferme.
  const seance = useRef<{ debut: number; dernier: CalculEnCours } | null>(null)
  const arretDemande = useRef(false)
  useEffect(() => {
    if (calcul) {
      if (seance.current) seance.current.dernier = calcul
      else {
        remettreMesures()
        seance.current = { debut: horloge.current(), dernier: calcul }
        setBilan(null)
      }
      return
    }
    const s = seance.current
    if (!s) return
    seance.current = null
    if (arretDemande.current) {
      arretDemande.current = false
      setArret(false)
      return
    }
    setBilan({
      dernier: s.dernier,
      secondes: (horloge.current() - s.debut) / 1000,
      mesures: lireMesures(),
    })
  }, [calcul])

  // Temps de la semaine en cours : remis à zéro à chaque semaine.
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
    arretDemande.current = true
    setArret(true)
    onArreter()
  }

  const part = useSyncExternalStore(suivreAvancee, lireAvancee, lireAvancee)
  const vue = calcul ?? bilan?.dernier ?? null
  const fini = !calcul && !!bilan
  const semaines = vue
    ? Array.from(
        { length: vue.n },
        (_, k) =>
          vue.lundis?.[k] ?? ajouterJours(vue.lundi, 7 * (k - (vue.i - 1))),
      )
    : []

  // Le bouton du moment prend le focus (Arrêter, puis Fermer).
  useEffect(() => {
    if (fini) bouton.current?.focus()
  }, [fini])

  return (
    <DialogPrimitive.Root open={vue !== null}>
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
          className="fixed top-1/2 left-1/2 z-50 w-fit max-w-[calc(100%-2rem)] min-w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-8 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 print:hidden"
        >
          {vue && (
            <div className="flex flex-col gap-6">
              <DialogPrimitive.Title className="sr-only">
                {fini ? 'Calcul terminé' : arret ? 'Arrêt en cours' : vue.titre}
              </DialogPrimitive.Title>

              <Miniature
                carte={carte ?? carteVide(semaines)}
                calcul={vue}
                visees={semaines}
                part={part}
                arret={arret}
                fini={fini}
              />

              {fini && bilan ? (
                <dl
                  data-bilan
                  className="flex justify-center gap-8 text-center"
                >
                  <Chiffre
                    valeur={duree(bilan.secondes)}
                    libelle="Temps de calcul"
                  />
                  <Chiffre
                    valeur={nombre(bilan.mesures.possibilites)}
                    libelle="Shifts possibles comparés"
                  />
                  {bilan.mesures.pistes > 0 && (
                    <Chiffre
                      valeur={nombre(bilan.mesures.pistes)}
                      libelle="Pistes explorées"
                    />
                  )}
                </dl>
              ) : (
                <p
                  data-avancee
                  className="text-center text-xs tabular-nums text-muted-foreground"
                >
                  {duree(ecoule)}
                </p>
              )}

              {fini ? (
                <Button
                  ref={bouton}
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => setBilan(null)}
                >
                  Fermer
                </Button>
              ) : (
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
              )}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Chiffre({ valeur, libelle }: { valeur: string; libelle: string }) {
  return (
    <div className="flex flex-col-reverse gap-1">
      <dt className="text-xs text-muted-foreground">{libelle}</dt>
      <dd className="text-lg font-semibold tabular-nums">{valeur}</dd>
    </div>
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

type EtatSemaineCalcul = 'faite' | 'en-cours' | 'a-faire'

const JOUR_VIDE: JourCarte = { pieces: [], manque: 0 }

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
  fini,
}: {
  carte: CarteCalcul
  calcul: CalculEnCours
  visees: readonly string[]
  part: number
  arret: boolean
  /** Calcul fini : toutes les semaines sont faites, plus de tête. */
  fini: boolean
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
    if (arret || calme || fini) return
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
  }, [arret, calme, fini, cible, calcul.lundi])
  const position = calme ? cible : Math.min(ici, total - 1)
  // En route vers son palier, la tête reste allumée ; arrivée, elle clignote.
  const allumee =
    !arret && (calme || ici < cible || Math.floor(tete.tic / 5) % 2 === 0)
  const rang = fini ? visees.length : visees.indexOf(calcul.lundi)
  // Toutes les cases ont la même taille ; une semaine seule est montrée
  // plus grande.
  const cote = visees.length === 1 ? 22 : 14
  const CASE = { width: cote, height: cote }

  return (
    <div
      className={cn(
        'flex justify-center gap-5 overflow-x-auto',
        arret && 'opacity-50 grayscale',
      )}
      role="progressbar"
      aria-label="Semaines calculées"
      aria-valuemin={0}
      aria-valuemax={calcul.n}
      aria-valuenow={fini ? calcul.n : calcul.i - 1}
      aria-valuetext={
        fini
          ? 'terminé'
          : `${calcul.i - 1} sur ${calcul.n} terminée${calcul.i - 1 > 1 ? 's' : ''}`
      }
    >
      {visees.map((l, k) => {
        // Seules les semaines calculées sont montrées ; `s` : leur place
        // dans la carte (-1 : pas lue, des jours vides).
        const s = carte.lundis.indexOf(l)
        const jourDe = (j: number): JourCarte =>
          s === -1 ? JOUR_VIDE : carte.jours[s * 7 + j]
        const etat: EtatSemaineCalcul =
          k < rang ? 'faite' : k === rang ? 'en-cours' : 'a-faire'
        return (
          <div
            key={l}
            data-etat={etat}
            data-part={etat === 'en-cours' ? part : undefined}
            className="flex shrink-0 flex-col gap-[7px]"
          >
            <div aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => (
                <div
                  key={j}
                  data-colonne
                  className="flex flex-col-reverse gap-[3px]"
                >
                  {colonneDuJour(jourDe(j), n).map((p, r) => {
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
                        title={
                          lue
                            ? 'Le calcul en est ici'
                            : p
                              ? `${p.libelle} · ${p.proposition ? 'proposition' : 'validé'}`
                              : vue
                                ? 'Déjà lu par le calcul'
                                : jourDe(j).manque > 0
                                  ? 'À pourvoir'
                                  : 'Libre'
                        }
                        className={cn(
                          'rounded-[2px]',
                          lue
                            ? 'bg-white shadow-[0_0_8px_2px] shadow-white/70'
                            : vue
                              ? 'bg-primary/25'
                              : p
                                ? p.couleur === null && 'bg-primary'
                                : 'bg-muted',
                        )}
                        style={
                          !lue && p
                            ? {
                                ...CASE,
                                background: p.couleur ?? undefined,
                                opacity: p.proposition ? 0.55 : 1,
                              }
                            : CASE
                        }
                      />
                    )
                  })}
                </div>
              ))}
            </div>
            <div aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => {
                const places = jourDe(j).manque
                const manque = places > 0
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
                    title={
                      jour === 'ok'
                        ? 'Jour tenu : toutes les places sont pourvues'
                        : jour === 'manque'
                          ? `${places} place${places > 1 ? 's' : ''} à pourvoir`
                          : jour === 'lu'
                            ? 'Jour lu par le calcul'
                            : 'Pas encore calculé'
                    }
                    style={CASE}
                    className={cn(
                      'rounded-full',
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
