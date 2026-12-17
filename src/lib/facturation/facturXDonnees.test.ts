import { describe, expect, it } from 'vitest'

import {
  arbreXml,
  lireDonneesFacture,
  VERSION_DONNEES,
  xmlAGarder,
} from '#/lib/facturation/facturXDonnees.ts'

/** Facture CII fictive, forme EXTENDED (préfixes rsm/ram/udt). */
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:rsm" xmlns:ram="urn:ram" xmlns:udt="urn:udt">
 <rsm:ExchangedDocumentContext>
  <ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>B1</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>
  <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
 </rsm:ExchangedDocumentContext>
 <rsm:ExchangedDocument>
  <ram:ID>FA-42</ram:ID><ram:TypeCode>381</ram:TypeCode>
  <ram:IssueDateTime><udt:DateTimeString format="102">20261210</udt:DateTimeString></ram:IssueDateTime>
  <ram:IncludedNote><ram:Content>Pénalités &amp; frais</ram:Content><ram:SubjectCode>PMD</ram:SubjectCode></ram:IncludedNote>
 </rsm:ExchangedDocument>
 <rsm:SupplyChainTradeTransaction>
  <ram:IncludedSupplyChainTradeLineItem>
   <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
   <ram:SpecifiedTradeProduct>
    <ram:GlobalID schemeID="0160">3000000000001</ram:GlobalID>
    <ram:SellerAssignedID>A1</ram:SellerAssignedID>
    <ram:Name>Pain</ram:Name><ram:Description>Pain de campagne</ram:Description>
    <ram:ApplicableProductCharacteristic><ram:Description>DLUO</ram:Description><ram:Value>20270101</ram:Value></ram:ApplicableProductCharacteristic>
   </ram:SpecifiedTradeProduct>
   <ram:SpecifiedLineTradeAgreement>
    <ram:GrossPriceProductTradePrice><ram:ChargeAmount>2.50</ram:ChargeAmount></ram:GrossPriceProductTradePrice>
    <ram:NetPriceProductTradePrice><ram:ChargeAmount>2.00</ram:ChargeAmount><ram:BasisQuantity unitCode="C62">1</ram:BasisQuantity></ram:NetPriceProductTradePrice>
   </ram:SpecifiedLineTradeAgreement>
   <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">20</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
   <ram:SpecifiedLineTradeSettlement>
    <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>5.5</ram:RateApplicablePercent></ram:ApplicableTradeTax>
    <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>40.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
   </ram:SpecifiedLineTradeSettlement>
  </ram:IncludedSupplyChainTradeLineItem>
  <ram:ApplicableHeaderTradeAgreement>
   <ram:BuyerReference>NA</ram:BuyerReference>
   <ram:SellerTradeParty>
    <ram:GlobalID schemeID="0009">12345678900015</ram:GlobalID>
    <ram:Name>BOULANGERIE EXEMPLE</ram:Name>
    <ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">123456789</ram:ID><ram:TradingBusinessName>Boulangerie</ram:TradingBusinessName></ram:SpecifiedLegalOrganization>
    <ram:DefinedTradeContact><ram:PersonName>Service client</ram:PersonName><ram:EmailURIUniversalCommunication><ram:URIID>contact@exemple.test</ram:URIID></ram:EmailURIUniversalCommunication></ram:DefinedTradeContact>
    <ram:PostalTradeAddress><ram:PostcodeCode>44000</ram:PostcodeCode><ram:LineOne>1 rue Exemple</ram:LineOne><ram:CityName>NANTES</ram:CityName><ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>
    <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">FR00123456789</ram:ID></ram:SpecifiedTaxRegistration>
   </ram:SellerTradeParty>
   <ram:BuyerTradeParty><ram:Name>HOTEL EXEMPLE</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">999999999</ram:ID></ram:SpecifiedLegalOrganization></ram:BuyerTradeParty>
   <ram:SellerOrderReferencedDocument><ram:IssuerAssignedID>CMD-7</ram:IssuerAssignedID></ram:SellerOrderReferencedDocument>
   <ram:AdditionalReferencedDocument><ram:IssuerAssignedID>copie.pdf</ram:IssuerAssignedID><ram:TypeCode>916</ram:TypeCode><ram:AttachmentBinaryObject mimeCode="application/pdf" filename="copie.pdf">JVBERi0xLjQK</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>
  </ram:ApplicableHeaderTradeAgreement>
  <ram:ApplicableHeaderTradeDelivery>
   <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">20261209</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>
   <ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>BL-9</ram:IssuerAssignedID></ram:DespatchAdviceReferencedDocument>
   <ram:ReceivingAdviceReferencedDocument><ram:IssuerAssignedID>N/A</ram:IssuerAssignedID></ram:ReceivingAdviceReferencedDocument>
  </ram:ApplicableHeaderTradeDelivery>
  <ram:ApplicableHeaderTradeSettlement>
   <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
   <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>30</ram:TypeCode><ram:Information>Virement</ram:Information>
    <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>FR7600000000000000000000000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
    <ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>EXEMFRPP</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>
   </ram:SpecifiedTradeSettlementPaymentMeans>
   <ram:ApplicableTradeTax><ram:CalculatedAmount>2.20</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>40.00</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>5.5</ram:RateApplicablePercent></ram:ApplicableTradeTax>
   <ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">20261101</udt:DateTimeString></ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">20261130</udt:DateTimeString></ram:EndDateTime></ram:BillingSpecifiedPeriod>
   <ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>true</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>3.50</ram:ActualAmount><ram:Reason>Livraison</ram:Reason></ram:SpecifiedTradeAllowanceCharge>
   <ram:SpecifiedTradePaymentTerms><ram:Description>15 jours net</ram:Description><ram:DueDateDateTime><udt:DateTimeString format="102">20261225</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
   <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    <ram:LineTotalAmount>40.00</ram:LineTotalAmount><ram:ChargeTotalAmount>3.50</ram:ChargeTotalAmount>
    <ram:TaxBasisTotalAmount>43.50</ram:TaxBasisTotalAmount>
    <ram:TaxTotalAmount currencyID="USD">9.99</ram:TaxTotalAmount>
    <ram:TaxTotalAmount currencyID="EUR">2.39</ram:TaxTotalAmount>
    <ram:GrandTotalAmount>45.89</ram:GrandTotalAmount><ram:TotalPrepaidAmount>45.89</ram:TotalPrepaidAmount><ram:DuePayableAmount>0.00</ram:DuePayableAmount>
   </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
  </ram:ApplicableHeaderTradeSettlement>
 </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`

describe('lireDonneesFacture', () => {
  const d = lireDonneesFacture(XML)!

  it('document, profil et notes', () => {
    expect(d.version).toBe(VERSION_DONNEES)
    expect(d.profil).toBe('urn:cen.eu:en16931:2017')
    expect(d.processus).toBe('B1')
    expect(d.document).toMatchObject({
      numero: 'FA-42',
      type: '381',
      date: '2026-12-10',
    })
    expect(d.document.notes).toEqual([
      { texte: 'Pénalités & frais', sujet: 'PMD' },
    ])
  })

  it('vendeur complet, jamais confondu avec l’acheteur', () => {
    expect(d.vendeur).toMatchObject({
      nom: 'BOULANGERIE EXEMPLE',
      nomCommercial: 'Boulangerie',
      siren: '123456789',
      siret: '12345678900015',
      tva: 'FR00123456789',
      adresse: {
        lignes: ['1 rue Exemple'],
        codePostal: '44000',
        ville: 'NANTES',
        pays: 'FR',
        region: null,
      },
      contact: {
        nom: 'Service client',
        service: null,
        telephone: null,
        email: 'contact@exemple.test',
      },
    })
    expect(d.acheteur?.siren).toBe('999999999')
  })

  it('références : « N/A » ignoré, pièce jointe signalée', () => {
    expect(d.references.map((r) => `${r.sorte}:${r.numero}`)).toEqual([
      'commande du vendeur:CMD-7',
      'document joint:copie.pdf',
      'bon de livraison:BL-9',
    ])
    expect(d.references[1].pieceJointe).toBe(true)
    expect(d.referenceAcheteur).toBe('NA')
  })

  it('paiement, échéance, période, livraison', () => {
    expect(d.paiement.moyens).toEqual([
      {
        code: '30',
        libelle: 'Virement',
        iban: 'FR7600000000000000000000000',
        titulaire: null,
        bic: 'EXEMFRPP',
        ibanPayeur: null,
        carte: null,
      },
    ])
    expect(d.paiement.echeance).toBe('2026-12-25')
    expect(d.paiement.conditions).toEqual(['15 jours net'])
    expect(d.periode).toEqual({ debut: '2026-11-01', fin: '2026-11-30' })
    expect(d.livraison.date).toBe('2026-12-09')
  })

  it('TVA, frais et totaux (TVA dans la devise de la facture)', () => {
    expect(d.tva).toEqual([
      {
        categorie: 'S',
        taux: 5.5,
        base: 40,
        montant: 2.2,
        exoneration: null,
        exonerationCode: null,
        exigibilite: null,
      },
    ])
    expect(d.remisesEtFrais[0]).toMatchObject({
      frais: true,
      montant: 3.5,
      motif: 'Livraison',
    })
    expect(d.totaux).toEqual({
      lignes: 40,
      frais: 3.5,
      remises: null,
      ht: 43.5,
      tva: 2.39,
      ttc: 45.89,
      acompte: 45.89,
      arrondi: null,
      aPayer: 0,
    })
  })

  it('lignes : produit, quantité, prix, TVA', () => {
    expect(d.lignes).toHaveLength(1)
    expect(d.lignes[0]).toMatchObject({
      numero: '1',
      produit: {
        nom: 'Pain',
        description: 'Pain de campagne',
        codeVendeur: 'A1',
        gtin: { valeur: '3000000000001', schema: '0160' },
        caracteristiques: [{ nom: 'DLUO', valeur: '20270101' }],
      },
      quantite: { valeur: 20, unite: 'C62' },
      prixNet: 2,
      prixNetPour: { valeur: 1, unite: 'C62' },
      prixBrut: 2.5,
      montantHt: 40,
      tvaTaux: 5.5,
      tvaCategorie: 'S',
    })
  })

  it('rien si ce n’est pas une facture CII', () => {
    expect(lireDonneesFacture('<Invoice/>')).toBeNull()
    expect(lireDonneesFacture('')).toBeNull()
  })

  it('JSON pur : il survit à un aller-retour', () => {
    expect(JSON.parse(JSON.stringify(d))).toEqual(d)
  })
})

describe('arbreXml', () => {
  it('tolère commentaires, CDATA, balises orphelines', () => {
    const a = arbreXml(
      '<?xml?><!-- x --><a:R><b>1<![CDATA[<2>]]></b><c/><d></a:R>',
    )!
    expect(a.nom).toBe('R')
    expect(a.enfants.map((e) => e.nom)).toEqual(['b', 'c', 'd'])
    expect(a.enfants[0].texte).toBe('1<2>')
  })
})

describe('xmlAGarder', () => {
  it('vide les pièces jointes en base64, garde la balise et le reste', () => {
    const g = xmlAGarder(XML)
    expect(g).not.toContain('JVBERi0xLjQK')
    expect(g).toContain('filename="copie.pdf"></ram:AttachmentBinaryObject>')
    expect(lireDonneesFacture(g)).toEqual({
      ...lireDonneesFacture(XML),
    })
    expect(xmlAGarder('<a>b</a>')).toBe('<a>b</a>')
  })
})
