import { useMemo, useState } from 'react'
import { Building2, History, ListChecks, Loader2, Trash2 } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '#/components/ui/context-menu.tsx'
import { Button } from '#/components/ui/button.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { useAuth } from '#/components/auth/AuthContext.tsx'
import {
  CorrectionFactureDialog,
  libelleFacture,
} from '#/components/facturation/CorrectionFactureDialog.tsx'
import { useFacturationCuration } from '#/components/facturation/useFacturationCuration.ts'
import { useConfirm } from '#/components/shared/ConfirmDialog.tsx'
import { messageErreur } from '#/lib/facturation/erreurs.ts'
import { log } from '#/lib/log.ts'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import { budgetLabel, compteLabel } from '#/lib/facturation/budgetRegistry.ts'
import {
  formatImputation,
  formatImputationLabel,
} from '#/lib/facturation/imputationFormat.ts'
import { doublonsEmetteurs } from '#/lib/facturation/issuers.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'

/*
 * Historique des factures apprises. Chaque tampon écrit une entrée au journal
 * (facturation_learned_docs) : empreinte du PDF, clé émetteur, couples (code + compte), date
 * et nom du fichier (depuis le 2026-12-07). On regroupe par émetteur, entrées les plus
 * récentes d'abord. Avec la gestion de la facturation, un CLIC DROIT sur une facture la
 * corrige (demande utilisateur du 2026-12-07) : changer l'émetteur, changer les
 * imputations (`CorrectionFactureDialog`), ou la retirer de l'historique (désapprentissage
 * exact, comme « Contrôle des imputations »). Les libellés se dérivent du référentiel
 * courant (budgetLabel).
 */

