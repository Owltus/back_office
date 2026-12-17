/*
 * DONNÉES COMPLÈTES D'UNE FACTURE ÉLECTRONIQUE (2026-12-17, demande
 * utilisateur : « extrais un maximum de données organisées et range-les dans
 * la base ; on les utilisera plus tard s'il y a besoin »). Logique PURE.
 *
 * L'app n'UTILISE que l'en-tête (numéro, date, HT, TTC : `facturX.ts`,
 * `entete.ts`). Tout le reste du XML CII (EN 16931 / Factur-X) est lu ici dans
 * une forme rangée et stable (`DonneesFacture`), et gardé en base avec le XML
 * lui-même (`facturation_xml`), sans les pièces jointes en base64 qu'il
 * embarque parfois (une copie du PDF).
 *
 * Relevé sur les 15 factures électroniques de la décade du 20/12 : chaque
 * champ ci-dessous y apparaît au moins une fois. Une valeur absente est
 * `null` (ou une liste vide), jamais devinée.
 */

/** Version de la forme rangée : à relever si elle change. */
export const VERSION_DONNEES = 1

// ------------------------------------------------------------------ arbre ---

/** Un élément du XML, sans son préfixe d'espace de noms. */
export interface Noeud {
  nom: string
  attrs: Record<string, string>
  texte: string
  enfants: Noeud[]
}

const ENTITES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
function decoder(x: string): string {
  return x.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITES[e] ?? m
    const n =
      e[1] === 'x' || e[1] === 'X'
        ? parseInt(e.slice(2), 16)
        : Number(e.slice(1))
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff
      ? String.fromCodePoint(n)
      : m
  })
}

const sansPrefixe = (n: string) => n.slice(n.indexOf(':') + 1)

/** Arbre du XML (tolérant : une balise mal fermée n'arrête rien). `null` si
 *  aucune racine. Commentaires, instructions et déclarations ignorés ; CDATA lu. */
export function arbreXml(xml: string): Noeud | null {
  const racine: Noeud = { nom: '#', attrs: {}, texte: '', enfants: [] }
  const pile: Noeud[] = [racine]
  const re =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][\s\S]*?>|<(\/?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  for (const m of xml.matchAll(re)) {
    const haut = pile[pile.length - 1]
    if (m[1] !== undefined) {
      haut.texte += m[1]
      continue
    }
    if (m[6] !== undefined) {
      haut.texte += decoder(m[6])
      continue
    }
    if (!m[3]) continue // commentaire, déclaration
    const nom = sansPrefixe(m[3])
    if (m[2]) {
      // Fermeture : remonte jusqu'à l'élément du même nom.
      const i = pile.map((n) => n.nom).lastIndexOf(nom)
      if (i > 0) pile.length = i
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of (m[4] ?? '').matchAll(
      /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    ))
      attrs[sansPrefixe(a[1])] = decoder(a[2] ?? a[3] ?? '')
    const n: Noeud = { nom, attrs, texte: '', enfants: [] }
    haut.enfants.push(n)
    if (!m[5]) pile.push(n)
  }
  return racine.enfants[0] ?? null
}

/** Les éléments au bout du chemin « A/B/C » (noms sans préfixe). */
function tous(n: Noeud | null | undefined, chemin: string): Noeud[] {
  if (!n) return []
  let courant = [n]
  for (const pas of chemin.split('/'))
    courant = courant.flatMap((c) => c.enfants.filter((e) => e.nom === pas))
  return courant
}
const un = (n: Noeud | null | undefined, chemin: string): Noeud | null =>
  tous(n, chemin)[0] ?? null

