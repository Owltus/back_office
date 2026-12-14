import { useMemo, useRef, useState } from 'react'
import {
  BookText,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Label } from '#/components/ui/label.tsx'
import { Textarea } from '#/components/ui/textarea.tsx'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '#/components/ui/tooltip.tsx'
import { useConfirm } from '#/components/shared/ConfirmDialog.tsx'
import { ReferentielImport } from '#/components/facturation/ReferentielImport.tsx'
import { ComptesManager } from '#/components/facturation/ComptesManager.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import { useFacturationCuration } from '#/components/facturation/useFacturationCuration.ts'
import { lireMotsCles, motCleUtile } from '#/lib/facturation/motsCles.ts'
import { useBudgetLinesCuration } from '#/components/facturation/useBudgetLinesCuration.ts'
import { imputationKey } from '#/lib/facturation/budgetRegistry.ts'
import {
  construireBibliotheque,
  filtrerBibliotheque,
} from '#/lib/facturation/bibliotheque.ts'
import type { BudgetLine } from '#/lib/facturation/types.ts'

/*
 * « Bibliothèque des imputations » (fusion du 2026-12-07, demande utilisateur : l'ancienne
 * bibliothèque en lecture et « Gérer les imputations » ne font plus qu'une). Vue de la
 * bibliothèque (sections, codes, comptes avec nom et description, sommaire) et CRUD du
 * référentiel (table facturation_ref_imputations) via RPC.
 * Une imputation = un COUPLE (code analytique + compte) : c'est la granularité de la liste, de
 * l'édition et de la suppression. Habillage ÉPURÉ calqué sur le CodePicker : recherche à la loupe,
 * groupes par section, footer. Actions en ICÔNES seules + tooltips (crayon = modifier, poubelle =
 * supprimer, cadenas = protégée). Règles métier :
 *  - le code ET le compte forment la clé (PK) : immuables en édition (renommer = supprimer/recréer) ;
 *  - SUPPRESSION BLOQUÉE seulement pour le DERNIER compte d'un code encore utilisé (sa suppression
 *    effacerait un libellé actif) ; retirer un compte d'un code multi-comptes reste permis ;
 *    la RPC reste le garde-fou serveur. Le réimport en masse reste le canal d'édition global.
 * Admin-only (hérité de la route /facturation).
 */

interface Draft {
  code: string
  compte: string
  label: string
  category: string
  hint: string
  /** Mots-clés de l'imputation (du CODE), en saisie libre séparée par des virgules. */
  motsCles: string
}

const EMPTY: Draft = {
  code: '',
  compte: '',
  label: '',
  category: '',
  hint: '',
  motsCles: '',
}

