import { describe, expect, it } from 'vitest'

import {
  emetteurNouveau,
  geste,
  raisonBlocageTampon,
  suivanteATamponner,
} from '#/lib/facturation/atelier.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

const unCompte = () => ['606300']
const deuxComptes = () => ['606300', '615200']

const imput = (o: Partial<InvoiceRecord> = {}) => ({
  supplierName: 'Legallais',
  siren: undefined,
  codes: ['FMMATTECHo'],
  comptes: {},
  montants: { FMMATTECHo: '120,00' },
  // En-tête complet (`entete.ts`) : il ne bloque pas ces cas.
  numeroFacture: 'F-1',
  invoiceDate: '2026-12-10',
  totalHt: '120,00',
  totalTtc: '144,00',
  ...o,
})

describe('raisonBlocageTampon', () => {
  it('rien ne bloque une facture complète', () => {
    expect(raisonBlocageTampon(imput(), unCompte)).toBeNull()
  })
  it('refuse sans émetteur, même avec un SIREN lu', () => {
    expect(raisonBlocageTampon(imput({ supplierName: '  ' }), unCompte)).toBe(
      "Indiquez l'émetteur de la facture.",
    )
    expect(
      raisonBlocageTampon(
        imput({ supplierName: '', siren: '880108501' }),
        unCompte,
      ),
    ).toBe("Indiquez l'émetteur de la facture.")
  })
  it('refuse un nom trop court', () => {
    expect(raisonBlocageTampon(imput({ supplierName: 'A' }), unCompte)).toBe(
      "Le nom de l'émetteur est trop court.",
    )
  })
  it("l'émetteur passe avant les imputations", () => {
    expect(
      raisonBlocageTampon(imput({ supplierName: '', codes: [] }), unCompte),
    ).toBe("Indiquez l'émetteur de la facture.")
  })
  it('refuse sans imputation, puis sans compte choisi', () => {
    expect(raisonBlocageTampon(imput({ codes: [] }), unCompte)).toBe(
      'Choisissez au moins une imputation.',
    )
    expect(raisonBlocageTampon(imput(), deuxComptes)).toBe(
      'Choisissez le compte de chaque imputation.',
    )
    expect(
      raisonBlocageTampon(
        imput({ comptes: { FMMATTECHo: '615200' } }),
        deuxComptes,
      ),
    ).toBeNull()
  })
})

describe('raisonBlocageTampon : montant obligatoire', () => {
  const MSG = 'Indiquez le montant de chaque imputation.'
  it('refuse une imputation sans montant, après émetteur, imputation et compte', () => {
    expect(raisonBlocageTampon(imput({ montants: {} }), unCompte)).toBe(MSG)
    expect(
      raisonBlocageTampon(imput({ montants: {}, supplierName: '' }), unCompte),
    ).toBe("Indiquez l'émetteur de la facture.")
    expect(raisonBlocageTampon(imput({ montants: {} }), deuxComptes)).toBe(
      'Choisissez le compte de chaque imputation.',
    )
  })
  it('une saisie illisible bloque', () => {
    expect(
      raisonBlocageTampon(
        imput({ montants: { FMMATTECHo: '12,5,0' } }),
        unCompte,
      ),
    ).toBe(MSG)
    expect(
      raisonBlocageTampon(imput({ montants: { FMMATTECHo: '  ' } }), unCompte),
    ).toBe(MSG)
  })
  it('accepte 0, un avoir négatif et une addition (D5)', () => {
    for (const m of ['0', '-45,50', '120 + 45,50'])
      expect(
        raisonBlocageTampon(imput({ montants: { FMMATTECHo: m } }), unCompte),
      ).toBeNull()
  })
  it('chaque imputation doit avoir le sien', () => {
    const codes = ['FMMATTECHo', 'FMENTRo']
    expect(
      raisonBlocageTampon(
        imput({ codes, montants: { FMMATTECHo: '10' } }),
        unCompte,
      ),
    ).toBe(MSG)
    expect(
      raisonBlocageTampon(
        imput({ codes, montants: { FMMATTECHo: '10', FMENTRo: '5' } }),
        unCompte,
      ),
    ).toBeNull()
  })
  it('une seule imputation : le total HT lu suffit (D2), plusieurs : non', () => {
    const detection = {
      hints: { amount: '1 488,60', date: null, invoiceNumber: null },
      codes: [],
    } as unknown as InvoiceRecord['detection']
    const previews = [
      {
        dataUrl: '',
        width: 1,
        height: 1,
        montants: [
          {
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            valeur: 1240.5,
            texte: '1 240,50',
            designation: {
              texte: 'Total HT',
              mots: {},
              boite: { x: 0, y: 0, w: 1, h: 1 },
              claire: true,
            },
          },
        ],
      },
    ]
    // Le total du texte (souvent le TTC) ne suffit plus : il faut un total HT désigné.
    expect(
      raisonBlocageTampon(imput({ montants: {}, detection }), unCompte),
    ).toBe(MSG)
    expect(
      raisonBlocageTampon(imput({ montants: {}, previews }), unCompte),
    ).toBeNull()
    expect(
      raisonBlocageTampon(
        imput({ codes: ['FMMATTECHo', 'FMENTRo'], montants: {}, previews }),
        unCompte,
      ),
    ).toBe(MSG)
    // Une saisie effacée n'est pas re-remplie : la personne l'a vidée.
    expect(
      raisonBlocageTampon(
        imput({ montants: { FMMATTECHo: '' }, previews }),
        unCompte,
      ),
    ).toBe(MSG)
  })
})

