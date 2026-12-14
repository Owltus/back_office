import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  CheckCircle2,
  Eraser,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Button } from '#/components/ui/button.tsx'
import { useConfirm } from '#/components/shared/ConfirmDialog.tsx'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { useFacturationModel } from '#/components/facturation/useFacturationModel.ts'
import { useFacturationCuration } from '#/components/facturation/useFacturationCuration.ts'
import { reviewQueue, type Anomaly } from '#/lib/facturation/anomalies.ts'
import { computeStats, rankWords } from '#/lib/facturation/wordpool.ts'
import { budgetLabel } from '#/lib/facturation/budgetRegistry.ts'
import { useAuth } from '#/components/auth/AuthContext.tsx'
import {
  fetchIssuers,
  reconstruireEmetteurs,
  viderMots,
} from '#/lib/facturation/cloudService.ts'
import { sansMotsRetenus } from '#/lib/facturation/fournisseursLivres.ts'
import { relireApprentissage } from '#/components/facturation/apprentissageCaches.ts'
import type { ResumeReconstruction } from '#/lib/facturation/cloudService.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import { log } from '#/lib/log.ts'

/*
 * Modal « Contrôle des imputations » : curation du modèle appris, calculée À LA VOLÉE depuis
 * le cache. Le système DÉTECTE et PROPOSE ; l'utilisateur VALIDE (human-in-the-loop). Sections :
 *   - Anomalies : outlier émetteur→code (imputation marginale) → désapprendre ou bannir ;
 *     codes confusables (nuages trop proches) → inspection dans la galaxie.
 *   - Associations apprises : TOUS les couples émetteur→code, avec « Désapprendre » (oubli
 *     complet de l'association) — pour corriger une imputation faite par erreur.
 *   - Vocabulaire appris : les codes ayant un nuage de mots, avec « Réinitialiser » (efface
 *     tout le vocabulaire d'un code pollué).
 *   - Interdictions en vigueur : couples déjà bannis (denylist), avec « Lever l'interdiction ».
 * Aucun SQL requis côté utilisateur. Ouvert depuis l'atelier. Lecture seule sauf actions.
 */

type Kind = 'forget' | 'ban' | 'unban' | 'unpin' | 'reset' | 'unlearn-doc'

const pct = (x: number): string => `${Math.round(x * 100)} %`

function OutlierCard({
  data,
  issuerName,
  busy,
  onUnlearn,
  onBan,
}: {
  data: Extract<Anomaly, { kind: 'issuer-outlier' }>['data']
  issuerName: string
  busy: Kind | null
  onUnlearn: () => void
  onBan: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col gap-1">
        <span className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
          Imputation marginale
        </span>
        <p className="text-sm text-foreground">
          <span className="font-semibold">{issuerName}</span> a été imputé{' '}
          <span className="font-semibold">{budgetLabel(data.code)}</span> une
          seule fois ({pct(data.share)}), alors qu'il va d'habitude sur{' '}
          <span className="font-semibold">{budgetLabel(data.dominant)}</span>.
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {data.code} · {data.count} confirmation · dominant {data.dominant}
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onUnlearn}
          disabled={busy !== null}
        >
          {busy === 'forget' ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RotateCcw className="size-4" />
          )}
          Désapprendre
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onBan}
          disabled={busy !== null}
          className="text-destructive hover:text-destructive"
        >
          {busy === 'ban' ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Ban className="size-4" />
          )}
          Bannir ce couple
        </Button>
      </div>
    </div>
  )
}

function ConfusableCard({
  data,
  onClose,
}: {
  data: Extract<Anomaly, { kind: 'confusable-codes' }>['data']
  onClose: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col gap-1">
        <span className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
          Nuages ressemblants
        </span>
        <p className="text-sm text-foreground">
          <span className="font-semibold">{budgetLabel(data.a)}</span> et{' '}
          <span className="font-semibold">{budgetLabel(data.b)}</span> partagent{' '}
          {pct(data.cosine)} de vocabulaire — risque de confusion à
          l'imputation.
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {data.a} · {data.b}
        </p>
      </div>
      <Button asChild variant="outline" size="sm" className="w-fit">
        <Link to="/facturation/galaxie" onClick={onClose}>
          <Sparkles className="size-4" />
          Inspecter dans la galaxie
        </Link>
      </Button>
    </div>
  )
}

