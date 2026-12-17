import { useEffect, useMemo, useState } from 'react'
import { clesDuJournal } from '#/lib/facturation/cles.ts'
import { Loader2 } from 'lucide-react'

import { Button } from '#/components/ui/button.tsx'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Label } from '#/components/ui/label.tsx'
import { CodePicker } from '#/components/facturation/CodePicker.tsx'
import { IssuerCombobox } from '#/components/facturation/IssuerCombobox.tsx'
import { useFacturationCuration } from '#/components/facturation/useFacturationCuration.ts'
import { budgetLabel, compteLabel } from '#/lib/facturation/budgetRegistry.ts'
import { IDENTITE_HOTEL } from '#/lib/facturation/constants.ts'
import { messageErreur } from '#/lib/facturation/erreurs.ts'
import { formatImputationLabel } from '#/lib/facturation/imputationFormat.ts'
import {
  cleEmetteurChoisi,
  emetteursDansMots,
} from '#/lib/facturation/issuers.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type { JournalEntry } from '#/lib/facturation/types.ts'
import { log } from '#/lib/log.ts'

/*
 * Corriger une facture de l'historique sans le PDF (demande utilisateur du 2026-12-07 :
 * factures tamponnées sous « OKKO » faute d'émetteur). On change l'émetteur et / ou les
 * imputations ; le serveur retire ce que la facture avait appris puis la réapprend avec
 * les mêmes mots (`facturation_learned_docs_corriger`). Le PDF déjà tamponné ne change
 * pas : si les imputations changent, il faut le retamponner.
 */

