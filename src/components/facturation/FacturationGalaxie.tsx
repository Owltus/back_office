import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Scan, Table2 } from 'lucide-react'

import { PageContainer } from '#/components/shared/PageContainer.tsx'
import { GalaxieDepenses } from '#/components/facturation/GalaxieDepenses.tsx'
import { PanneauDepense } from '#/components/facturation/PanneauDepense.tsx'
import { TableauDepenses } from '#/components/facturation/TableauDepenses.tsx'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import type { LectureModele } from '#/components/facturation/useFacturationModel.ts'
import { disposerParAffinite } from '#/lib/facturation/affiniteDepenses.ts'
import { nbFactures } from '#/components/facturation/galaxieFormat.ts'
import { fetchDepenses } from '#/lib/facturation/cloudService.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import { construireSysteme } from '#/lib/facturation/systemeDepenses.ts'
import { formatSection } from '#/lib/facturation/imputationFormat.ts'
import {
  bornesPeriode,
  libellePeriode,
} from '#/lib/facturation/periodeDepenses.ts'
import type {
  ChoixPeriode,
  Periode,
} from '#/lib/facturation/periodeDepenses.ts'
import { messageErreur } from '#/lib/facturation/erreurs.ts'

/*
 * Page « Dépenses » (plan facturation-galaxie-depenses) : la quantité d'argent
 * en système solaire. Comptes comptables = soleils, codes analytiques =
 * planètes, fournisseurs = lunes (D1) ; l'aire de chaque astre suit le
 * montant HT, la proximité des systèmes l'affinité de leur vocabulaire.
 * Deux lectures : l'agrégat calculé par la base pour la période (date du
 * TAMPON, D4), et le nuage de mots appris (déjà lu par les autres pages de la
 * facturation, même clé). Le dessin n'attend pas le nuage : couronnes par
 * montant d'abord, puis les systèmes glissent vers leur place par affinité.
 */

const LECTURES: readonly LectureModele[] = ['pool']

const CHOIX: { cle: ChoixPeriode; libelle: string }[] = [
  { cle: 'tout', libelle: 'Tout' },
  { cle: 'mois', libelle: 'Ce mois' },
  { cle: 'annee', libelle: 'Cette année' },
  { cle: 'libre', libelle: 'Dates' },
]

const bouton =
  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-slate-50 focus-visible:ring-2 focus-visible:ring-sky-400/60 focus-visible:outline-none'

