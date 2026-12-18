import { describe, expect, it } from 'vitest'

import {
  ecartAuTotalHt,
  euroPropre,
  saisieEuros,
  sourceChamp,
  enteteAEnregistrer,
  enteteAuDepot,
  enteteDepuisXml,
  enteteLu,
  enteteManquant,
  numeroDuMot,
  numeroLu,
  raisonEntete,
  totalTtcLu,
} from '#/lib/facturation/entete.ts'
import type { FactureXml } from '#/lib/facturation/facturX.ts'
import { raisonBlocageTampon } from '#/lib/facturation/atelier.ts'
import type { PagePreview } from '#/lib/facturation/types.ts'

const zone = (valeur: number, texte: string) =>
  ({ valeur, designation: { texte, claire: true } }) as never

const page = (montants: unknown[]) => ({ montants }) as unknown as PagePreview

const XML: FactureXml = {
  numero: 'FA-42',
  date: '2026-12-10',
  type: '380',
  ht: 52.5,
  tva: 5.25,
  ttc: 57.75,
  aPayer: 0,
  vendeur: { nom: 'EXEMPLE', siren: null },
  lignes: [],
}

const COMPLET = {
  numeroFacture: 'FA-42',
  invoiceDate: '2026-12-10',
  totalHt: '52,50',
  totalTtc: '57,75',
}