function txt(n: Noeud | null | undefined, chemin?: string): string | null {
  const e = chemin ? un(n, chemin) : n
  const t = e?.texte.trim()
  return t ? t : null
}
function num(n: Noeud | null | undefined, chemin: string): number | null {
  const t = txt(n, chemin)
  if (t === null) return null
  const v = Number(t.replace(',', '.'))
  return Number.isFinite(v) ? v : null
}
/** « 20261210 » (format 102) ou ISO → « 2026-12-10 ». */
function date(n: Noeud | null | undefined, chemin: string): string | null {
  const t = txt(n, chemin)
  const m = t ? /^(\d{4})-?(\d{2})-?(\d{2})/.exec(t) : null
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}
function bool(n: Noeud | null | undefined, chemin: string): boolean | null {
  const t = txt(n, chemin)
  return t === null ? null : t === 'true'
}
/** Un identifiant et son schéma (`schemeID` : 0002 SIREN, 0009 SIRET, VA TVA…). */
interface Identifiant {
  valeur: string
  schema: string | null
}
const ids = (n: Noeud | null | undefined, chemin: string): Identifiant[] =>
  tous(n, chemin).flatMap((e) => {
    const v = txt(e)
    return v ? [{ valeur: v, schema: e.attrs.schemeID ?? null }] : []
  })
/** Une quantité et son unité (`unitCode` : KGM kilo, C62 pièce, XCT carton…). */
function quantite(
  n: Noeud | null | undefined,
  chemin: string,
): { valeur: number; unite: string | null } | null {
  const e = un(n, chemin)
  const v = num(n, chemin)
  return e && v !== null ? { valeur: v, unite: e.attrs.unitCode ?? null } : null
}
const textes = (n: Noeud | null | undefined, chemin: string): string[] =>
  tous(n, chemin).flatMap((e) => (txt(e) ? [txt(e)!] : []))

// ------------------------------------------------------------- la forme ---

export interface Adresse {
  lignes: string[]
  codePostal: string | null
  ville: string | null
  pays: string | null
  region: string | null
}
export interface Partie {
  nom: string | null
  nomCommercial: string | null
  description: string | null
  role: string | null
  siren: string | null
  siret: string | null
  tva: string | null
  identifiants: Identifiant[]
  adresse: Adresse | null
  contact: {
    nom: string | null
    service: string | null
    telephone: string | null
    email: string | null
  } | null
  adresseElectronique: Identifiant | null
}
export interface Reference {
  /** Ce que la référence désigne, en clair. */
  sorte: string
  numero: string
  date: string | null
  code: string | null
  nom: string | null
  /** Vrai : le XML embarque une pièce jointe (retirée, jamais gardée). */
  pieceJointe: boolean
}
export interface LigneTva {
  categorie: string | null
  taux: number | null
  base: number | null
  montant: number | null
  exoneration: string | null
  exonerationCode: string | null
  exigibilite: string | null
}
export interface RemiseOuFrais {
  frais: boolean | null
  montant: number | null
  base: number | null
  pourcentage: number | null
  motif: string | null
  motifCode: string | null
  tvaTaux: number | null
  tvaCategorie: string | null
}
export interface LigneFacture {
  numero: string | null
  statut: string | null
  notes: string[]
  produit: {
    nom: string | null
    description: string | null
    codeVendeur: string | null
    codeAcheteur: string | null
    gtin: Identifiant | null
    caracteristiques: { nom: string | null; valeur: string | null }[]
    origine: string | null
  }
  quantite: { valeur: number; unite: string | null } | null
  prixNet: number | null
  prixNetPour: { valeur: number; unite: string | null } | null
  prixBrut: number | null
  remisesPrix: RemiseOuFrais[]
  montantHt: number | null
  montantTtc: number | null
  tvaMontant: number | null
  tvaTaux: number | null
  tvaCategorie: string | null
  periode: { debut: string | null; fin: string | null } | null
  remisesEtFrais: RemiseOuFrais[]
  references: Reference[]
  compteAcheteur: string | null
}
export interface DonneesFacture {
  version: typeof VERSION_DONNEES
  profil: string | null
  processus: string | null
  document: {
    numero: string | null
    type: string | null
    date: string | null
    nom: string | null
    langue: string | null
    notes: { texte: string; sujet: string | null }[]
  }
  vendeur: Partie | null
  representantFiscal: Partie | null
  acheteur: Partie | null
  livraison: {
    destinataire: Partie | null
    date: string | null
    lieu: string | null
    conditions: string | null
  }
  facturation: {
    destinataire: Partie | null
    payeur: Partie | null
    beneficiaire: Partie | null
  }
  references: Reference[]
  referenceAcheteur: string | null
  paiement: {
    moyens: {
      code: string | null
      libelle: string | null
      iban: string | null
      titulaire: string | null
      bic: string | null
      ibanPayeur: string | null
      carte: string | null
    }[]
    echeance: string | null
    conditions: string[]
    referencePaiement: string | null
    mandat: string | null
    creancier: string | null
    escompte: { taux: number | null; jours: number | null } | null
  }
  periode: { debut: string | null; fin: string | null } | null
  devise: string | null
  deviseTva: string | null
  tva: LigneTva[]
  remisesEtFrais: RemiseOuFrais[]
  totaux: {
    lignes: number | null
    frais: number | null
    remises: number | null
    ht: number | null
    tva: number | null
    ttc: number | null
    acompte: number | null
    arrondi: number | null
    aPayer: number | null
  }
  comptesAcheteur: string[]
  lignes: LigneFacture[]
}

