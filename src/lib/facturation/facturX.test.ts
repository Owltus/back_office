import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'

import {
  choisirPieceXml,
  decoderXml,
  estAvoir,
  lireFactureXml,
} from '#/lib/facturation/facturX.ts'
import { lireFacturXPdf } from '#/lib/facturation/facturXPdf.ts'
import { retirerTampon } from '#/lib/facturation/sansTampon.ts'
import { buildStampedPdf } from '#/lib/facturation/stamp.ts'
import type { StampData } from '#/lib/facturation/types.ts'

/** Facture CII fictive, forme EN 16931 (comme les vraies : préfixes rsm/ram/udt). */
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>FA-2026-0042</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261210</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedTradeProduct><ram:Name>Pain &amp; viennoiseries</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>40.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedTradeProduct><ram:Name>Livraison</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>12.50</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:GlobalID schemeID="0009">12345678900015</ram:GlobalID>
        <ram:Name>BOULANGERIE EXEMPLE</ram:Name>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>HOTEL EXEMPLE</ram:Name>
        <ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">999999999</ram:ID></ram:SpecifiedLegalOrganization>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>52.50</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>52.50</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">5.25</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>57.75</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>57.75</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>0.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`

describe('lireFactureXml', () => {
  it('lit numéro, date, totaux, vendeur et lignes', () => {
    const f = lireFactureXml(XML)!
    expect(f.numero).toBe('FA-2026-0042')
    expect(f.date).toBe('2026-12-10')
    expect(f.type).toBe('380')
    expect(f.ht).toBe(52.5)
    expect(f.tva).toBe(5.25)
    // Le TTC est le total de la facture, jamais le reste à payer (0 ici).
    expect(f.ttc).toBe(57.75)
    expect(f.aPayer).toBe(0)
    expect(f.vendeur).toEqual({
      nom: 'BOULANGERIE EXEMPLE',
      siren: '123456789',
    })
    expect(f.lignes).toEqual([
      { nom: 'Pain & viennoiseries', montant: 40 },
      { nom: 'Livraison', montant: 12.5 },
    ])
  })

  it("le SIREN de l'acheteur n'est jamais pris pour celui du vendeur", () => {
    const sansSiret = XML.replace(
      /<ram:GlobalID schemeID="0009">\d+<\/ram:GlobalID>/,
      '',
    )
    expect(lireFactureXml(sansSiret)!.vendeur.siren).toBeNull()
  })

  it('le SIREN légal (0002) passe avant le SIRET', () => {
    const legal = XML.replace(
      '<ram:Name>BOULANGERIE EXEMPLE</ram:Name>',
      '<ram:Name>BOULANGERIE EXEMPLE</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">111111111</ram:ID></ram:SpecifiedLegalOrganization>',
    )
    expect(lireFactureXml(legal)!.vendeur.siren).toBe('111111111')
  })

  it("une date au format ISO est lue, une date illisible ne l'est pas", () => {
    expect(lireFactureXml(XML.replace('20261210', '2026-12-10'))!.date).toBe(
      '2026-12-10',
    )
    expect(lireFactureXml(XML.replace('20261210', 'hier'))!.date).toBeNull()
  })

  it("rien si ce n'est pas une facture CII, ou sans numéro", () => {
    expect(lireFactureXml('<Invoice><ID>1</ID></Invoice>')).toBeNull()
    expect(
      lireFactureXml(XML.replace('<ram:ID>FA-2026-0042</ram:ID>', '')),
    ).toBeNull()
  })

  it('un avoir se reconnaît à son type', () => {
    expect(estAvoir('381')).toBe(true)
    expect(estAvoir('380')).toBe(false)
  })
})

describe('choisirPieceXml / decoderXml', () => {
  it('préfère factur-x.xml à tout autre XML', () => {
    expect(choisirPieceXml(['annexe.xml', 'factur-x.xml'])).toBe('factur-x.xml')
    expect(choisirPieceXml(['zugferd-invoice.xml', 'x.xml'])).toBe(
      'zugferd-invoice.xml',
    )
    expect(choisirPieceXml(['bon.pdf'])).toBeNull()
  })

  it("décode un XML en ISO-8859-1 d'après sa déclaration", () => {
    const octets = new Uint8Array([
      ...new TextEncoder().encode(
        '<?xml version="1.0" encoding="ISO-8859-1"?><a>',
      ),
      0xe9,
      ...new TextEncoder().encode('</a>'),
    ])
    expect(decoderXml(octets)).toContain('<a>é</a>')
  })
})

const STAMP: StampData = {
  codes: ['ZZALCoooo'],
  comptes: {},
  montants: { ZZALCoooo: 52.5 },
  invoiceDate: '2026-12-10',
  processedDate: '2026-12-17',
  scale: 1,
}

async function factureElectronique(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const f = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Facture FA-2026-0042', {
    x: 50,
    y: 780,
    size: 11,
    font: f,
  })
  await doc.attach(new TextEncoder().encode(XML), 'factur-x.xml', {
    mimeType: 'text/xml',
    description: 'Factur-X',
  })
  return doc.save()
}

describe('lireFacturXPdf', () => {
  it('lit la facture électronique jointe au PDF', async () => {
    const f = await lireFacturXPdf(await factureElectronique())
    expect(f?.numero).toBe('FA-2026-0042')
    expect(f?.ttc).toBe(57.75)
  })

  it('rien pour un PDF sans pièce jointe ou illisible', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    expect(await lireFacturXPdf(await doc.save())).toBeNull()
    expect(await lireFacturXPdf(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('le tampon garde le XML intact, et le retirer aussi', async () => {
    const origine = await factureElectronique()
    const tamponne = await buildStampedPdf(origine, STAMP, null, {
      depoli: null,
    })
    expect(await lireFacturXPdf(tamponne)).toEqual(
      await lireFacturXPdf(origine),
    )
    const net = await retirerTampon(tamponne)
    expect(net).not.toBeNull()
    expect(await lireFacturXPdf(net!)).toEqual(await lireFacturXPdf(origine))
  })
})