describe('lecture de l’en-tête', () => {
  it('le XML fait foi, avec le TTC total (jamais le reste à payer)', () => {
    expect(enteteDepuisXml(XML)).toEqual({
      numeroFacture: 'FA-42',
      invoiceDate: '2026-12-10',
      dateEcheance: '',
      totalHt: '52,50',
      totalTtc: '57,75',
      enteteXmlOrigine: {
        numeroFacture: 'FA-42',
        invoiceDate: '2026-12-10',
        totalHt: '52,50',
        totalTtc: '57,75',
      },
      avoir: false,
    })
    expect(enteteDepuisXml({ ...XML, type: '381' }).avoir).toBe(true)
  })

  it('sans XML : numéro, totaux HT et TTC lus sur la page', () => {
    const r = {
      text: 'BOULANGERIE\nFacture n° 01051068 du 10/12/2026',
      previews: [
        page([
          zone(305.88, 'Total lignes'),
          zone(309.38, 'Total HT'),
          zone(326.9, 'Total TTC'),
          zone(17.52, 'TVA 5,5 %'),
        ]),
      ],
    }
    expect(enteteLu(r)).toEqual({
      numeroFacture: '01051068',
      invoiceDate: '2026-12-10',
      dateEcheance: '',
      totalHt: '309,38',
      totalTtc: '326,90',
      enteteXmlOrigine: null,
      avoir: false,
    })
  })

  it('un TTC exige « total » ou « net » : « prix TTC » d’une ligne ne compte pas', () => {
    expect(
      totalTtcLu({ previews: [page([zone(4.2, 'Prix unitaire TTC')])] }),
    ).toBeNull()
    expect(
      totalTtcLu({ previews: [page([zone(12, 'Net à payer TTC')])] }),
    ).toBe(12)
  })

  it('sans « TTC » sur la page, le net à payer est le total TTC', () => {
    // Relevé sur des factures réelles : « Montant HT · TVA · Net à payer ».
    expect(
      totalTtcLu({
        previews: [
          page([
            zone(322.51, 'Total AUTRES'),
            zone(340.25, 'Montant HT TVA Montant TVA Net à payer :'),
          ]),
        ],
      }),
    ).toBe(340.25)
    // Un vrai « Total TTC » passe toujours avant.
    expect(
      totalTtcLu({
        previews: [page([zone(100, 'Total TTC'), zone(60, 'Net à payer')])],
      }),
    ).toBe(100)
  })

  it('le net à payer n’est jamais le total HT', () => {
    expect(
      enteteLu({
        text: '',
        previews: [
          page([zone(340.25, 'Montant HT TVA Montant TVA Net à payer :')]),
        ],
      }).totalHt,
    ).toBe('')
  })

  it('un mot cliqué devient un numéro propre', () => {
    expect(numeroDuMot('2631301-23221')).toBe('2631301-23221')
    expect(numeroDuMot('n°FA-12 :')).toBe('FA-12')
    expect(numeroDuMot('(LF-1425406).')).toBe('LF-1425406')
    expect(numeroDuMot('  INV/4250  ')).toBe('INV/4250')
  })

  it('un numéro porte un chiffre', () => {
    expect(numeroLu('Facture N° FA2026575')).toBe('FA2026575')
    expect(numeroLu('Invoice INV-4250')).toBe('INV-4250')
    expect(numeroLu('N° de facture : 2631301-23221.')).toBe('2631301-23221')
    expect(numeroLu('Facture Date Client')).toBeNull()
    expect(numeroLu('')).toBeNull()
  })

  it('au dépôt : le dernier passage au tampon, puis le XML, puis la page', () => {
    const lu = enteteLu({ text: '', previews: [] })
    const passe = {
      numero: 'CORRIGE',
      date: '2026-12-11',
      ht: 50,
      ttc: 55,
      xml: false,
    }
    expect(enteteAuDepot(passe, XML, lu).numeroFacture).toBe('CORRIGE')
    expect(enteteAuDepot(null, XML, lu).numeroFacture).toBe('FA-42')
    expect(enteteAuDepot(null, null, lu)).toBe(lu)
  })

  it('l’échéance : la page sans XML, le XML sinon, et elle se complète', () => {
    const lu = enteteLu({
      text: 'Date d’émission 07 déc. 2026 Date d’échéance 06 janv. 2027',
      previews: [],
    })
    expect(lu.invoiceDate).toBe('2026-12-07')
    expect(lu.dateEcheance).toBe('2027-01-06')
    const xml = { ...XML, echeance: '2027-01-15' }
    expect(enteteAuDepot(null, xml, lu).dateEcheance).toBe('2027-01-15')
    // Un XML sans échéance : celle de la page.
    expect(enteteAuDepot(null, XML, lu).dateEcheance).toBe('2027-01-06')
    const passe = { numero: 'A', date: '2026-12-07', ht: 1, ttc: 1, xml: false }
    expect(
      enteteAuDepot({ ...passe, echeance: '2027-02-01' }, xml, lu).dateEcheance,
    ).toBe('2027-02-01')
    expect(enteteAuDepot(passe, null, lu).dateEcheance).toBe('2027-01-06')
  })

  it('l’échéance part avec l’en-tête, jamais obligatoire', () => {
    const r = {
      numeroFacture: 'A',
      invoiceDate: '2026-12-07',
      totalHt: '1,00',
      totalTtc: '1,20',
    }
    expect(enteteAEnregistrer(r)?.echeance).toBeUndefined()
    expect(
      enteteAEnregistrer({ ...r, dateEcheance: '2027-01-06' })?.echeance,
    ).toBe('2027-01-06')
  })
})

describe('en-tête obligatoire', () => {
  it('dit ce qui manque, dans l’ordre de l’écran', () => {
    expect(enteteManquant(COMPLET)).toEqual([])
    expect(
      raisonEntete({ invoiceDate: '', numeroFacture: ' ', totalHt: 'x' }),
    ).toBe(
      'Indiquez le numéro, la date, le total HT et le total TTC de la facture.',
    )
    expect(raisonEntete({ ...COMPLET, totalTtc: '' })).toBe(
      'Indiquez le total TTC de la facture.',
    )
    expect(raisonEntete({ ...COMPLET, invoiceDate: '10/12/2026' })).toBe(
      'Indiquez la date de la facture.',
    )
  })

  it('bloque le tampon, en dernier', () => {
    const r = {
      supplierName: 'Boulangerie',
      codes: ['ZZALCoooo'],
      comptes: { ZZALCoooo: '601' },
      montants: { ZZALCoooo: '52,50' },
    }
    expect(raisonBlocageTampon(r, () => ['601'])).toBe(
      'Indiquez le numéro, la date, le total HT et le total TTC de la facture.',
    )
    expect(raisonBlocageTampon({ ...r, ...COMPLET }, () => ['601'])).toBeNull()
    // Un manque plus haut passe devant.
    expect(
      raisonBlocageTampon({ ...r, codes: [], ...COMPLET }, () => ['601']),
    ).toBe('Choisissez au moins une imputation.')
  })

  it('part en base seulement complet', () => {
    expect(
      enteteAEnregistrer({ ...COMPLET, numeroFacture: ' FA-42 ' }),
    ).toEqual({
      numero: 'FA-42',
      date: '2026-12-10',
      ht: 52.5,
      ttc: 57.75,
      xml: false,
    })
    expect(enteteAEnregistrer({ ...COMPLET, totalHt: '' })).toBeNull()
  })
})

