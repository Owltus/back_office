import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  fetchEntetesHistorique,
  fetchVersions,
} from '#/lib/facturation/cloudService.ts'
import { rechercheur } from '#/lib/facturation/rechercheHistorique.ts'
import type { FicheHistorique } from '#/lib/facturation/rechercheHistorique.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import { dateVersion, enteteActuel } from '#/lib/facturation/versions.ts'
import { clesDuJournal, codeDe } from '#/lib/facturation/cles.ts'
import {
  Building2,
  ChevronDown,
  History,
  ListChecks,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react'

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
import { Input } from '#/components/ui/input.tsx'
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
import { nomEtPrecision } from '#/lib/facturation/imputationFormat.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import { doublonsEmetteurs } from '#/lib/facturation/issuers.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'

/*
 * Historique des factures (apprises). Chaque tampon écrit une entrée au journal
 * (facturation_learned_docs) : empreinte du PDF, clé émetteur, couples (code + compte), date
 * et nom du fichier (depuis le 2026-12-07). Ordre chronologique, plus récentes d'abord,
 * séparées par mois (demande utilisateur du 2026-12-07 : plus de regroupement par
 * émetteur) ; chaque facture est une carte, ses imputations une ligne chacune (code,
 * libellé, nom et numéro du compte), comme la bibliothèque. Avec la gestion de la facturation, un CLIC DROIT sur une facture la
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
  // Factures dépliées (accordéon) : repliées par défaut, plusieurs ouvertes à la fois.
  const [ouvertes, setOuvertes] = useState<ReadonlySet<string>>(new Set())
  const basculer = (hash: string) =>
    setOuvertes((avant) => {
      const apres = new Set(avant)
      if (apres.has(hash)) apres.delete(hash)
      else apres.add(hash)
      return apres
    })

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

  // Numéro, date et totaux de chaque facture (dernière version), pour la
  // recherche et l'en-tête des cartes. Lu à l'ouverture, relu après un tampon.
  const entetesQ = useQuery({
    queryKey: facturationKeys.entetes(),
    queryFn: fetchEntetesHistorique,
    enabled: open,
    staleTime: 60_000,
  })
  const entetes = entetesQ.data

  // Recherche dans tout ce que l'historique sait d'une facture
  // (`rechercheHistorique.ts`) ; vide = toutes.
  const [requete, setRequete] = useState('')
  const chercher = useMemo(() => {
    const fiches: FicheHistorique[] = journal.entries.map((entree) => ({
      entree,
      emetteur: displayOf(entree.issuerKey ?? ''),
      entete: entetes?.[entree.hash] ?? null,
    }))
    return rechercheur(fiches, {
      imputation: budgetLabel,
      compte: (c) => compteLabel(c) ?? '',
    })
  }, [journal, entetes, displayOf])
  const trouvees = useMemo(
    () => chercher(requete).map((f) => f.entree),
    [chercher, requete],
  )
  const enRecherche = requete.trim() !== ''

  // Ordre chronologique (plus récentes d'abord), séparé par mois.
  const mois = useMemo(() => {
    const tri = [...trouvees].sort((a, b) =>
      b.learnedAt.localeCompare(a.learnedAt),
    )
    const out: { cle: string; nom: string; entries: JournalEntry[] }[] = []
    for (const e of tri) {
      const nom = nomDuMois(e.learnedAt)
      const dernier = out.at(-1)
      if (dernier?.nom === nom) dernier.entries.push(e)
      else out.push({ cle: `${nom}-${out.length}`, nom, entries: [e] })
    }
    return out
  }, [trouvees])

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
      <DialogContent className="flex max-h-[85vh] max-w-[48rem] flex-col gap-0 overflow-hidden p-0 sm:max-w-[48rem]">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="text-base">
            Historique des factures
          </DialogTitle>
          <DialogDescription className="text-xs">
            {total > 1 ? `${total} factures` : `${total} facture`}, de la plus
            récente à la plus ancienne.{' '}
            {canManage
              ? 'Clic droit sur une facture pour la corriger.'
              : 'Lecture seule.'}
          </DialogDescription>
        </DialogHeader>
        {/* Barre de recherche : un fournisseur, un numéro, un code, un montant… */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
          <div className="relative flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              autoFocus
              value={requete}
              onChange={(ev) => setRequete(ev.target.value)}
              onKeyDown={(ev) => {
                // Échap vide d'abord la recherche, puis ferme la fenêtre.
                if (ev.key === 'Escape' && requete) {
                  ev.preventDefault()
                  ev.stopPropagation()
                  setRequete('')
                }
              }}
              placeholder="Fournisseur, n° de facture, code, compte, montant, produit…"
              aria-label="Rechercher une facture"
              className="h-9 pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
            />
            {requete && (
              <button
                type="button"
                onClick={() => setRequete('')}
                aria-label="Effacer la recherche"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {enRecherche && (
            <span
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
              aria-live="polite"
            >
              {trouvees.length} sur {total}
            </span>
          )}
        </div>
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

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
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
          ) : mois.length === 0 && enRecherche ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
              <Search className="size-8 opacity-60" />
              Aucune facture ne correspond à « {requete.trim()} ».
            </div>
          ) : mois.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
              <History className="size-8 opacity-60" />
              Aucune facture apprise pour l’instant. Tamponnez une facture pour
              l’enregistrer ici.
            </div>
          ) : (
            mois.map((m) => (
              <section key={m.cle} className="flex flex-col gap-3">
                <div className="flex items-center gap-2 py-1">
                  <span className="h-px flex-1 bg-primary/20" />
                  <span className="text-[11px] font-semibold tracking-[0.12em] text-primary/80 uppercase">
                    {m.nom}
                  </span>
                  <span className="h-px flex-1 bg-primary/20" />
                </div>
                {m.entries.map((e) => {
                  const entete = entetes?.[e.hash]
                  // Le total HT de la facture ; la somme des imputations à défaut.
                  const totalHt = entete ? entete.ht : totalDe(e)
                  const ouverte = ouvertes.has(e.hash)
                  const idContenu = `historique-${e.hash}`
                  const carte = (
                    <article
                      className={
                        'overflow-hidden rounded-lg border border-border bg-card' +
                        (canManage
                          ? ' data-[state=open]:ring-2 data-[state=open]:ring-ring'
                          : '')
                      }
                    >
                      {/* En-tête : l'émetteur d'abord, le fichier en petit ; à droite
                          la date et le total (seulement s'il est connu). */}
                      <button
                        type="button"
                        aria-expanded={ouverte}
                        aria-controls={idContenu}
                        onClick={() => basculer(e.hash)}
                        className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                      >
                        <div className="min-w-0">
                          <h4 className="truncate text-base font-semibold text-foreground">
                            {displayOf(e.issuerKey ?? '')}
                          </h4>
                          {/* Le numéro de la facture ; inconnu, la place reste
                              vide (décision utilisateur : rien à la place). */}
                          <p className="mt-0.5 min-h-4 truncate text-xs text-muted-foreground">
                            {entete?.numero ? `N° ${entete.numero}` : ''}
                          </p>
                        </div>
                        <div className="ml-auto shrink-0 text-right">
                          {/* La date de la facture ; inconnue, la place reste vide. */}
                          <p className="min-h-4 text-xs text-muted-foreground tabular-nums">
                            {entete?.date
                              ? `Facture du ${jourFr(entete.date)}`
                              : ''}
                          </p>
                          {totalHt !== null && (
                            <p className="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
                              {formatMontant(totalHt)}{' '}
                              <span className="text-xs font-normal text-muted-foreground">
                                HT
                              </span>
                            </p>
                          )}
                        </div>
                        <ChevronDown
                          aria-hidden
                          className={
                            'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform' +
                            (ouverte ? ' rotate-180' : '')
                          }
                        />
                      </button>
                      {/* Une ligne par imputation : le code et son libellé, le compte
                          dessous ; le montant à droite s'il est connu. */}
                      {!ouverte ? null : e.codes.length === 0 ? (
                        <p
                          id={idContenu}
                          className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground"
                        >
                          Aucune imputation
                        </p>
                      ) : (
                        <ul
                          id={idContenu}
                          className="divide-y divide-border border-t border-border"
                        >
                          {clesDuJournal(e).map((c) => {
                            const compte = e.comptes?.[c] ?? ''
                            const montant = e.montants?.[c]
                            return (
                              <li
                                key={c}
                                className="flex items-center justify-between gap-4 px-4 py-2.5"
                              >
                                <div className="grid min-w-0 grid-cols-[7rem_1fr] gap-x-3 gap-y-0.5">
                                  <span className="font-mono text-xs leading-5 text-muted-foreground select-all">
                                    {codeDe(c)}
                                  </span>
                                  <span className="truncate text-sm leading-5 text-foreground/90">
                                    {budgetLabel(c)}
                                  </span>
                                  {compte && (
                                    <>
                                      <span className="font-mono text-xs leading-5 text-muted-foreground tabular-nums select-all">
                                        {compte}
                                      </span>
                                      <span className="truncate text-xs leading-5 text-muted-foreground">
                                        {nomDuCompte(compte)}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {montant !== undefined && (
                                  <span className="shrink-0 text-sm text-foreground tabular-nums">
                                    {formatMontant(montant)}
                                  </span>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      {ouverte && (
                        <VersionsDe
                          hash={e.hash}
                          tamponneeLe={e.learnedAt}
                          fichier={e.nomFichier ?? null}
                        />
                      )}
                    </article>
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

/** « Décembre 2026 », heure de Paris. */
/** Les passages de la facture au tampon, quand il y en a eu plusieurs : chaque
 *  version avec sa date et ses imputations (`versions.ts`). Lu à l'ouverture. */
function VersionsDe({
  hash,
  tamponneeLe,
  fichier,
}: {
  hash: string
  tamponneeLe: string
  fichier: string | null
}) {
  const { data } = useQuery({
    queryKey: facturationKeys.versions(hash),
    queryFn: () => fetchVersions(hash),
  })
  if (!data) return null
  const entete = enteteActuel(data)
  const enTete = (
    <section className="border-t border-border px-4 py-2.5 text-xs">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-muted-foreground">N° de facture</dt>
          <dd className="min-h-4 truncate text-foreground/90 select-all">
            {entete?.numero ?? ''}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Date de la facture</dt>
          <dd className="min-h-4 tabular-nums text-foreground/90">
            {entete?.date ? jourFr(entete.date) : ''}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Total HT</dt>
          <dd className="min-h-4 tabular-nums text-foreground/90">
            {entete ? formatMontant(entete.ht) : ''}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Total TTC</dt>
          <dd className="min-h-4 tabular-nums text-foreground/90">
            {entete ? formatMontant(entete.ttc) : ''}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tamponnée le</dt>
          <dd className="tabular-nums text-foreground/90">
            {dateCourte(tamponneeLe)}
          </dd>
        </div>
        {fichier && (
          <div className="col-span-2 min-w-0 sm:col-span-3">
            <dt className="text-muted-foreground">Fichier</dt>
            <dd className="truncate text-foreground/90" title={fichier}>
              {fichier}
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
  if (data.length < 2) return enTete
  const derniere = data[data.length - 1].version
  return (
    <>
      {enTete}
      <section className="border-t border-border px-4 py-2.5">
        <h5 className="text-xs font-medium text-muted-foreground">
          {data.length} passages au tampon
        </h5>
        <ol className="mt-1.5 flex flex-col gap-1">
          {[...data].reverse().map((v) => {
            const total = Object.values(v.montants).reduce((a, b) => a + b, 0)
            return (
              <li
                key={v.version}
                className="flex items-baseline justify-between gap-3 text-xs"
              >
                <span className="min-w-0 truncate text-foreground/90">
                  <span className="tabular-nums text-muted-foreground">
                    Version {v.version} · {dateVersion(v.createdAt)}
                  </span>{' '}
                  {v.codes.map((c) => budgetLabel(c)).join(', ') ||
                    'Aucune imputation'}
                  {v.nature === 'copie' && (
                    <span className="text-muted-foreground">
                      {' '}
                      · retamponnée
                    </span>
                  )}
                  {v.version === derniere && (
                    <span className="text-muted-foreground"> · fait foi</span>
                  )}
                </span>
                {total > 0 && (
                  <span className="shrink-0 tabular-nums text-foreground/90">
                    {formatMontant(total)}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </section>
    </>
  )
}

/** « 08/12/2026 » d'un jour « 2026-12-08 ». */
function jourFr(jour: string): string {
  return jour.split('-').reverse().join('/')
}

function nomDuMois(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Date inconnue'
  return d.toLocaleDateString('fr-FR', {
    timeZone: 'Europe/Paris',
    month: 'long',
    year: 'numeric',
  })
}

/** « 07/12/26 à 14:32 », heure de Paris. */
function dateCourte(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const jour = d.toLocaleDateString('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  })
  const heure = d.toLocaleTimeString('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${jour} à ${heure}`
}

/** Nom seul d'un compte, sans la précision entre parenthèses ; le numéro à défaut. */
function nomDuCompte(compte: string): string {
  const libelle = compteLabel(compte)
  return libelle && libelle !== compte ? nomEtPrecision(libelle).nom : compte
}

/** Total HT d'une facture (ses imputations actuelles), ou null si aucun montant connu. */
function totalDe(e: JournalEntry): number | null {
  const connus = clesDuJournal(e)
    .map((c) => e.montants?.[c])
    .filter((n): n is number => typeof n === 'number')
  if (connus.length === 0) return null
  return Math.round(connus.reduce((a, b) => a + b, 0) * 100) / 100
}
