/*
 * Types du prototype « Facturation » — suivi/tamponnage des factures fournisseurs.
 *
 * SANS IA : lecture du PDF (texte natif ou OCR), détection en deux couches (règles
 * déterministes + nuages de mots statistiques) et tampon vectoriel se font côté
 * navigateur. Seule donnée serveur : les nuages de mots d'imputation, agrégés
 * (compteurs de tokens) dans Supabase — ni PDF ni texte de facture n'y sont stockés.
 */
import type {
  DocumentAppris,
  LigneNuage,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { Boite, LignePdf } from '#/lib/facturation/lignes.ts'
import type {
  Surlignage,
  ZoneMontant,
} from '#/lib/facturation/zonesMontants.ts'

/** Désignation d'un montant corrigée à la main (D9) : la ligne du PDF choisie. */
export interface DesignationCorrigee {
  texte: string
  mots: Record<string, number>
  boite: Boite
}

/** Une ligne du référentiel = un COUPLE (code analytique + compte comptable).
 * Un même `code` peut porter PLUSIEURS comptes → plusieurs BudgetLine partagent le
 * code, une par compte. `label`, `category` et `tags` dépendent du CODE (identiques
 * sur tous ses comptes) ; `hint` (descriptions/fournisseurs, texte de RECHERCHE) et
 * `compte` sont propres au couple. Le code reste l'unité pilote de l'imputation ; le
 * compte est une précision choisie/apprise au moment de valider. */
export interface BudgetLine {
  code: string
  /** Compte comptable (ex. '62810000'). Vide toléré (référentiel legacy sans compte). */
  compte: string
  label: string
  category: string
  hint?: string
  tags: string[]
}

/** Une entrée du DICTIONNAIRE des comptes : un numéro de compte comptable et son NOM humain
 *  (ex. { compte: '60710000', libelle: 'Achats de denrées' }). Indépendant des codes : un
 *  compte partagé par plusieurs codes porte partout le même nom. Table facturation_ref_comptes. */
export interface CompteLine {
  compte: string
  libelle: string
}

/** Total HT d'un triplet compte comptable > code analytique > fournisseur, calculé
 *  dans la base (`facturation_depenses`) sur les factures tamponnées de la période. */
export interface LigneDepense {
  /** '' = compte non choisi (et plusieurs comptes possibles au référentiel). */
  compte: string
  compteLibelle: string
  code: string
  codeLibelle: string
  section: string
  /** Clé de l'émetteur ; '' = sans fournisseur. */
  emetteur: string
  emetteurNom: string
  /** Somme des montants HT connus (jamais un montant absent compté à 0). */
  totalHt: number
  /** Factures distinctes du triplet. */
  factures: number
  /** Factures du triplet sans montant pour ce code. */
  sansMontant: number
}

/** Fournisseur connu d'avance (liste livrée) → code analytique. */
export interface SupplierRule {
  id: string
  supplier: string
  code: string
  keywords: string[]
  /** Ce qui le désigne dans le TEXTE d'une facture ; par défaut `keywords`. Vide :
   *  jamais (un moyen de paiement est cité par tout le monde). */
  dansTexte?: string[]
}

/** Méthode d'obtention du texte : couche texte native du PDF, ou OCR d'un scan. */
export type ExtractMethod = 'native' | 'ocr'

/**
 * Aperçu image de la première page. `width`/`height` sont en POINTS PDF
 * (viewport échelle 1) — le même espace de coordonnées que pdf-lib, pour que la
 * position du tampon choisie à la souris se rejoue à l'identique sur le PDF.
 */
export interface PagePreview {
  dataUrl: string
  width: number
  height: number
  /** Montants lus sur la page, avec leur boîte en points (cliquables à l'aperçu). */
  montants?: ZoneMontant[]
  /** Lignes de texte de la page (texte, boîte, mots), voir lignes.ts. */
  lignes?: LignePdf[]
}

/**
 * Position du tampon : la PAGE ciblée (index 0-based) et le coin haut-gauche du
 * cartouche en points PDF sur cette page, origine EN HAUT à gauche.
 */
export interface StampPosition {
  page: number
  x: number
  y: number
}

/** Une entrée du JOURNAL D'APPRENTISSAGE : ce qu'un PDF (identifié par son `hash`) a appris,
 *  figé au tampon, pour pouvoir le désapprendre EXACTEMENT plus tard sans re-déposer le PDF. */
export interface JournalEntry {
  hash: string // SHA-256 hex (texte normalisé si natif, octets si OCR)
  issuerKey: string | null // clé émetteur canonique apprise (= learnedIssuer), ou null
  codes: string[] // codes validés (instantané figé au tampon, = learnedCodes)
  comptes?: Record<string, string> // compte choisi par code (précision) → mémoire émetteur→compte
  deltas: Record<string, number> // { token: increment } → rejeu exact de unlearnClouds
  method: ExtractMethod // 'native' | 'ocr' — trace la fiabilité du hash (D1)
  learnedAt: string // ISO date (record.processedDate)
  nomFichier?: string | null // nom du PDF tamponné (depuis le 2026-12-07), sinon absent
  montants?: Record<string, number> // montant HT par code (depuis le 2026-12-08), sinon absent
  lignes?: LigneNuage[] | null // lignes apprises à la ligne (depuis le 2026-12-09), null = ancien chemin
  refus?: string[] // imputations proposées puis retirées (depuis le 2026-12-09)
}

/** Résultat brut de la lecture d'un PDF. */
export interface ExtractResult {
  text: string
  method: ExtractMethod
  pageCount: number
  previews: PagePreview[]
}

/** Résultat de la détection, dans la forme que l'écran affiche (`depuisV2`).
 *  `codes` = imputations proposées, pré-sélectionnées ; `scores` = leurs pourcentages
 *  et ceux des autres imputations que les mots soutiennent ; `abstained` = rien de sûr,
 *  à imputer à la main. */
export interface Detection {
  codes: string[]
  scores?: {
    code: string
    proba: number
    words: string[]
    /** Origine de la suggestion : habitude du fournisseur, ou mots du document. */
    source?: 'issuer' | 'words'
    /** Pourquoi elle est proposée, en clair (montré à la place du pourcentage). */
    raison?: string
    /** Vrai : déjà retenue au moins deux fois chez ce fournisseur (vert). */
    sure?: boolean
  }[]
  /** Ce que savent les autres fournisseurs n'a pas pu être lu : proposition
   *  partielle (jamais dite « aucune imputation sûre »). */
  incomplet?: boolean
  abstained?: boolean
  /** Vrai quand l'imputation vient du SEUL prior émetteur (mots muets) : proposée par
   *  habitude, À VÉRIFIER par un humain (badge). Alimente la future file de revue. */
  fromIssuerOnly?: boolean
  /** Vrai quand les imputations viennent de la règle écrite pour ce fournisseur. */
  fromRule?: boolean
  /** Rien n'est proposé : imputations dont un mot-clé est lu sur la facture
   *  (`motsCles.ts`). Jamais pré-sélectionnées. */
  pistes?: { code: string; mots: string[] }[]
  /** Guidage directionnel par FAMILLE (section) : P(famille | émetteur), replié depuis la
   *  mémoire émetteur→code au moment de la détection. INFORMATIF (n'altère pas `codes`) :
   *  oriente l'affichage (résumé « plutôt X », familles grisées, alerte « inhabituel »). */
  familyPrior?: Record<string, number>
  /** L'émetteur était-il assez mûr pour orienter au niveau famille (sinon : vue neutre). */
  familyReady?: boolean
}

/** Données apposées dans le cartouche du tampon. Plusieurs imputations possibles
 *  (une ligne par code) ; le libellé de chaque code se dérive du plan. */
export interface StampData {
  codes: string[]
  /** Compte comptable choisi pour chaque code (code → compte) ; accolé au code sur le
   *  cartouche. Un code absent de la table = compte non précisé (rien n'est accolé). */
  comptes: Record<string, string>
  /** Montant HT lu pour chaque code (code → euros) ; un code absent n'a pas de montant. */
  montants?: Record<string, number>
  invoiceDate: string
  processedDate: string
  /** Facteur d'échelle du cartouche (1 = taille par défaut). */
  scale: number
  /** Couleur de surligneur de chaque imputation (ligne du tampon). */
  couleurs?: Record<string, string>
  /** Montants surlignés sur la facture, gardés dans le PDF tamponné. */
  surlignages?: Surlignage[]
}

/**
 * Une facture chargée dans l'atelier : le fichier, son état de lecture, l'aperçu
 * multi-pages, et les champs d'imputation/tampon éditables. Vit dans le store
 * module-level `facturationStore` (survit à la navigation ; en mémoire de session).
 */
export interface InvoiceRecord {
  id: string
  file: File
  fileName: string
  status: 'processing' | 'ready' | 'error'
  method: ExtractMethod | null
  pageCount: number
  text: string
  detection: Detection | null
  previews: PagePreview[]
  position: StampPosition | null
  stampScale: number
  /** Vrai dès que le tampon a été déplacé ou redimensionné à la main : la
   *  mémoire de l'emplacement par fournisseur ne le remplace plus jamais. */
  positionChoisie?: boolean
  codes: string[]
  /** Compte comptable choisi pour chaque code retenu (code → compte). Pré-rempli à la
   *  détection quand le code n'a qu'un seul compte ; à choisir sinon. Le code reste la
   *  clé de l'apprentissage — le compte ne l'encode jamais (précision orthogonale). */
  comptes: Record<string, string>
  /** Montant HT saisi par code (texte libre : « 142,50 » ou « 120 + 45,50 »), voir montant.ts. */
  montants?: Record<string, string>
  /** Montants cliqués sur l'aperçu : zone (« page:rang ») → code auquel elle est ajoutée. */
  choixMontants?: Record<string, string>
  /** Facture déjà apprise rouverte pour être corrigée : son tampon REMPLACERA
   *  l'ancien apprentissage (`correction.ts`). */
  correction?: boolean
  /** Passages de la facture au tampon (`versions.ts`), lus au dépôt d'un doublon. */
  versions?: {
    version: number
    createdAt: string
    entete?: import('#/lib/facturation/versions.ts').EnteteVersion
  }[]
  /** Version dont le PDF déposé est le PDF tamponné, s'il l'est. */
  versionDeposee?: number
  /** PDF déposé déjà tamponné par l'app : son tampon et ses surlignages ont été
   *  retirés au dépôt (`sansTampon.ts`), c'est la facture d'origine. */
  tamponRetire?: boolean
  /** Fournisseur reconnu à son empreinte, faute de nom ou de SIREN lu
   *  (`empreinte.ts`). */
  emetteurEmpreinte?: string
  /** Montants rangés d'office d'après la mémoire du fournisseur (`rangement.ts`),
   *  tant que la personne n'a rien touché. */
  /** En-tête de la facture (`entete.ts`) : numéro, totaux HT et TTC (la date
   *  est `invoiceDate`), lus dans le XML de la facture électronique ou sur la
   *  page, corrigeables. Obligatoires avant le tampon. */
  numeroFacture?: string
  /** Date d'échéance (aaaa-mm-jj), facultative : XML, sinon la page. */
  dateEcheance?: string
  totalHt?: string
  totalTtc?: string
  /** Valeurs de l'en-tête données par le XML (Factur-X), gardées même quand
   *  une case est retouchée ; `null` sans XML. */
  enteteXmlOrigine?:
    import('#/lib/facturation/entete.ts').EnteteXmlOrigine | null
  /** XML de la facture électronique (pièces jointes en base64 vidées), gardé
   *  en base au tampon avec ses données rangées (`facturXDonnees.ts`). */
  xmlFacture?: string
  /** Total de l'en-tête qui reçoit le prochain montant cliqué sur la facture
   *  (`EnteteFacture`) : un clic dans la case, un clic sur le montant. Le
   *  montant n'est pas surligné. */
  cibleTotal?: 'numeroFacture' | 'totalHt' | 'totalTtc' | null
  /** SIREN du vendeur donné par le XML (il fait foi sur celui lu dans le texte). */
  sirenXml?: string
  /** La facture électronique est un avoir. */
  avoir?: boolean
  /** Lignes laissées à ranger : le fournisseur les a rangées différemment
   *  selon les factures (clé → imputations à égalité, `rangement.ts`). */
  aTrancher?: Record<string, string[]>
  rangees?: Record<string, string>
  /** Imputation qui reçoit les montants cliqués sur l'aperçu (défaut : la première). */
  imputationActive?: string
  /** Rang de couleur de chaque code retenu (index dans COULEURS_IMPUTATION), posé
   *  à l'arrivée du code et gardé tant qu'il reste : retirer une imputation ne
   *  change plus la couleur des autres (voir imputations.ts). */
  couleursCodes?: Record<string, number>
  /** Désignation corrigée à la main d'un montant cliqué (clé de zone → ligne du
   *  PDF choisie), voir designations.ts. Une correction est toujours claire. */
  designationsCorrigees?: Record<string, DesignationCorrigee>
  /** Imputations PROPOSÉES par la détection puis retirées par un geste (croix,
   *  liste, interdiction), voir refus.ts. Jamais un code encore retenu. */
  refuses?: string[]
  supplierName: string
  /** SIREN (9 chiffres) lu sur la facture (cf. extractSiren), calculé à la lecture. Quand il
   *  est présent, il sert de CLÉ ÉMETTEUR canonique (siren:<siren>) pour apprendre/curer/détecter,
   *  bien plus fiable que le nom. Absent (undefined) si aucun SIRET/SIREN valide n'a été lu. */
  siren?: string
  /** Empreinte SHA-256 du document (cf. hashDocument), calculée au dépôt. Identifie le PDF
   *  pour la détection de doublon et le journal d'apprentissage. */
  hash?: string
  /** Vrai si ce hash est déjà présent au journal (facture déjà apprise) → doublon signalé. */
  duplicate?: boolean
  /** Vrai une fois le PDF tamponné + téléchargé (indépendant de l'apprentissage :
   *  reste vrai même si l'utilisateur décoche « mémoriser »). Sert au marqueur « validé ». */
  stamped?: boolean
  /** Le PDF tel qu'il a été tamponné (mémoire de séance) : « Télécharger » le
   *  rend à l'identique, sans retamponner ni réapprendre. */
  pdfTamponne?: Uint8Array
  /** Vrai une fois la facture apprise (au tamponnage) — garde anti-double-comptage. */
  learned: boolean
  /** INSTANTANÉ de ce qui a été RÉELLEMENT appris au tamponnage (figé à ce moment). Le
   *  désapprentissage retire EXACTEMENT ceci, jamais l'état courant (que l'utilisateur a pu
   *  ré-éditer entre-temps) — garantit la symétrie learn/unlearn sur des compteurs PARTAGÉS.
   *  `learnedIssuer` = clé émetteur apprise, ou null si l'émetteur n'a pas été mémorisé. */
  learnedCodes?: string[]
  learnedIssuer?: string | null
  /** Refus figés au tampon, à côté de `learnedCodes`. */
  learnedRefus?: string[]
  /** Ce que le tampon a envoyé à `learn_document_v2` (lignes, refus, montants),
   *  pour défaire les patchs optimistes à l'identique à l'annulation. */
  learnedDoc?: DocumentAppris
  /** Clé de l'émetteur reconnu dans le texte à la détection (null : aucun). Sert à
   *  lire le savoir des seuls émetteurs des factures ouvertes. */
  emetteurDetecte?: string | null
  /** Vrai dès que l'utilisateur a modifié l'imputation/émetteur/date à la main — la
   *  re-détection en séance ne doit alors plus écraser ses choix. */
  userEdited?: boolean
  /** Nom du fournisseur saisi à la main : la séance ne le remplace jamais. */
  emetteurSaisi?: boolean
  invoiceDate: string
  processedDate: string
  error: string | null
}