function adresse(n: Noeud | null): Adresse | null {
  if (!n) return null
  const a: Adresse = {
    lignes: ['LineOne', 'LineTwo', 'LineThree']
      .map((l) => txt(n, l))
      .filter((l): l is string => l !== null),
    codePostal: txt(n, 'PostcodeCode'),
    ville: txt(n, 'CityName'),
    pays: txt(n, 'CountryID'),
    region: txt(n, 'CountrySubDivisionName'),
  }
  return a.lignes.length || a.codePostal || a.ville || a.pays ? a : null
}

function partie(n: Noeud | null): Partie | null {
  if (!n) return null
  const legal = un(n, 'SpecifiedLegalOrganization')
  const identifiants = [
    ...ids(n, 'ID'),
    ...ids(n, 'GlobalID'),
    ...ids(legal, 'ID'),
  ]
  const siretId = identifiants.find(
    (i) => i.schema === '0009' && /^\d{14}$/.test(i.valeur),
  )?.valeur
  const sirenId =
    identifiants.find((i) => i.schema === '0002' && /^\d{9}$/.test(i.valeur))
      ?.valeur ?? siretId?.slice(0, 9)
  const contactN = un(n, 'DefinedTradeContact')
  const contact = contactN && {
    nom: txt(contactN, 'PersonName'),
    service: txt(contactN, 'DepartmentName'),
    telephone: txt(contactN, 'TelephoneUniversalCommunication/CompleteNumber'),
    email: txt(contactN, 'EmailURIUniversalCommunication/URIID'),
  }
  const uri = ids(n, 'URIUniversalCommunication/URIID')[0] ?? null
  return {
    nom: txt(n, 'Name'),
    nomCommercial: txt(legal, 'TradingBusinessName'),
    description: txt(n, 'Description'),
    role: txt(n, 'RoleCode'),
    siren: sirenId ?? null,
    siret: siretId ?? null,
    tva:
      tous(n, 'SpecifiedTaxRegistration/ID')
        .find((e) => e.attrs.schemeID === 'VA')
        ?.texte.trim() ?? null,
    identifiants,
    adresse: adresse(
      un(n, 'PostalTradeAddress') ?? un(legal, 'PostalTradeAddress'),
    ),
    contact:
      contact && Object.values(contact).some((v) => v !== null)
        ? contact
        : null,
    adresseElectronique: uri,
  }
}

