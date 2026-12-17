import { describe, expect, it } from 'vitest'

import {
  ecartAuTotalHt,
  enteteAEnregistrer,
  enteteAuDepot,
  enteteDepuisXml,
  enteteLu,
  enteteManquant,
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
      totalHt: '52,50',
      totalTtc: '57,75',
      enteteXml: true,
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
    expect(enteteLu(r, '2026-12-10')).toEqual({
      numeroFacture: '01051068',
      invoiceDate: '2026-12-10',
      totalHt: '309,38',
      totalTtc: '326,90',
      enteteXml: false,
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

  it('un numéro porte un chiffre', () => {
    expect(numeroLu('Facture N° FA2026575')).toBe('FA2026575')
    expect(numeroLu('Invoice INV-4250')).toBe('INV-4250')
    expect(numeroLu('N° de facture : 2631301-23221.')).toBe('2631301-23221')
    expect(numeroLu('Facture Date Client')).toBeNull()
    expect(numeroLu('')).toBeNull()
  })

  it('au dépôt : le dernier passage au tampon, puis le XML, puis la page', () => {
    const lu = enteteLu({ text: '', previews: [] }, null)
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