describe('écart au total HT', () => {
  it('dit ce qui manque ou ce qui est en trop, au centime', () => {
    const r = { ...COMPLET, codes: ['A', 'B'] }
    expect(ecartAuTotalHt(r, { A: '40', B: '12,50' })).toBeNull()
    expect(ecartAuTotalHt(r, { A: '40', B: '10' })).toBe(2.5)
    expect(ecartAuTotalHt(r, { A: '40', B: '13' })).toBe(-0.5)
  })

  it('rien tant qu’un montant ou le total manque', () => {
    const r = { ...COMPLET, codes: ['A', 'B'] }
    expect(ecartAuTotalHt(r, { A: '40' })).toBeNull()
    expect(ecartAuTotalHt({ ...r, totalHt: '' }, { A: '1', B: '2' })).toBeNull()
    expect(ecartAuTotalHt({ ...r, codes: [] }, {})).toBeNull()
  })
})

describe('saisie des totaux en euros', () => {
  it('ne garde que chiffres, une virgule et deux décimales', () => {
    expect(saisieEuros('309,38')).toBe('309,38')
    expect(saisieEuros('309.38')).toBe('309,38')
    expect(saisieEuros('abc12x3,4€')).toBe('123,4')
    expect(saisieEuros('12,345')).toBe('12,34')
    expect(saisieEuros('1,2,3')).toBe('1,23')
    expect(saisieEuros('1 234,50 €')).toBe('1234,50')
    expect(saisieEuros('120 + 45')).toBe('12045')
    expect(saisieEuros('-15,5')).toBe('-15,5')
    expect(saisieEuros('1-5')).toBe('15')
    expect(saisieEuros('lettres')).toBe('')
    expect(saisieEuros(',5')).toBe(',5')
  })

  it('mis au propre en sortant du champ', () => {
    expect(euroPropre('309,4')).toBe('309,40')
    expect(euroPropre('12')).toBe('12,00')
    expect(euroPropre(',5')).toBe('0,50')
    expect(euroPropre('')).toBe('')
    expect(euroPropre('-')).toBe('-')
  })
})

describe('valeurs du XML', () => {
  const origine = {
    numeroFacture: 'FA-42',
    invoiceDate: '2026-12-10',
    totalHt: '52,50',
    totalTtc: '57,75',
  }
  it('une case retouchée n’est plus celle du XML ; « 52,5 » l’est encore', () => {
    const r = { ...origine, enteteXmlOrigine: origine }
    expect(sourceChamp(r, 'totalHt')).toBe('xml')
    expect(sourceChamp({ ...r, totalHt: '52,5' }, 'totalHt')).toBe('xml')
    expect(sourceChamp({ ...r, totalHt: '50' }, 'totalHt')).toBe('modifie')
    expect(
      sourceChamp({ ...origine, enteteXmlOrigine: null }, 'totalHt'),
    ).toBeNull()
  })
  it('enregistré « lu dans le XML » seulement si les quatre le sont', () => {
    const r = { ...origine, enteteXmlOrigine: origine }
    expect(enteteAEnregistrer(r)?.xml).toBe(true)
    expect(enteteAEnregistrer({ ...r, totalTtc: '58' })?.xml).toBe(false)
    expect(enteteAEnregistrer({ ...r, enteteXmlOrigine: null })?.xml).toBe(
      false,
    )
  })
})