export function HistoriqueDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { journal, issuers, chargement } = useFacturationModel({
    actif: open,
    lire: ['journal', 'issuers'],
  })
  const { can } = useAuth()
  const canManage = can('facturation', 'gestion')
  const { unlearnDocByHash, regrouper } = useFacturationCuration()
  const { confirm, confirmDialog } = useConfirm()
  const [correction, setCorrection] = useState<{
    entree: JournalEntry
    imputations: boolean
  } | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [regroupe, setRegroupe] = useState<string | null>(null)

  // Même fournisseur enregistré deux fois (sous son SIREN et sous son nom).
  const doublons = useMemo(() => doublonsEmetteurs(issuers), [issuers])

  async function regrouperDoublon(d: (typeof doublons)[number]) {
    setRegroupe(d.cible.name)
    setErreur(null)
    try {
      for (const src of d.sources) await regrouper(src.name, d.cible.name)
    } catch (err) {
      log.error('facturation', err)
      setErreur(messageErreur(err, 'Regroupement impossible'))
    } finally {
      setRegroupe(null)
    }
  }

  async function retirer(e: JournalEntry) {
    const ok = await confirm({
      title: 'Retirer cette facture de l’historique ?',
      description: (
        <>
          <b>{libelleFacture(e)}</b> ne comptera plus dans l’apprentissage : ses
          mots, son émetteur et ses imputations sont retirés. Le PDF tamponné ne
          change pas.
        </>
      ),
      confirmLabel: 'Retirer',
      destructive: true,
    })
    if (!ok) return
    setErreur(null)
    try {
      await unlearnDocByHash(e.hash)
    } catch (err) {
      log.error('facturation', err)
      setErreur(messageErreur(err, 'Retrait impossible'))
    }
  }

  // Clé émetteur -> nom lisible (le journal ne stocke que la clé canonique).
  const displayOf = useMemo(() => {
    const m = new Map(issuers.map((i) => [i.name, i.display]))
    return (key: string): string =>
      key === '' ? 'Sans émetteur' : (m.get(key) ?? key)
  }, [issuers])

  // Regroupement par émetteur (clé null -> bucket « sans émetteur »), entrées récentes d'abord ;
  // les groupes sont classés par leur entrée la plus récente.
  const groups = useMemo(() => {
    const byIssuer = new Map<string, JournalEntry[]>()
    for (const e of journal.entries) {
      const key = e.issuerKey ?? ''
      const arr = byIssuer.get(key) ?? []
      arr.push(e)
      byIssuer.set(key, arr)
    }
    const out = [...byIssuer.entries()].map(([key, entries]) => ({
      key,
      entries: [...entries].sort((a, b) =>
        b.learnedAt.localeCompare(a.learnedAt),
      ),
    }))
    out.sort((a, b) =>
      (b.entries[0]?.learnedAt ?? '').localeCompare(
        a.entries[0]?.learnedAt ?? '',
      ),
    )
    return out
  }, [journal])

  const total = journal.entries.length

  // Nombre de factures où paraît chaque mot : les mots rares disent le fournisseur.
  const frequence = useMemo(() => {
    const f = new Map<string, number>()
    for (const e of journal.entries)
      for (const m of Object.keys(e.deltas)) f.set(m, (f.get(m) ?? 0) + 1)
    return f
  }, [journal])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-[42rem] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="text-base">
            Historique des factures apprises
          </DialogTitle>
          <DialogDescription className="text-xs">
            {total} facture{total > 1 ? 's' : ''} apprise{total > 1 ? 's' : ''},
            regroupée{total > 1 ? 's' : ''} par émetteur.{' '}
            {canManage
              ? 'Clic droit sur une facture pour la corriger.'
              : 'Lecture seule.'}
          </DialogDescription>
        </DialogHeader>
        {erreur && (
          <p className="border-b border-border px-4 py-2 text-sm text-destructive">
            {erreur}
          </p>
        )}

        {canManage && doublons.length > 0 && (
          <div className="flex flex-col gap-1.5 border-b border-border bg-amber-500/10 px-4 py-2.5">
            {doublons.map((d) => (
              <div
                key={d.cible.name}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span>
                  <span className="font-medium">{d.display}</span> est
                  enregistré {d.sources.length + 1} fois.
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={regroupe !== null}
                  onClick={() => void regrouperDoublon(d)}
                >
                  {regroupe === d.cible.name && (
                    <Loader2 className="size-4 animate-spin" />
                  )}
                  Regrouper
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
          {chargement.journal || chargement.issuers ? (
            /* ⚠ Cette zone affirmait « Aucune facture apprise pour l'instant »
               tant que le journal n'était pas revenu. Un squelette de groupes
               dit la même chose qu'un écran vide — « rien encore » — sans
               affirmer que rien n'existe. */
            <div className="flex flex-col gap-6" aria-hidden="true">
              {Array.from({ length: 3 }).map((_, g) => (
                <section key={g} className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-48" />
                  {Array.from({ length: 2 }).map((_ent, e) => (
                    <Skeleton key={e} className="h-12 w-full rounded-lg" />
                  ))}
                </section>
              ))}
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
              <History className="size-8 opacity-60" />
              Aucune facture apprise pour l’instant. Tamponnez une facture pour
              l’enregistrer ici.
            </div>
          ) : (
            groups.map((g) => (
              <section key={g.key} className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  {displayOf(g.key)}{' '}
                  <span className="tabular-nums text-muted-foreground">
                    · {g.entries.length}
                  </span>
                </h2>
                <div className="flex flex-col gap-2">
                  {g.entries.map((e) => {
                    const carte = (
                      <div
                        className={
                          'rounded-lg border border-border bg-card px-3 py-2' +
                          (canManage
                            ? ' data-[state=open]:ring-2 data-[state=open]:ring-ring'
                            : '')
                        }
                      >
                        <p className="mb-0.5 truncate text-xs text-muted-foreground">
                          {libelleFacture(e)}
                        </p>
                        <div className="flex items-start justify-between gap-3">
                          {/* Lecture HUMAINE : « poste · nom du compte » (numéro consultable
                            au survol, cf. ligne mono ci-dessous pour le comptable). */}
                          <p className="min-w-0 flex-1 text-sm text-foreground">
                            {e.codes.length > 0
                              ? e.codes
                                  .map((c) =>
                                    formatImputationLabel(
                                      budgetLabel(c),
                                      e.comptes?.[c] ?? '',
                                      compteLabel,
                                    ),
                                  )
                                  .join(', ')
                              : 'Aucune imputation'}
                          </p>
                          {/* Date à droite seulement quand le libellé est le nom du
                              fichier (sinon il la porte déjà). */}
                          {e.nomFichier && (
                            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                              {new Date(e.learnedAt).toLocaleDateString(
                                'fr-FR',
                                { timeZone: 'Europe/Paris' },
                              )}
                            </span>
                          )}
                        </div>
                        {/* Détail TECHNIQUE (code + numéro) pour le comptable. */}
                        {e.codes.length > 0 && (
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                            {e.codes
                              .map((c) =>
                                formatImputation(c, e.comptes?.[c] ?? ''),
                              )
                              .join(', ')}
                          </p>
                        )}
                      </div>
                    )
                    if (!canManage) return <div key={e.hash}>{carte}</div>
                    return (
                      <ContextMenu key={e.hash}>
                        <ContextMenuTrigger asChild>{carte}</ContextMenuTrigger>
                        <ContextMenuContent className="w-60">
                          <ContextMenuItem
                            onSelect={() =>
                              setCorrection({ entree: e, imputations: false })
                            }
                          >
                            <Building2 />
                            Changer l’émetteur…
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() =>
                              setCorrection({ entree: e, imputations: true })
                            }
                          >
                            <ListChecks />
                            Changer les imputations…
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            variant="destructive"
                            onSelect={() => void retirer(e)}
                          >
                            <Trash2 />
                            Retirer de l’historique…
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    )
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </DialogContent>
      {confirmDialog}
      <CorrectionFactureDialog
        entree={correction?.entree ?? null}
        ouvrirImputations={correction?.imputations ?? false}
        issuers={issuers}
        frequence={frequence}
        onClose={() => setCorrection(null)}
      />
    </Dialog>
  )
}
