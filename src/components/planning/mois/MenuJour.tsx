/*
 * Menu d'un jour de la vue mois (prototype `MenuCase.tsx`), ouvert au clic
 * ou au clic droit sur une case, au curseur : tous les horaires que la
 * personne peut faire sur ses postes, chacun une seule fois, rangés par
 * moment (heures seulement : le poste est déduit sans être affiché),
 * pour changer d'un clic ; valider ou remettre en
 * proposition, la journée étoile (les horaires de 7 h de son horaire, ou
 * l'horaire de 8 h dont il est la version, 2026-11-02), un repos ou une
 * absence posés d'un clic
 * comme un horaire (repos en tête, absences en bas), et l'ouverture de la
 * semaine pour le reste.
 *
 * EN COLONNES (demande utilisateur du 2026-12-15 : « 3 colonnes, le moins
 * large possible, bien organisé ») : les gestes sur une ligne, puis le
 * poste du shift quand son horaire est permis sur plusieurs postes de la
 * personne (Supervision ou Réception, d'un clic), puis les horaires, une
 * colonne par moment, les heures seules (la durée au survol) ; dans chaque
 * colonne, sous un pointillé et en gris, les horaires hors de ses horaires
 * habituels (saisie manuelle du 2026-11-18, ex-groupe « Autres shifts » :
 * deux séries de colonnes Matin / Soir ne se comprenaient pas). Les horaires
 * du tableau Extra ne sont montrés qu'aux contrats placés à la main (les
 * extras), sauf celui du shift en place.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  BadgeCheck,
  CalendarRange,
  Check,
  Clock,
  Coffee,
  Eraser,
  Star,
  Undo2,
} from 'lucide-react'

import {
  grouperHoraires,
  libelleHoraire,
  texteSur,
} from '#/lib/planning/affichage.ts'
import type { ShiftOut } from '#/lib/planning/semaine.ts'
import {
  autresShifts,
  codesUniques,
  etoileDeLaCase,
  heuresEtDuree,
  motifsDuJour,
  nomLigneCode,
  ouvertureSpecifique,
  rubriquesDeLaCase,
  texteChangementPoste,
  texteEtoileDeja,
} from '#/components/planning/codesCase.ts'
import type { CodeUnique, SourceCase } from '#/components/planning/codesCase.ts'
import { PastilleHoraire } from '#/components/planning/PastilleHoraire.tsx'
import type { OuvertureSpecifique } from '#/components/planning/HoraireSpecifique.tsx'
import { heureAffichee } from '#/lib/planning/temps.ts'
import { dansExtra } from '#/lib/planning/cycles.ts'
import { cn } from '#/lib/utils.ts'
import type {
  Horaire,
  Motif,
  Referentiel,
  Salarie,
} from '#/lib/planning/types.ts'
import { useMoments } from '#/components/planning/hooks/useMoments.ts'

/** Repos et absences posables sur la case : le motif actuel (posé ici),
 * et la pose d'un clic. Absent quand le jour ne se change pas (absence de
 * la semaine type). */
export interface AbsencesDuMenu {
  actuel: number | null
  onPoser: (motifId: number) => void
}

export interface OuvertureMenu {
  salarieId: number
  date: string
  x: number
  y: number
  /** Place à pourvoir : le menu s'ouvre sur son poste (case sans shift). */
  posteId?: number
  /** Et sur son horaire : proposé en tête, sous « Place à pourvoir ». */
  horaireId?: number | null
}

const ITEM =
  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent'

/** Une case des colonnes : un horaire ou un motif, sur une ligne courte. */
const CASE =
  'flex w-full min-w-0 items-start gap-1.5 rounded-sm px-1.5 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent'
const CASE_ACTUELLE = 'bg-primary/10 font-medium ring-1 ring-primary/40'
/** Un geste de la première ligne (valider, vider, ouvrir la semaine). */
const GESTE =
  'flex min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-1.5 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:bg-accent'
const TITRE_GROUPE =
  'px-1.5 pt-1 pb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase'
const TROIS_COLONNES = 'grid grid-cols-3 gap-x-1'
const ALERTE = 'text-[11px] leading-tight text-amber-600 dark:text-amber-400'

