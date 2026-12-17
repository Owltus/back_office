import { describe, expect, it } from 'vitest'

import {
  doublonParNumero,
  normaliserNumero,
  phraseDoublonNumero,
} from '#/lib/facturation/doublonNumero.ts'
import type {
  FactureDeLaFile,
  FactureNumerotee,
} from '#/lib/facturation/doublonNumero.ts'
import { invoiceNotices } from '#/lib/facturation/notices.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

const passee = (o: Partial<FactureNumerotee> = {}): FactureNumerotee => ({
  hash: 'h-ancienne',
  issuer: 'siren:111111111',
  numero: 'FA-0042',
  tamponneeLe: '2026-12-10T09:00:00Z',
  nomFichier: 'Facture FA-0042.pdf',
  ...o,
})

const ici = (o: Partial<FactureDeLaFile> = {}): FactureDeLaFile => ({
  id: 'r1',
  hash: 'h-nouvelle',
  issuer: 'siren:111111111',
  numero: 'FA0042',
  nomFichier: 'renvoi.pdf',
  ...o,
})

describe('normaliserNumero', () => {
  it('ignore espaces, tirets, casse et zéros de tête', () => {
    expect(normaliserNumero(' fa-0042 ')).toBe('FA0042')
    expect(normaliserNumero('FA 0042')).toBe('FA0042')
    expect(normaliserNumero('01051068')).toBe('1051068')
    expect(normaliserNumero('0')).toBe('0')
    expect(normaliserNumero('')).toBe('')
    expect(normaliserNumero(undefined)).toBe('')
  })
})

describe('doublonParNumero', () => {
  it('même fournisseur, même numéro, autre PDF : déjà tamponnée', () => {
    expect(doublonParNumero(ici(), [passee()], [])).toEqual({
      ou: 'historique',
      facture: passee(),
    })
  })

  it('le même PDF n’est pas son propre doublon', () => {
    expect(
      doublonParNumero(ici({ hash: 'h-ancienne' }), [passee()], []),
    ).toBeNull()
  })

  it('autre fournisseur, ou autre numéro : rien', () => {
    expect(
      doublonParNumero(ici({ issuer: 'siren:222222222' }), [passee()], []),
    ).toBeNull()
    expect(
      doublonParNumero(ici({ numero: 'FA-0043' }), [passee()], []),
    ).toBeNull()
  })

  it('sans numéro ou sans fournisseur : rien', () => {
    expect(doublonParNumero(ici({ numero: ' - ' }), [passee()], [])).toBeNull()
    expect(doublonParNumero(ici({ issuer: '' }), [passee()], [])).toBeNull()
  })

  it('la plus récente des passées est citée', () => {
    const vieille = passee({ hash: 'a', tamponneeLe: '2026-11-01T00:00:00Z' })
    const recente = passee({ hash: 'b', tamponneeLe: '2026-12-01T00:00:00Z' })
    const d = doublonParNumero(ici(), [vieille, recente], [])
    expect(d?.ou === 'historique' && d.facture.hash).toBe('b')
  })

  it('une autre facture de la file, jamais elle-même', () => {
    const voisine = ici({ id: 'r2', hash: 'h-autre', nomFichier: 'copie.pdf' })
    expect(doublonParNumero(ici(), [], [ici(), voisine])).toEqual({
      ou: 'file',
      nomFichier: 'copie.pdf',
    })
    expect(doublonParNumero(ici(), [], [ici()])).toBeNull()
    // Même PDF déposé deux fois : c'est le doublon par empreinte qui le dit.
    expect(
      doublonParNumero(ici(), [], [ici({ id: 'r2', nomFichier: 'x.pdf' })]),
    ).toBeNull()
  })

  it('l’historique passe avant la file', () => {
    const voisine = ici({ id: 'r2', hash: 'h-autre' })
    expect(doublonParNumero(ici(), [passee()], [voisine])?.ou).toBe(
      'historique',
    )
  })
})

describe('phraseDoublonNumero', () => {
  it('dit le numéro, le fournisseur, la date et le fichier', () => {
    expect(
      phraseDoublonNumero(
        { ou: 'historique', facture: passee() },
        'FA0042',
        ' Boulangerie ',
      ),
    ).toBe(
      'Une facture n° FA0042 de Boulangerie a déjà été tamponnée le 10/12/2026 (Facture FA-0042.pdf). Vérifiez que ce n’est pas un doublon avant de tamponner.',
    )
    expect(
      phraseDoublonNumero(
        { ou: 'file', nomFichier: 'copie.pdf' },
        'FA0042',
        '',
      ),
    ).toBe(
      'La facture n° FA0042 est aussi dans la file (copie.pdf). Vérifiez que ce n’est pas la même avant de tamponner.',
    )
  })

  it('en tête des messages, sans masquer la suite, et plus après le tampon', () => {
    const r = {
      id: 'r1',
      status: 'ready',
      learned: false,
      supplierName: '',
      codes: [],
      comptes: {},
      previews: [],
      invoiceDate: '',
    } as unknown as InvoiceRecord
    const n = invoiceNotices(r, 'Déjà tamponnée.')
    expect(n[0]).toEqual({
      id: 'doublon-numero',
      tone: 'warn',
      text: 'Déjà tamponnée.',
    })
    expect(n.length).toBeGreaterThan(1)
    expect(
      invoiceNotices({ ...r, learned: true }, 'Déjà tamponnée.').map(
        (x) => x.id,
      ),
    ).not.toContain('doublon-numero')
  })
})
