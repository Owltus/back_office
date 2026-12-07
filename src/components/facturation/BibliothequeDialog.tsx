import { useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import {
  construireBibliotheque,
  filtrerBibliotheque,
} from '#/lib/facturation/bibliotheque.ts'
import type { CodeBiblio } from '#/lib/facturation/bibliotheque.ts'
import { cn } from '#/lib/utils.ts'

/*
 * Bibliothèque des imputations (demande utilisateur du 2026-12-07) : le référentiel en
 * LECTURE, rangé par section, avec pour chaque code ses comptes, leur description, les
 * fournisseurs qui l'ont reçu et le nombre de factures. Recherche sur tout (libellé, code,
 * compte, description, fournisseur). L'édition reste dans « Gérer les imputations ».
 */

const FOURNISSEURS_MAX = 6

const factures = (n: number) => `${n} facture${n > 1 ? 's' : ''}`

function CarteCode({ c }: { c: CodeBiblio }) {
  const reste = c.fournisseurs.length - FOURNISSEURS_MAX
  return (
    <article className="rounded-lg border border-border bg-card">
      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <h4 className="text-sm leading-snug font-medium">{c.label}</h4>
          {c.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {c.tags.map((t) => (
                <span
                  key={t}
                  className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
        <span className="shrink-0 rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs tracking-wide select-all">
          {c.code}
        </span>
      </header>

      {c.comptes.length > 0 && (
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {c.comptes.map((x) => (
            <li
              key={x.compte}
              className="grid grid-cols-[6.5rem_1fr_auto] items-baseline gap-x-3 px-4 py-2"
            >
              <span className="font-mono text-xs text-muted-foreground tabular-nums select-all">
                {x.compte}
              </span>
              <div className="min-w-0">
                <p className="text-sm">
                  {x.libelle || (
                    <span className="text-muted-foreground">
                      Compte sans nom
                    </span>
                  )}
                </p>
                {x.description && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {x.description}
                  </p>
                )}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {x.factures > 0 ? factures(x.factures) : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      <footer className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
        {c.factures === 0 && c.fournisseurs.length === 0 ? (
          'Pas encore utilisée.'
        ) : (
          <>
            {factures(c.factures)}
            {c.fournisseurs.length > 0 && (
              <>
                {' · '}
                {c.fournisseurs
                  .slice(0, FOURNISSEURS_MAX)
                  .map((f) => `${f.nom} (${f.fois})`)
                  .join(', ')}
                {reste > 0 && ` et ${reste} autre${reste > 1 ? 's' : ''}`}
              </>
            )}
          </>
        )}
      </footer>
    </article>
  )
}

export function BibliothequeDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { budgetLines, comptes, issuerCodes, issuers, journal, chargement } =
    useFacturationModel({
      actif: open,
      lire: ['budgetLines', 'comptes', 'issuerCodes', 'issuers', 'journal'],
    })
  const [recherche, setRecherche] = useState('')
  const zone = useRef<HTMLDivElement>(null)

  const sections = useMemo(
    () =>
      construireBibliotheque(
        budgetLines,
        comptes,
        issuerCodes,
        issuers,
        journal.entries,
      ),
    [budgetLines, comptes, issuerCodes, issuers, journal],
  )
  const visibles = useMemo(
    () => filtrerBibliotheque(sections, recherche),
    [sections, recherche],
  )
  const total = sections.reduce((n, s) => n + s.codes.length, 0)
  const trouves = visibles.reduce((n, s) => n + s.codes.length, 0)
  const enCours = chargement.budgetLines || chargement.comptes

  const allerA = (i: number) => {
    zone.current
      ?.querySelector(`[data-section="${i}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setRecherche('')
        onOpenChange(o)
      }}
    >
      <DialogContent className="flex h-[85dvh] max-w-[64rem] flex-col gap-0 overflow-hidden p-0 sm:max-w-[64rem]">
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle>Bibliothèque des imputations</DialogTitle>
          <DialogDescription>
            {enCours
              ? 'Chargement…'
              : `${total} imputation${total > 1 ? 's' : ''} en ${sections.length} section${sections.length > 1 ? 's' : ''}, avec leurs comptes et les fournisseurs qui les ont reçues.`}
          </DialogDescription>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Chercher un libellé, un code, un compte, un fournisseur…"
              className="pl-9"
              aria-label="Chercher une imputation"
            />
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1">
          {/* Sommaire des sections (écran large). */}
          <nav className="hidden w-56 shrink-0 overflow-y-auto border-r border-border p-2 md:block">
            {enCours
              ? Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="mb-1.5 h-7 w-full" />
                ))
              : visibles.map((s, i) => (
                  <button
                    key={s.nom}
                    type="button"
                    onClick={() => allerA(i)}
                    title={s.nom}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    <span className="truncate">{s.nom}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {s.codes.length}
                    </span>
                  </button>
                ))}
          </nav>

          <div
            ref={zone}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]"
          >
            {enCours ? (
              <div className="flex flex-col gap-3">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-32 w-full" />
                ))}
              </div>
            ) : visibles.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {total === 0
                  ? 'Aucune imputation dans le référentiel.'
                  : `Aucune imputation ne correspond à « ${recherche.trim()} ».`}
              </p>
            ) : (
              <>
                {recherche.trim() && (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {trouves} résultat{trouves > 1 ? 's' : ''}
                  </p>
                )}
                {visibles.map((s, i) => (
                  <section
                    key={s.nom}
                    data-section={i}
                    className={cn('scroll-mt-2', i > 0 && 'mt-6')}
                  >
                    <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {s.nom}
                    </h3>
                    <div className="flex flex-col gap-3">
                      {s.codes.map((c) => (
                        <CarteCode key={c.code} c={c} />
                      ))}
                    </div>
                  </section>
                ))}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
