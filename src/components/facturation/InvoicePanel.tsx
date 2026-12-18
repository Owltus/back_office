import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Ban,
  Download,
  ListPlus,
  Loader2,
  PencilLine,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Settings2,
  Stamp,
  X,
} from 'lucide-react'

import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Label } from '#/components/ui/label.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import { useConfirm } from '#/components/shared/ConfirmDialog.tsx'
import { CodePicker } from '#/components/facturation/CodePicker.tsx'
import { IssuerCombobox } from '#/components/facturation/IssuerCombobox.tsx'
import { RevueDialog } from '#/components/facturation/FacturationRevue.tsx'
import { useFacturationCuration } from '#/components/facturation/useFacturationCuration.ts'
import {
  confidenceTone,
  probaFor,
} from '#/components/facturation/confidence.ts'
import {
  budgetHint,
  budgetLabel,
  compteLabel,
  comptesForCode,
  fillComptes,
} from '#/lib/facturation/budgetRegistry.ts'
import { Tip } from '#/components/shared/Tip.tsx'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '#/components/ui/context-menu.tsx'
import { preparerCorrection } from '#/lib/facturation/correction.ts'
import { hashBytes } from '#/lib/facturation/hash.ts'
import { nomEtPrecision } from '#/lib/facturation/imputationFormat.ts'
import {
  estFournisseurLivre,
  sansMots,
  sansMotsRetenus,
} from '#/lib/facturation/fournisseursLivres.ts'
import { canLearn } from '#/lib/facturation/detect.ts'
import {
  fetchReglesEmetteur,
  fetchEntreeApprise,
  forgetLearnedDoc,
  learnInvoiceDocumentV2,
  noterEntete,
  noterEcheance,
  noterXml,
  noterVersionPdf,
  reapprendreDocument,
  marquerSansMots,
  nommerLearnedDoc,
  retenirEmplacementTampon,
  type EmplacementsTampon,
} from '#/lib/facturation/cloudService.ts'
import {
  cleTampon,
  positionEffective,
  versEmplacement,
} from '#/lib/facturation/emplacementTampon.ts'
import { extractSirens } from '#/lib/facturation/siret.ts'
import { enteteAEnregistrer } from '#/lib/facturation/entete.ts'
import { EnteteFacture } from '#/components/facturation/EnteteFacture.tsx'
import { log } from '#/lib/log.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import { lignesApprises } from '#/lib/facturation/designations.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'
import {
  instantaneAJour,
  patcherApresOubli,
  patcherApresTampon,
  relireApprentissage,
  relireApresOubli,
} from '#/components/facturation/apprentissageCaches.ts'
import { cleEmetteur, type Issuer } from '#/lib/facturation/issuers.ts'
import { ETAT_DESAPPRIS } from '#/lib/facturation/store.ts'
import {
  emetteurNouveau,
  geste,
  raisonBlocageTampon,
} from '#/lib/facturation/atelier.ts'
import { stampDataOf } from '#/lib/facturation/stampLayout.ts'
import { montantsEffectifs } from '#/lib/facturation/imputations.ts'
import {
  ajouterImputation,
  changerCodes,
  retirerCode,
  retirerLeCode,
} from '#/lib/facturation/refus.ts'
import {
  clesDuCode,
  codeDe,
  codesPurs,
  estCleEnPlus,
} from '#/lib/facturation/cles.ts'
import {
  estAddition,
  formatMontant,
  lireMontant,
  montantsDes,
} from '#/lib/facturation/montant.ts'
import {
  couleurImputation,
  imputationActive,
} from '#/lib/facturation/zonesMontants.ts'
import type { InvoiceRecord, JournalEntry } from '#/lib/facturation/types.ts'
import { cn } from '#/lib/utils.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'

/*
 * Panneau d'imputation (rail droit de l'atelier) pour la facture sélectionnée :
 * ce que la détection a trouvé, puis le formulaire. Une facture peut porter
 * PLUSIEURS imputations comptables (record.codes) : elles s'affichent en pastilles
 * retirables ; le choix passe par un modal de recherche (CodePicker). Le reste :
 * commentaire, dates, et l'apposition du tampon. Monté avec `key={record.id}`
 * par le board : changer de facture réinitialise les états locaux.
 */

/**
 * Liste FUSIONNÉE des imputations : chaque code retenu est retirable ET affiche sa
 * PROBABILITÉ d'être la bonne (barre + %). Remplace l'ancienne carte séparée. Les
 * codes sont déjà ordonnés meilleur d'abord. `immature` plafonne la teinte (jamais de
 * vert « fiable » trompeur) sans masquer le pourcentage réel.
 */
/** Une lecture manque : la proposition (ou son absence) n'est pas fiable. */
const SUGGESTIONS_INCOMPLETES =
  "Suggestions incomplètes, une lecture a échoué. Vérifiez l'imputation."