function DenyCard({
  issuerName,
  code,
  busy,
  onUnban,
  regle = false,
}: {
  issuerName: string
  code: string
  busy: boolean
  onUnban: () => void
  /** Vrai : la carte montre une imputation FIXÉE (règle), pas une interdiction. */
  regle?: boolean
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
      <div className="min-w-0 flex-1">
        <span className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
          {regle ? 'Règle' : 'Interdiction'}
        </span>
        <p className="text-sm text-foreground">
          <span className="font-semibold">{issuerName}</span>{' '}
          {regle ? 'est toujours imputé' : 'ne sera jamais imputé'}{' '}
          <span className="font-semibold">{budgetLabel(code)}</span>.
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">{code}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onUnban}
        disabled={busy}
        className="shrink-0"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <RotateCcw className="size-4" />
        )}
        {regle ? 'Retirer la règle' : "Lever l'interdiction"}
      </Button>
    </div>
  )
}

/* Ligne compacte : une association émetteur→code apprise, avec « Désapprendre » (oubli
 * complet). Sert à corriger une imputation faite par erreur (ex. maintenance → alimentaire). */
function AssocRow({
  issuerName,
  code,
  count,
  busy,
  onForget,
}: {
  issuerName: string
  code: string
  count: number
  busy: boolean
  onForget: () => void
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">
          <span className="font-semibold">{issuerName}</span> →{' '}
          {budgetLabel(code)}
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {code} · {count}×
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onForget}
        disabled={busy}
        className="shrink-0 text-muted-foreground hover:text-destructive"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <RotateCcw className="size-4" />
        )}
        Désapprendre
      </Button>
    </div>
  )
}

/* Ligne compacte : le vocabulaire appris d'un code, avec « Réinitialiser » (efface tout le
 * nuage de mots du code — remise à zéro d'une imputation polluée). */
function CloudRow({
  code,
  words,
  busy,
  onReset,
}: {
  code: string
  words: number
  busy: boolean
  onReset: () => void
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">{budgetLabel(code)}</p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {code} · {words} mot{words > 1 ? 's' : ''}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onReset}
        disabled={busy}
        className="shrink-0 text-muted-foreground hover:text-destructive"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Eraser className="size-4" />
        )}
        Réinitialiser
      </Button>
    </div>
  )
}

/* Ligne compacte : une FACTURE apprise (journal), identifiée par son empreinte, avec
 * « Désapprendre » (rejeu EXACT des deltas figés, sans re-déposer le PDF). */
function DocRow({
  date,
  hash,
  codes,
  busy,
  onForget,
}: {
  date: string
  hash: string
  codes: string[]
  busy: boolean
  onForget: () => void
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">
          {codes.map((c) => budgetLabel(c)).join(', ') || '—'}
        </p>
        <p className="font-mono text-[11px] text-muted-foreground">
          {date} · {hash.slice(0, 8)}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onForget}
        disabled={busy}
        className="shrink-0 text-muted-foreground hover:text-destructive"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <RotateCcw className="size-4" />
        )}
        Désapprendre
      </Button>
    </div>
  )
}

/**
 * Reconstruire l'apprentissage (gestion seule) : le serveur recalcule depuis le
 * journal les nuages de mots par émetteur, les refus ET le nuage global (mêmes
 * apports : factures à une imputation, lignes claires ; migration
 * 20261209130000). Idempotent.
 */