describe('emetteurNouveau', () => {
  const issuers = [
    { name: 'legallais', display: 'Legallais', count: 10 },
    { name: 'siren:880108501', display: 'Eurofins', count: 2 },
  ]
  it('un nom connu, en casse ou accents différents, n’est pas nouveau', () => {
    expect(emetteurNouveau({ supplierName: 'LEGALLAIS' }, issuers)).toBe(false)
    expect(emetteurNouveau({ supplierName: 'Eurofins' }, issuers)).toBe(false)
  })
  it('un SIREN connu suffit', () => {
    expect(
      emetteurNouveau(
        { supplierName: 'Eurofins Hygiène', siren: '880108501' },
        issuers,
      ),
    ).toBe(false)
  })
  it('une faute de frappe est dite nouvelle', () => {
    expect(emetteurNouveau({ supplierName: 'Legalais' }, issuers)).toBe(true)
  })
  it('vide ou trop court : rien à dire', () => {
    expect(emetteurNouveau({ supplierName: '' }, issuers)).toBe(false)
    expect(emetteurNouveau({ supplierName: 'A' }, issuers)).toBe(false)
  })
})

describe('suivanteATamponner', () => {
  const f = (id: string, o: Partial<InvoiceRecord> = {}) =>
    ({ id, status: 'ready', ...o }) as InvoiceRecord
  it('prend la suivante dans la file', () => {
    expect(suivanteATamponner([f('a'), f('b'), f('c')], 'a')).toBe('b')
  })
  it('saute les tamponnées et les erreurs, revient au début', () => {
    const file = [
      f('a'),
      f('b', { stamped: true }),
      f('c', { status: 'error' }),
      f('d'),
    ]
    expect(suivanteATamponner(file, 'a')).toBe('d')
    expect(suivanteATamponner(file, 'd')).toBe('a')
  })
  it('garde une facture encore en lecture', () => {
    expect(
      suivanteATamponner([f('a'), f('b', { status: 'processing' })], 'a'),
    ).toBe('b')
  })
  it("rend null quand il n'en reste pas d'autre", () => {
    expect(suivanteATamponner([f('a'), f('b', { stamped: true })], 'a')).toBe(
      null,
    )
    expect(suivanteATamponner([], null)).toBe(null)
  })
})

describe('geste du bouton principal', () => {
  const pdf = new Uint8Array([1])
  it('à tamponner tant que la facture ne l’est pas', () => {
    expect(geste({ learned: false })).toBe('tamponner')
  })
  it('tamponnée et apprise : seulement télécharger', () => {
    expect(geste({ stamped: true, learned: true, pdfTamponne: pdf })).toBe(
      'telecharger',
    )
  })
  it('apprentissage annulé : de nouveau à tamponner', () => {
    expect(geste({ stamped: false, learned: false })).toBe('tamponner')
  })
  it('apprentissage en échec : le tampon reste proposé pour réessayer', () => {
    expect(geste({ stamped: true, learned: false, pdfTamponne: pdf })).toBe(
      'tamponner',
    )
  })
  it('sans PDF gardé, rien à télécharger : tamponner', () => {
    expect(geste({ stamped: true, learned: true })).toBe('tamponner')
  })
})

describe('facture désapprise ailleurs', () => {
  it('redevient à tamponner : plus de « Validé » ni de PDF gardé', async () => {
    const { facturationStore, rouvrirFacturesDuHash } =
      await import('#/lib/facturation/store.ts')
    const avant = facturationStore.state.records
    facturationStore.setState((s) => ({
      ...s,
      records: [
        {
          id: 'a',
          hash: 'h1',
          stamped: true,
          learned: true,
          pdfTamponne: new Uint8Array([1]),
        },
        { id: 'b', hash: 'h2', stamped: true, learned: true },
      ] as never,
    }))
    rouvrirFacturesDuHash('h1')
    const [a, b] = facturationStore.state.records
    expect(geste(a)).toBe('tamponner')
    expect(a.stamped).toBe(false)
    expect(a.pdfTamponne).toBeUndefined()
    expect(b.stamped).toBe(true)
    facturationStore.setState((s) => ({ ...s, records: avant }))
  })
})
