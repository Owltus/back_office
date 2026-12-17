/*
 * Grille de la vue mois (prototype `VueMois.tsx`, lignes 662-1140) : une
 * ligne par personne, rangées par catégorie ; une colonne par jour du mois,
 * sous l'en-tête des semaines (« S45 », un clic ouvre la semaine). Une case
 * de shift est une pastille à la couleur du code horaire ; repos, absence,
 * école et hors contrat fusionnent en bandeaux continus, même d'une semaine
 * à l'autre, chaque jour restant une zone à part (clic, clic droit, dépôt).
 *
 * Glisser-déposer (`@dnd-kit/core`, souris 5 px, doigt appui long) : un
 * shift vers n'importe quelle case du mois (Alt : le dupliquer), un repos ou
 * une absence posée dans sa semaine. Les indices pendant le glisser sont
 * visuels : la base tranche.
 */

import { estPrefere } from '#/lib/planning/niveaux.ts'
import { useMemo, useState } from 'react'
import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import {
  CalendarOff,
  Coffee,
  GraduationCap,
  Lock,
  LockOpen,
  Star,
  TriangleAlert,
  UserX,
} from 'lucide-react'

import { iconeMotif } from '#/components/planning/iconeMotif.ts'
import { Tip } from '#/components/shared/Tip.tsx'
import {
  couleurShift,
  heures,
  journeeEtoile,
  libelleMoment,
  numeroSemaine,
  parGroupe,
} from '#/lib/planning/affichage.ts'
import { lireRegles } from '#/lib/planning/reglesEtablissement.ts'
import type { RegleEtablissement } from '#/lib/planning/reglesEtablissement.ts'
import { estEcole, personnes } from '#/lib/planning/semaine.ts'
import { couvre } from '#/lib/planning/parcours.ts'
import type { AlerteOut, SemaineOut, ShiftOut } from '#/lib/planning/semaine.ts'
import { ajouterJours, heureAffichee } from '#/lib/planning/temps.ts'
import type { Horaire, Referentiel, Salarie } from '#/lib/planning/types.ts'
import { JOURS } from '#/lib/planning/types.ts'

/** Le mois écrit à côté du 1er, quand la grille montre deux mois. */
const MOIS_COURT = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
]
import { cn } from '#/lib/utils.ts'
import { ligneAuLieuDe } from '#/components/planning/semaine/Cartes.tsx'
import { PointsPresence } from '#/components/planning/semaine/Presence.tsx'
import {
  caseDe,
  cleBandeau,
  raisonFermee,
  reperer,
  validationDeCase,
} from '#/components/planning/mois/mois.ts'
import { clicOuDoubleClic } from '#/components/planning/doubleClic.ts'
import { raisonOblige } from '#/components/planning/semaine/edition.ts'
import { estJfr, jourMois } from '#/lib/planning/feries.ts'
import type { CaseMois, EtatSemaine } from '#/components/planning/mois/mois.ts'
import { useMoments } from '#/components/planning/hooks/useMoments.ts'