function ReconstructionEmetteurs({
  confirm,
}: {
  confirm: ReturnType<typeof useConfirm>['confirm']
}) {
  const queryClient = useQueryClient()
  const [enCours, setEnCours] = useState(false)
  const [resume, setResume] = useState<ResumeReconstruction | null>(null)
  const [erreur, setErreur] = useState(false)
  /** Factures dont les mots viennent d'être effacés. */
  const [videes, setVidees] = useState(0)

  async function lancer() {
    const ok = await confirm({
      title: "Reconstruire l'apprentissage ?",
      description: (
        <>
          Tous les mots appris sont recalculés depuis l'historique des factures,
          par fournisseur et pour l'ensemble. Les factures à plusieurs
          imputations sans montant cliqué ne sont pas utilisées, et les mots qui
          ne viennent d'aucune facture de l'historique sont retirés. Les mots
          des factures des fournisseurs reconnus à leur nom (Expedia, Booking,
          Coriolis…) sont effacés définitivement, car ils contiennent des noms
          de clients. Les montants, imputations et dates restent.
        </>
      ),
      confirmLabel: 'Reconstruire',
    })
    if (!ok) return
    setEnCours(true)
    setErreur(false)
    setResume(null)
    setVidees(0)
    try {
      // Fournisseurs de la liste livrée : leurs mots (noms de clients) quittent
      // l'historique AVANT le calcul, sinon il les reprendrait. Liste RELUE ici :
      // une lecture en échec arrête tout, au lieu de ne rien effacer en silence.
      const issuers = await queryClient.fetchQuery({
        queryKey: facturationKeys.issuers(),
        queryFn: fetchIssuers,
        staleTime: 0,
        retry: false,
      })
      const cibles = issuers.filter(sansMotsRetenus).map((i) => i.name)
      if (cibles.length) setVidees(await viderMots({ issuers: cibles }))
      setResume(await reconstruireEmetteurs())
    } catch (err) {
      log.warn('facturation', err)
      setErreur(true)
    } finally {
      // Même en échec : l'effacement a pu être fait.
      relireApprentissage(queryClient)
      setEnCours(false)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-foreground">Apprentissage</h2>
      <p className="-mt-1 text-xs text-muted-foreground">
        Recalcule tous les mots appris depuis l'historique des factures.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={enCours}
        onClick={() => void lancer()}
      >
        {enCours ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <RefreshCw className="size-4" />
        )}
        Reconstruire l'apprentissage
      </Button>
      {resume && (
        <p className="px-1 text-xs text-muted-foreground tabular-nums">
          {resume.facturesUtilisees} facture
          {resume.facturesUtilisees > 1 ? 's' : ''} utilisée
          {resume.facturesUtilisees > 1 ? 's' : ''}, {resume.facturesIgnorees}{' '}
          laissée
          {resume.facturesIgnorees > 1 ? 's' : ''} de côté,{' '}
          {resume.lignesNuages} mot{resume.lignesNuages > 1 ? 's' : ''} appris
          par fournisseur, {resume.lignesGlobal} pour l'ensemble
          {resume.globalRetires > 0
            ? ` (${resume.globalRetires} sans facture retiré${resume.globalRetires > 1 ? 's' : ''})`
            : ''}
          .
        </p>
      )}
      {videes > 0 && (
        <p className="px-1 text-xs text-muted-foreground tabular-nums">
          Mots effacés sur {videes} facture{videes > 1 ? 's' : ''} de
          fournisseurs reconnus à leur nom.
        </p>
      )}
      {erreur && (
        <p className="px-1 text-[11px] text-destructive">
          Reconstruction impossible (droits ou base indisponibles).
        </p>
      )}
    </section>
  )
}

