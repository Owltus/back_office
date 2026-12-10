import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'

import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import { nbFactures } from '#/components/facturation/galaxieFormat.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import {
  ficheFournisseur,
  formatPart,
} from '#/lib/facturation/systemeDepenses.ts'
import type {
  Astre,
  LigneRepartition,
  SystemeDepenses,
} from '#/lib/facturation/systemeDepenses.ts'
import { formatSection } from '#/lib/facturation/imputationFormat.ts'
import { computeStats, rankWords } from '#/lib/facturation/wordpool.ts'

/*
 * Panneau de détail de la galaxie des dépenses : l'astre choisi, ce qu'il
 * contient (codes d'un compte et leurs fournisseurs, fournisseurs d'un code),
 * montants et parts. Pour un CODE, les mots appris restent visibles dans une
 * partie REPLIÉE (D3), lue seulement quand elle est ouverte. Pour une LUNE, la
 * fiche du FOURNISSEUR entier (toutes ses imputations), répartie par compte
 * puis par code (demande utilisateur du 2026-12-10).
 */

const NIVEAU = {
  compte: 'Compte comptable',
  code: 'Code analytique',
  fournisseur: 'Fournisseur',
} as const

function Pastille({ couleur }: { couleur: string }) {
  return (
    <span
      className="mt-1.5 size-2 shrink-0 rounded-full"
      style={{ background: couleur, boxShadow: `0 0 8px ${couleur}` }}
      aria-hidden="true"
    />
  )
}