/** Libellé d'une facture apprise : son fichier, sinon sa date et son heure. */
export function libelleFacture(e: JournalEntry): string {
  if (e.nomFichier) return e.nomFichier
  const d = new Date(e.learnedAt)
  if (Number.isNaN(d.getTime())) return 'Facture apprise'
  const jour = d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
  const heure = d.toLocaleTimeString('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `Facture apprise le ${jour} à ${heure}`
}

/**
 * Mots les plus parlants d'une facture, pour la reconnaître : ceux qu'on trouve sur le
 * MOINS de factures de l'historique (`frequence` = nombre de factures par mot), puis les
 * plus répétés. Le nom du fournisseur, sa ville, ses produits ressortent ainsi avant le
 * vocabulaire commun à toutes les factures.
 */
export function motsParlants(
  deltas: Record<string, number>,
  frequence: ReadonlyMap<string, number>,
  n = 12,
): string[] {
  return Object.keys(deltas)
    .filter((m) => m.length >= 4 && !IDENTITE_HOTEL.has(m))
    .sort(
      (a, b) =>
        (frequence.get(a) ?? 0) - (frequence.get(b) ?? 0) ||
        (deltas[b] ?? 0) - (deltas[a] ?? 0) ||
        b.length - a.length ||
        a.localeCompare(b),
    )
    .slice(0, n)
}

const memesCodes = (
  a: string[],
  b: string[],
  ca: Record<string, string>,
  cb: Record<string, string>,
) =>
  a.length === b.length &&
  a.every((c, i) => c === b[i] && (ca[c] ?? '') === (cb[c] ?? ''))

export function CorrectionFactureDialog({
  entree,
  issuers,
  frequence,
  ouvrirImputations,
  onClose,
}: {
  /** Facture à corriger ; `null` = dialogue fermé. */
  entree: JournalEntry | null
  issuers: Issuer[]
  /** Nombre de factures de l'historique où paraît chaque mot. */
  frequence: ReadonlyMap<string, number>
  /** Ouvre directement le choix des imputations (menu « Changer les imputations »). */
  ouvrirImputations: boolean
  onClose: () => void
}) {
  const { corrigerDoc } = useFacturationCuration()
  const [nom, setNom] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [comptes, setComptes] = useState<Record<string, string>>({})
  const [pickerOpen, setPickerOpen] = useState(false)
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)

  const displayOf = (key: string | null): string =>
    key ? (issuers.find((i) => i.name === key)?.display ?? key) : ''

  // Brouillon repris à chaque ouverture sur une facture.
  useEffect(() => {
    if (!entree) return
    setNom(displayOf(entree.issuerKey))
    // Une imputation par clé : un même code peut revenir sur un autre compte.
    setCodes(clesDuJournal(entree))
    setComptes({ ...(entree.comptes ?? {}) })
    setErreur(null)
    setEnCours(false)
    setPickerOpen(ouvrirImputations)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement à l'ouverture
  }, [entree?.hash])

  const suggestions = useMemo(
    () => (entree ? emetteursDansMots(entree.deltas, issuers).slice(0, 6) : []),
    [entree, issuers],
  )
  const mots = useMemo(
    () => (entree ? motsParlants(entree.deltas, frequence) : []),
    [entree, frequence],
  )

  if (!entree) return null

  // Émetteur inchangé (même nom affiché) : on garde SA clé, SIREN compris.
  const nomInitial = displayOf(entree.issuerKey)
  const cle =
    nom.trim() === nomInitial.trim()
      ? (entree.issuerKey ?? '')
      : cleEmetteurChoisi(nom, issuers)
  const nomTropCourt = nom.trim() !== '' && cle === ''
  const emetteurChange = cle !== (entree.issuerKey ?? '')
  const codesChanges = !memesCodes(
    codes,
    clesDuJournal(entree),
    comptes,
    entree.comptes ?? {},
  )
  const modifie = emetteurChange || codesChanges

  async function enregistrer() {
    if (!entree || !modifie || codes.length === 0) return
    setEnCours(true)
    setErreur(null)
    try {
      await corrigerDoc(entree.hash, {
        issuer: cle,
        display: cle ? nom.trim() : '',
        codes,
        comptes: Object.fromEntries(
          codes.filter((c) => comptes[c]).map((c) => [c, comptes[c]]),
        ),
      })
      onClose()
    } catch (err) {
      log.error('facturation', err)
      setErreur(messageErreur(err, 'Correction impossible'))
      setEnCours(false)
    }
  }

  return (
    <>
      <Dialog
        open={!pickerOpen}
        onOpenChange={(open) => {
          if (!open && !enCours) onClose()
        }}
      >
        <DialogContent className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Corriger la facture</DialogTitle>
            <DialogDescription className="break-all">
              {libelleFacture(entree)}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <Label>Émetteur</Label>
            <IssuerCombobox
              value={nom}
              onChange={setNom}
              issuers={issuers}
              placeholder="Nom de l'émetteur (ex. Martin)"
            />
            {nomTropCourt && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Ce nom est trop court pour être retenu : la facture sera rangée
                sans émetteur.
              </p>
            )}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-xs text-muted-foreground">
                  Lu dans la facture :
                </span>
                {suggestions.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => setNom(s.display)}
                    className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:bg-accent"
                  >
                    {s.display}
                  </button>
                ))}
              </div>
            )}
            {mots.length > 0 && (
              <p className="pt-1 text-xs text-muted-foreground">
                Mots de la facture : {mots.join(', ')}
              </p>
            )}
            {nom.trim() !== '' && (
              <button
                type="button"
                onClick={() => setNom('')}
                className="self-start text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                Ranger sans émetteur
              </button>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Imputations</Label>
            {codes.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm">
                {codes.map((c) => (
                  <li key={c}>
                    {formatImputationLabel(
                      budgetLabel(c),
                      comptes[c] ?? '',
                      compteLabel,
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-destructive">
                Choisissez au moins une imputation.
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setPickerOpen(true)}
            >
              Choisir les imputations
            </Button>
            {codesChanges && (
              <p className="text-xs text-muted-foreground">
                Le PDF déjà tamponné garde ses anciennes imputations :
                déposez-le de nouveau pour le retamponner.
              </p>
            )}
          </div>

          {erreur && <p className="text-sm text-destructive">{erreur}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={onClose} disabled={enCours}>
              Annuler
            </Button>
            <Button
              onClick={enregistrer}
              disabled={!modifie || codes.length === 0 || enCours}
            >
              {enCours && <Loader2 className="size-4 animate-spin" />}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CodePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        selected={codes}
        comptes={comptes}
        onChange={(c, cp) => {
          setCodes(c)
          setComptes(cp)
        }}
        issuer={cle || undefined}
      />
    </>
  )
}
