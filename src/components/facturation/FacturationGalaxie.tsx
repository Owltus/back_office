import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, X } from 'lucide-react'

import { PageContainer } from '#/components/shared/PageContainer.tsx'
import { GalaxyChart } from '#/components/facturation/GalaxyChart.tsx'
import { Starfield } from '#/components/facturation/Starfield.tsx'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import { buildGalaxy, type GalaxyNodeType } from '#/lib/facturation/galaxy.ts'
import { computeStats, rankWords } from '#/lib/facturation/wordpool.ts'
import { budgetLabel } from '#/lib/facturation/budgetRegistry.ts'

/*
 * Page pleine « Galaxie des imputations » : graphe ECharts (émetteurs → imputations
 * → mots) sur fond étoilé + nébuleuses. Lit le modèle APPRIS (nuages serveur +
 * dictionnaire d'émetteurs) en cache ; lecture seule.
 */

const WORDS_PER_CODE = 24 // plus de contenu réel des factures qu'à la valeur par défaut

const NEBULAE = [
  { cls: 'top-[12%] left-[8%] size-80 opacity-20', color: '#5B9BFF' },
  { cls: 'top-[28%] right-[10%] size-96 opacity-[.15]', color: '#C77DFF' },
  { cls: 'bottom-[8%] left-[36%] size-80 opacity-[.13]', color: '#4DD9E8' },
]