export function FacturationGalaxie() {
  const [periode, setPeriode] = useState<Periode>({ choix: 'tout' })
  const aujourdhui = useMemo(() => new Date(), [])
  const { du, au } = bornesPeriode(periode, aujourdhui)

  const depensesQ = useQuery({
    queryKey: facturationKeys.depenses(du, au),
    queryFn: () => fetchDepenses(du, au),
    // Une autre période garde le dessin en place pendant la lecture.
    placeholderData: keepPreviousData,
  })

  const { base, modeleMs } = useMemo(() => {
    const t0 = performance.now()
    const s = construireSysteme(depensesQ.data ?? [])
    return { base: s, modeleMs: performance.now() - t0 }
  }, [depensesQ.data])

  // Nuage de mots : vide tant que non lu (ou en échec) → `null`, identité
  // stable (le hook rend un nuage vide neuf à chaque rendu).
  const { serverPool } = useFacturationModel({ lire: LECTURES })
  const pool = Object.keys(serverPool.perCode).length > 0 ? serverPool : null
  const { systeme, affiniteMs } = useMemo(() => {
    if (!pool) return { systeme: base, affiniteMs: 0 }
    const t0 = performance.now()
    const s = disposerParAffinite(base, pool)
    return { systeme: s, affiniteMs: performance.now() - t0 }
  }, [base, pool])

  const [vueEnsemble, setVueEnsemble] = useState(0)
  const [tableau, setTableau] = useState(false)
  const [selectionId, setSelectionId] = useState<string | null>(null)

  const selection = useMemo(
    () =>
      selectionId ? systeme.astres.findIndex((a) => a.id === selectionId) : -1,
    [selectionId, systeme],
  )
  const choisir = (i: number) =>
    setSelectionId(i >= 0 ? systeme.astres[i].id : null)

  const sections = useMemo(() => {
    const vues = new Map<string, string>()
    for (const a of systeme.astres)
      if (a.niveau === 'code' && a.section && !vues.has(a.section))
        vues.set(a.section, a.couleur)
    return [...vues]
  }, [systeme])

  const enLecture = depensesQ.isPending
  const vide = !enLecture && !depensesQ.isError && systeme.astres.length === 0

  return (
    <PageContainer fillHeight>
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#03050c]"
        data-modele-ms={modeleMs.toFixed(2)}
        data-affinite-ms={affiniteMs.toFixed(2)}
      >
        <div className="absolute inset-0">
          {enLecture ? (
            <div className="flex h-full w-full items-center justify-center">
              <div className="size-40 animate-pulse rounded-full bg-white/5" />
            </div>
          ) : depensesQ.isError ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-slate-400">
              <p>{messageErreur(depensesQ.error, 'Lecture impossible')}</p>
              <button
                type="button"
                className={`${bouton} border border-white/15`}
                onClick={() => void depensesQ.refetch()}
              >
                Réessayer
              </button>
            </div>
          ) : vide ? (
            <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-slate-400">
              Aucune facture tamponnée sur cette période.
            </div>
          ) : (
            <GalaxieDepenses
              systeme={systeme}
              selection={selection}
              vueEnsemble={vueEnsemble}
              onSelection={choisir}
            />
          )}
        </div>

        {/* En-tête : retour, total de la période, période. */}
        <div className="absolute top-4 left-4 z-10 w-72 max-w-[calc(100%-2rem)] rounded-2xl border border-white/10 bg-[#0a0d1c]/90 p-4 shadow-xl backdrop-blur">
          <Link
            to="/facturation"
            className="mb-2 inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-200"
          >
            <ArrowLeft className="size-3.5" />
            Retour
          </Link>
          <p className="text-[10px] tracking-[0.22em] text-slate-500 uppercase">
            Dépenses HT
          </p>
          {enLecture ? (
            <div className="mt-1 space-y-1.5" aria-busy="true">
              <div className="h-7 w-40 animate-pulse rounded bg-white/10" />
              <div className="h-3.5 w-32 animate-pulse rounded bg-white/10" />
            </div>
          ) : (
            <div
              className={
                depensesQ.isPlaceholderData
                  ? 'opacity-50 transition-opacity'
                  : 'transition-opacity'
              }
            >
              <h1 className="text-2xl leading-tight font-semibold text-slate-50 tabular-nums">
                {formatMontant(systeme.total)}
              </h1>
              <p className="text-xs text-slate-400 tabular-nums">
                {nbFactures(systeme.factures)} · {systeme.nbSoleils} compte
                {systeme.nbSoleils > 1 ? 's' : ''}
                {systeme.sansMontant > 0 &&
                  ` · ${systeme.sansMontant} sans montant`}
              </p>
            </div>
          )}
          <div
            role="radiogroup"
            aria-label="Période"
            className="mt-3 grid grid-cols-4 gap-0.5 rounded-lg bg-white/5 p-0.5"
          >
            {CHOIX.map((c) => (
              <button
                key={c.cle}
                type="button"
                role="radio"
                aria-checked={periode.choix === c.cle}
                onClick={() => {
                  setPeriode((p) => ({ ...p, choix: c.cle }))
                  setSelectionId(null)
                }}
                className={`rounded-md px-1 py-1 text-[11px] font-medium transition-colors ${periode.choix === c.cle ? 'bg-white/15 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'}`}
              >
                {c.libelle}
              </button>
            ))}
          </div>
          {periode.choix === 'libre' && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['du', 'au'] as const).map((b) => (
                <label key={b} className="text-[10px] text-slate-500">
                  {b === 'du' ? 'Du' : 'Au'}
                  <input
                    type="date"
                    value={periode[b] ?? ''}
                    onChange={(e) =>
                      setPeriode((p) => ({ ...p, [b]: e.target.value }))
                    }
                    className="mt-0.5 block h-7 w-full rounded-md border border-white/10 bg-white/5 px-1.5 text-xs text-slate-100 [color-scheme:dark]"
                  />
                </label>
              ))}
            </div>
          )}
          <p className="mt-2 text-[11px] text-slate-500">
            {libellePeriode(periode, aujourdhui)}, selon la date du tampon.
          </p>
        </div>

        {/* Commandes de la vue. */}
        {!enLecture && !vide && !depensesQ.isError && (
          <div
            className={`absolute top-4 z-10 flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#0a0d1c]/90 p-1 shadow-xl backdrop-blur ${selection >= 0 ? 'right-[22rem] max-lg:hidden' : 'right-4'}`}
          >
            <button
              type="button"
              className={bouton}
              onClick={() => setVueEnsemble((v) => v + 1)}
              aria-label="Vue d’ensemble"
            >
              <Scan className="size-3.5" />
            </button>
            <button
              type="button"
              className={`${bouton} ${tableau ? 'bg-white/15 text-slate-50' : ''}`}
              aria-pressed={tableau}
              onClick={() => setTableau((t) => !t)}
            >
              <Table2 className="size-3.5" />
              Tableau
            </button>
          </div>
        )}

        {!enLecture && !vide && !depensesQ.isError && (
          <TableauDepenses
            sys={systeme}
            visible={tableau}
            onChoisir={choisir}
          />
        )}

        {selection >= 0 && (
          <PanneauDepense
            sys={systeme}
            index={selection}
            onChoisir={choisir}
            onFermer={() => setSelectionId(null)}
          />
        )}

        {/* Légende des familles et aide aux gestes. */}
        {!enLecture && !vide && !depensesQ.isError && !tableau && (
          <div className="pointer-events-none absolute bottom-4 left-4 z-10 max-w-[calc(100%-2rem)] space-y-2 text-[11px] text-slate-400">
            {sections.length > 0 && (
              <ul className="flex max-w-md flex-wrap gap-x-3 gap-y-1">
                {sections.map(([s, c]) => (
                  <li key={s} className="flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full"
                      style={{ background: c, boxShadow: `0 0 6px ${c}` }}
                    />
                    {formatSection(s)}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-slate-500">
              Soleils : comptes · planètes : codes · lunes : fournisseurs. La
              surface suit le montant, la proximité le vocabulaire. Zoomer pour
              lire les noms, cliquer pour le détail, glisser pour déplacer.
            </p>
          </div>
        )}
      </div>
    </PageContainer>
  )
}