/** Documents cités, chacun avec sa sorte en clair. */
const SORTES_REFERENCES: [string, string][] = [
  ['BuyerOrderReferencedDocument', 'commande de l’acheteur'],
  ['SellerOrderReferencedDocument', 'commande du vendeur'],
  ['ContractReferencedDocument', 'contrat'],
  ['DespatchAdviceReferencedDocument', 'bon de livraison'],
  ['ReceivingAdviceReferencedDocument', 'bon de réception'],
  ['DeliveryNoteReferencedDocument', 'bon de livraison'],
  ['InvoiceReferencedDocument', 'facture d’origine'],
  ['SpecifiedProcuringProject', 'projet'],
  ['AdditionalReferencedDocument', 'document joint'],
  ['UltimateCustomerOrderReferencedDocument', 'commande du client final'],
]

function references(...blocs: (Noeud | null)[]): Reference[] {
  const out: Reference[] = []
  for (const b of blocs)
    for (const [balise, sorte] of SORTES_REFERENCES)
      for (const r of tous(b, balise)) {
        const numero = txt(r, 'IssuerAssignedID') ?? txt(r, 'ID')
        // « N/A », « NA » : rien de cité.
        if (!numero || /^n\/?a$/i.test(numero)) continue
        out.push({
          sorte,
          numero,
          date:
            date(r, 'FormattedIssueDateTime/DateTimeString') ??
            date(r, 'IssueDateTime/DateTimeString'),
          code: txt(r, 'TypeCode') ?? txt(r, 'ReferenceTypeCode'),
          nom: txt(r, 'Name'),
          pieceJointe: un(r, 'AttachmentBinaryObject') !== null,
        })
      }
  return out
}

function periode(n: Noeud | null) {
  const p = un(n, 'BillingSpecifiedPeriod')
  if (!p) return null
  const v = {
    debut: date(p, 'StartDateTime/DateTimeString'),
    fin: date(p, 'EndDateTime/DateTimeString'),
  }
  return v.debut || v.fin ? v : null
}

function remisesEtFrais(n: Noeud | null, chemin: string): RemiseOuFrais[] {
  return tous(n, chemin).map((r) => ({
    frais: bool(r, 'ChargeIndicator/Indicator'),
    montant: num(r, 'ActualAmount'),
    base: num(r, 'BasisAmount'),
    pourcentage: num(r, 'CalculationPercent'),
    motif: txt(r, 'Reason'),
    motifCode: txt(r, 'ReasonCode'),
    tvaTaux: num(r, 'CategoryTradeTax/RateApplicablePercent'),
    tvaCategorie: txt(r, 'CategoryTradeTax/CategoryCode'),
  }))
}

function ligne(l: Noeud): LigneFacture {
  const doc = un(l, 'AssociatedDocumentLineDocument')
  const prod = un(l, 'SpecifiedTradeProduct')
  const accord = un(l, 'SpecifiedLineTradeAgreement')
  const livraison = un(l, 'SpecifiedLineTradeDelivery')
  const regl = un(l, 'SpecifiedLineTradeSettlement')
  const somme = un(regl, 'SpecifiedTradeSettlementLineMonetarySummation')
  const brut = un(accord, 'GrossPriceProductTradePrice')
  const net = un(accord, 'NetPriceProductTradePrice')
  const gtin = ids(prod, 'GlobalID')[0] ?? null
  return {
    numero: txt(doc, 'LineID'),
    statut: txt(doc, 'LineStatusReasonCode'),
    notes: textes(doc, 'IncludedNote/Content'),
    produit: {
      nom: txt(prod, 'Name'),
      description: txt(prod, 'Description'),
      codeVendeur: txt(prod, 'SellerAssignedID'),
      codeAcheteur: txt(prod, 'BuyerAssignedID'),
      gtin,
      caracteristiques: tous(prod, 'ApplicableProductCharacteristic').map(
        (c) => ({ nom: txt(c, 'Description'), valeur: txt(c, 'Value') }),
      ),
      origine: txt(prod, 'OriginTradeCountry/ID'),
    },
    quantite: quantite(livraison, 'BilledQuantity'),
    prixNet: num(net, 'ChargeAmount'),
    prixNetPour: quantite(net, 'BasisQuantity'),
    prixBrut: num(brut, 'ChargeAmount'),
    remisesPrix: remisesEtFrais(brut, 'AppliedTradeAllowanceCharge'),
    montantHt: num(somme, 'LineTotalAmount'),
    montantTtc: num(somme, 'GrandTotalAmount'),
    tvaMontant: num(somme, 'TaxTotalAmount'),
    tvaTaux: num(regl, 'ApplicableTradeTax/RateApplicablePercent'),
    tvaCategorie: txt(regl, 'ApplicableTradeTax/CategoryCode'),
    periode: periode(regl),
    remisesEtFrais: remisesEtFrais(regl, 'SpecifiedTradeAllowanceCharge'),
    references: references(accord, livraison, regl),
    compteAcheteur: txt(regl, 'ReceivableSpecifiedTradeAccountingAccount/ID'),
  }
}