const fmt = (o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', { ...o, timeZone: 'UTC' })
const JOUR_LONG = fmt({ weekday: 'short', day: 'numeric', month: 'short' })
const JOUR_COURT = fmt({ day: 'numeric', month: 'short' })
export const dateLongue = (iso: string) =>
  JOUR_LONG.format(new Date(`${iso}T12:00:00Z`))
const dateMoyenne = (iso: string) =>
  JOUR_COURT.format(new Date(`${iso}T12:00:00Z`))

const GRIS = '#94a3b8'

export type EnVol =
  | {
      type: 'shift'
      lundi: string
      date: string
      shift: ShiftOut
      couleur: string
    }
  | {
      type: 'statut'
      lundi: string
      date: string
      salarieId: number
      jour: number
      repos: boolean
      nom: string
    }

/** « possible » : un niveau qui n'est pas le préféré (2026-11-06). */
type Indice = 'ok' | 'possible' | 'deconseille' | null

export interface Depot {
  vol: EnVol
  salarieId: number
  date: string
  copie: boolean
}

export function GrilleMois({
  mois,
  jours,
  lundis,
  semaines,
  etats,
  referentiel,
  presents,
  aujourdhui,
  glisser,
  onSemaine,
  onFiche,
  onJour,
  onDouble,
  onDeposer,
  onVerrou,
  onNom,
  copie = false,
  onClicCapture,
}: {
  mois: string
  jours: string[]
  lundis: string[]
  semaines: Map<string, SemaineOut>
  etats: Map<string, EtatSemaine>
  referentiel: Referentiel
  presents: Salarie[]
  aujourdhui: string
  /** Glisser permis (écriture, rien en cours). */
  glisser: boolean
  onSemaine: (lundi: string) => void
  onFiche: (salarieId: number) => void
  /** Clic (x, y null) ou clic droit sur un jour. */
  onJour: (
    salarieId: number,
    date: string,
    x: number,
    y: number,
    clicDroit: boolean,
  ) => void
  /** Double-clic sur un shift ou un repos : bascule la validation. */
  onDouble?: (salarieId: number, date: string) => void
  onDeposer: (d: Depot) => void
  /** Gestion : verrouiller ou déverrouiller une semaine d'un clic. */
  onVerrou?: (lundi: string) => void
  /** Clic droit sur un nom : ses contrats de la ligne (2026-11-18). */
  onNom?: (contrats: number[], nom: string, x: number, y: number) => void
  /** Mode copie au Ctrl : curseur et survol des cases. */
  copie?: boolean
  /** Clic en phase de capture sur la grille (copie au Ctrl). */
  onClicCapture?: (e: MouseEvent) => void
}) {
  const { motifs, horaires, groupes } = referentiel
  // Règles de l'établissement (journée étoile des cartes).
  const regles = useMemo(() => lireRegles(referentiel), [referentiel])
  const [enVol, setEnVol] = useState<EnVol | null>(null)
  const capteurs = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  )

  // Une lecture de case par (personne, jour), calculée une fois par rendu.
  const cases = useMemo(() => {
    const m = new Map<string, CaseMois | null>()
    for (const s of presents)
      for (const d of jours)
        m.set(`${s.id}|${d}`, caseDe(semaines, motifs, s.id, d))
    return m
  }, [presents, jours, semaines, motifs])
  const lire = (sid: number, date: string) =>
    cases.has(`${sid}|${date}`)
      ? (cases.get(`${sid}|${date}`) ?? null)
      : caseDe(semaines, motifs, sid, date)
  // Raison d'un repos obligé sur une case vide (2026-12-17) : dite au survol,
  // la case n'est plus dessinée comme un repos.
  const obligeDe = (sid: number, date: string) => {
    const { lundi, jour } = reperer(date)
    const sem = semaines.get(lundi)
    if (!sem || sem.verrouillee) return undefined
    const b = sem.bilan.find((x) => x.salarie_id === sid)
    return b ? raisonOblige(b, jour) : undefined
  }

  const horaireDe = (id: number | null) =>
    id === null ? undefined : horaires.find((h) => h.id === id)
  const couleurDe = (a: ShiftOut) =>
    couleurShift(
      horaireDe(a.type_shift_id),
      referentiel.postes.find((p) => p.id === a.poste_id),
      GRIS,
      regles.moments,
    )
  const verrouillee = (lundi: string) => !!etats.get(lundi)?.verrouillee

  // Une ligne par PERSONNE (2026-11-13, demande utilisateur : « si les deux
  // contrats se suivent, sur la même ligne, pas de doublon ») : ses contrats
  // liés (`personnes`), le plus récent du mois pour le nom et le rangement.
  const lignes = useMemo(() => {
    const cles = personnes(presents)
    const parPersonne = new Map<string, Salarie[]>()
    for (const s of presents) {
      const cle = cles.get(s.id) ?? `s${s.id}`
      parPersonne.set(cle, [...(parPersonne.get(cle) ?? []), s])
    }
    const fin = jours[jours.length - 1]
    const contratsDe = new Map<number, Salarie[]>()
    const representants: Salarie[] = []
    for (const liste of parPersonne.values()) {
      const tries = [...liste].sort((a, b) =>
        (a.date_entree ?? '').localeCompare(b.date_entree ?? ''),
      )
      const rep =
        [...tries]
          .reverse()
          .find((c) => !c.date_entree || c.date_entree <= fin) ?? tries[0]
      contratsDe.set(rep.id, tries)
      representants.push(rep)
    }
    // L'ordre reçu (organigramme) : celui du représentant.
    const rang = new Map(presents.map((s, i) => [s.id, i]))
    representants.sort((a, b) => (rang.get(a.id) ?? 0) - (rang.get(b.id) ?? 0))
    return { representants, contratsDe }
  }, [presents, jours])

  const alertesDe = (sid: number): AlerteOut[] => {
    const vues = new Map<string, AlerteOut>()
    for (const l of lundis) {
      for (const a of semaines.get(l)?.bilan.find((b) => b.salarie_id === sid)
        ?.alertes ?? []) {
        vues.set(a.message, a)
      }
    }
    return [...vues.values()]
  }

  const indice = (s: Salarie, date: string): Indice => {
    if (!enVol) return null
    const c = lire(s.id, date)
    if (c?.type === 'hors') return 'deconseille'
    if (enVol.type === 'statut') {
      if (reperer(date).lundi !== enVol.lundi || c?.fixe) return 'deconseille'
      return enVol.repos && s.id !== enVol.salarieId ? 'deconseille' : 'ok'
    }
    if (c?.type === 'absence' || c?.fixe) return 'deconseille'
    const niveau = s.competences.find(
      (x) => x.poste_id === enVol.shift.poste_id,
    )?.niveau
    if (!niveau) return 'deconseille'
    return estPrefere(regles.niveaux, niveau) ? 'ok' : 'possible'
  }

  const debutVol = (e: DragStartEvent) => {
    const [type, id, date] = String(e.active.id).split(':')
    const { lundi, jour } = reperer(date)
    if (type === 'shift') {
      const shift = semaines
        .get(lundi)
        ?.affectations.find((a) => a.id === Number(id))
      if (shift)
        setEnVol({
          type: 'shift',
          lundi,
          date,
          shift,
          couleur: couleurDe(shift),
        })
      return
    }
    const c = lire(Number(id), date)
    if (!c || c.type === 'shift' || c.type === 'hors' || c.fixe) return
    setEnVol({
      type: 'statut',
      lundi,
      date,
      salarieId: Number(id),
      jour,
      repos: c.type === 'repos',
      nom: c.type === 'absence' ? (c.motif?.nom ?? 'Absent') : 'Repos',
    })
  }

  const finVol = (e: DragEndEvent) => {
    const vol = enVol
    setEnVol(null)
    if (!vol || !e.over) return
    const [, sid, date] = String(e.over.id).split(':')
    const copie = !!(e.activatorEvent as globalThis.MouseEvent | undefined)
      ?.altKey
    onDeposer({ vol, salarieId: Number(sid), date, copie })
  }

  const nbColonnes = jours.length + 2
  const largeurMin = 176 + jours.length * 38 + 84

  return (
    <DndContext
      // Capteurs constants : React exige une liste de même taille d'un rendu
      // à l'autre ; ce sont les cartes qui se désactivent (`actif`).
      sensors={capteurs}
      onDragStart={debutVol}
      onDragEnd={finVol}
      onDragCancel={() => setEnVol(null)}
    >
      <div
        className={cn(
          'min-h-0 flex-1 overflow-auto rounded-xl border bg-card',
          enVol && 'planning-mois-en-glisser',
          copie && 'planning-copie',
        )}
        onClickCapture={onClicCapture}
      >
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: largeurMin }}
        >
          <colgroup>
            <col style={{ width: 176 }} />
            {jours.map((d) => (
              <col key={d} />
            ))}
            <col style={{ width: 84 }} />
          </colgroup>
          <thead>
            <tr>
              <th
                rowSpan={2}
                className="sticky top-0 left-0 z-30 border-b border-r bg-muted px-3 text-left text-xs font-medium text-muted-foreground"
              >
                {presents.length} personne{presents.length > 1 ? 's' : ''}
              </th>
              {lundis.map((l) => {
                const dedans = jours.filter((j) => reperer(j).lundi === l)
                const etat = etats.get(l)
                const raison = etat ? raisonFermee(etat) : null
                const n = numeroSemaine(l)
                return (
                  <th
                    key={l}
                    colSpan={dedans.length}
                    className="sticky top-0 z-20 h-7 border-b border-l border-l-foreground/25 bg-muted p-0"
                  >
                    <div className="flex h-7">
                      <Tip
                        label={
                          <span className="whitespace-pre-line">
                            {`Semaine ${n} : du ${dateMoyenne(l)} au ${dateMoyenne(ajouterJours(l, 6))}`}
                            {raison
                              ? `\nSemaine ${raison}`
                              : '\nOuverte : les actions du mois la touchent'}
                            {'\nCliquer pour l’ouvrir en vue semaine'}
                          </span>
                        }
                      >
                        <button
                          type="button"
                          onClick={() => onSemaine(l)}
                          aria-label={`Ouvrir la semaine ${n}`}
                          className={cn(
                            'inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1 text-[11px] font-semibold tracking-wide hover:bg-accent hover:text-primary',
                            raison
                              ? 'text-muted-foreground/70'
                              : 'text-foreground',
                          )}
                        >
                          S{n}
                          {!onVerrou && etat?.verrouillee && (
                            <Lock
                              className="size-2.5"
                              aria-label="verrouillée"
                            />
                          )}
                        </button>
                      </Tip>
                      {onVerrou && (
                        <Tip
                          label={
                            etat?.verrouillee
                              ? `Semaine ${n} verrouillée : cliquer pour la déverrouiller et la modifier`
                              : `Verrouiller la semaine ${n} : plus de modification ni de génération`
                          }
                        >
                          <button
                            type="button"
                            onClick={() => onVerrou(l)}
                            aria-label={
                              etat?.verrouillee
                                ? `Déverrouiller la semaine ${n}`
                                : `Verrouiller la semaine ${n}`
                            }
                            className={cn(
                              'grid w-6 shrink-0 place-items-center hover:bg-accent hover:text-primary',
                              etat?.verrouillee
                                ? 'text-foreground'
                                : 'text-muted-foreground/50',
                            )}
                          >
                            {etat?.verrouillee ? (
                              <Lock className="size-3" />
                            ) : (
                              <LockOpen className="size-3" />
                            )}
                          </button>
                        </Tip>
                      )}
                    </div>
                  </th>
                )
              })}
              <th
                rowSpan={2}
                className="sticky top-0 z-20 border-b border-l bg-muted px-2 text-center text-[11px] leading-tight font-medium text-muted-foreground"
              >
                Mois
                <br />
                Heures
              </th>
            </tr>
            <tr>
              {jours.map((d, i) => {
                const { jour, lundi } = reperer(d)
                const semaine = semaines.get(lundi)
                // La nuit de la veille se pose ici, à cheval sur la frontière.
                const avant = i > 0 ? reperer(jours[i - 1]) : null
                const veille = avant
                  ? semaines
                      .get(avant.lundi)
                      ?.presence.filter((p) => p.jour === avant.jour)
                  : undefined
                return (
                  <th
                    key={d}
                    className={cn(
                      'sticky top-7 z-20 border-b bg-muted py-1 text-center font-normal leading-tight',
                      jour === 0 && 'border-l border-l-foreground/25',
                      !d.startsWith(mois) && 'text-muted-foreground/60',
                      d === aujourdhui && 'bg-primary/15 text-primary',
                    )}
                    data-hors-mois={d.startsWith(mois) ? undefined : ''}
                  >
                    <span className="block text-[10px] text-muted-foreground">
                      {JOURS[jour][0]}
                    </span>
                    <span
                      className={cn(
                        'block text-xs tabular-nums',
                        d.startsWith(mois) ? 'font-medium' : 'font-normal',
                      )}
                    >
                      {Number(d.slice(8))}
                      {d.slice(8) === '01' && (
                        <span className="ml-0.5 text-[10px] font-normal">
                          {MOIS_COURT[Number(d.slice(5, 7)) - 1]}
                        </span>
                      )}
                    </span>
                    <PointsPresence
                      presence={semaine?.presence.filter(
                        (p) => p.jour === jour,
                      )}
                      transmissions={semaine?.transmissions?.find(
                        (t) => t.jour === jour,
                      )}
                      veille={veille}
                      derniere={i === jours.length - 1}
                    />
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {parGroupe(lignes.representants, groupes, referentiel.postes).map(
              (g) => [
                <tr key={`g-${g.id}`}>
                  <td
                    colSpan={nbColonnes}
                    className="border-b bg-muted/50 px-3 py-1 text-xs font-semibold"
                  >
                    {g.nom}{' '}
                    <span className="font-normal text-muted-foreground">
                      {g.membres.length}
                    </span>
                  </td>
                </tr>,
                ...g.membres.map((s) => (
                  <LigneMois
                    key={`s-${s.id}`}
                    personne={s}
                    contrats={lignes.contratsDe.get(s.id) ?? [s]}
                    regles={regles}
                    mois={mois}
                    jours={jours}
                    lire={lire}
                    obligeDe={obligeDe}
                    alertes={(lignes.contratsDe.get(s.id) ?? [s]).flatMap((c) =>
                      alertesDe(c.id),
                    )}
                    horaireDe={horaireDe}
                    couleurDe={couleurDe}
                    verrouillee={verrouillee}
                    aujourdhui={aujourdhui}
                    glisser={glisser}
                    indice={indice}
                    onFiche={onFiche}
                    onJour={onJour}
                    onDouble={onDouble}
                    onNom={onNom}
                  />
                )),
              ],
            )}
          </tbody>
        </table>
      </div>
      <DragOverlay dropAnimation={null}>
        {enVol && (
          <div
            className={cn(
              'planning-mois-pastille grid h-8 w-10 place-items-center rounded-md text-[10px] font-semibold shadow-lg',
              enVol.type === 'statut' && 'w-auto px-2',
            )}
            style={
              {
                '--couleur': enVol.type === 'shift' ? enVol.couleur : GRIS,
              } as CSSProperties
            }
          >
            {enVol.type === 'shift' ? (
              <span className="grid leading-tight">
                <span>{heureAffichee(enVol.shift.debut)}</span>
                <span>{heureAffichee(enVol.shift.fin)}</span>
              </span>
            ) : (
              enVol.nom
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

const classesIndice: Record<Exclude<Indice, null>, string> = {
  ok: 'shadow-[inset_0_0_0_2px_rgb(16_185_129/0.6)]',
  possible: 'shadow-[inset_0_0_0_2px_rgb(245_158_11/0.7)]',
  deconseille: 'bg-destructive/15',
}

function LigneMois({
  personne: s,
  contrats,
  regles,
  mois,
  jours,
  lire,
  obligeDe,
  alertes,
  horaireDe,
  couleurDe,
  verrouillee,
  aujourdhui,
  glisser,
  indice,
  onFiche,
  onJour,
  onDouble,
  onNom,
}: {
  personne: Salarie
  /** Les contrats de la personne affichés sur cette ligne (2026-11-13 : un
   * changement de contrat ne crée plus une deuxième ligne). */
  contrats: Salarie[]
  regles: RegleEtablissement
  mois: string
  jours: string[]
  lire: (sid: number, date: string) => CaseMois | null
  obligeDe?: (sid: number, date: string) => string | undefined
  alertes: AlerteOut[]
  horaireDe: (id: number | null) => Horaire | undefined
  couleurDe: (a: ShiftOut) => string
  verrouillee: (lundi: string) => boolean
  aujourdhui: string
  glisser: boolean
  indice: (s: Salarie, date: string) => Indice
  onFiche: (id: number) => void
  onJour: (
    sid: number,
    date: string,
    x: number,
    y: number,
    clicDroit: boolean,
  ) => void
  onDouble?: (salarieId: number, date: string) => void
  onNom?: (contrats: number[], nom: string, x: number, y: number) => void
}) {
  const moments = useMoments()
  // Le contrat de la personne ce jour-là : celui qui le couvre, sinon le
  // dernier commencé avant, sinon le premier.
  const contrat = (date: string): Salarie =>
    contrats.find((c) => couvre(c, date)) ??
    [...contrats]
      .reverse()
      .find((c) => !c.date_entree || c.date_entree <= date) ??
    contrats[0]
  const sid = (date: string) => contrat(date).id
  const nom = `${s.prenom} ${s.nom}`.trim()
  const shifts = jours
    .filter((d) => d.startsWith(mois))
    .map((d) => lire(sid(d), d))
    .filter(
      (c): c is Extract<CaseMois, { type: 'shift' }> => c?.type === 'shift',
    )
  const minutes = shifts.reduce((n, c) => n + c.shift.duree, 0)
  const loi = alertes.some((a) => a.nature === 'loi')
  const ouvrir = (date: string, clicDroit: boolean) => (e: MouseEvent) => {
    const { clientX, clientY } = e
    if (clicDroit) {
      e.preventDefault()
      onJour(sid(date), date, clientX, clientY, true)
      return
    }
    // Double-clic : bascule la validation d'un shift ou d'un repos.
    clicOuDoubleClic(
      e,
      () => onJour(sid(date), date, clientX, clientY, false),
      onDouble && validationDeCase(lire(sid(date), date))
        ? () => onDouble(sid(date), date)
        : null,
    )
  }
  const fondJour = (date: string) =>
    cn(
      !date.startsWith(mois) && 'planning-mois-voisin',
      date === aujourdhui && 'bg-primary/10',
      verrouillee(reperer(date).lundi) && 'planning-mois-verrouillee',
    )

  const cellules: ReactNode[] = []
  for (let k = 0; k < jours.length; k++) {
    const date = jours[k]
    const c = lire(sid(date), date)
    const cle = cleBandeau(c)
    const lundiCase = reperer(date).jour === 0
    if (cle && c && c.type !== 'shift') {
      let longueur = 1
      while (
        k + longueur < jours.length &&
        cleBandeau(lire(sid(jours[k + longueur]), jours[k + longueur])) === cle
      )
        longueur++
      const couverts = jours.slice(k, k + longueur)
      // Repos posé à une date (motif de nature « repos ») : montré comme le
      // repos de la semaine type.
      const commeRepos =
        c.type === 'repos' ||
        (c.type === 'absence' && c.motif?.nature === 'repos')
      const Icone = commeRepos
        ? Coffee
        : c.type === 'absence'
          ? c.motif && estEcole(c.motif)
            ? GraduationCap
            : c.motif
              ? iconeMotif(c.motif)
              : CalendarOff
          : c.type === 'hors'
            ? UserX
            : Coffee
      const libelle = commeRepos
        ? 'Repos'
        : c.type === 'absence'
          ? (c.motif?.nom ?? 'Absent')
          : c.type === 'hors'
            ? 'Hors contrat'
            : 'Repos'
      const couleur =
        c.type === 'absence' && !commeRepos ? (c.motif?.couleur ?? GRIS) : GRIS
      const periode =
        longueur > 1
          ? `${dateLongue(couverts[0])} → ${dateLongue(couverts[longueur - 1])}`
          : dateLongue(couverts[0])
      const precision = (d: string) => {
        const x = lire(sid(d), d)
        if (x && (x.type === 'repos' || x.type === 'absence') && x.raison)
          return ` obligé : ${x.raison}`
        if (x?.type === 'absence' && x.rattrape)
          return ` : rattrape ${x.rattrape.nom} du ${jourMois(x.rattrape.date)}`
        if (x?.type === 'absence' && x.motif && estJfr(x.motif))
          return ' : ne rattrape aucun jour férié travaillé'
        if (x?.type === 'absence')
          return x.fixe ? ' (semaine type, dans la fiche)' : ''
        if (x?.type === 'hors') return ' (arrivée ou fin de contrat)'
        return x?.fixe ? ' de la semaine type : à changer dans la fiche' : ''
      }
      cellules.push(
        <td
          key={date}
          colSpan={longueur}
          className={cn(
            'relative h-10 border-b p-0.5 group-hover/ligne:bg-muted/50',
            lundiCase && 'border-l border-l-foreground/25',
          )}
        >
          {couverts.map(
            (d, i) =>
              i > 0 &&
              reperer(d).jour === 0 && (
                <span
                  key={d}
                  className="absolute inset-y-0 w-px bg-foreground/25"
                  style={{ left: `${(i / longueur) * 100}%` }}
                />
              ),
          )}
          <div className="relative z-[1] h-8">
            <div
              className={cn(
                'planning-mois-bande @container pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 overflow-hidden rounded-md px-1 text-[10.5px] font-medium',
                c.type === 'hors' && 'planning-mois-hors',
                commeRepos && 'planning-mois-repos',
                (commeRepos || c.type === 'absence') &&
                  c.proposition &&
                  'planning-mois-proposition',
                longueur === 1 && 'flex-col gap-0 text-[10px] leading-none',
              )}
              style={{ '--couleur': couleur } as CSSProperties}
            >
              <Icone className={longueur === 1 ? 'size-3' : 'size-3.5'} />
              {c.type === 'absence' && !commeRepos && c.motif?.code ? (
                // Pas la place pour « Congé payé » (un jour seul) : son code,
                // « CP » (demande utilisateur du 2026-10-28). Le bandeau mesure
                // sa propre largeur (requête de conteneur).
                <>
                  <span className="hidden truncate @min-[4.5rem]:inline">
                    {libelle}
                  </span>
                  <span className="truncate @min-[4.5rem]:hidden">
                    {c.motif.code}
                  </span>
                  {c.rattrape && (
                    // Le jour férié rattrapé (2026-11-12) : « JFR 11/11 ».
                    <span className="shrink-0 tabular-nums opacity-80">
                      {jourMois(c.rattrape.date)}
                    </span>
                  )}
                </>
              ) : (
                <span className="truncate">{libelle}</span>
              )}
            </div>
            <div className="absolute inset-0 flex">
              {couverts.map((d) => (
                <Segment
                  key={d}
                  cle={`${sid(d)}|${d}`}
                  idDepot={`case:${sid(d)}:${d}`}
                  idGlisser={`statut:${sid(d)}:${d}`}
                  actif={
                    glisser &&
                    !verrouillee(reperer(d).lundi) &&
                    !lire(sid(d), d)?.fixe
                  }
                  indice={indice(contrat(d), d)}
                  classe={fondJour(d)}
                  tip={`${periode} · ${libelle}${precision(d)}\n${glisser ? 'Cliquer pour modifier ce jour' : 'Cliquer pour ouvrir la semaine'}`}
                  etiquette={`${nom}, ${dateLongue(d)} : ${libelle}${precision(d)}`}
                  onClick={ouvrir(d, false)}
                  onMenu={ouvrir(d, true)}
                />
              ))}
            </div>
          </div>
        </td>,
      )
      k += longueur - 1
      continue
    }

    const shift = c?.type === 'shift' ? c.shift : undefined
    const h = shift ? horaireDe(shift.type_shift_id) : undefined
    const quand = dateLongue(date)
    const oblige = shift ? undefined : obligeDe?.(sid(date), date)
    const resume = shift
      ? `${quand} · ${!h ? 'Horaire spécifique ' : h.periode ? `${libelleMoment(h.periode, moments)} ` : ''}${heureAffichee(shift.debut)}–${heureAffichee(shift.fin)}${s.forfait_jours ? '' : ` · ${heures(shift.duree)}`} · ${shift.epinglee ? 'validé' : 'proposition'}`
      : `${quand} · Non attribué${oblige ? ` · repos conseillé : ${oblige}` : ''}`
    // « 09:00–17:45 au lieu de 07:00–15:45 » : la place tenue imposait un
    // autre horaire du cycle.
    const auLieuDe = shift
      ? ligneAuLieuDe(h, horaireDe(shift.code_demande ?? null))
      : null
    const alertesShift = shift?.alertes ?? []
    cellules.push(
      <CaseJour
        key={date}
        cle={`${sid(date)}|${date}`}
        idDepot={`case:${sid(date)}:${date}`}
        classe={cn(
          lundiCase && 'border-l border-l-foreground/25',
          fondJour(date),
        )}
        indice={indice(contrat(date), date)}
        onMenu={ouvrir(date, true)}
      >
        <Pastille
          idGlisser={
            shift ? `shift:${shift.id}:${date}` : `statut:${sid(date)}:${date}`
          }
          actif={glisser && !!shift && !verrouillee(reperer(date).lundi)}
          couleur={shift ? couleurDe(shift) : GRIS}
          classe={cn(
            shift && 'planning-mois-pastille',
            shift && !shift.epinglee && 'planning-mois-proposition',
            alertesShift.some((a) => a.nature === 'loi') &&
              'planning-mois-infraction',
          )}
          tip={
            shift
              ? undefined
              : `${resume}${auLieuDe ? `\n${auLieuDe}` : ''}${alertesShift.map((a) => `\n⚠ ${a.message}`).join('')}\n${glisser ? 'Cliquer pour modifier' : 'Cliquer pour ouvrir la semaine'}`
          }
          etiquette={`${nom}, ${resume}${auLieuDe ? `, ${auLieuDe}` : ''}${alertesShift.length ? `, ${alertesShift.length} alerte(s)` : ''}`}
          onClick={ouvrir(date, false)}
        >
          {shift && (
            // Début et fin en entier (« 08 » se lisait comme « 8 heures »),
            // l'un sous l'autre au centre ; l'étoile en pastille au coin haut
            // droit, hors de la grille : les horaires restent alignés.
            <span className="grid w-full grid-cols-[1fr_auto_1fr] items-center text-[9.5px] leading-[1.15] font-semibold tabular-nums">
              {journeeEtoile(s, shift, regles) && (
                <span
                  className="planning-etoile-badge"
                  aria-label="journée étoile"
                >
                  <Star aria-hidden />
                </span>
              )}
              <span />
              <span className="grid justify-items-end">
                <span>{heureAffichee(shift.debut)}</span>
                <span className="opacity-80">{heureAffichee(shift.fin)}</span>
              </span>
              <span />
            </span>
          )}
        </Pastille>
      </CaseJour>,
    )
  }

  return (
    <tr className="group/ligne">
      <td className="sticky left-0 z-10 border-r border-b bg-card p-0 group-hover/ligne:bg-muted">
        <Tip
          label={
            <span className="whitespace-pre-line">
              {[
                'Ouvrir la fiche',
                ...alertes.map((a) => `⚠ ${a.message}`),
              ].join('\n')}
            </span>
          }
        >
          <button
            type="button"
            onClick={() => onFiche(s.id)}
            onContextMenu={
              onNom
                ? (e) => {
                    e.preventDefault()
                    onNom(
                      contrats.map((c) => c.id),
                      nom,
                      e.clientX,
                      e.clientY,
                    )
                  }
                : undefined
            }
            className="flex h-10 w-full items-center gap-1.5 truncate px-3 text-left text-xs font-semibold hover:text-primary"
          >
            <span className="truncate">{nom}</span>
            {alertes.length > 0 && (
              <TriangleAlert
                className={cn(
                  'size-3 shrink-0',
                  loi ? 'text-destructive' : 'text-amber-500',
                )}
                aria-label={`${alertes.length} alerte(s)`}
              />
            )}
          </button>
        </Tip>
      </td>
      {cellules}
      <td className="border-b border-l px-2 text-center text-xs tabular-nums group-hover/ligne:bg-muted/50">
        {s.forfait_jours ? (
          <Tip label="Forfait jours : journées travaillées dans le mois">
            <span tabIndex={0}>
              <strong>{shifts.length} j</strong>
            </span>
          </Tip>
        ) : (
          <strong data-mois={mois}>{heures(minutes)}</strong>
        )}
      </td>
    </tr>
  )
}

function CaseJour({
  cle,
  idDepot,
  classe,
  indice,
  onMenu,
  children,
}: {
  /** « salarie|date » : la case pour la copie au Ctrl. */
  cle: string
  idDepot: string
  classe: string
  indice: Indice
  onMenu: (e: MouseEvent) => void
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: idDepot })
  return (
    <td
      ref={setNodeRef}
      className={cn(
        // Toute la ligne s'éclaire au survol, comme la case du nom.
        'h-10 border-b p-0.5 group-hover/ligne:bg-muted/50',
        classe,
        indice && classesIndice[indice],
        isOver && 'bg-primary/20',
      )}
      onContextMenu={onMenu}
      data-case-mois={cle}
    >
      {children}
    </td>
  )
}

function Pastille({
  idGlisser,
  actif,
  couleur,
  classe,
  tip,
  etiquette,
  onClick,
  children,
}: {
  idGlisser: string
  actif: boolean
  couleur: string
  classe: string
  /** Infobulle ; absente sur un shift (2026-12-17, demande utilisateur :
   * elle masquait les cases voisines), le détail reste dans `etiquette`. */
  tip?: string
  etiquette: string
  onClick: (e: MouseEvent) => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: idGlisser,
    disabled: !actif,
  })
  const bouton = (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={etiquette}
      onClick={onClick}
      style={{ '--couleur': couleur } as CSSProperties}
      className={cn(
        'relative grid h-8 w-full touch-manipulation place-items-center rounded-md border border-transparent select-none hover:bg-accent/60',
        !actif && 'cursor-pointer',
        classe,
        isDragging && 'opacity-35',
      )}
    >
      {children}
    </button>
  )
  return tip ? (
    <Tip label={<span className="whitespace-pre-line">{tip}</span>}>
      {bouton}
    </Tip>
  ) : (
    bouton
  )
}

function Segment({
  cle,
  idDepot,
  idGlisser,
  actif,
  indice,
  classe,
  tip,
  etiquette,
  onClick,
  onMenu,
}: {
  cle: string
  idDepot: string
  idGlisser: string
  actif: boolean
  indice: Indice
  classe: string
  tip: string
  etiquette: string
  onClick: (e: MouseEvent) => void
  onMenu: (e: MouseEvent) => void
}) {
  const depot = useDroppable({ id: idDepot })
  const saisie = useDraggable({ id: idGlisser, disabled: !actif })
  return (
    <Tip label={<span className="whitespace-pre-line">{tip}</span>}>
      <button
        ref={(n) => {
          depot.setNodeRef(n)
          saisie.setNodeRef(n)
        }}
        type="button"
        {...saisie.attributes}
        {...saisie.listeners}
        aria-label={etiquette}
        onClick={onClick}
        onContextMenu={onMenu}
        data-case-mois={cle}
        className={cn(
          'min-w-0 flex-1 touch-manipulation rounded-md select-none hover:bg-primary/10 hover:shadow-[inset_0_0_0_1px_var(--color-primary)]',
          classe,
          indice && classesIndice[indice],
          depot.isOver && 'bg-primary/20',
        )}
      />
    </Tip>
  )
}
