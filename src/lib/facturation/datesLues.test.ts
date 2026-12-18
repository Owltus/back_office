import { describe, expect, it } from 'vitest'
import { datesDuTexte, datesLues } from '#/lib/facturation/datesLues.ts'

// Textes FICTIFS, sur le modèle des formats relevés sur les factures réelles
// du 20/12 (aucun nom réel).
describe('datesDuTexte : tous les formats', () => {
  const une = (t: string) => datesDuTexte(t).map((d) => d.date)
  it('chiffres', () => {
    expect(une('le 07/12/2026')).toEqual(['2026-12-07'])
    expect(une('du 7.3.26')).toEqual(['2026-03-07'])
    expect(une('du 09.12.2026')).toEqual(['2026-12-09'])
    expect(une('le 07-12-2026')).toEqual(['2026-12-07'])
    expect(une('2026-12-07')).toEqual(['2026-12-07'])
  })
  it('mois en lettres, français et anglais', () => {
    expect(une('07 juil. 2026')).toEqual(['2026-07-07'])
    expect(une('1er décembre 2026')).toEqual(['2026-12-01'])
    expect(une('06 août 2026')).toEqual(['2026-08-06'])
    expect(une('02 sept. 2026')).toEqual(['2026-09-02'])
    expect(une('15 févr. 2027')).toEqual(['2027-02-15'])
    expect(une('December 7, 2026')).toEqual(['2026-12-07'])
    expect(une('7 Dec 2026')).toEqual(['2026-12-07'])
  })
  it('une date dans un numéro n’en est pas une', () => {
    expect(une('Numéro LF-2026-12-07-1409270')).toEqual([])
    expect(une('lot 123/45/6789')).toEqual([])
  })
  it('une date impossible est ignorée', () => {
    expect(une('45/13/2026')).toEqual([])
    expect(une('31/02/2026')).toEqual([])
  })
})

describe('datesLues : émission et échéance d’après leur libellé', () => {
  it('libellés en toutes lettres', () => {
    expect(
      datesLues(
        'Facture Numéro LF-2026-07-07-1191857 Date d’émission 07 juil. 2026 Date d’échéance 06 août 2026',
      ),
    ).toEqual({ emission: '2026-07-07', echeance: '2026-08-06' })
  })
  it('la livraison et la commande sont écartées', () => {
    expect(
      datesLues(
        'Date Livr. 10/12/2026 Bon de Livr. 123 Date d’émission : 11/12/2026 Date d’échéance : 25/12/2026',
      ),
    ).toEqual({ emission: '2026-12-11', echeance: '2026-12-25' })
    expect(
      datesLues('No 701583 du 21/10/26 Commande No 228306 du 20/10/26'),
    ).toEqual({ emission: '2026-10-21', echeance: null })
  })
  it('une période est écartée', () => {
    expect(
      datesLues(
        'Période : Du 24/10/2026 au 22/11/2026 Date d’émission : 08/12/2026',
      ).emission,
    ).toBe('2026-12-08')
  })
  it('une facture citée dans un avoir ne passe pas devant sa date', () => {
    expect(
      datesLues(
        'Facture Commerciale : 2631301-918821 30/11/2026 Avoir Date d’émission : 14/12/2026 Date d’échéance : 31/12/2026',
      ),
    ).toEqual({ emission: '2026-12-14', echeance: '2026-12-31' })
  })
  it('ligne d’en-têtes puis ligne de valeurs', () => {
    expect(
      datesLues(
        'N° 8282950922 du 09.12.2026 Echéance Date base Règl. 08/01/2027 09/12/2026 VIRMNT',
      ),
    ).toEqual({ emission: '2026-12-09', echeance: '2027-01-08' })
  })
  it('« règlement au » est une échéance', () => {
    expect(
      datesLues('No 704821 du 28/10/26 HT 83,13 Reglement au 20/11/26 par LCR'),
    ).toEqual({ emission: '2026-10-28', echeance: '2026-11-20' })
  })
  it('échéance d’après les conditions écrites', () => {
    expect(datesLues('Date 30/11/2026 Payable à 30 jours').echeance).toBe(
      '2026-12-30',
    )
    expect(
      datesLues('Facture du 10/12/2026 Règlement à 45 jours fin de mois')
        .echeance,
    ).toBe('2027-01-31')
    expect(datesLues('Le 10/12/2026 Paiement à réception').echeance).toBe(
      '2026-12-10',
    )
  })
  it('une échéance avant l’émission est ignorée', () => {
    expect(
      datesLues('Date d’émission 10/12/2026 Date d’échéance 01/12/2026')
        .echeance,
    ).toBeNull()
  })
  it('sans libellé : la première date', () => {
    expect(datesLues('Nantes, 07/03/2026').emission).toBe('2026-03-07')
    expect(datesLues('aucune date')).toEqual({ emission: null, echeance: null })
  })
})