/** Tout ce que la facture électronique dit d'elle-même, rangé. `null` si ce
 *  n'est pas une facture CII. */
export function lireDonneesFacture(xml: string): DonneesFacture | null {
  const r = arbreXml(xml)
  if (!r || r.nom !== 'CrossIndustryInvoice') return null
  const ctx = un(r, 'ExchangedDocumentContext')
  const doc = un(r, 'ExchangedDocument')
  const tx = un(r, 'SupplyChainTradeTransaction')
  const accord = un(tx, 'ApplicableHeaderTradeAgreement')
  const livraison = un(tx, 'ApplicableHeaderTradeDelivery')
  const regl = un(tx, 'ApplicableHeaderTradeSettlement')
  const somme = un(regl, 'SpecifiedTradeSettlementHeaderMonetarySummation')
  const devise = txt(regl, 'InvoiceCurrencyCode')
  // La TVA totale peut être donnée deux fois (devise de facture, de compta).
  const tvaTotaux = tous(somme, 'TaxTotalAmount')
  const tvaTotal =
    tvaTotaux.find((t) => !devise || t.attrs.currencyID === devise) ??
    tvaTotaux[0]
  const termes = tous(regl, 'SpecifiedTradePaymentTerms')
  const escompte = un(termes[0], 'ApplicableTradePaymentDiscountTerms')
  return {
    version: VERSION_DONNEES,
    profil: txt(ctx, 'GuidelineSpecifiedDocumentContextParameter/ID'),
    processus: txt(ctx, 'BusinessProcessSpecifiedDocumentContextParameter/ID'),
    document: {
      numero: txt(doc, 'ID'),
      type: txt(doc, 'TypeCode'),
      date: date(doc, 'IssueDateTime/DateTimeString'),
      nom: txt(doc, 'Name'),
      langue: txt(doc, 'LanguageID'),
      notes: tous(doc, 'IncludedNote').flatMap((n) => {
        const t = txt(n, 'Content')
        return t ? [{ texte: t, sujet: txt(n, 'SubjectCode') }] : []
      }),
    },
    vendeur: partie(un(accord, 'SellerTradeParty')),
    representantFiscal: partie(un(accord, 'SellerTaxRepresentativeTradeParty')),
    acheteur: partie(un(accord, 'BuyerTradeParty')),
    livraison: {
      destinataire: partie(un(livraison, 'ShipToTradeParty')),
      date: date(
        livraison,
        'ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString',
      ),
      lieu: txt(
        accord,
        'ApplicableTradeDeliveryTerms/RelevantTradeLocation/Name',
      ),
      conditions: txt(accord, 'ApplicableTradeDeliveryTerms/DeliveryTypeCode'),
    },
    facturation: {
      destinataire: partie(un(regl, 'InvoiceeTradeParty')),
      payeur: partie(un(regl, 'PayerTradeParty')),
      beneficiaire: partie(un(regl, 'PayeeTradeParty')),
    },
    references: references(accord, livraison, regl),
    referenceAcheteur: txt(accord, 'BuyerReference'),
    paiement: {
      moyens: tous(regl, 'SpecifiedTradeSettlementPaymentMeans').map((m) => ({
        code: txt(m, 'TypeCode'),
        libelle: txt(m, 'Information'),
        iban:
          txt(m, 'PayeePartyCreditorFinancialAccount/IBANID') ??
          txt(m, 'PayeePartyCreditorFinancialAccount/ProprietaryID'),
        titulaire: txt(m, 'PayeePartyCreditorFinancialAccount/AccountName'),
        bic: txt(m, 'PayeeSpecifiedCreditorFinancialInstitution/BICID'),
        ibanPayeur: txt(m, 'PayerPartyDebtorFinancialAccount/IBANID'),
        carte: txt(m, 'ApplicableTradeSettlementFinancialCard/ID'),
      })),
      echeance:
        termes
          .map((t) => date(t, 'DueDateDateTime/DateTimeString'))
          .find((d) => d !== null) ?? null,
      conditions: termes.flatMap((t) => textes(t, 'Description')),
      referencePaiement: txt(regl, 'PaymentReference'),
      mandat:
        termes.map((t) => txt(t, 'DirectDebitMandateID')).find(Boolean) ?? null,
      creancier: txt(regl, 'CreditorReferenceID'),
      escompte: escompte && {
        taux: num(escompte, 'CalculationPercent'),
        jours: num(escompte, 'BasisPeriodMeasure'),
      },
    },
    periode: periode(regl),
    devise,
    deviseTva: txt(regl, 'TaxCurrencyCode'),
    tva: tous(regl, 'ApplicableTradeTax').map((t) => ({
      categorie: txt(t, 'CategoryCode'),
      taux: num(t, 'RateApplicablePercent'),
      base: num(t, 'BasisAmount'),
      montant: num(t, 'CalculatedAmount'),
      exoneration: txt(t, 'ExemptionReason'),
      exonerationCode: txt(t, 'ExemptionReasonCode'),
      exigibilite: txt(t, 'DueDateTypeCode'),
    })),
    remisesEtFrais: remisesEtFrais(regl, 'SpecifiedTradeAllowanceCharge'),
    totaux: {
      lignes: num(somme, 'LineTotalAmount'),
      frais: num(somme, 'ChargeTotalAmount'),
      remises: num(somme, 'AllowanceTotalAmount'),
      ht: num(somme, 'TaxBasisTotalAmount'),
      tva: tvaTotal ? numDe(tvaTotal) : null,
      ttc: num(somme, 'GrandTotalAmount'),
      acompte: num(somme, 'TotalPrepaidAmount'),
      arrondi: num(somme, 'RoundingAmount'),
      aPayer: num(somme, 'DuePayableAmount'),
    },
    comptesAcheteur: textes(
      regl,
      'ReceivableSpecifiedTradeAccountingAccount/ID',
    ),
    lignes: tous(tx, 'IncludedSupplyChainTradeLineItem').map(ligne),
  }
}

function numDe(n: Noeud): number | null {
  const t = txt(n)
  if (t === null) return null
  const v = Number(t.replace(',', '.'))
  return Number.isFinite(v) ? v : null
}

/** Le XML tel qu'il est gardé : les pièces jointes en base64 qu'il embarque
 *  (souvent une copie du PDF, plusieurs centaines de ko) sont vidées, la
 *  balise reste. Le reste est gardé à l'identique. */
export function xmlAGarder(xml: string): string {
  return xml.replace(
    /(<(?:[\w.-]+:)?AttachmentBinaryObject\b[^>]*>)[\s\S]*?(<\/(?:[\w.-]+:)?AttachmentBinaryObject>)/g,
    '$1$2',
  )
}
