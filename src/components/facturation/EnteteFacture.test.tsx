// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { EnteteFacture } from '#/components/facturation/EnteteFacture.tsx'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

afterEach(cleanup)

const record = (o: Partial<InvoiceRecord> = {}) =>
  ({
    invoiceDate: '2026-12-10',
    numeroFacture: 'F-1',
    totalHt: '',
    totalTtc: '',
    previews: [
      {
        montants: [{ valeur: 12, texte: '12,00' }],
        lignes: [{ texte: 'Facture F-1', mots: [] }],
      },
    ],
    ...o,
  }) as unknown as InvoiceRecord

describe('EnteteFacture : les totaux', () => {
  it('un clic dans un total le fait attendre un montant de la facture', () => {
    const onPatch = vi.fn()
    render(<EnteteFacture record={record()} onPatch={onPatch} />)
    fireEvent.focus(screen.getByLabelText('Total HT'))
    expect(onPatch).toHaveBeenLastCalledWith({ cibleTotal: 'totalHt' })
    fireEvent.focus(screen.getByLabelText('Total TTC'))
    expect(onPatch).toHaveBeenLastCalledWith({ cibleTotal: 'totalTtc' })
  })

  it('un clic dans le numéro le fait attendre un mot de la facture', () => {
    const onPatch = vi.fn()
    render(<EnteteFacture record={record()} onPatch={onPatch} />)
    fireEvent.focus(screen.getByLabelText('N° de facture'))
    expect(onPatch).toHaveBeenLastCalledWith({ cibleTotal: 'numeroFacture' })
    fireEvent.change(screen.getByLabelText('N° de facture'), {
      target: { value: 'F-2' },
    })
    expect(onPatch).toHaveBeenLastCalledWith({
      numeroFacture: 'F-2',
      cibleTotal: null,
    })
  })

  it('sans montant cliquable sur la facture, rien n’est attendu', () => {
    const onPatch = vi.fn()
    render(
      <EnteteFacture record={record({ previews: [] })} onPatch={onPatch} />,
    )
    fireEvent.focus(screen.getByLabelText('Total HT'))
    expect(onPatch).not.toHaveBeenCalled()
  })

  it('taper au clavier : chiffres seuls, et le clic revient aux imputations', () => {
    const onPatch = vi.fn()
    render(
      <EnteteFacture
        record={record({ cibleTotal: 'totalHt' })}
        onPatch={onPatch}
      />,
    )
    const ht = screen.getByLabelText('Total HT')
    expect(ht.getAttribute('placeholder')).toBe('Cliquez le montant')
    fireEvent.change(ht, { target: { value: '12a3.5€' } })
    expect(onPatch).toHaveBeenLastCalledWith({
      totalHt: '123,5',
      cibleTotal: null,
    })
  })

  it('Échap ou Entrée arrêtent l’attente', () => {
    const onPatch = vi.fn()
    render(
      <EnteteFacture
        record={record({ cibleTotal: 'totalTtc' })}
        onPatch={onPatch}
      />,
    )
    fireEvent.keyDown(screen.getByLabelText('Total TTC'), { key: 'Escape' })
    expect(onPatch).toHaveBeenLastCalledWith({ cibleTotal: null })
  })

  it('en sortant, le montant est mis au propre', () => {
    const onPatch = vi.fn()
    render(
      <EnteteFacture record={record({ totalHt: '9,5' })} onPatch={onPatch} />,
    )
    fireEvent.blur(screen.getByLabelText('Total HT'))
    expect(onPatch).toHaveBeenLastCalledWith({
      totalHt: '9,50',
      cibleTotal: null,
    })
  })
})