function Barre({ part, couleur }: { part: number; couleur: string }) {
  return (
    <div className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-white/5">
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.max(1, part * 100)}%`,
          background: couleur,
          opacity: 0.7,
        }}
      />
    </div>
  )
}

function LigneEnfant({
  sys,
  index,
  onChoisir,
  sousNiveau,
  children,
}: {
  sys: SystemeDepenses
  index: number
  onChoisir: (i: number) => void
  sousNiveau?: boolean
  children?: ReactNode
}) {
  const a = sys.astres[index]
  return (
    <li>
      <button
        type="button"
        onClick={() => onChoisir(index)}
        className={`group flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5 ${sousNiveau ? 'pl-6' : ''}`}
      >
        <Pastille couleur={a.couleur} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span
              className={`truncate ${sousNiveau ? 'text-xs text-slate-300' : 'text-sm text-slate-100'}`}
            >
              {a.nom}
            </span>
            <span
              className={`shrink-0 tabular-nums ${sousNiveau ? 'text-xs text-slate-400' : 'text-sm text-slate-200'}`}
            >
              {formatMontant(a.montant)}
            </span>
          </span>
          <span className="flex justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
            <span className="truncate">
              {a.niveau === 'code' ? a.detail : nbFactures(a.factures)}
              {a.sansMontant > 0 && ` · ${a.sansMontant} sans montant`}
            </span>
            <span>{formatPart(a.partParent)}</span>
          </span>
          {!sousNiveau && <Barre part={a.partParent} couleur={a.couleur} />}
        </span>
      </button>
      {children}
    </li>
  )
}

function LigneRepartie({
  ligne,
  onChoisir,
}: {
  ligne: LigneRepartition
  onChoisir: (i: number) => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onChoisir(ligne.index)}
        className="group flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5"
      >
        <Pastille couleur={ligne.couleur} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm text-slate-100">{ligne.nom}</span>
            <span className="shrink-0 text-sm text-slate-200 tabular-nums">
              {formatMontant(ligne.montant)}
            </span>
          </span>
          <span className="flex justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
            <span className="truncate">
              {[ligne.detail, nbFactures(ligne.factures)]
                .filter(Boolean)
                .join(' · ')}
              {ligne.sansMontant > 0 && ` · ${ligne.sansMontant} sans montant`}
            </span>
            <span>{formatPart(ligne.part)}</span>
          </span>
          <Barre part={ligne.part} couleur={ligne.couleur} />
        </span>
      </button>
    </li>
  )
}

function FicheFournisseurPanneau({
  sys,
  index,
  onChoisir,
  onFermer,
}: {
  sys: SystemeDepenses
  index: number
  onChoisir: (i: number) => void
  onFermer: () => void
}) {
  const fiche = useMemo(() => ficheFournisseur(sys, index), [sys, index])
  if (!fiche) return null
  return (
    <aside
      aria-label={`Fournisseur : ${fiche.nom}`}
      className="absolute top-4 right-4 bottom-4 z-10 flex w-80 max-w-[calc(100%-2rem)] flex-col rounded-2xl border border-white/10 bg-[#0a0d1c]/95 shadow-2xl backdrop-blur"
    >
      <div className="border-b border-white/10 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.2em] text-slate-500 uppercase">
              Fournisseur
            </p>
            <h2 className="text-base leading-snug font-semibold text-slate-100">
              {fiche.nom}
            </h2>
          </div>
          <button
            type="button"
            onClick={onFermer}
            aria-label="Fermer le détail"
            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200"
          >
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-3 text-2xl font-semibold text-slate-50 tabular-nums">
          {formatMontant(fiche.montant)}
          <span className="ml-1 text-xs font-normal text-slate-400">HT</span>
        </p>
        <p className="text-xs text-slate-400 tabular-nums">
          {formatPart(fiche.part)} des dépenses · toutes imputations confondues
        </p>
        <p className="text-xs text-slate-400 tabular-nums">
          {nbFactures(fiche.factures)}
          {fiche.sansMontant > 0 &&
            ` · ${fiche.sansMontant} sans montant (non comptée${fiche.sansMontant > 1 ? 's' : ''} dans le total)`}
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <section>
          <h3 className="mb-1 px-2 text-[10px] tracking-[0.2em] text-slate-500 uppercase">
            Par compte comptable
          </h3>
          <ul>
            {fiche.parCompte.map((l) => (
              <LigneRepartie key={l.index} ligne={l} onChoisir={onChoisir} />
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-1 px-2 text-[10px] tracking-[0.2em] text-slate-500 uppercase">
            Par code analytique
          </h3>
          <ul>
            {fiche.parCode.map((l) => (
              <LigneRepartie key={l.index} ligne={l} onChoisir={onChoisir} />
            ))}
          </ul>
        </section>
      </div>
    </aside>
  )
}

function MotsAppris({ code }: { code: string }) {
  const [ouvert, setOuvert] = useState(false)
  // Lecture du nuage serveur SEULEMENT une fois la partie ouverte.
  const { serverPool, chargement } = useFacturationModel({
    lire: ouvert ? ['pool'] : [],
  })
  const stats = useMemo(() => computeStats(serverPool), [serverPool])
  const classes = useMemo(() => {
    const cell = serverPool.perCode[code]
    if (!cell) return []
    return rankWords(cell, stats)
  }, [serverPool, code, stats])
  const max = classes.reduce((m, w) => Math.max(m, w.weight), 0)

  return (
    <details
      className="group rounded-lg border border-white/10"
      onToggle={(e) => setOuvert((e.target as HTMLDetailsElement).open)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 select-none hover:text-slate-100">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
        Mots appris
      </summary>
      <div className="border-t border-white/10 p-3">
        {chargement.pool ? (
          <div className="flex flex-wrap gap-1.5" aria-busy="true">
            {[56, 40, 72, 48, 36, 64].map((l) => (
              <span
                key={l}
                className="h-5 animate-pulse rounded-full bg-white/10"
                style={{ width: l }}
              />
            ))}
          </div>
        ) : classes.length === 0 ? (
          <p className="text-xs text-slate-500">
            Aucun mot appris pour ce code.
          </p>
        ) : (
          <>
            <p className="mb-2 text-[11px] text-slate-500">
              Les plus caractéristiques en tête.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {classes.map(({ token, weight }) => (
                <span
                  key={token}
                  style={{ opacity: 0.3 + 0.7 * (max > 0 ? weight / max : 0) }}
                  className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-slate-200"
                >
                  {token}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  )
}

export function PanneauDepense({
  sys,
  index,
  onChoisir,
  onFermer,
}: {
  sys: SystemeDepenses
  index: number
  onChoisir: (i: number) => void
  onFermer: () => void
}) {
  const a: Astre = sys.astres[index]
  if (a.niveau === 'fournisseur')
    return (
      <FicheFournisseurPanneau
        sys={sys}
        index={index}
        onChoisir={onChoisir}
        onFermer={onFermer}
      />
    )
  const parent = a.parent >= 0 ? sys.astres[a.parent] : null
  const grandParent =
    parent && parent.parent >= 0 ? sys.astres[parent.parent] : null

  return (
    <aside
      aria-label={`Détail : ${a.nom}`}
      className="absolute top-4 right-4 bottom-4 z-10 flex w-80 max-w-[calc(100%-2rem)] flex-col rounded-2xl border border-white/10 bg-[#0a0d1c]/95 shadow-2xl backdrop-blur"
    >
      <div className="border-b border-white/10 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {(grandParent || parent) && (
              <nav className="mb-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                {[grandParent, parent].map((p) =>
                  p ? (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onChoisir(sys.astres.indexOf(p))}
                      className="max-w-36 truncate hover:text-slate-300"
                    >
                      {p.nom} ›
                    </button>
                  ) : null,
                )}
              </nav>
            )}
            <p className="text-[10px] tracking-[0.2em] text-slate-500 uppercase">
              {NIVEAU[a.niveau]}
            </p>
            <h2 className="text-base leading-snug font-semibold text-slate-100">
              {a.nom}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
              {[
                a.detail,
                a.niveau === 'code' && a.section
                  ? formatSection(a.section)
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onFermer}
            aria-label="Fermer le détail"
            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200"
          >
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-3 text-2xl font-semibold text-slate-50 tabular-nums">
          {formatMontant(a.montant)}
          <span className="ml-1 text-xs font-normal text-slate-400">HT</span>
        </p>
        <p className="text-xs text-slate-400 tabular-nums">
          {formatPart(a.part)} des dépenses
          {parent && ` · ${formatPart(a.partParent)} de ${parent.nom}`}
        </p>
        <p className="text-xs text-slate-400 tabular-nums">
          {nbFactures(a.factures)}
          {a.sansMontant > 0 &&
            ` · ${a.sansMontant} sans montant (non comptée${a.sansMontant > 1 ? 's' : ''} dans le total)`}
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {a.enfants.length > 0 && (
          <section>
            <h3 className="mb-1 px-2 text-[10px] tracking-[0.2em] text-slate-500 uppercase">
              {a.niveau === 'compte' ? 'Codes analytiques' : 'Fournisseurs'}
            </h3>
            <ul>
              {a.enfants.map((i) => (
                <LigneEnfant key={i} sys={sys} index={i} onChoisir={onChoisir}>
                  {a.niveau === 'compte' &&
                    sys.astres[i].enfants.length > 0 && (
                      <ul className="mb-1">
                        {sys.astres[i].enfants.map((j) => (
                          <LigneEnfant
                            key={j}
                            sys={sys}
                            index={j}
                            onChoisir={onChoisir}
                            sousNiveau
                          />
                        ))}
                      </ul>
                    )}
                </LigneEnfant>
              ))}
            </ul>
          </section>
        )}
        {a.niveau === 'code' && <MotsAppris key={a.detail} code={a.detail} />}
      </div>
    </aside>
  )
}