export function MenuJour({
  ouverture,
  titre,
  personne,
  referentiel,
  jour,
  source,
  shift,
  repos = null,
  ecrire,
  onHoraire,
  validation,
  onVider,
  absences,
  onSemaine,
  onFermer,
  onSpecifique,
}: {
  ouverture: OuvertureMenu
  titre: string
  personne: Salarie
  referentiel: Pick<Referentiel, 'horaires' | 'postes' | 'motifs'> &
    Partial<Pick<Referentiel, 'reglages' | 'modelesContrat'>>
  /** Jour de la case dans sa semaine (0 = lundi). */
  jour: number
  /** La semaine de la case et ses voisines (codes permis, coupure de repos). */
  source: SourceCase
  shift?: ShiftOut
  /** Jour de repos (fixé par la semaine type, ou déduit) : dit en tête. */
  repos?: { fixe: boolean } | null
  ecrire: boolean
  onHoraire: (h: Horaire, posteId: number) => void
  validation?: {
    active: boolean
    onBasculer: () => void
    repos?: boolean
    /** Jour férié rattrapé (2026-11-02). */
    jfr?: boolean
  }
  /** La case a un shift : la remettre à « Non attribué ». */
  onVider?: () => void
  absences?: AbsencesDuMenu
  onSemaine: () => void
  onFermer: () => void
  /** Horaire spécifique (2026-11-03) : ouvre la fenêtre pour le remplir ou
   * le modifier. Absent : pas de ligne. */
  onSpecifique?: (o: OuvertureSpecifique) => void
}) {
  const moments = useMoments()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: ouverture.x, top: ouverture.y })

  // Le menu reste dans la fenêtre, à 8 px des bords au moins.
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    setPos({
      left: Math.max(8, Math.min(ouverture.x, window.innerWidth - r.width - 8)),
      top: Math.max(
        8,
        Math.min(ouverture.y, window.innerHeight - r.height - 8),
      ),
    })
  }, [ouverture.x, ouverture.y])

  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer()
    }
    window.addEventListener('keydown', touche)
    window.addEventListener('resize', onFermer)
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    return () => {
      window.removeEventListener('keydown', touche)
      window.removeEventListener('resize', onFermer)
    }
  }, [onFermer])

  // Tous les codes de la personne, chacun une fois (union de ses postes,
  // règle unique par poste, coupure de repos choisissable avec son alerte),
  // le poste déduit : celui de la place s'il le permet, sinon le meilleur
  // niveau de la fiche, à niveau égal celui du shift (`posteDeduit`).
  const placePoste = shift ? undefined : ouverture.posteId
  const u = ecrire
    ? codesUniques(
        rubriquesDeLaCase({ referentiel, personne, jour, source, shift }),
        personne,
        referentiel.postes,
        shift?.poste_id,
        placePoste,
      )
    : null
  // L'horaire de la place à pourvoir, s'il est permis sur son poste : en tête
  // du menu, pour être posé d'un clic (la vue semaine le choisit d'office).
  // Il n'est pas répété dans la liste.
  const place =
    placePoste !== undefined
      ? u?.codes.find(
          (c) =>
            c.horaire.id === ouverture.horaireId && c.poste.id === placePoste,
        )
      : undefined
  // Journée étoile d'un shift : les horaires de 7 h de son horaire (ou
  // l'horaire de 8 h, s'il en est déjà un), sur son poste. Ils ne sont pas
  // répétés dans la liste.
  const etoile =
    ecrire && shift
      ? etoileDeLaCase({
          referentiel,
          personne,
          posteId: shift.poste_id,
          jour,
          source,
          sauf: shift.id,
          horaireId: shift.type_shift_id,
        })
      : null
  const dansEtoile = new Set(
    [...(etoile?.versions ?? []), ...(etoile?.normales ?? [])].map(
      (c) => c.horaire.id,
    ),
  )
  const dejaEtoile = etoile?.versions.length
    ? texteEtoileDeja(etoile.deja)
    : null
  // Les horaires du tableau Extra : pour les contrats placés à la main (les
  // extras) seulement, sauf celui du shift en place.
  const estUnExtra = !!referentiel.modelesContrat?.find(
    (m) => m.type_contrat === personne.type_contrat,
  )?.placement_manuel
  const montre = (h: Horaire) =>
    estUnExtra || !dansExtra(h) || h.id === shift?.type_shift_id
  const liste = (u?.codes ?? []).filter(
    (c) => c !== place && !dansEtoile.has(c.horaire.id) && montre(c.horaire),
  )
  // Le poste du shift : choisi d'un clic quand son horaire est permis sur
  // plusieurs postes de la personne.
  const codeDuShift = shift
    ? u?.codes.find((c) => c.horaire.id === shift.type_shift_id)
    : undefined
  const postesDuShift =
    codeDuShift && codeDuShift.postes.length > 1 ? codeDuShift.postes : []
  const parId = new Map(liste.map((c) => [c.horaire.id, c]))
  // Tous les autres horaires (saisie manuelle, 2026-11-18) : ce qu'ils
  // enfreignent est dit sur la ligne, jamais bloqué.
  const autres = u
    ? autresShifts({
        referentiel,
        personne,
        jour,
        source,
        shift,
        // L'horaire actuel garde sa ligne « actuel » (ou sa coche).
        deja: new Set([
          ...u.codes.map((c) => c.horaire.id),
          ...dansEtoile,
          ...(shift?.type_shift_id != null ? [shift.type_shift_id] : []),
        ]),
      }).filter((c) => montre(c.horaire))
    : []
  const choisir = (action: () => void) => () => {
    onFermer()
    action()
  }
  /** Les heures d'un horaire : en orange quand il enfreint quelque chose
   * (repos de 11 h…), la raison au survol et dans le nom de la ligne
   * (demande utilisateur du 2026-12-15 : plus de texte sous l'horaire, ni la
   * raison, ni le poste où il passerait). */
  const heures = (h: Horaire, alerte: string | null) => (
    <span
      data-alerte={alerte ? '' : undefined}
      className={cn(
        'min-w-0 flex-1 text-sm whitespace-nowrap tabular-nums',
        alerte && 'text-amber-600 dark:text-amber-400',
      )}
    >
      {libelleHoraire(h)}
    </span>
  )
  const survol = (h: Horaire, ...notes: Array<string | null | undefined>) =>
    [heuresEtDuree(h), ...notes.filter(Boolean)].join(' · ')

  const boutonCode = (c: CodeUnique) => {
    const { horaire: h, alerte, poste } = c
    const actuel = shift?.type_shift_id === h.id && shift.poste_id === poste.id
    return (
      <button
        key={h.id}
        type="button"
        role="menuitem"
        aria-label={nomLigneCode(c)}
        aria-current={actuel || undefined}
        title={survol(
          h,
          alerte,
          c.changePoste && texteChangementPoste(c.changePoste),
        )}
        className={cn(CASE, 'items-center', actuel && CASE_ACTUELLE)}
        onClick={choisir(() => {
          if (!actuel) onHoraire(h, poste.id)
        })}
      >
        <PastilleHoraire couleur={h.couleur} />
        {heures(h, alerte)}
      </button>
    )
  }

  const boutonEtoile = (
    c: { horaire: Horaire; alerte: string | null },
    normale: boolean,
  ) => (
    <button
      key={`e${c.horaire.id}`}
      type="button"
      role="menuitem"
      aria-label={[
        normale ? 'Journée normale' : 'Journée étoile',
        nomLigneCode(c),
      ].join(', ')}
      title={heuresEtDuree(c.horaire)}
      className={CASE}
      onClick={choisir(() => {
        if (etoile) onHoraire(c.horaire, etoile.posteId)
      })}
    >
      {normale ? (
        <Undo2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <Star className="mt-0.5 size-3.5 shrink-0 fill-amber-400 text-amber-400" />
      )}
      <span className="grid min-w-0 flex-1">
        {normale && (
          <span className="text-[11px] leading-tight text-muted-foreground">
            Journée normale
          </span>
        )}
        <span className="text-sm whitespace-nowrap tabular-nums">
          {libelleHoraire(c.horaire)}
        </span>
        {c.alerte && <span className={ALERTE}>{c.alerte}</span>}
      </span>
    </button>
  )

  const texteValidation = !validation
    ? ''
    : validation.active
      ? 'Remettre en proposition'
      : validation.jfr
        ? 'Valider ce jour férié'
        : validation.repos
          ? 'Valider ce repos'
          : 'Valider ce shift'
  // Une même raison sur tous les autres horaires : dite une fois.
  const raisonCommune =
    autres.length > 1 &&
    autres[0].alerte &&
    autres.every((c) => c.alerte === autres[0].alerte)
      ? autres[0].alerte
      : null
  const autreParId = new Map(autres.map((c) => [c.horaire.id, c]))

  /** Un horaire hors de ses horaires habituels : en gris, ce qu'il enfreint
   * dit sur la ligne (ou une fois sous les colonnes si c'est partout pareil). */
  const boutonAutre = (c: (typeof autres)[number]) => (
    <button
      key={`a${c.horaire.id}`}
      type="button"
      role="menuitem"
      data-inhabituel
      aria-label={`${nomLigneCode({ ...c, changePoste: null })}, hors de ses horaires habituels`}
      title={survol(c.horaire, c.alerte, 'hors de ses horaires habituels')}
      className={cn(CASE, 'items-center text-muted-foreground')}
      onClick={choisir(() => onHoraire(c.horaire, c.poste.id))}
    >
      <span className="flex shrink-0 opacity-50">
        <PastilleHoraire couleur={c.horaire.couleur} />
      </span>
      {heures(c.horaire, raisonCommune ? null : c.alerte)}
    </button>
  )

  const motifs =
    ecrire && absences ? motifsDuJour(referentiel.motifs, personne) : null
  const boutonMotif = (m: Motif) => {
    const actuel = absences?.actuel === m.id
    return (
      <button
        key={`m${m.id}`}
        type="button"
        role="menuitem"
        aria-label={`${m.code}, ${m.nom}`}
        aria-current={actuel || undefined}
        title={m.nom}
        className={cn(CASE, 'items-center', actuel && CASE_ACTUELLE)}
        onClick={choisir(() => {
          if (!actuel) absences?.onPoser(m.id)
        })}
      >
        <span
          className="min-w-8 shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-semibold"
          style={{ background: m.couleur, color: texteSur(m.couleur) }}
        >
          {m.nature === 'repos' ? (
            <Coffee className="mx-auto size-3.5" aria-hidden />
          ) : (
            m.code
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs">{m.nom}</span>
      </button>
    )
  }
  const groupeMotifs = (libelle: string, liste: Motif[]) =>
    liste.length > 0 && (
      <div role="group" aria-label={libelle}>
        <div className="-mx-1 my-1 h-px bg-border" />
        <div className={TITRE_GROUPE}>{libelle}</div>
        <div className="grid grid-cols-2 gap-x-1">{liste.map(boutonMotif)}</div>
      </div>
    )

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onFermer}
        onContextMenu={(e) => {
          e.preventDefault()
          onFermer()
        }}
      />
      <div
        ref={ref}
        role="menu"
        aria-label={titre}
        style={pos}
        className="fixed z-50 max-h-[85dvh] w-[21.5rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
      >
        <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
          {titre}
        </div>
        {repos && (
          <div className="px-2 pb-1.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Repos</span>
            {repos.fixe
              ? ' : vient de la semaine type.'
              : ' : un horaire choisi ici le remplace.'}
          </div>
        )}
        {place && (
          <div role="group" aria-label="Place à pourvoir">
            <div className="flex items-center gap-1.5 px-2 pt-1 pb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              Place à pourvoir
              <span className="font-normal tracking-normal normal-case">
                · {place.poste.nom}
              </span>
            </div>
            {boutonCode(place)}
            <div className="-mx-1 my-1 h-px bg-border" />
          </div>
        )}
        <div className={TROIS_COLONNES}>
          {ecrire && validation && (
            <button
              type="button"
              role="menuitem"
              aria-label={texteValidation}
              title={texteValidation}
              className={GESTE}
              onClick={choisir(validation.onBasculer)}
            >
              {validation.active ? (
                <Undo2 className="size-4 shrink-0" />
              ) : (
                <BadgeCheck className="size-4 shrink-0 text-emerald-500" />
              )}
              {validation.active ? 'Proposition' : 'Valider'}
            </button>
          )}
          {ecrire && onVider && (
            <button
              type="button"
              role="menuitem"
              aria-label="Vider la case"
              title="Vider la case"
              className={GESTE}
              onClick={choisir(onVider)}
            >
              <Eraser className="size-4 shrink-0" />
              Vider
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            aria-label="Ouvrir la semaine"
            title="Ouvrir la semaine"
            className={GESTE}
            onClick={choisir(onSemaine)}
          >
            <CalendarRange className="size-4 shrink-0" />
            Semaine
          </button>
        </div>
        {shift && codeDuShift && postesDuShift.length > 0 && (
          <div role="group" aria-label="Poste du shift">
            <div className="-mx-1 my-1 h-px bg-border" />
            <div className={TITRE_GROUPE}>Poste</div>
            <div className="flex flex-wrap gap-1 px-1.5 pb-1">
              {postesDuShift.map((p) => {
                const actuel = shift.poste_id === p.id
                return (
                  <button
                    key={`p${p.id}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={actuel}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs outline-none hover:bg-accent focus-visible:bg-accent',
                      actuel && 'border-primary/50 bg-primary/10 font-medium',
                    )}
                    onClick={choisir(() => {
                      if (!actuel) onHoraire(codeDuShift.horaire, p.id)
                    })}
                  >
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: p.couleur }}
                    />
                    {p.nom}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {etoile && (
          <div role="group" aria-label="Journée étoile">
            <div className="-mx-1 my-1 h-px bg-border" />
            <div className={TITRE_GROUPE}>Journée étoile</div>
            <div className={TROIS_COLONNES}>
              {etoile.versions.map((c) => boutonEtoile(c, false))}
              {etoile.normales.map((c) => boutonEtoile(c, true))}
            </div>
            {dejaEtoile && (
              <div className="px-2 py-1 text-xs text-muted-foreground">
                {dejaEtoile}
              </div>
            )}
          </div>
        )}
        {motifs && groupeMotifs('Repos', motifs.repos)}
        {(liste.length > 0 || autres.length > 0) && (
          <>
            <div className="-mx-1 my-1 h-px bg-border" />
            <div className={cn(TROIS_COLONNES, 'items-start gap-y-1')}>
              {grouperHoraires(
                [
                  ...liste.map((c) => c.horaire),
                  ...autres.map((c) => c.horaire),
                ],
                moments,
              ).map((g) => {
                const habituels = g.horaires.filter((h) => parId.has(h.id))
                const inhabituels = g.horaires.filter((h) =>
                  autreParId.has(h.id),
                )
                return (
                  <div key={g.libelle} role="group" aria-label={g.libelle}>
                    <div className={TITRE_GROUPE}>{g.libelle}</div>
                    {habituels.map((h) => boutonCode(parId.get(h.id)!))}
                    {inhabituels.length > 0 && (
                      <div
                        role="group"
                        aria-label={`${g.libelle}, hors de ses horaires habituels`}
                        className={cn(
                          habituels.length > 0 &&
                            'mt-1 border-t border-dashed pt-1',
                        )}
                      >
                        {inhabituels.map((h) =>
                          boutonAutre(autreParId.get(h.id)!),
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {autres.length > 0 && (
              <div className="px-1.5 pt-1 text-[11px] leading-tight text-muted-foreground">
                En gris : hors de ses horaires habituels. En orange : à vérifier
                (la raison au survol).
                {raisonCommune && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {' '}
                    {raisonCommune}.
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {ecrire &&
          onSpecifique &&
          (() => {
            const ouv = ouvertureSpecifique({
              referentiel,
              personne,
              jour,
              source,
              shift,
              titre,
              // Place à pourvoir : la fenêtre part sur son poste.
              placePosteId: placePoste,
            })
            const interdit = ouv.ferme
            const actuel =
              shift && shift.type_shift_id === null
                ? `${heureAffichee(shift.debut)}–${heureAffichee(shift.fin)}`
                : null
            return (
              <>
                <div className="-mx-1 my-1 h-px bg-border" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={!!interdit}
                  aria-label={`Horaire spécifique${actuel ? `, actuel, ${actuel}` : ''}`}
                  className={`${ITEM} disabled:pointer-events-none disabled:opacity-50`}
                  onClick={choisir(() => onSpecifique(ouv))}
                >
                  <Clock className="size-4 text-muted-foreground" />
                  <span className="grid flex-1">
                    <span className="font-medium">Horaire spécifique…</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {interdit ??
                        (actuel ? `${actuel} · modifier` : 'heures libres')}
                    </span>
                  </span>
                  {actuel ? (
                    <Check
                      className="size-3.5 text-primary"
                      aria-label="Horaire actuel"
                    />
                  ) : (
                    <span className="size-3.5" />
                  )}
                </button>
              </>
            )
          })()}
        {motifs && groupeMotifs('Absences', motifs.autres)}
        {u && (u.actuel || u.texte) && (
          <div className="-mx-1 my-1 h-px bg-border" />
        )}
        {u?.actuel && (
          <div
            role="menuitem"
            aria-disabled="true"
            aria-label={`${libelleHoraire(u.actuel.horaire)}, actuel, ${u.actuel.texte}`}
            className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground opacity-60"
          >
            <PastilleHoraire couleur={u.actuel.horaire.couleur} />
            <span className="shrink-0 text-sm whitespace-nowrap tabular-nums">
              {libelleHoraire(u.actuel.horaire)}
            </span>
            <span className="flex-1 text-xs">actuel · {u.actuel.texte}</span>
          </div>
        )}
        {u?.texte && !u.actuel && (
          <div
            role="menuitem"
            aria-disabled="true"
            className="px-2 py-1.5 text-sm text-muted-foreground"
          >
            {u.texte}
          </div>
        )}
      </div>
    </>
  )
}