export function FacturationGalaxie() {
  // Seules les quatre lectures que la galaxie affiche (pas le journal, ni les
  // interdictions, ni la mémoire, ni le dictionnaire des comptes).
  const { serverPool, issuers, issuerCodes, budgetLines, chargement } =
    useFacturationModel({
      lire: ['pool', 'issuers', 'issuerCodes', 'budgetLines'],
    })
  /* La galaxie se construit à partir de quatre lectures : tant que l'une
     manque, le graphe est vide POUR UNE AUTRE RAISON que l'absence de
     données apprises. Les distinguer est tout l'objet de ce drapeau. */
  const enChargement =
    chargement.pool ||
    chargement.issuers ||
    chargement.issuerCodes ||
    chargement.budgetLines
  // Poids de discriminance jugé sur TOUT le pool (comparaison inter-imputations), calculé une fois.
  const stats = useMemo(() => computeStats(serverPool), [serverPool])
  const { graph, counts } = useMemo(() => {
    const g = buildGalaxy(
      serverPool,
      issuers,
      WORDS_PER_CODE,
      2,
      issuerCodes,
      budgetLines,
    )
    const c: Record<GalaxyNodeType, number> = { issuer: 0, code: 0, word: 0 }
    for (const n of g.nodes) c[n.type]++
    return { graph: g, counts: c }
  }, [serverPool, issuers, issuerCodes, budgetLines])
  const empty = graph.nodes.length === 0

  // Code sélectionné (clic sur une nébuleuse) → panneau latéral listant SES mots, CLASSÉS par
  // pouvoir discriminant (fort d'abord). Rien n'est masqué : les mots transverses (adresse,
  // paiement…) descendent et s'estompent (opacité ∝ poids), au lieu d'être cachés.
  const [selectedCode, setSelectedCode] = useState<string | null>(null)
  const selected = useMemo(() => {
    const cell = selectedCode ? serverPool.perCode[selectedCode] : undefined
    if (!selectedCode || !cell) return null
    const ranked = rankWords(cell, stats)
    const maxWeight = ranked.reduce((m, w) => Math.max(m, w.weight), 0)
    return { code: selectedCode, ranked, maxWeight }
  }, [selectedCode, serverPool, stats])

  return (
    <PageContainer fillHeight>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#070a18]">
        <Starfield />

        {/* Nébuleuses (fond flou décoratif). */}
        <div className="pointer-events-none absolute inset-0 z-[1]">
          {NEBULAE.map((n) => (
            <div
              key={n.cls}
              className={`absolute rounded-full blur-3xl ${n.cls}`}
              style={{
                background: `radial-gradient(circle,${n.color},transparent 70%)`,
              }}
            />
          ))}
        </div>

        {/* Le graphe (au-dessus des fonds). */}
        <div className="absolute inset-0 z-[2]">
          {enChargement ? (
            /* ⚠ Pendant le chargement, cette zone affirmait « Pas encore de
               données apprises » — une affirmation FAUSSE, et la plus
               trompeuse de la page : elle laissait croire que le travail
               d'apprentissage avait disparu. */
            <div className="flex h-full w-full items-center justify-center">
              <div className="size-40 animate-pulse rounded-full bg-white/5" />
            </div>
          ) : empty ? (
            <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-slate-400">
              Pas encore de données apprises — tamponnez des factures pour
              peupler la galaxie.
            </div>
          ) : (
            <GalaxyChart graph={graph} onSelectCode={setSelectedCode} />
          )}
        </div>

        {/* Panneau latéral droit : mots appris de la nébuleuse sélectionnée. */}
        {selected && (
          <div className="absolute top-4 right-4 bottom-10 z-10 flex w-72 max-w-[calc(100%-2rem)] flex-col rounded-2xl border border-white/10 bg-[#0a0d1c] shadow-xl">
            <div className="flex items-start justify-between gap-2 border-b border-white/10 p-4">
              <div className="min-w-0">
                <p className="text-[10px] tracking-[0.22em] text-slate-400 uppercase">
                  Nébuleuse
                </p>
                <h2 className="truncate text-sm font-bold text-slate-100">
                  {budgetLabel(selected.code)}
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                  {selected.code}
                </p>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  {selected.ranked.length} mots · les plus discriminants en tête
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCode(null)}
                aria-label="Fermer"
                className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {/* Nuage de mots trié par POIDS (pouvoir discriminant), fort d'abord. Aucun chiffre :
                  le classement + l'opacité (∝ poids) suffisent — les transverses (parasites)
                  finissent en bas, estompés. */}
              <div className="flex flex-wrap gap-1.5">
                {selected.ranked.map(({ token, weight }) => {
                  const rel =
                    selected.maxWeight > 0 ? weight / selected.maxWeight : 0
                  return (
                    <span
                      key={token}
                      style={{ opacity: 0.3 + 0.7 * rel }}
                      className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-slate-200"
                    >
                      {token}
                    </span>
                  )
                })}
                {selected.ranked.length === 0 && (
                  <p className="text-xs text-slate-500">Aucun mot appris.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Panneau (au-dessus du graphe). Opaque : la nébuleuse ne doit pas transparaître à
            travers (le fond flou translucide donnait un rendu « à travers la carte »). */}
        <div className="absolute top-4 left-4 z-10 w-64 max-w-[calc(100%-2rem)] rounded-2xl border border-white/10 bg-[#0a0d1c] p-4 shadow-xl">
          <Link
            to="/facturation"
            className="mb-2 inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-200"
          >
            <ArrowLeft className="size-3.5" />
            Retour
          </Link>
          <p className="text-[10px] tracking-[0.22em] text-slate-400 uppercase">
            Facturation
          </p>
          <h1 className="text-lg leading-tight font-bold text-slate-100">
            Galaxie des imputations
          </h1>
          {/* Compteur HONNÊTE : les soleils sont des POSTES (codes), pas des couples
              code+compte — l'ancien libellé « imputations » induisait en erreur. */}
          {/* ⚠ Le compteur affichait « 0 émetteurs · 0 postes · 0 mots »
              pendant le chargement. Trois zéros affirmés, aucun mesuré. */}
          {enChargement ? (
            <div className="mt-1 h-4 w-48 animate-pulse rounded bg-white/10" />
          ) : (
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {counts.issuer} émetteurs · {counts.code} postes · {counts.word}{' '}
              mots
            </p>
          )}
        </div>
      </div>
    </PageContainer>
  )
}
