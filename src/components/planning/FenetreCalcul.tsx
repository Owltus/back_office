import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Loader2, Square } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '#/components/ui/button.tsx'
import { Tip } from '#/components/shared/Tip.tsx'
import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import { cn } from '#/lib/utils.ts'
import {
  lireAvancee,
  lireCombinaisons,
  lireEsquisse,
  remettreMesures,
  suivreAvancee,
} from '#/lib/planning/solveur.ts'
import { ajouterJours } from '#/lib/planning/temps.ts'
import {
  carteVide,
  colonneDuJour,
  jourEsquisse,
} from '#/components/planning/carteCalcul.ts'
import type {
  CarteCalcul,
  JourCarte,
} from '#/components/planning/carteCalcul.ts'
import type { Esquisse } from '#/lib/planning/modele.ts'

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
 * Même jour, suite (état FINAL) : fenêtre PLUS GRANDE, cases TOUTES de la
 * même taille, une semaine = un CARRÉ de 7 jours sur 7 cases, seules les
 * semaines CALCULÉES sont montrées, tête de lecture BLANCHE. Au survol, une
 * case dit ce que sa COULEUR représente (« Shift du matin, validé »,
 * « Place à pourvoir » : jamais une heure ni un jour). Un shift en
 * proposition est à `OPACITE_PROPOSITION`, un validé plein.
 *
 * TEMPS RÉEL (« je préfère le temps réel », « changer les couleurs pendant
 * la génération ») : après chaque étape résolue, le moteur envoie son
 * planning PROVISOIRE de la semaine (`Esquisse`, `lireEsquisse`) ; la
 * semaine en cours le montre aussitôt et ses cases changent d'une étape à
 * l'autre. Sous chaque jour, un CARRÉ : vert si toutes les places sont
 * tenues, ROUGE s'il en manque (gris tant que rien n'est calculé). Dans une
 * colonne, chaque sorte de shift a au moins une case : la NUIT est toujours
 * montrée (`colonneDuJour`). Retiré : les cases « déjà passées » sans
 * couleur (incomprises).
 *
 * La fenêtre NE SE FERME PLUS SEULE et c'est LA MÊME du calcul au résultat
 * (ni fermeture ni réouverture). Sous le schéma, QUATRE chiffres (choisis
 * par l'utilisateur le 2026-12-16), là dès le début et en direct, titre d'un
 * mot et explication au survol : « Temps », « Heures » (travail posé, pauses
 * déduites), « À pourvoir » (places sans personne), « Combinaisons »
 * (personne, jour, poste, horaire essayés, comptées à chaque étape,
 * `lireCombinaisons` ; le compteur DÉFILE, `useCompteur`, sans jamais
 * dépasser le vrai). Heures et À pourvoir = ce que le schéma montre à
 * l'instant (`joursVus`). « Arrêter le calcul » devient « Fermer » ; après
 * un arrêt demandé, elle se ferme. Refusés : pourcentage d'avancée, shifts
 * posés, semaines, « Shifts possibles comparés », « Pistes explorées ».
 *
 * INFOBULLES : le composant `Tip` de l'app (jamais l'attribut `title` du
 * navigateur), sur les chiffres comme sur chaque case ; le texte est aussi
 * dans `data-legende`.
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
  carte = null,
  onArreter,
  maintenant = () => Date.now(),
}: {
  /** `null` : plus de calcul en cours (la fenêtre reste sur son résultat,
   * jusqu'à « Fermer »). */
  calcul: CalculEnCours | null
  /** Le planning en schéma, À JOUR (pendant le calcul comme à la fin). Sans
   * lui : des jours vides. */
  carte?: CarteCalcul | null
  onArreter: () => void
  /** Horloge, injectable pour les tests. */
  maintenant?: () => number
}) {
  // Une séance : du premier `calcul` reçu à « Fermer ». La MÊME fenêtre
  // passe du calcul au résultat (décision utilisateur du 2026-12-16 : ni
  // fermeture ni réouverture) : l'état change PENDANT le rendu où `calcul`
  // devient null, donc aucun rendu sans fenêtre entre les deux.
  const [seance, setSeance] = useState<{
    debut: number
    dernier: CalculEnCours
    /** Durée totale, figée à la fin du calcul. */
    fin: number | null
  } | null>(null)
  const [arret, setArret] = useState(false)
  const [ecoule, setEcoule] = useState(0)
  const bouton = useRef<HTMLButtonElement>(null)
  // L'horloge passe par une référence : une fonction neuve à chaque rendu
  // relançait le compte à 0:00 à chaque rendu.
  const horloge = useRef(maintenant)
  horloge.current = maintenant

  if (calcul && (!seance || seance.fin !== null))
    setSeance({ debut: horloge.current(), dernier: calcul, fin: null })
  else if (calcul && seance && seance.dernier !== calcul)
    setSeance({ ...seance, dernier: calcul })
  else if (!calcul && seance && seance.fin === null) {
    // Arrêtée à la demande : la fenêtre se ferme. Finie d'elle-même : elle
    // reste, sur son résultat.
    if (arret) {
      setSeance(null)
      setArret(false)
    } else
      setSeance({
        ...seance,
        fin: (horloge.current() - seance.debut) / 1000,
      })
  }

  const enCours = calcul !== null
  const debut = seance?.debut ?? null
  // Temps du calcul, depuis le début de la séance.
  useEffect(() => {
    if (!enCours || debut === null) return
    setEcoule((horloge.current() - debut) / 1000)
    const t = setInterval(
      () => setEcoule((horloge.current() - debut) / 1000),
      250,
    )
    return () => clearInterval(t)
  }, [enCours, debut])

  // Un seul arrêt : le bouton se désactive aussitôt.
  const arreter = () => {
    setArret(true)
    onArreter()
  }

  const part = useSyncExternalStore(suivreAvancee, lireAvancee, lireAvancee)
  // Ce que le calcul a étudié depuis le début de la séance (somme des
  // semaines finies : monte à chaque semaine).
  const combinaisons = useSyncExternalStore(
    suivreAvancee,
    lireCombinaisons,
    lireCombinaisons,
  )
  const defile = useCompteur(combinaisons)
  // Le planning provisoire de la semaine en cours, après chaque étape.
  const esquisse = useSyncExternalStore(
    suivreAvancee,
    lireEsquisse,
    lireEsquisse,
  )
  useEffect(() => {
    if (debut !== null) remettreMesures()
  }, [debut])
  const vue = calcul ?? seance?.dernier ?? null
  const fini = !calcul && seance !== null && seance.fin !== null
  const semaines = vue
    ? Array.from(
        { length: vue.n },
        (_, k) =>
          vue.lundis?.[k] ?? ajouterJours(vue.lundi, 7 * (k - (vue.i - 1))),
      )
    : []
  const laCarte = carte ?? carteVide(semaines)
  // Ce que le schéma montre à l'instant, jour par jour : la semaine en
  // cours avec le planning provisoire du calcul dès qu'il existe.
  const enCoursLundi = fini ? null : (vue?.lundi ?? null)
  const joursVus = (l: string): JourCarte[] => {
    const s = laCarte.lundis.indexOf(l)
    return Array.from({ length: 7 }, (_, j) => {
      const base = s === -1 ? JOUR_VIDE : laCarte.jours[s * 7 + j]
      const e = l === enCoursLundi ? esquisse?.jours.at(j) : undefined
      return e ? jourEsquisse(base, e, laCarte.horaires) : base
    })
  }
  const tous = semaines.flatMap(joursVus)
  const minutes = tous.reduce(
    (t, j) => t + j.pieces.reduce((u, p) => u + (p.minutes ?? 0), 0),
    0,
  )
  const places = tous.reduce((t, j) => t + j.manque, 0)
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
          className="fixed top-1/2 left-1/2 z-50 w-fit max-w-[calc(100%-2rem)] min-w-[24rem] -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-8 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 print:hidden"
        >
          {vue && (
            <TooltipProvider delayDuration={120}>
              <div className="flex flex-col gap-6">
                <DialogPrimitive.Title className="sr-only">
                  {fini
                    ? 'Calcul terminé'
                    : arret
                      ? 'Arrêt en cours'
                      : vue.titre}
                </DialogPrimitive.Title>

                <Miniature
                  joursVus={joursVus}
                  calcul={vue}
                  visees={semaines}
                  part={part}
                  arret={arret}
                  fini={fini}
                  esquisse={fini ? null : esquisse}
                />

                {/* Les mêmes chiffres pendant le calcul et à la fin : ils
                  montent en direct, semaine après semaine. */}
                <dl data-bilan className="grid grid-cols-4 gap-x-8 text-center">
                  <Chiffre
                    cle="temps"
                    valeur={duree(seance?.fin ?? ecoule)}
                    libelle="Temps"
                    aide="Le temps passé à calculer depuis le lancement."
                  />
                  <Chiffre
                    cle="heures"
                    valeur={`${nombre(Math.round(minutes / 60))} h`}
                    libelle="Heures"
                    aide="Les heures de travail posées dans le planning, pauses déduites. Elles montent pendant le calcul."
                  />
                  <Chiffre
                    cle="places"
                    valeur={nombre(places)}
                    libelle="À pourvoir"
                    aide="Les places encore sans personne. Elles descendent pendant le calcul ; ce qui reste à la fin est à pourvoir à la main."
                  />
                  <Chiffre
                    cle="combinaisons"
                    valeur={nombre(defile)}
                    libelle="Combinaisons"
                    aide="Les combinaisons essayées par le calcul : une personne, un jour, un poste, un horaire. Le chiffre monte à chaque étape."
                  />
                </dl>

                {fini ? (
                  <Button
                    ref={bouton}
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => setSeance(null)}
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
            </TooltipProvider>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

const nombre = (n: number) => n.toLocaleString('fr-FR')

/** Durée du défilement du compteur vers un nouveau chiffre, en ms. */
export const DEFILEMENT_MS = 900

/**
 * Compteur qui DÉFILE (demande utilisateur du 2026-12-16 : « un compteur
 * qui tourne à toute vitesse ») : le moteur ne donne son chiffre qu'à la fin
 * de chaque niveau, donc le compteur court du chiffre affiché au vrai en
 * `DEFILEMENT_MS`. Il ne dépasse JAMAIS le vrai chiffre et finit dessus ;
 * une remise à zéro est immédiate.
 */
function useCompteur(cible: number): number {
  const [vu, setVu] = useState(cible)
  const depart = useRef(cible)
  useEffect(() => {
    const de = depart.current
    if (cible <= de) {
      depart.current = cible
      setVu(cible)
      return
    }
    const pas = 40
    let fait = 0
    const t = setInterval(() => {
      fait += pas
      const v =
        fait >= DEFILEMENT_MS
          ? cible
          : Math.floor(de + ((cible - de) * fait) / DEFILEMENT_MS)
      depart.current = v
      setVu(v)
      if (v === cible) clearInterval(t)
    }, pas)
    return () => clearInterval(t)
  }, [cible])
  return Math.min(vu, cible)
}

/** Un shift en proposition est nettement plus pâle qu'un shift validé
 * (demande utilisateur du 2026-12-16 : la différence doit se voir). */
export const OPACITE_PROPOSITION = 0.35

function Chiffre({
  cle,
  valeur,
  libelle,
  aide,
}: {
  cle: string
  valeur: string
  /** Un mot ou deux. */
  libelle: string
  /** L'explication complète, au survol. */
  aide: string
}) {
  return (
    <Tip label={<span className="block max-w-56 text-pretty">{aide}</span>}>
      <div
        data-chiffre={cle}
        data-legende={aide}
        tabIndex={0}
        className="flex cursor-help flex-col-reverse gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <dt className="text-xs whitespace-nowrap text-muted-foreground">
          {libelle}
        </dt>
        <dd className="text-lg font-semibold tabular-nums">{valeur}</dd>
      </div>
    </Tip>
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
export const HAUTEUR = 7

type EtatSemaineCalcul = 'faite' | 'en-cours' | 'a-faire'

const JOUR_VIDE: JourCarte = { pieces: [], manque: 0 }

/**
 * Le planning en petit. Les semaines sont côte à côte ; dans celle qui se
 * calcule, la tête de lecture descend chaque jour, personne après personne,
 * puis passe au jour suivant, jusqu'à la case que donne l'avancée réelle.
 */
function Miniature({
  calcul,
  visees,
  part,
  arret,
  fini,
  esquisse,
  joursVus,
}: {
  /** Les 7 jours d'une semaine, tels que montrés à l'instant. */
  joursVus: (lundi: string) => JourCarte[]
  calcul: CalculEnCours
  visees: readonly string[]
  part: number
  arret: boolean
  /** Calcul fini : toutes les semaines sont faites, plus de tête. */
  fini: boolean
  /** Le planning provisoire de la semaine en cours (null : pas encore). */
  esquisse: Esquisse | null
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
        const etat: EtatSemaineCalcul =
          k < rang ? 'faite' : k === rang ? 'en-cours' : 'a-faire'
        // En direct : la semaine en cours montre ce que le calcul a posé à
        // ce stade, dès sa première étape résolue.
        const direct = etat === 'en-cours' ? esquisse : null
        const vus = joursVus(l)
        const jourDe = (j: number): JourCarte => vus[j]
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
                    const legende = lue
                      ? 'Le calcul en est ici'
                      : p
                        ? `${p.libelle}, ${p.proposition ? 'en proposition' : 'validé'}`
                        : jourDe(j).manque > 0
                          ? 'Place à pourvoir'
                          : 'Rien de prévu'
                    return (
                      <Tip key={r} label={legende} side="top">
                        <span
                          data-pixel={lue ? 'tete' : p ? 'shift' : 'vide'}
                          data-legende={legende}
                          className={cn(
                            'rounded-[2px]',
                            lue
                              ? 'bg-white shadow-[0_0_8px_2px] shadow-white/70'
                              : p
                                ? p.couleur === null && 'bg-primary'
                                : 'bg-muted',
                          )}
                          style={
                            !lue && p
                              ? {
                                  ...CASE,
                                  background: p.couleur ?? undefined,
                                  opacity: p.proposition
                                    ? OPACITE_PROPOSITION
                                    : 1,
                                }
                              : CASE
                          }
                        />
                      </Tip>
                    )
                  })}
                </div>
              ))}
            </div>
            <div aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => {
                // Vert ou rouge dès que le calcul a un résultat pour ce
                // jour (fini, ou provisoire pour la semaine en cours).
                const jour =
                  etat === 'faite' || direct
                    ? jourDe(j).manque > 0
                      ? 'manque'
                      : 'ok'
                    : 'attente'
                const legende =
                  jour === 'ok'
                    ? 'Toutes les places sont tenues'
                    : jour === 'manque'
                      ? 'Il reste des places à pourvoir'
                      : 'Pas encore calculé'
                return (
                  <Tip key={j} label={legende} side="bottom">
                    <span
                      data-jour={jour}
                      data-legende={legende}
                      style={CASE}
                      className={cn(
                        'rounded-[2px]',
                        jour === 'ok'
                          ? 'bg-emerald-500'
                          : jour === 'manque'
                            ? 'bg-red-500'
                            : 'bg-muted',
                      )}
                    />
                  </Tip>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