export function RevueDialog({
  open,
  onOpenChange,
  issuerKey,
  issuerLabel,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Émetteur courant (clé normalisée) : le modal ne montre QUE ses données. */
  issuerKey: string
  /** Nom lisible de l'émetteur courant (affiché en sous-titre). */
  issuerLabel: string
}) {
  const {
    serverPool,
    issuers,
    issuerCodes,
    issuerDenylist,
    reglesEmetteur,
    journal,
    chargement,
  } = useFacturationModel({
    // Dialogue monté par InvoicePanel : rien ne part tant qu'il est fermé, et
    // seules ses lectures partent (pas le dictionnaire des comptes ni la mémoire).
    actif: open,
    lire: [
      'pool',
      'issuers',
      'issuerCodes',
      'issuerDenylist',
      'reglesEmetteur',
      'journal',
      'budgetLines',
    ],
  })
  /* ⚠ Cet écran affirmait « Rien d'appris pour cet émetteur — aucune
     imputation à corriger », coche verte à l'appui, avant d'avoir lu la
     moindre table. C'est le pire des faux états vides de la page : il ne dit
     pas seulement « vide », il RASSURE. */
  const enChargement =
    chargement.pool ||
    chargement.issuers ||
    chargement.issuerCodes ||
    chargement.issuerDenylist ||
    chargement.reglesEmetteur ||
    chargement.journal
  // Poids de discriminance jugé sur TOUT le pool (comparaison inter-imputations).
  const stats = useMemo(() => computeStats(serverPool), [serverPool])
  const {
    banIssuerCode,
    forgetIssuerCode,
    libererImputation,
    resetCodeCloud,
    unbanIssuerCode,
    unlearnDocByHash,
  } = useFacturationCuration()
  const { confirm, confirmDialog } = useConfirm()
  const { can } = useAuth()
  const canManage = can('facturation', 'gestion')

  const hasIssuer = issuerKey.length > 0

  // Confirmations des gestes IRRÉVERSIBLES ou à portée LARGE (le facteur humain n°1 : le clic
  // destructeur anodin). Chaque message nomme précisément la portée réelle.
  const confirmBan = (issuerK: string, code: string) =>
    confirm({
      title: 'Bannir ce couple ?',
      description: (
        <>
          Ne plus JAMAIS imputer <b>{issuerName(issuerK)}</b> sur{' '}
          <b>{budgetLabel(code)}</b>. Interdiction permanente : « Lever
          l'interdiction » ne restaurera pas l'historique appris.
        </>
      ),
      confirmLabel: 'Bannir',
      destructive: true,
    })
  const confirmReset = (code: string) =>
    confirm({
      title: 'Réinitialiser ce vocabulaire ?',
      description: (
        <>
          Efface tout le vocabulaire appris de <b>{budgetLabel(code)}</b> (
          {code}) — pour <b>TOUS les émetteurs</b>, pas seulement celui-ci.
          Irréversible.
        </>
      ),
      confirmLabel: 'Réinitialiser',
      destructive: true,
    })

  const issuerName = useMemo(() => {
    const m = new Map(issuers.map((i) => [i.name, i.display]))
    return (key: string): string => m.get(key) ?? key
  }, [issuers])

  // Toutes les listes sont CONTEXTUELLES à l'émetteur courant (issuerKey).

  // Anomalies : uniquement les outliers de cet émetteur (les codes confusables sont
  // globaux, non liés à un émetteur → hors de ce modal contextuel).
  const anomalies = useMemo(
    () =>
      reviewQueue(serverPool, issuerCodes).filter(
        (a) => a.kind === 'issuer-outlier' && a.data.issuerKey === issuerKey,
      ),
    [serverPool, issuerCodes, issuerKey],
  )

  // Associations apprises de CET émetteur, plus fréquentes d'abord.
  const assocs = useMemo(() => {
    const cell = issuerCodes.perIssuer[issuerKey] ?? {}
    return Object.entries(cell)
      .filter(([, count]) => count > 0)
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
  }, [issuerCodes, issuerKey])

  // Vocabulaire appris des codes de CET émetteur (les nuages restent globaux par code).
  const clouds = useMemo(() => {
    const codes = Object.keys(issuerCodes.perIssuer[issuerKey] ?? {})
    return codes
      .map((code) => ({
        code,
        words: rankWords(serverPool.perCode[code] ?? {}, stats).filter(
          (w) => w.weight > 0,
        ).length,
      }))
      .filter((c) => c.words > 0)
      .sort((a, b) => b.words - a.words || a.code.localeCompare(b.code))
  }, [serverPool, issuerCodes, issuerKey, stats])

  // Interdictions en vigueur de CET émetteur.
  const denies = useMemo(() => {
    const set = issuerDenylist.perIssuer[issuerKey]
    return set
      ? [...set].sort((a, b) => a.localeCompare(b)).map((code) => ({ code }))
      : []
  }, [issuerDenylist, issuerKey])

  // Imputations fixées pour CET émetteur (« toujours cette imputation »).
  const fixees = useMemo(
    () =>
      [...(reglesEmetteur.perIssuer[issuerKey] ?? [])].sort((a, b) =>
        a.localeCompare(b),
      ),
    [reglesEmetteur, issuerKey],
  )

  // Nuages ORPHELINS : codes ayant un vocabulaire mais rattachés à AUCUN émetteur (appris via
  // une facture à émetteur vide/court). Non contextuels (indépendants de l'émetteur courant) →
  // affichés à part pour rester nettoyables, sinon ils s'accumuleraient hors de portée de l'UI.
  const orphanClouds = useMemo(() => {
    const linked = new Set<string>()
    for (const cell of Object.values(issuerCodes.perIssuer))
      for (const [code, n] of Object.entries(cell)) if (n > 0) linked.add(code)
    const out: { code: string; words: number }[] = []
    for (const [code, cell] of Object.entries(serverPool.perCode)) {
      const words = rankWords(cell, stats).filter((w) => w.weight > 0).length
      if (words > 0 && !linked.has(code)) out.push({ code, words })
    }
    return out.sort((a, b) => b.words - a.words || a.code.localeCompare(b.code))
  }, [serverPool, issuerCodes, stats])

  // Factures apprises de CET émetteur (journal), plus récentes d'abord, bornées à l'affichage.
  const MAX_DOCS = 30
  const docs = useMemo(() => {
    return journal.entries
      .filter((e) => e.issuerKey === issuerKey)
      .sort((a, b) => b.learnedAt.localeCompare(a.learnedAt))
      .slice(0, MAX_DOCS)
  }, [journal, issuerKey])
  const docsTotal = useMemo(
    () => journal.entries.filter((e) => e.issuerKey === issuerKey).length,
    [journal, issuerKey],
  )

  // Factures apprises SANS émetteur (issuerKey null) : hors contexte, listées à part pour rester
  // désapprenables EXACTEMENT (sinon invisibles dans tout modal scopé émetteur).
  const orphanDocs = useMemo(
    () =>
      journal.entries
        .filter((e) => e.issuerKey === null)
        .sort((a, b) => b.learnedAt.localeCompare(a.learnedAt))
        .slice(0, MAX_DOCS),
    [journal],
  )

  const nothing =
    anomalies.length === 0 &&
    assocs.length === 0 &&
    clouds.length === 0 &&
    denies.length === 0 &&
    fixees.length === 0 &&
    docs.length === 0
  const allEmpty =
    (!hasIssuer || nothing) &&
    orphanClouds.length === 0 &&
    orphanDocs.length === 0

  // État par carte : action en cours, ou erreur d'action. Clé = identité de la ligne.
  const [busy, setBusy] = useState<Record<string, Kind>>({})
  const [errors, setErrors] = useState<Record<string, boolean>>({})

  async function run(id: string, kind: Kind, fn: () => Promise<void>) {
    setBusy((b) => ({ ...b, [id]: kind }))
    setErrors((e) => ({ ...e, [id]: false }))
    try {
      await fn()
    } catch {
      setErrors((e) => ({ ...e, [id]: true }))
    } finally {
      setBusy((b) => {
        const { [id]: _drop, ...rest } = b
        return rest
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-[46rem] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="text-base">
            Contrôle des imputations
          </DialogTitle>
          <DialogDescription className="text-xs">
            {hasIssuer ? (
              <span className="tabular-nums">
                Émetteur{' '}
                <span className="font-medium text-foreground">
                  {issuerLabel}
                </span>{' '}
                · {assocs.length} association{assocs.length > 1 ? 's' : ''} ·{' '}
                {denies.length} interdiction{denies.length > 1 ? 's' : ''}
              </span>
            ) : (
              'Renseignez un émetteur pour voir ses imputations apprises.'
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
          {enChargement ? (
            <div className="flex flex-col gap-3" aria-hidden="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-20 w-full rounded-xl" />
              ))}
            </div>
          ) : allEmpty ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
              {hasIssuer ? (
                <>
                  <CheckCircle2 className="size-8 text-emerald-500/70" />
                  Rien d'appris pour cet émetteur — aucune imputation à
                  corriger.
                </>
              ) : (
                "Aucun émetteur sélectionné — saisissez-en un dans le champ « Émetteur » pour gérer ce qu'il a appris."
              )}
            </div>
          ) : (
            <>
              {!hasIssuer && (
                <p className="text-xs text-muted-foreground">
                  Aucun émetteur sélectionné : seuls les nuages sans émetteur
                  (ci-dessous) sont listés. Saisissez un émetteur pour gérer ses
                  imputations.
                </p>
              )}
              {hasIssuer && nothing && (
                <p className="text-sm text-muted-foreground">
                  Rien d'appris pour cet émetteur.
                </p>
              )}

              {hasIssuer && !nothing && (
                <>
                  {/* Section Anomalies. */}
                  {anomalies.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h2 className="text-sm font-semibold text-foreground">
                        Anomalies à examiner
                      </h2>
                      <div className="grid gap-3 md:grid-cols-2">
                        {anomalies.map((a) => {
                          if (a.kind === 'issuer-outlier') {
                            const id = `outlier:${a.data.issuerKey}:${a.data.code}`
                            return (
                              <div key={id} className="flex flex-col gap-1">
                                <OutlierCard
                                  data={a.data}
                                  issuerName={issuerName(a.data.issuerKey)}
                                  busy={busy[id] ?? null}
                                  onUnlearn={() =>
                                    run(id, 'forget', () =>
                                      forgetIssuerCode(
                                        a.data.issuerKey,
                                        a.data.code,
                                      ),
                                    )
                                  }
                                  onBan={() =>
                                    confirmBan(
                                      a.data.issuerKey,
                                      a.data.code,
                                    ).then((ok) => {
                                      if (ok)
                                        run(id, 'ban', () =>
                                          banIssuerCode(
                                            a.data.issuerKey,
                                            a.data.code,
                                          ),
                                        )
                                    })
                                  }
                                />
                                {errors[id] && (
                                  <p className="px-1 text-[11px] text-destructive">
                                    Action impossible (droits ou base
                                    indisponibles).
                                  </p>
                                )}
                              </div>
                            )
                          }
                          const id = `confusable:${a.data.a}:${a.data.b}`
                          return (
                            <ConfusableCard
                              key={id}
                              data={a.data}
                              onClose={() => onOpenChange(false)}
                            />
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Section Factures apprises (journal) : désapprentissage EXACT par hash. */}
                  {docs.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        Factures apprises
                      </h2>
                      <p className="-mt-1 text-xs text-muted-foreground">
                        Chaque facture tamponnée pour cet émetteur. «
                        Désapprendre » retire exactement ce qu'elle avait appris
                        — sans re-déposer le PDF.
                        {docsTotal > docs.length
                          ? ` (${docs.length} sur ${docsTotal} affichées)`
                          : ''}
                      </p>
                      <div className="flex flex-col gap-2">
                        {docs.map((e) => {
                          const id = `doc:${e.hash}`
                          return (
                            <div key={id} className="flex flex-col gap-1">
                              <DocRow
                                date={e.learnedAt.slice(0, 10)}
                                hash={e.hash}
                                codes={e.codes}
                                busy={busy[id] === 'unlearn-doc'}
                                onForget={() =>
                                  confirm({
                                    title: 'Désapprendre cette facture ?',
                                    description: (
                                      <>
                                        Retire EXACTEMENT ce que cette facture
                                        avait appris (mots + émetteur). Précis
                                        et sans risque pour les autres factures.
                                      </>
                                    ),
                                    confirmLabel: 'Désapprendre',
                                  }).then((ok) => {
                                    if (ok)
                                      run(id, 'unlearn-doc', () =>
                                        unlearnDocByHash(e.hash),
                                      )
                                  })
                                }
                              />
                              {errors[id] && (
                                <p className="px-1 text-[11px] text-destructive">
                                  Action impossible (droits ou base
                                  indisponibles).
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Section Associations apprises (émetteur→code) : liste complète. */}
                  {assocs.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        Associations apprises
                      </h2>
                      <p className="-mt-1 text-xs text-muted-foreground">
                        Ce que cet émetteur a appris à imputer. « Désapprendre »
                        efface l'association ; si plus aucun émetteur n'utilise
                        ce code, son vocabulaire est aussi réinitialisé.
                      </p>
                      <div className="flex flex-col gap-2">
                        {assocs.map(({ code, count }) => {
                          const id = `assoc:${issuerKey}:${code}`
                          return (
                            <div key={id} className="flex flex-col gap-1">
                              <AssocRow
                                issuerName={issuerName(issuerKey)}
                                code={code}
                                count={count}
                                busy={busy[id] === 'forget'}
                                onForget={() =>
                                  run(id, 'forget', () =>
                                    forgetIssuerCode(issuerKey, code),
                                  )
                                }
                              />
                              {errors[id] && (
                                <p className="px-1 text-[11px] text-destructive">
                                  Action impossible (droits ou base
                                  indisponibles).
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Section Vocabulaire appris par code (nuages de mots). */}
                  {clouds.length > 0 && (
                    <section className="flex flex-col gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        Vocabulaire appris
                      </h2>
                      <p className="-mt-1 text-xs text-muted-foreground">
                        Les mots retenus par code. « Réinitialiser » efface tout
                        le vocabulaire d'un code (remise à zéro d'une imputation
                        polluée).
                      </p>
                      <div className="flex flex-col gap-2">
                        {clouds.map(({ code, words }) => {
                          const id = `cloud:${code}`
                          return (
                            <div key={id} className="flex flex-col gap-1">
                              <CloudRow
                                code={code}
                                words={words}
                                busy={busy[id] === 'reset'}
                                onReset={() =>
                                  confirmReset(code).then((ok) => {
                                    if (ok)
                                      run(id, 'reset', () =>
                                        resetCodeCloud(code),
                                      )
                                  })
                                }
                              />
                              {errors[id] && (
                                <p className="px-1 text-[11px] text-destructive">
                                  Action impossible (droits ou base
                                  indisponibles).
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Section Règles : imputations fixées par la personne. */}
                  {fixees.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h2 className="text-sm font-semibold text-foreground">
                        Règles
                      </h2>
                      <p className="-mt-1 text-xs text-muted-foreground">
                        Imputations toujours proposées pour cet émetteur, avant
                        tout ce qui est appris.
                      </p>
                      <div className="grid gap-3 md:grid-cols-2">
                        {fixees.map((code) => {
                          const id = `unpin:${issuerKey}:${code}`
                          return (
                            <div key={id} className="flex flex-col gap-1">
                              <DenyCard
                                regle
                                issuerName={issuerName(issuerKey)}
                                code={code}
                                busy={busy[id] === 'unpin'}
                                onUnban={() =>
                                  run(id, 'unpin', () =>
                                    libererImputation(issuerKey, code),
                                  )
                                }
                              />
                              {errors[id] && (
                                <p className="px-1 text-[11px] text-destructive">
                                  Action impossible (droits ou base
                                  indisponibles).
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Section Interdictions en vigueur (denylist). */}
                  {denies.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <h2 className="text-sm font-semibold text-foreground">
                        Interdictions en vigueur
                      </h2>
                      <p className="-mt-1 text-xs text-muted-foreground">
                        Codes que cet émetteur ne peut jamais recevoir. Lever
                        l'interdiction rend l'imputation de nouveau possible.
                      </p>
                      <div className="grid gap-3 md:grid-cols-2">
                        {denies.map(({ code }) => {
                          const id = `unban:${issuerKey}:${code}`
                          return (
                            <div key={id} className="flex flex-col gap-1">
                              <DenyCard
                                issuerName={issuerName(issuerKey)}
                                code={code}
                                busy={busy[id] === 'unban'}
                                onUnban={() =>
                                  run(id, 'unban', () =>
                                    unbanIssuerCode(issuerKey, code),
                                  )
                                }
                              />
                              {errors[id] && (
                                <p className="px-1 text-[11px] text-destructive">
                                  Action impossible (droits ou base
                                  indisponibles).
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* Section Factures sans émetteur : entrées de journal à émetteur null, listées
                  hors contexte pour rester désapprenables EXACTEMENT (sinon inatteignables). */}
              {orphanDocs.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    Factures sans émetteur
                  </h2>
                  <p className="-mt-1 text-xs text-muted-foreground">
                    Factures apprises sans nom d'émetteur. « Désapprendre »
                    retire exactement ce qu'elles avaient appris.
                  </p>
                  <div className="flex flex-col gap-2">
                    {orphanDocs.map((e) => {
                      const id = `doc:${e.hash}`
                      return (
                        <div key={id} className="flex flex-col gap-1">
                          <DocRow
                            date={e.learnedAt.slice(0, 10)}
                            hash={e.hash}
                            codes={e.codes}
                            busy={busy[id] === 'unlearn-doc'}
                            onForget={() =>
                              confirm({
                                title: 'Désapprendre cette facture ?',
                                description: (
                                  <>
                                    Retire EXACTEMENT ce que cette facture avait
                                    appris. Précis et sans risque pour les
                                    autres factures.
                                  </>
                                ),
                                confirmLabel: 'Désapprendre',
                              }).then((ok) => {
                                if (ok)
                                  run(id, 'unlearn-doc', () =>
                                    unlearnDocByHash(e.hash),
                                  )
                              })
                            }
                          />
                          {errors[id] && (
                            <p className="px-1 text-[11px] text-destructive">
                              Action impossible (droits ou base indisponibles).
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {/* Section Nuages orphelins : rattachés à aucun émetteur, listés hors contexte
                  pour rester nettoyables (sinon inatteignables depuis l'UI). */}
              {orphanClouds.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    Nuages sans émetteur
                  </h2>
                  <p className="-mt-1 text-xs text-muted-foreground">
                    Vocabulaire appris sans émetteur rattaché (facture tamponnée
                    sans nom d'émetteur). « Réinitialiser » l'efface.
                  </p>
                  <div className="flex flex-col gap-2">
                    {orphanClouds.map(({ code, words }) => {
                      const id = `orphan:${code}`
                      return (
                        <div key={id} className="flex flex-col gap-1">
                          <CloudRow
                            code={code}
                            words={words}
                            busy={busy[id] === 'reset'}
                            onReset={() =>
                              confirmReset(code).then((ok) => {
                                if (ok)
                                  run(id, 'reset', () => resetCodeCloud(code))
                              })
                            }
                          />
                          {errors[id] && (
                            <p className="px-1 text-[11px] text-destructive">
                              Action impossible (droits ou base indisponibles).
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}
            </>
          )}
          {canManage && !enChargement && (
            <ReconstructionEmetteurs confirm={confirm} />
          )}
        </div>
        {confirmDialog}
      </DialogContent>
    </Dialog>
  )
}