function ImputationList({
  codes,
  couleursCodes,
  comptes,
  onCompteChange,
  montants,
  onMontantChange,
  active,
  onActiver,
  avecZones,
  detection,
  immature,
  onRemove,
  onBan,
  banningCode,
  fixees,
  onFixer,
  onPiste,
  onAutreCompte,
}: {
  codes: string[]
  /** Rang de couleur de chaque code (couleurs stables, voir imputations.ts). */
  couleursCodes?: Record<string, number>
  /** Montant HT saisi par code (« 142,50 » ou « 120 + 45,50 »). */
  montants: Record<string, string>
  onMontantChange: (code: string, saisie: string) => void
  /** Imputation qui reçoit les montants cliqués sur la facture. */
  active: string | null
  onActiver: (code: string) => void
  /** La facture a des montants cliquables (sinon rien à expliquer). */
  avecZones: boolean
  /** Compte choisi par code (code → compte) ; affiché et modifiable si le code a plusieurs comptes. */
  comptes: Record<string, string>
  onCompteChange: (code: string, compte: string) => void
  detection: InvoiceRecord['detection']
  immature: boolean
  onRemove: (code: string) => void
  /** Bannir ce code pour l'émetteur (denylist) — absent si aucun émetteur nommé. */
  onBan?: (code: string) => void
  banningCode?: string | null
  /** Imputations fixées pour ce fournisseur (sa règle). */
  fixees?: ReadonlySet<string>
  /** Fixer ou libérer une imputation pour ce fournisseur ; absent sans émetteur nommé. */
  onFixer?: (code: string, fixer: boolean) => void
  /** Retenir une piste (imputation dont un mot-clé est lu sur la facture). */
  onPiste: (code: string) => void
  /** Ajouter une imputation du même code sur un autre compte. */
  onAutreCompte: (code: string) => void
}) {
  if (codes.length === 0) {
    const pistes = detection?.incomplet ? [] : (detection?.pistes ?? [])
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          {detection?.incomplet
            ? SUGGESTIONS_INCOMPLETES
            : detection?.abstained
              ? 'Aucune imputation sûre pour cette facture. Choisissez-la.'
              : 'Aucune imputation — ajoutez-en une ou plusieurs.'}
        </p>
        {pistes.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs text-muted-foreground">
              Pistes d'après vos mots-clés, à vérifier :
            </p>
            {pistes.map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => onPiste(p.code)}
                className="flex flex-col gap-0.5 rounded-md border border-dashed border-border px-2.5 py-1.5 text-left transition-colors hover:border-primary/60 hover:bg-primary/5"
              >
                <span className="truncate text-sm text-foreground">
                  {budgetLabel(p.code)}
                </span>
                <span className="truncate text-[11px] text-muted-foreground">
                  <span className="font-mono">{p.code}</span> · mot lu :{' '}
                  {p.mots.join(', ')}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      {detection?.incomplet && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          {SUGGESTIONS_INCOMPLETES}
        </p>
      )}
      {codes.map((code) => {
        // `code` est la CLÉ de l'imputation (`FMELEC`, `FMELEC#2`…, voir
        // cles.ts) ; propositions, règles et interdictions vont par code.
        const pur = codeDe(code)
        const enPlus = estCleEnPlus(code)
        const raw = enPlus ? undefined : probaFor(pur, detection)
        const pct = raw === undefined ? null : Math.round(raw * 100)
        const score = enPlus
          ? undefined
          : detection?.scores?.find((s) => s.code === pur)
        const tone = confidenceTone(
          raw === undefined ? 0 : immature ? Math.min(raw, 0.45) : raw,
        )
        const comptesList = comptesForCode(pur)
        const memeCode = clesDuCode(codes, pur)
        // Comptes déjà pris par une AUTRE imputation du même code.
        const pris = new Set(
          memeCode
            .filter((c) => c !== code)
            .map((c) => comptes[c])
            .filter(Boolean),
        )
        const autreCompteLibre =
          comptesList.length > memeCode.length &&
          memeCode.every((c) => comptes[c])
        const estActive = code === active
        const fixee = !enPlus && (fixees?.has(pur) ?? false)
        const raison = fixee ? 'Votre règle pour ce fournisseur' : score?.raison
        return (
          <ContextMenu key={code}>
            <CarteAvecDescription
              description={budgetHint(code, comptes[code] ?? '')}
            >
              <ContextMenuTrigger asChild>
                <div
                  // Un clic sur la carte la rend ACTIVE : les montants cliqués sur la
                  // facture s'y ajoutent. Les boutons et champs gardent leur rôle.
                  onClick={() => onActiver(code)}
                  className={cn(
                    'flex cursor-pointer flex-col gap-2 rounded-md border px-2.5 py-2 transition-colors',
                    estActive && avecZones
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-secondary/40 hover:border-primary/40',
                  )}
                  // Bord gauche à la couleur de l'imputation : la même que ses montants
                  // surlignés sur la facture et que sa ligne dans le tampon.
                  style={{
                    borderLeftWidth: 4,
                    borderLeftColor: couleurImputation(
                      codes,
                      code,
                      couleursCodes,
                    ),
                  }}
                >
                  {/* Haut : nom + code (et compte) à gauche, le % à droite. Retirer et bannir :
                  clic droit sur la carte. */}
                  <div className="flex items-center gap-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm text-foreground">
                        {budgetLabel(pur)}
                      </span>
                      <span className="flex items-center gap-1.5 font-mono text-[11px] whitespace-nowrap text-muted-foreground">
                        {pur}
                        {/* Numéro du compte retenu, à côté du code (la liste n'en montre que le nom). */}
                        {(comptes[code] || comptesList.length === 1) && (
                          <span>· {comptes[code] || comptesList[0]}</span>
                        )}
                      </span>
                    </div>

                    <div className="shrink-0 text-right">
                      {/* Le pourcentage de confiance d'abord (décision utilisateur
                          du 2026-12-17 : plus de « Sur 1 de ses 1 facture ») ; la
                          raison seulement quand il n'y a pas de pourcentage. */}
                      {pct === null && raison ? (
                        <span
                          className={cn(
                            'block max-w-36 text-xs leading-tight',
                            fixee || (score?.sure && !immature)
                              ? 'text-emerald-500'
                              : 'text-amber-500',
                          )}
                        >
                          {raison}
                        </span>
                      ) : pct === null ? null : (
                        <span
                          className={cn(
                            'text-lg leading-none font-semibold tabular-nums',
                            tone.text,
                          )}
                        >
                          {pct}
                          <span className="text-xs font-normal">%</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Compte du couple, sur TOUTE la largeur de la carte (comme le montant) :
                  liste si plusieurs comptes, sinon le compte affiché. Numéro puis nom. */}
                  {comptesList.length > 1 ? (
                    <Select
                      value={comptes[code] ?? ''}
                      onValueChange={(v) => onCompteChange(code, v)}
                    >
                      <SelectTrigger size="sm" className="h-7 w-full text-xs">
                        <SelectValue placeholder="Choisir un compte">
                          {comptes[code] ? nomDuCompte(comptes[code]) : null}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {comptesList.map((c) => (
                          <SelectItem
                            key={c}
                            value={c}
                            disabled={pris.has(c)}
                            className="py-1.5"
                          >
                            <CompteEnLignes compte={c} />
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : comptesList.length === 1 ? null : (
                    <span className="text-[11px] text-muted-foreground/50 italic">
                      pas de compte
                    </span>
                  )}

                  <ChampMontant
                    code={
                      memeCode.length > 1 && comptes[code]
                        ? `${pur} sur le compte ${comptes[code]}`
                        : pur
                    }
                    saisie={montants[code] ?? ''}
                    onChange={(v) => onMontantChange(code, v)}
                  />
                  {/* Même code, autre compte : une imputation de plus, avec son
                      propre montant (dernière carte du code seulement). */}
                  {autreCompteLibre && memeCode.at(-1) === code && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 self-start px-1.5 text-xs text-muted-foreground"
                      onClick={(e) => {
                        e.stopPropagation()
                        onAutreCompte(pur)
                      }}
                    >
                      <Plus className="size-3.5" />
                      Autre compte
                    </Button>
                  )}
                </div>
              </ContextMenuTrigger>
            </CarteAvecDescription>
            <ContextMenuContent className="w-64">
              <ContextMenuItem onSelect={() => onRemove(code)}>
                <X />
                Retirer l'imputation
              </ContextMenuItem>
              {comptesList.length > memeCode.length && (
                <ContextMenuItem onSelect={() => onAutreCompte(pur)}>
                  <Plus />
                  Même code, autre compte
                </ContextMenuItem>
              )}
              {onFixer && !enPlus && (
                <ContextMenuItem onSelect={() => onFixer(pur, !fixee)}>
                  {fixee ? <PinOff /> : <Pin />}
                  {fixee
                    ? 'Ne plus fixer pour ce fournisseur'
                    : 'Toujours pour ce fournisseur'}
                </ContextMenuItem>
              )}
              {onBan && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    disabled={banningCode === pur}
                    onSelect={() => onBan(pur)}
                  >
                    {banningCode === pur ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Ban />
                    )}
                    Ne plus proposer pour ce fournisseur…
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuContent>
          </ContextMenu>
        )
      })}
    </div>
  )
}

/** Nom seul d'un compte, sans la précision entre parenthèses ; le numéro à défaut. */
/** Carte d'imputation : sa description (référentiel) en infobulle au survol,
 *  au lieu d'une ligne de plus dans la carte. Sans description, la carte seule. */
function CarteAvecDescription({
  description,
  children,
}: {
  description: string
  children: ReactNode
}) {
  if (!description.trim()) return children
  return (
    <Tip
      side="left"
      ton="theme"
      label={<span className="block max-w-72">{description}</span>}
    >
      {children}
    </Tip>
  )
}

function nomDuCompte(compte: string): string {
  const libelle = compteLabel(compte)
  return libelle && libelle !== compte ? nomEtPrecision(libelle).nom : compte
}

/** Un compte dans la liste de choix, en trois lignes : numéro, nom, précision. */
function CompteEnLignes({ compte }: { compte: string }) {
  const libelle = compteLabel(compte)
  const { nom, precision } = nomEtPrecision(libelle === compte ? '' : libelle)
  return (
    <span className="flex flex-col items-start gap-0.5 text-left">
      <span className="font-mono text-[11px] text-muted-foreground">
        {compte}
      </span>
      {nom && <span className="text-xs text-foreground">{nom}</span>}
      {precision && (
        <span className="text-[11px] text-muted-foreground">{precision}</span>
      )}
    </span>
  )
}

/** Montant HT d'une imputation : un montant ou l'addition des lignes de la facture
 *  qui vont sur ce code (« 120 + 45,50 »), dont la somme s'affiche à côté. */
function ChampMontant({
  code,
  saisie,
  onChange,
}: {
  code: string
  saisie: string
  onChange: (saisie: string) => void
}) {
  const n = lireMontant(saisie)
  const illisible = saisie.trim() !== '' && n === null
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Input
          value={saisie}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          aria-label={`Montant HT de ${code}`}
          aria-invalid={illisible || undefined}
          className="h-7 min-w-0 flex-1 text-xs tabular-nums"
        />
        {n !== null && estAddition(saisie) && (
          <span className="shrink-0 text-xs font-medium text-foreground tabular-nums">
            = {formatMontant(n)}
          </span>
        )}
      </div>
      {illisible && (
        <p className="text-[11px] text-destructive">
          Montant illisible : des chiffres, une virgule, et + entre les lignes.
        </p>
      )}
    </div>
  )
}

/*
 * État à vide du rail droit : la MÊME charpente (imputations, commentaire, dates,
 * action) mais inerte — pour que la carte ait déjà sa forme avant tout dépôt.
 */
export function EmptyImputation() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* CARD 1 — Émetteur + imputations probables. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-xl border border-border bg-card p-3">
        {/* Émetteur : tout en haut (même charpente que le panneau actif : input group). */}
        <div className="flex shrink-0 flex-col gap-1.5">
          <Label>Émetteur</Label>
          <div className="flex items-stretch">
            <Input
              disabled
              placeholder="Nom de l'émetteur (ex. Martin)"
              className="rounded-r-none"
            />
            <Button
              variant="outline"
              size="icon"
              disabled
              aria-label="Contrôle des imputations"
              className="-ml-px shrink-0 rounded-l-none"
            >
              <Settings2 className="size-4" />
            </Button>
          </div>
        </div>

        {/* Imputations : zone libre. */}
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <p className="min-h-0 flex-1 text-xs text-muted-foreground">
            Déposez une facture pour l'imputer.
          </p>
          <div className="flex shrink-0 items-stretch">
            <Button
              variant="outline"
              disabled
              className="min-w-0 flex-1 justify-start"
            >
              <ListPlus className="size-4" />
              Choisir une imputation
            </Button>
          </div>
        </div>
      </div>

      {/* Tampon : le bouton seul, sans carte autour. */}
      <Button disabled className="w-full shrink-0">
        <Stamp className="size-4" />
        Apposer le tampon & télécharger
      </Button>
    </div>
  )
}

export function InvoicePanel({
  record,
  onPatch,
  immature = false,
  issuers = [],
  anomalyCount = 0,
  onStamped,
}: {
  record: InvoiceRecord
  onPatch: (next: Partial<InvoiceRecord>) => void
  immature?: boolean
  issuers?: Issuer[]
  anomalyCount?: number
  /** Tampon posé et appris sans incident : le board passe à la facture suivante. */
  onStamped?: () => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [revueOpen, setRevueOpen] = useState(false)
  const [stamping, setStamping] = useState(false)
  const [stampError, setStampError] = useState<string | null>(null)
  const [learnWarning, setLearnWarning] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [ouvrantCorrection, setOuvrantCorrection] = useState(false)
  const [correctionWarning, setCorrectionWarning] = useState(false)
  const [banningCode, setBanningCode] = useState<string | null>(null)
  const [banWarning, setBanWarning] = useState(false)
  const queryClient = useQueryClient()
  const [regleWarning, setRegleWarning] = useState(false)
  const { banIssuerCode, fixerImputation, libererImputation } =
    useFacturationCuration()
  // Imputations fixées par fournisseur : même cache que l'atelier.
  const { data: regles } = useQuery({
    queryKey: facturationKeys.reglesEmetteur(),
    queryFn: fetchReglesEmetteur,
    retry: false,
  })
  const { confirm, confirmDialog } = useConfirm()
  // Ctrl + Entrée tamponne la facture (gros volumes au clavier). Lu par référence :
  // le gestionnaire est redéfini à chaque rendu, l'écouteur reste le même.
  const raccourci = useRef<(() => void) | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
        return
      e.preventDefault()
      raccourci.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Présence LIVE d'un hash au journal (cache Query), à l'instant T — plus fiable que le flag
  // `record.duplicate` figé au dépôt : couvre le cas de deux dépôts du même PDF dans la séance
  // (le 2e voit l'entrée écrite par le tampon du 1er).
  const journalHasHash = (h?: string): boolean =>
    !!h &&
    (
      queryClient.getQueryData<{ entries: JournalEntry[] }>([
        'facturation',
        'journal',
      ])?.entries ?? []
    ).some((e) => e.hash === h)

  if (record.status === 'processing') {
    return (
      <p className="text-sm text-muted-foreground">
        Lecture en cours — un scan passé à l'OCR peut prendre quelques secondes
        par page.
      </p>
    )
  }

  if (record.status === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        <AlertTriangle className="size-4 shrink-0" />
        {record.error}
      </div>
    )
  }

  // Tamponnable seulement si au moins un code EST retenu ET aucun code multi-comptes n'a
  // été laissé sans compte (garde-fou : le tampon ne part jamais avec un compte manquant).
  // Le tampon exige aussi un émetteur (voir lib/facturation/atelier.ts).
  const blocage = raisonBlocageTampon(record)
  const canStamp = blocage === null
  const nouveau = emetteurNouveau(record, issuers)

  async function handleStamp() {
    if (!canStamp || stamping) return
    let incident = false
    setStamping(true)
    setStampError(null)
    setLearnWarning(false)
    try {
      const { stampAndDownload } = await import('#/lib/facturation/stamp.ts')
      const pdfTamponne = await stampAndDownload(
        record.file,
        stampDataOf(record),
        record.fileName,
        record.position,
      )
      // PDF tamponné + téléchargé → marqueur « validé » (même si « mémoriser » décoché).
      // Le PDF est gardé : « Télécharger » le rendra tel quel.
      onPatch({ stamped: true, pdfTamponne })
      // Apprentissage au tamponnage (vérité terrain = record.codes après édition
      // humaine), une seule fois. Réversible via « Annuler l'apprentissage ».
      // Best-effort : un échec RPC ne bloque pas le PDF déjà tamponné/téléchargé.
      // Garde anti-DOUBLON (D4) : un PDF déjà appris (présent au journal) ne réapprend PAS —
      // le tampon + téléchargement se font quand même, mais sans ré-incrémenter les nuages.
      // On teste la présence LIVE au journal (pas le flag figé au dépôt) pour couvrir deux
      // dépôts du même PDF dans la séance : le 2e voit l'entrée écrite par le 1er.
      if (
        !record.learned &&
        record.codes.length > 0 &&
        record.hash &&
        // Une facture CORRIGÉE est au journal : son tampon la réapprend.
        (record.correction || !journalHasHash(record.hash))
      ) {
        // INSTANTANÉ figé ICI : le désapprentissage retirera EXACTEMENT ces codes/émetteur,
        // même si l'utilisateur ré-édite ensuite l'imputation (compteurs partagés → symétrie).
        // Le nom d'émetteur n'entre PAS dans les nuages : son signal vit dans le modèle
        // séparé émetteur→codes, ce qui garde les nuages propres.
        // Codes PURS : deux imputations d'un même code (autres comptes) ne sont
        // qu'un code appris. Comptes et montants restent rangés par imputation.
        const learnedCodes = codesPurs(record.codes)
        const learnSupplier = canLearn(record.supplierName, record.siren)
        const name = learnSupplier
          ? cleEmetteur(record.supplierName, record.siren, issuers)
          : ''
        const display = learnSupplier ? record.supplierName.trim() : ''
        // Lignes (montant cliqué et sa désignation), refus et montants HT : appris à
        // la ligne, dans la MÊME transaction que l'ancien apprentissage (étape 8).
        // Fournisseur de la liste livrée (Expedia, Booking…) : AUCUN mot retenu
        // (noms de clients).
        const brut = {
          deltas: countTokens(record.text),
          lignes: lignesApprises(record),
        }
        const fiche = issuers.find((i) => i.name === name)
        const sansMot =
          estFournisseurLivre(record.supplierName) || sansMotsRetenus(fiche)
        const { deltas, lignes } = sansMot ? sansMots(brut) : brut
        const learnedRefus = [...(record.refuses ?? [])]
        const { parCode: montantsAppris } = montantsDes(
          record.codes,
          montantsEffectifs(record),
        )
        const doc: DocumentAppris = {
          emetteur: name || null,
          codes: learnedCodes,
          deltas,
          lignes,
          refus: learnedRefus,
          montants: montantsAppris,
        }
        try {
          // UNE seule RPC transactionnelle et IDEMPOTENTE : journal + incréments
          // nuages/émetteur + lignes, refus, montants, gardés par le hash. Un rejeu ou
          // deux onglets ne comptent qu'une fois. Renvoie false si le hash était déjà
          // présent (doublon) → aucun incrément.
          const apprendre = record.correction
            ? reapprendreDocument
            : learnInvoiceDocumentV2
          const learned = await apprendre({
            hash: record.hash,
            issuer: name,
            display,
            codes: learnedCodes,
            deltas,
            comptes: { ...record.comptes }, // compte choisi par code, figé au tampon
            method: record.method ?? 'native',
            lignes,
            refus: learnedRefus,
            montants: montantsAppris,
          })
          if (learned && record.correction) {
            // L'ancien apprentissage a été retiré par la base : les caches sont
            // relus (un patch n'ajouterait que le nouveau).
            relireApprentissage(queryClient)
            onPatch({
              learned: true,
              duplicate: false,
              correction: false,
              learnedCodes,
              learnedIssuer: name || null,
              learnedRefus,
              learnedDoc: undefined,
            })
            if (record.fileName)
              nommerLearnedDoc(record.hash, record.fileName).catch(
                (err: unknown) => log.warn('facturation', err),
              )
          } else if (learned) {
            const learnedIssuer = name || null
            // Patchs optimistes des caches (règle de la base), sans relecture —
            // appliqués UNIQUEMENT si l'apprentissage a réellement eu lieu.
            patcherApresTampon(
              queryClient,
              { doc, emetteur: name, display },
              {
                hash: record.hash,
                issuerKey: learnedIssuer,
                codes: learnedCodes,
                comptes: { ...record.comptes },
                deltas,
                method: record.method ?? 'native',
                // Heure réelle, comme `created_at` en base (la date seule s'affichait 01:00).
                learnedAt: new Date().toISOString(),
                nomFichier: record.fileName || null,
                montants: montantsAppris,
                lignes,
                refus: learnedRefus,
              },
            )
            onPatch({
              learned: true,
              learnedCodes,
              learnedIssuer,
              learnedRefus,
              learnedDoc: doc,
            })
            // Marque durable : ce fournisseur reste « sans mots » même si son nom
            // affiché change. Best-effort, son nom le protège déjà.
            if (sansMot && name && !fiche?.sans_mots)
              marquerSansMots(name)
                .then(() =>
                  queryClient.invalidateQueries({
                    queryKey: facturationKeys.issuers(),
                  }),
                )
                .catch((err: unknown) => log.warn('facturation', err))
            // Nom du fichier, pour reconnaître la facture dans l'historique.
            // Best-effort : sans lui, l'historique montre la date à la place.
            if (record.fileName)
              nommerLearnedDoc(record.hash, record.fileName).catch(
                (err: unknown) => log.warn('facturation', err),
              )
          } else {
            // Déjà au journal (réponse perdue après l'écriture, autre onglet, ou
            // apprise par l'ancien chemin) : rien n'a été réappris ICI, mais la
            // facture L'EST. On la marque apprise SANS instantané : l'annulation
            // oubliera par le hash et relira. Les caches, qui n'ont pas vu
            // l'écriture, sont relus. Message existant du doublon.
            relireApprentissage(queryClient)
            onPatch({ learned: true, duplicate: true, learnedDoc: undefined })
          }
        } catch {
          // Échec RPC (rôle, table, réseau) → rien appris, learned reste false (pas
          // d'undo asymétrique). On SIGNALE au lieu du silence.
          incident = true
          setLearnWarning(true)
        }
      }
      // Ce passage au tampon est gardé (versions de la facture) : l'empreinte du
      // PDF produit, pour reconnaître plus tard ce PDF-là. Après l'apprentissage,
      // qui crée la version. Best-effort.
      if (record.hash) {
        const h = record.hash
        // Puis l'en-tête (numéro, date, totaux) sur cette même version.
        const entete = enteteAEnregistrer(record)
        const xml = record.xmlFacture
        hashBytes(new Uint8Array(pdfTamponne).buffer)
          .then((e) => noterVersionPdf(h, e))
          .catch((err: unknown) => log.warn('facturation', err))
          .then(() => (entete ? noterEntete(h, entete) : null))
          .catch((err: unknown) => log.warn('facturation', err))
          // Puis tout le XML, rangé, pour plus tard (rien ne le lit encore).
          .then(() => (xml ? noterXml(h, xml) : null))
          .catch((err: unknown) => log.warn('facturation', err))
          // L'échéance de l'en-tête (XML ou page, corrigeable) fait foi.
          .then(() =>
            entete ? noterEcheance(h, entete.echeance ?? null) : null,
          )
          .catch((err: unknown) => log.warn('facturation', err))
          .then(() =>
            Promise.all([
              queryClient.invalidateQueries({
                queryKey: facturationKeys.versions(h),
              }),
              // Le numéro de cette facture compte désormais pour les doublons.
              queryClient.invalidateQueries({
                queryKey: ['facturation', 'numeros'],
              }),
            ]),
          )
          .catch((err: unknown) => log.warn('facturation', err))
      }
      retenirEmplacement()
      // Sans incident, on enchaîne : la facture suivante s'ouvre (on peut y revenir
      // par la file pour annuler l'apprentissage). Un avertissement, lui, reste visible.
      if (!incident) onStamped?.()
    } catch (e) {
      setStampError(e instanceof Error ? e.message : 'Tampon impossible')
    } finally {
      setStamping(false)
    }
  }
  // Facture déjà tamponnée et apprise : le bouton ne fait que télécharger le PDF
  // produit (ni nouveau tampon, ni nouvel apprentissage).
  const action = geste(record)
  async function handleTelecharger() {
    if (!record.pdfTamponne) return
    setStampError(null)
    const { telechargerTamponne } = await import('#/lib/facturation/stamp.ts')
    telechargerTamponne(record.pdfTamponne, record.fileName)
  }
  raccourci.current = () =>
    void (action === 'telecharger' ? handleTelecharger() : handleStamp())

  // Au tampon (D3) : l'emplacement EFFECTIF du tampon (celui du PDF) devient
  // celui du fournisseur, avec les SIREN lus sur la facture (étape 2 : celui de
  // l'hôtel). Ne bloque rien : un échec est journalisé. Cache patché sur place.
  function retenirEmplacement() {
    const cle = cleTampon(record.supplierName, record.siren, issuers)
    if (!cle) return
    const position = positionEffective(
      record.position,
      record.previews,
      stampDataOf(record),
    )
    const emplacement =
      position && versEmplacement(position, record.stampScale, record.previews)
    if (!emplacement) return
    retenirEmplacementTampon({
      issuer: cle,
      emplacement,
      sirens: extractSirens(record.text),
    })
      .then(() => {
        queryClient.setQueriesData<EmplacementsTampon>(
          { queryKey: facturationKeys.emplacementsTous() },
          (old) => (old ? { ...old, [cle]: emplacement } : old),
        )
        // Ce tampon peut faire passer un SIREN au seuil de l'hôtel (3
        // fournisseurs) : relu, pour qu'il soit écarté dès la facture suivante.
        void queryClient.invalidateQueries({
          queryKey: facturationKeys.sirensHotel(),
        })
      })
      .catch((err: unknown) => log.warn('facturation', err))
  }

  // Corriger un doublon : la facture se rouvre dans l'état où elle avait été
  // apprise (`correction.ts`) ; son tampon remplacera cet apprentissage. Plus au
  // journal (oubliée ailleurs) : c'est une facture nouvelle.
  async function handleCorriger() {
    if (!record.hash) return
    setOuvrantCorrection(true)
    setCorrectionWarning(false)
    try {
      const entree = await fetchEntreeApprise(record.hash)
      onPatch(
        entree
          ? preparerCorrection(record, entree)
          : { duplicate: false, correction: false },
      )
    } catch (err) {
      log.warn('facturation', err)
      setCorrectionWarning(true)
    } finally {
      setOuvrantCorrection(false)
    }
  }

  // Annuler l'apprentissage d'une facture apprise DANS LA SÉANCE (juste tamponnée) :
  // la RPC atomique `learned_docs_forget` retire EXACTEMENT ce que le journal a figé
  // (nuages, émetteur, lignes, refus) puis l'entrée, en une transaction. Les caches
  // sont patchés avec l'INSTANTANÉ du tampon (`learnedDoc`), jamais l'état courant.
  async function handleUndoLearn() {
    setUndoing(true)
    setLearnWarning(false)
    // L'apprentissage annulé, la facture redevient à tamponner (le tampon et
    // l'apprentissage repartiront ensemble).
    const refermer = () => onPatch(ETAT_DESAPPRIS)
    try {
      // Déjà oubliée ailleurs (historique : le journal lu ne la porte plus) : la
      // RPC ne ferait rien, et les caches ont déjà été relus.
      const journal = queryClient.getQueryData<{ entries: JournalEntry[] }>(
        facturationKeys.journal(),
      )
      const entree = journal?.entries.find((e) => e.hash === record.hash)
      // Sans instantané (facture trouvée déjà apprise au tampon), le journal en
      // cache peut être en retard : on oublie par le hash quoi qu'il dise.
      if (!record.hash || (record.learnedDoc && journal && !entree)) {
        refermer()
        return
      }
      const oublie = await forgetLearnedDoc(record.hash)
      const doc = record.learnedDoc
      // Patch symétrique SEULEMENT si la base dit avoir oublié ET que l'entrée du
      // journal est encore l'instantané du tampon (ni corrigée, ni regroupée depuis
      // l'historique). Sinon (déjà oubliée dans un autre onglet, état corrigé,
      // journal pas lu, réponse muette), le serveur fait foi : on relit.
      if (doc && oublie === true && instantaneAJour(entree, doc)) {
        patcherApresOubli(
          queryClient,
          {
            doc,
            emetteur: record.learnedIssuer ?? '',
            display: '',
          },
          record.hash,
        )
      } else {
        relireApresOubli(queryClient, record.hash)
      }
      refermer()
    } catch (err) {
      log.warn('facturation', err)
      setLearnWarning(true)
    } finally {
      setUndoing(false)
    }
  }

  // Bannir un couple émetteur↔code depuis l'atelier : « ne plus JAMAIS imputer cet émetteur
  // sur ce code » (denylist). Nécessite un émetteur nommé (assez long pour servir de clé).
  // Retire aussi le code de la facture courante. Best-effort (droits, table absente).
  const canBan = canLearn(record.supplierName, record.siren)
  async function handleBan(code: string) {
    if (!canBan) return
    // Confirmation : geste IRRÉVERSIBLE facile à confondre avec un simple retrait.
    const ok = await confirm({
      title: 'Bannir cet émetteur sur ce code ?',
      description: (
        <>
          Ne plus JAMAIS imputer{' '}
          <b>{record.supplierName.trim() || 'cet émetteur'}</b> sur{' '}
          <b>{budgetLabel(code)}</b>. Interdiction permanente ; « Lever
          l'interdiction » (dans Contrôle des imputations) ne restaure pas
          l'historique appris.
        </>
      ),
      confirmLabel: 'Bannir',
      destructive: true,
    })
    if (!ok) return
    setBanningCode(code)
    setBanWarning(false)
    try {
      await banIssuerCode(
        cleEmetteur(record.supplierName, record.siren, issuers),
        code,
      )
      // L'interdiction retire le code : un refus s'il était proposé (étape 5).
      onPatch({ ...retirerLeCode(record, code), userEdited: true })
    } catch {
      setBanWarning(true)
    } finally {
      setBanningCode(null)
    }
  }

  // « Toujours cette imputation pour ce fournisseur » : sa règle passe avant ce qui
  // est appris. Réversible (même menu), donc sans confirmation.
  const fixees = canBan
    ? regles?.perIssuer[cleEmetteur(record.supplierName, record.siren, issuers)]
    : undefined
  async function handleFixer(code: string, fixer: boolean) {
    if (!canBan) return
    setRegleWarning(false)
    const cle = cleEmetteur(record.supplierName, record.siren, issuers)
    try {
      if (fixer) await fixerImputation(cle, code)
      else await libererImputation(cle, code)
    } catch (err) {
      log.warn('facturation', err)
      setRegleWarning(true)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* CARD 1 — Émetteur + imputations probables. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-xl border border-border bg-card p-3">
        {/* Émetteur : combobox des émetteurs connus + bouton engrenage (revue / curation)
          en input group. La pastille ambre signale des anomalies à examiner. */}
        <div className="flex shrink-0 flex-col gap-1.5">
          <Label>Émetteur</Label>
          <div className="flex items-stretch">
            <div className="min-w-0 flex-1">
              <IssuerCombobox
                value={record.supplierName}
                siren={record.siren}
                // Pas `userEdited` : le fournisseur choisi DÉCIDE des imputations
                // proposées, il ne les fige pas.
                onChange={(v) =>
                  onPatch({ supplierName: v, emetteurSaisi: true })
                }
                issuers={issuers}
                placeholder="Nom de l'émetteur (ex. Martin)"
                inputClassName="rounded-r-none"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setRevueOpen(true)}
              aria-label="Contrôle des imputations"
              title={
                anomalyCount > 0
                  ? `${anomalyCount} anomalie${anomalyCount > 1 ? 's' : ''} à examiner`
                  : 'Contrôle des imputations'
              }
              className={cn(
                '-ml-px shrink-0 rounded-l-none',
                // Anomalie(s) en attente → bouton orange pour attirer l'œil.
                anomalyCount > 0 &&
                  'border-amber-500 text-amber-600 hover:bg-amber-500/10 hover:text-amber-600',
              )}
            >
              <Settings2 className="size-4" />
            </Button>
          </div>
          {nouveau && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Nouvel émetteur : il sera créé au tampon. Vérifiez l'orthographe.
            </p>
          )}
        </div>

        {/* Numéro, date, total HT, total TTC (obligatoires avant le tampon). */}
        <EnteteFacture record={record} onPatch={onPatch} />

        {/* Imputations : zone LIBRE qui prend le max de place et défile si besoin. */}
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ImputationList
              codes={record.codes}
              couleursCodes={record.couleursCodes}
              comptes={record.comptes}
              onCompteChange={(code, compte) =>
                onPatch({
                  comptes: { ...record.comptes, [code]: compte },
                  userEdited: true,
                })
              }
              // Montant pré-rempli d'une facture à une imputation (D2) compris.
              montants={montantsEffectifs(record)}
              active={imputationActive(record)}
              // Choisir une imputation rend les clics sur la facture aux imputations.
              onActiver={(code) =>
                onPatch({ imputationActive: code, cibleTotal: null })
              }
              avecZones={record.previews.some((p) => p.montants?.length)}
              onMontantChange={(code, saisie) =>
                onPatch({
                  montants: { ...(record.montants ?? {}), [code]: saisie },
                  // Une saisie fige l'imputation : un nouveau calcul ne doit pas
                  // retirer le code qui porte ce montant.
                  userEdited: true,
                })
              }
              detection={record.detection}
              immature={immature}
              onRemove={(code) =>
                onPatch({ ...retirerCode(record, code), userEdited: true })
              }
              onBan={canBan ? handleBan : undefined}
              banningCode={banningCode}
              fixees={fixees}
              onFixer={canBan ? handleFixer : undefined}
              onAutreCompte={(code) => {
                const { codes } = ajouterImputation(record, code)
                onPatch({
                  ...changerCodes(record, codes),
                  comptes: fillComptes(codes, record.comptes),
                  userEdited: true,
                  imputationActive: codes.at(-1),
                })
              }}
              onPiste={(code) => {
                const codes = [...record.codes, code]
                onPatch({
                  ...changerCodes(record, codes),
                  comptes: fillComptes(codes, record.comptes),
                  userEdited: true,
                  imputationActive: code,
                })
              }}
            />
          </div>
          {/* Sélection + gestion, en input group (même charpente que l'émetteur) : « Choisir une
            imputation » (ouvre le sélecteur) + bouton engrenage/crayon accolé (gérer le référentiel). */}
          <div className="flex shrink-0 items-stretch">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPickerOpen(true)}
              className="min-w-0 flex-1 justify-start"
            >
              <ListPlus className="size-4" />
              Choisir une imputation
            </Button>
          </div>
        </div>
      </div>

      {/* Avertissements & tampon, sans carte autour (le bouton prend la place). */}
      <div className="flex shrink-0 flex-col gap-3">
        {stampError && (
          <div className="flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            {stampError}
          </div>
        )}

        {learnWarning && (
          <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 shrink-0" />
            Tampon appliqué, mais l'imputation n'a pas pu être mémorisée (droits
            ou base indisponibles).
          </div>
        )}

        {regleWarning && (
          <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 shrink-0" />
            Règle non enregistrée (droits ou base indisponibles).
          </div>
        )}

        {banWarning && (
          <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 shrink-0" />
            Interdiction non enregistrée (droits ou base indisponibles).
          </div>
        )}

        {/* Doublon → la rouvrir dans l'état de son apprentissage pour la corriger. */}
        {record.duplicate && !record.correction && !record.learned && (
          <Button
            variant="destructive"
            size="sm"
            onClick={() => void handleCorriger()}
            disabled={ouvrantCorrection}
            className="w-full"
          >
            {ouvrantCorrection ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <PencilLine className="size-4" />
            )}
            Corriger cette facture
          </Button>
        )}
        {correctionWarning && (
          <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 shrink-0" />
            Impossible de rouvrir cette facture (base indisponible). Réessayez.
          </div>
        )}

        {/* Déjà appris → annuler l'apprentissage (désapprentissage) en cas d'erreur. */}
        {record.learned && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleUndoLearn}
            disabled={undoing}
            className="w-full"
          >
            {undoing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RotateCcw className="size-4" />
            )}
            Annuler l'apprentissage
          </Button>
        )}

        {action === 'telecharger' ? (
          <Button
            onClick={() => void handleTelecharger()}
            disabled={undoing}
            className="w-full"
          >
            <Download className="size-4" />
            Télécharger
          </Button>
        ) : (
          <Button
            onClick={handleStamp}
            disabled={!canStamp || stamping}
            className="w-full"
          >
            {stamping ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Stamp className="size-4" />
            )}
            Apposer le tampon & télécharger
          </Button>
        )}
      </div>

      <CodePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        selected={record.codes}
        comptes={record.comptes}
        onChange={(codes, comptes) => {
          const nouveau = codes.filter((c) => !record.codes.includes(c)).at(-1)
          onPatch({
            // Diff avant / après : une proposition décochée est un refus.
            ...changerCodes(record, codes),
            comptes,
            userEdited: true,
            ...(nouveau && { imputationActive: nouveau }),
          })
        }}
        detection={record.detection}
        immature={immature}
        issuer={cleEmetteur(record.supplierName, record.siren, issuers)}
      />

      <RevueDialog
        open={revueOpen}
        onOpenChange={setRevueOpen}
        issuerKey={cleEmetteur(record.supplierName, record.siren, issuers)}
        issuerLabel={record.supplierName.trim()}
      />
      {confirmDialog}
    </div>
  )
}
