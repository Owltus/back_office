import { DateField } from '#/components/form/fields.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Label } from '#/components/ui/label.tsx'
import {
  enteteManquant,
  euroPropre,
  saisieEuros,
} from '#/lib/facturation/entete.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'
import { cn } from '#/lib/utils.ts'

/*
 * En-tête de la facture (2026-12-17) : numéro, date d'émission, échéance
 * (facultative, 18/12), total HT et total TTC. Lus dans le XML de la facture électronique quand il y en a un,
 * sinon pré-remplis d'après la page ; toujours modifiables. Obligatoires avant
 * le tampon (`raisonBlocageTampon`), gardés dans l'Historique, jamais imprimés
 * sur le tampon. Aucune mention de la provenance à l'écran (décision
 * utilisateur : « ça prend de la place pour rien »). Les totaux n'acceptent
 * qu'un montant en euros (`saisieEuros`).
 */
export function EnteteFacture({
  record,
  onPatch,
}: {
  record: InvoiceRecord
  onPatch: (next: Partial<InvoiceRecord>) => void
}) {
  const manque = new Set(enteteManquant(record))
  // Montants cliquables sur la facture : un clic dans la case puis sur le
  // montant le prend (sans surligner).
  const avecMontants = record.previews.some((p) => (p.montants ?? []).length)
  // Mots lus sur la page : le numéro se prend d'un clic.
  const avecMots = record.previews.some((p) => (p.lignes ?? []).length)
  return (
    <div className="grid shrink-0 grid-cols-2 gap-x-2 gap-y-1.5">
      <Champ label="N° de facture" id="entete-numero" className="col-span-2">
        <Input
          id="entete-numero"
          value={record.numeroFacture ?? ''}
          // Taper au clavier : le prochain clic sur la facture revient aux imputations.
          onChange={(e) =>
            onPatch({ numeroFacture: e.target.value, cibleTotal: null })
          }
          // Un clic dans la case puis sur un mot de la facture le prend.
          onFocus={() => {
            if (avecMots && record.cibleTotal !== 'numeroFacture')
              onPatch({ cibleTotal: 'numeroFacture' })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter')
              onPatch({ cibleTotal: null })
          }}
          placeholder={
            record.cibleTotal === 'numeroFacture'
              ? 'Cliquez le numéro'
              : undefined
          }
          title={
            avecMots
              ? 'Tapez le numéro, ou cliquez-le sur la facture'
              : undefined
          }
          className={cn(
            record.cibleTotal === 'numeroFacture' &&
              'border-primary ring-[3px] ring-primary/40',
          )}
          aria-invalid={manque.has('le numéro') || undefined}
          autoComplete="off"
        />
      </Champ>
      <Champ label="Date" id="entete-date">
        {/* Le sélecteur de date de l'app (calendrier en français), pas celui
            du navigateur. */}
        <DateField
          id="entete-date"
          value={record.invoiceDate}
          onChange={(invoiceDate) => onPatch({ invoiceDate })}
        />
      </Champ>
      <Champ label="Échéance" id="entete-echeance">
        {/* Facultative : lue dans le XML, sinon sur la page (`datesLues`). */}
        <DateField
          id="entete-echeance"
          value={record.dateEcheance ?? ''}
          onChange={(dateEcheance) => onPatch({ dateEcheance })}
        />
      </Champ>
      <ChampEuros
        label="Total HT"
        id="entete-ht"
        value={record.totalHt ?? ''}
        invalide={manque.has('le total HT')}
        cible={record.cibleTotal === 'totalHt'}
        avecMontants={avecMontants}
        // Taper au clavier : le prochain clic sur la facture revient aux imputations.
        onChange={(totalHt) => onPatch({ totalHt, cibleTotal: null })}
        onCibler={(oui) => onPatch({ cibleTotal: oui ? 'totalHt' : null })}
      />
      <ChampEuros
        label="Total TTC"
        id="entete-ttc"
        value={record.totalTtc ?? ''}
        invalide={manque.has('le total TTC')}
        cible={record.cibleTotal === 'totalTtc'}
        avecMontants={avecMontants}
        onChange={(totalTtc) => onPatch({ totalTtc, cibleTotal: null })}
        onCibler={(oui) => onPatch({ cibleTotal: oui ? 'totalTtc' : null })}
      />
    </div>
  )
}

/** Un total en euros : chiffres et virgule seuls, « € » à droite, mis au
 *  propre en quittant le champ (« 309,4 » → « 309,40 »). */
function ChampEuros({
  label,
  id,
  value,
  invalide,
  cible,
  avecMontants,
  onChange,
  onCibler,
}: {
  label: string
  id: string
  value: string
  invalide: boolean
  /** La case attend un montant cliqué sur la facture. */
  cible: boolean
  avecMontants: boolean
  onChange: (v: string) => void
  onCibler: (oui: boolean) => void
}) {
  return (
    <Champ label={label} id={id}>
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(saisieEuros(e.target.value))}
          onFocus={() => {
            if (avecMontants && !cible) onCibler(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') onCibler(false)
          }}
          placeholder={cible ? 'Cliquez le montant' : undefined}
          title={
            avecMontants
              ? 'Tapez le montant, ou cliquez-le sur la facture'
              : undefined
          }
          onBlur={() => {
            const propre = euroPropre(value)
            if (propre !== value) onChange(propre)
          }}
          aria-invalid={invalide || undefined}
          className={cn(
            'pr-6 text-right tabular-nums',
            cible && 'border-primary ring-[3px] ring-primary/40',
          )}
          autoComplete="off"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground"
        >
          €
        </span>
      </div>
    </Champ>
  )
}

function Champ({
  label,
  id,
  className,
  children,
}: {
  label: string
  id: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {children}
    </div>
  )
}
