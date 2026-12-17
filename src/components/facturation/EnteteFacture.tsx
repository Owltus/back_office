import { FileCheck2 } from 'lucide-react'

import { Input } from '#/components/ui/input.tsx'
import { Label } from '#/components/ui/label.tsx'
import { enteteManquant } from '#/lib/facturation/entete.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

/*
 * En-tête de la facture (2026-12-17) : numéro, date d'émission, total HT et
 * total TTC. Lus dans le XML de la facture électronique quand il y en a un,
 * sinon pré-remplis d'après la page ; toujours modifiables. Obligatoires avant
 * le tampon (`raisonBlocageTampon`), gardés dans l'Historique, jamais imprimés
 * sur le tampon.
 */
export function EnteteFacture({
  record,
  onPatch,
}: {
  record: InvoiceRecord
  onPatch: (next: Partial<InvoiceRecord>) => void
}) {
  const manque = new Set(enteteManquant(record))
  // Une valeur retouchée n'est plus « lue dans la facture électronique ».
  const changer = (next: Partial<InvoiceRecord>) =>
    onPatch({ ...next, enteteXml: false })
  return (
    <div className="grid shrink-0 grid-cols-2 gap-x-2 gap-y-1.5">
      <Champ label="N° de facture" id="entete-numero">
        <Input
          id="entete-numero"
          value={record.numeroFacture ?? ''}
          onChange={(e) => changer({ numeroFacture: e.target.value })}
          aria-invalid={manque.has('le numéro') || undefined}
          className="h-8"
          autoComplete="off"
        />
      </Champ>
      <Champ label="Date" id="entete-date">
        <Input
          id="entete-date"
          type="date"
          value={record.invoiceDate}
          onChange={(e) => changer({ invoiceDate: e.target.value })}
          aria-invalid={manque.has('la date') || undefined}
          className="h-8"
        />
      </Champ>
      <Champ label="Total HT" id="entete-ht">
        <Input
          id="entete-ht"
          inputMode="decimal"
          value={record.totalHt ?? ''}
          onChange={(e) => changer({ totalHt: e.target.value })}
          aria-invalid={manque.has('le total HT') || undefined}
          className="h-8 tabular-nums"
          autoComplete="off"
        />
      </Champ>
      <Champ label="Total TTC" id="entete-ttc">
        <Input
          id="entete-ttc"
          inputMode="decimal"
          value={record.totalTtc ?? ''}
          onChange={(e) => changer({ totalTtc: e.target.value })}
          aria-invalid={manque.has('le total TTC') || undefined}
          className="h-8 tabular-nums"
          autoComplete="off"
        />
      </Champ>
      {(record.enteteXml || record.avoir) && (
        <p className="col-span-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <FileCheck2 className="size-3.5 shrink-0" />
          {record.enteteXml
            ? record.avoir
              ? 'Avoir lu dans la facture électronique.'
              : 'Lu dans la facture électronique.'
            : 'Avoir.'}
        </p>
      )}
    </div>
  )
}

function Champ({
  label,
  id,
  children,
}: {
  label: string
  id: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {children}
    </div>
  )
}