export function BudgetLinesManager({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const {
    budgetLines,
    comptes,
    serverPool,
    issuerCodes,
    issuerDenylist,
    motsCles,
    journal,
    chargement,
  } = useFacturationModel({
    // Dialogue : rien ne part tant qu'il est fermé (InvoicePanel le monte toujours).
    actif: open,
    lire: [
      'budgetLines',
      'comptes',
      'pool',
      'issuerCodes',
      'issuerDenylist',
      'motsCles',
      'journal',
    ],
  })
  const { saveLine, removeLine } = useBudgetLinesCuration()
  const { enregistrerMotsCles } = useFacturationCuration()
  const { confirm, confirmDialog } = useConfirm()

  const [q, setQ] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null) // null = liste ; sinon formulaire
  const [isNew, setIsNew] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // couple en cours de suppression
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [importOpen, setImportOpen] = useState(false) // dialog de réimport en masse
  const [comptesOpen, setComptesOpen] = useState(false) // dialog du dictionnaire des comptes

  // Croise le cache déjà chargé pour savoir quels CODES sont UTILISÉS (le blocage de suppression
  // se joue au niveau du code, cf. la garde serveur : dernier compte d'un code utilisé).
  const usage = useMemo(() => {
    const detail = new Map<string, Map<string, number>>()
    const mark = (code: string, where: string) => {
      const m = detail.get(code) ?? new Map<string, number>()
      m.set(where, (m.get(where) ?? 0) + 1)
      detail.set(code, m)
    }
    for (const [code, cell] of Object.entries(serverPool.perCode))
      if (Object.keys(cell).length) mark(code, 'vocabulaire')
    for (const cell of Object.values(issuerCodes.perIssuer))
      for (const [code, n] of Object.entries(cell))
        if (n > 0) mark(code, 'émetteur')
    for (const set of Object.values(issuerDenylist.perIssuer))
      for (const code of set) mark(code, 'interdiction')
    for (const e of journal.entries)
      for (const code of e.codes) mark(code, 'facture apprise')
    return detail
  }, [serverPool, issuerCodes, issuerDenylist, journal])

  const usageLabel = (code: string): string => {
    const m = usage.get(code)
    if (!m) return ''
    return [...m.entries()]
      .map(([w, n]) => `${n} ${w}${n > 1 ? 's' : ''}`)
      .join(', ')
  }

  // Nombre de comptes par code → distingue le DERNIER compte (suppression protégée si code utilisé)
  // d'un compte parmi plusieurs (toujours supprimable).
  const countByCode = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of budgetLines) m.set(l.code, (m.get(l.code) ?? 0) + 1)
    return m
  }, [budgetLines])

  // Vue de la bibliothèque : sections dans l'ordre du plan, un bloc par code avec
  // ses comptes. Recherche sans accents sur tous les mots (libellé, code, compte,
  // nom du compte, description, section).
  const sections = useMemo(
    () => construireBibliotheque(budgetLines, comptes),
    [budgetLines, comptes],
  )
  const visibles = useMemo(
    () => filtrerBibliotheque(sections, q),
    [sections, q],
  )
  const enCours = chargement.budgetLines || chargement.comptes
  const zone = useRef<HTMLDivElement>(null)
  const allerA = (i: number) => {
    zone.current
      ?.querySelector(`[data-section="${i}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const categories = useMemo(
    () => [...new Set(budgetLines.map((l) => l.category))].sort(),
    [budgetLines],
  )
  const coupleExists = (code: string, compte: string): boolean =>
    budgetLines.some((l) => l.code === code && l.compte === compte)

  const motsIgnores = draft
    ? lireMotsCles(draft.motsCles).filter((m) => !motCleUtile(m))
    : []

  function openNew() {
    setDraft(EMPTY)
    setIsNew(true)
    setFormError(null)
  }
  function openEdit(l: BudgetLine) {
    setDraft({
      code: l.code,
      compte: l.compte,
      label: l.label,
      category: l.category,
      hint: l.hint ?? '',
      motsCles: (motsCles[l.code] ?? []).join(', '),
    })
    setIsNew(false)
    setFormError(null)
  }
  function closeForm() {
    setDraft(null)
    setFormError(null)
  }

  async function save() {
    if (!draft) return
    const code = draft.code.trim()
    const compte = draft.compte.trim()
    if (code.length < 3) {
      setFormError('Le code doit faire au moins 3 caractères.')
      return
    }
    if (compte.length < 1) {
      setFormError('Le compte est requis.')
      return
    }
    if (draft.label.trim().length < 1) {
      setFormError('Le libellé est requis.')
      return
    }
    if (isNew && coupleExists(code, compte)) {
      setFormError(`L'imputation ${code} / ${compte} existe déjà.`)
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      await saveLine(
        {
          code,
          compte,
          label: draft.label.trim(),
          category: draft.category.trim(),
          hint: draft.hint.trim(),
          tags: [], // le référentiel au couple ne porte plus de domaines (tags)
        },
        { create: isNew },
      )
      // Mots-clés du CODE : écrits seulement s'ils ont changé.
      const mots = lireMotsCles(draft.motsCles)
      if (mots.join('|') !== [...(motsCles[code] ?? [])].sort().join('|'))
        await enregistrerMotsCles(code, mots)
      closeForm()
    } catch (e) {
      const errCode = (e as { code?: string })?.code
      setFormError(
        errCode === '23505'
          ? 'Cette imputation existe déjà en base (rafraîchissez le référentiel).'
          : 'Enregistrement impossible (droits ou base indisponibles).',
      )
    } finally {
      setSaving(false)
    }
  }

  async function del(code: string, compte: string) {
    const ok = await confirm({
      title: 'Supprimer cette imputation ?',
      description: (
        <>
          Supprime <b>définitivement</b> l'imputation <b>{code}</b>
          {compte ? (
            <>
              {' '}
              / <b>{compte}</b>
            </>
          ) : null}{' '}
          du référentiel. Action <b>irréversible</b>, sans effet en revanche sur
          les factures déjà tamponnées.
        </>
      ),
      confirmLabel: 'Supprimer définitivement',
      destructive: true,
    })
    if (!ok) return
    const key = imputationKey(code, compte)
    setBusy(key)
    setRowError((e) => ({ ...e, [key]: '' }))
    try {
      await removeLine(code, compte)
    } catch {
      setRowError((e) => ({
        ...e,
        [key]: 'Suppression refusée (dernier compte actif du code, ou droits).',
      }))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) {
            setQ('')
            closeForm()
          }
          onOpenChange(o)
        }}
      >
        <DialogContent className="flex h-[85dvh] max-w-[56rem] flex-col gap-0 overflow-hidden p-0 sm:max-w-[56rem]">
          <DialogHeader className="border-b border-border px-4 py-3">
            <DialogTitle className="text-base">
              Bibliothèque des imputations
            </DialogTitle>
            <DialogDescription className="text-xs">
              {draft
                ? isNew
                  ? 'Nouvelle imputation (code + compte).'
                  : 'Modifier une imputation (code et compte non modifiables).'
                : 'Chaque imputation avec ses comptes. Le crayon modifie, la corbeille supprime.'}
            </DialogDescription>
          </DialogHeader>

          {draft ? (
            /* --- Formulaire création / édition --- */
            <>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="bl-code">
                      Code {isNew ? '(non modifiable ensuite)' : '(immuable)'}
                    </Label>
                    <Input
                      id="bl-code"
                      value={draft.code}
                      disabled={!isNew}
                      onChange={(e) =>
                        setDraft((d) => d && { ...d, code: e.target.value })
                      }
                      placeholder="ex. FMELECoooo"
                      className="font-mono"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="bl-compte">
                      Compte {isNew ? '(non modifiable ensuite)' : '(immuable)'}
                    </Label>
                    <Input
                      id="bl-compte"
                      value={draft.compte}
                      disabled={!isNew}
                      onChange={(e) =>
                        setDraft((d) => d && { ...d, compte: e.target.value })
                      }
                      placeholder="ex. 60610000"
                      className="font-mono"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="bl-label">Libellé</Label>
                  <Input
                    id="bl-label"
                    value={draft.label}
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, label: e.target.value })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="bl-cat">Section</Label>
                  <Input
                    id="bl-cat"
                    list="bl-cats"
                    value={draft.category}
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, category: e.target.value })
                    }
                    placeholder="ex. RESTAURATION"
                  />
                  <datalist id="bl-cats">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="bl-hint">
                    Description (exemples de dépenses)
                  </Label>
                  <Textarea
                    id="bl-hint"
                    value={draft.hint}
                    rows={3}
                    className="resize-none"
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, hint: e.target.value })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="bl-mots">Mots-clés</Label>
                  <Textarea
                    id="bl-mots"
                    value={draft.motsCles}
                    rows={2}
                    className="resize-none"
                    disabled={chargement.motsCles}
                    placeholder="ex. extincteur, ampoule, eau chaude"
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, motsCles: e.target.value })
                    }
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Séparés par des virgules, communs à tous les comptes de ce
                    code. Lus sur une facture sans proposition, ils montrent
                    cette imputation comme piste.
                  </p>
                  {motsIgnores.length > 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Sans effet (trop court, chiffre ou mot trop courant) :{' '}
                      {motsIgnores.join(', ')}
                    </p>
                  )}
                </div>
                {formError && (
                  <p className="text-xs text-destructive">{formError}</p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Annuler
                </Button>
                <Button size="sm" onClick={save} disabled={saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  Enregistrer
                </Button>
              </div>
            </>
          ) : (
            /* --- Bibliothèque : sommaire des sections, puis un bloc par code avec
                   ses comptes (numéro, nom, description) et leurs actions. --- */
            <>
              <div className="relative border-b border-border px-4 py-2.5">
                <Search className="pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Chercher un libellé, un code, un compte, une description…"
                  className="h-9 pl-8"
                  aria-label="Chercher une imputation"
                />
              </div>
              <TooltipProvider delayDuration={300}>
                <div className="flex min-h-0 flex-1">
                  {/* Sommaire des sections (écran large). */}
                  <nav className="hidden w-52 shrink-0 overflow-y-auto border-r border-border p-2 md:block">
                    {enCours
                      ? Array.from({ length: 8 }, (_, i) => (
                          <Skeleton key={i} className="mb-1.5 h-7 w-full" />
                        ))
                      : visibles.map((sec, i) => (
                          <button
                            key={sec.nom}
                            type="button"
                            onClick={() => allerA(i)}
                            title={sec.nom}
                            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent"
                          >
                            <span className="truncate">{sec.nom}</span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {sec.codes.length}
                            </span>
                          </button>
                        ))}
                  </nav>

                  <div
                    ref={zone}
                    className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]"
                  >
                    {enCours ? (
                      /* ⚠ Affirmait « Aucune imputation ne correspond » avant
                         d'avoir lu le référentiel. */
                      <div className="flex flex-col gap-3" aria-hidden="true">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Skeleton
                            key={i}
                            className="h-24 w-full rounded-lg"
                          />
                        ))}
                      </div>
                    ) : visibles.length === 0 ? (
                      <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                        {budgetLines.length === 0
                          ? 'Aucune imputation dans le référentiel.'
                          : `Aucune imputation ne correspond à « ${q.trim()} ».`}
                      </p>
                    ) : (
                      visibles.map((sec, i) => (
                        <section
                          key={sec.nom}
                          data-section={i}
                          className="mb-7 flex scroll-mt-2 flex-col gap-3"
                        >
                          <div className="flex items-center gap-2 py-1">
                            <span className="h-px flex-1 bg-primary/20" />
                            <span className="text-[11px] font-semibold tracking-[0.12em] text-primary/80 uppercase">
                              {sec.nom}
                            </span>
                            <span className="h-px flex-1 bg-primary/20" />
                          </div>
                          {sec.codes.map((c) => (
                            /* Un code = une carte : son nom et son code, puis ses comptes. */
                            <article
                              key={c.code}
                              className="overflow-hidden rounded-lg border border-border bg-card"
                            >
                              <header className="flex items-center justify-between gap-3 px-4 py-2.5">
                                <h4 className="min-w-0 truncate text-sm font-medium text-foreground">
                                  {c.label}
                                </h4>
                                <span className="shrink-0 rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs tracking-wide text-muted-foreground select-all">
                                  {c.code}
                                </span>
                              </header>
                              <ul className="divide-y divide-border border-t border-border">
                                {[
                                  ...c.comptes.map((x) => ({
                                    ligne: x.ligne,
                                    numero: x.compte,
                                    nom: x.libelle,
                                    description: x.description,
                                  })),
                                  ...c.sansCompte.map((l) => ({
                                    ligne: l,
                                    numero: '',
                                    nom: '',
                                    description: (l.hint ?? '').trim(),
                                  })),
                                ].map(
                                  ({ ligne: l, numero, nom, description }) => {
                                    const key = imputationKey(l.code, l.compte)
                                    const locked =
                                      usage.has(l.code) &&
                                      (countByCode.get(l.code) ?? 0) <= 1
                                    return (
                                      <li key={key}>
                                        <div className="group grid grid-cols-[6.5rem_1fr_auto] items-center gap-x-3 px-4 py-2.5 transition-colors hover:bg-secondary/40">
                                          <span className="font-mono text-xs text-muted-foreground tabular-nums select-all">
                                            {numero || 'sans compte'}
                                          </span>
                                          <div className="min-w-0">
                                            <p className="text-sm text-foreground/90">
                                              {nom || (
                                                <span className="text-muted-foreground">
                                                  Compte sans nom
                                                </span>
                                              )}
                                            </p>
                                            {description && (
                                              <p className="mt-0.5 text-xs text-muted-foreground">
                                                {description}
                                              </p>
                                            )}
                                          </div>
                                          {/* Actions au survol de la ligne (au clavier aussi ;
                                              toujours au doigt, qui n'a pas de survol). */}
                                          <div className="flex items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <button
                                                  type="button"
                                                  onClick={() => openEdit(l)}
                                                  aria-label={`Modifier ${l.code} ${l.compte}`}
                                                  className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                                >
                                                  <Pencil className="size-3.5" />
                                                </button>
                                              </TooltipTrigger>
                                              <TooltipContent>
                                                Modifier
                                              </TooltipContent>
                                            </Tooltip>
                                            {locked ? (
                                              <Tooltip>
                                                <TooltipTrigger asChild>
                                                  <span className="p-1.5 text-muted-foreground/50">
                                                    <Lock className="size-3.5" />
                                                  </span>
                                                </TooltipTrigger>
                                                <TooltipContent className="max-w-xs whitespace-normal">
                                                  Seul compte d’un code déjà
                                                  utilisé ({usageLabel(l.code)}
                                                  ). Suppression impossible.
                                                </TooltipContent>
                                              </Tooltip>
                                            ) : (
                                              <Tooltip>
                                                <TooltipTrigger asChild>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      del(l.code, l.compte)
                                                    }
                                                    disabled={busy === key}
                                                    aria-label={`Supprimer ${l.code} ${l.compte}`}
                                                    className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                                  >
                                                    {busy === key ? (
                                                      <Loader2 className="size-3.5 animate-spin" />
                                                    ) : (
                                                      <Trash2 className="size-3.5" />
                                                    )}
                                                  </button>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                  Supprimer
                                                </TooltipContent>
                                              </Tooltip>
                                            )}
                                          </div>
                                        </div>
                                        {rowError[key] && (
                                          <p className="px-4 pb-2 text-[11px] text-destructive">
                                            {rowError[key]}
                                          </p>
                                        )}
                                      </li>
                                    )
                                  },
                                )}
                              </ul>
                            </article>
                          ))}
                        </section>
                      ))
                    )}
                  </div>
                </div>
              </TooltipProvider>
              <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
                <span className="text-sm text-muted-foreground tabular-nums">
                  {budgetLines.length} imputation
                  {budgetLines.length > 1 ? 's' : ''}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setComptesOpen(true)}
                  >
                    <BookText className="size-4" />
                    Comptes
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImportOpen(true)}
                  >
                    <Upload className="size-4" />
                    Réimporter
                  </Button>
                  <Button size="sm" onClick={openNew}>
                    <Plus className="size-4" />
                    Ajouter
                  </Button>
                </div>
              </div>
            </>
          )}
          {confirmDialog}
        </DialogContent>
      </Dialog>
      <ReferentielImport open={importOpen} onOpenChange={setImportOpen} />
      <ComptesManager open={comptesOpen} onOpenChange={setComptesOpen} />
    </>
  )
}
