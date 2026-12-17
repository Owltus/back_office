import { useEffect, useMemo, useRef, useState } from 'react'
import { lireFactureXml } from '#/lib/facturation/facturX.ts'
import { numeroDuMot } from '#/lib/facturation/entete.ts'
import { xmlAGarder } from '#/lib/facturation/facturXDonnees.ts'
import {
  doublonParNumero,
  normaliserNumero,
  phraseDoublonNumero,
} from '#/lib/facturation/doublonNumero.ts'
import { enteteAuDepot, enteteLu } from '#/lib/facturation/entete.ts'
import { enteteActuel } from '#/lib/facturation/versions.ts'
import { useStore } from '@tanstack/react-store'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toIsoDate } from '#/lib/shared/dates.ts'
import {
  AlertTriangle,
  BookOpen,
  FileText,
  FileUp,
  History,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react'

import { useAuth } from '#/components/auth/AuthContext.tsx'
import { useConfirm } from '#/components/shared/ConfirmDialog.tsx'
import { PageContainer } from '#/components/shared/PageContainer.tsx'
import { Button } from '#/components/ui/button.tsx'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '#/components/ui/tooltip.tsx'
import { InvoiceList } from '#/components/facturation/InvoiceList.tsx'
import {
  EmptyImputation,
  InvoicePanel,
} from '#/components/facturation/InvoicePanel.tsx'
import { HistoriqueDialog } from '#/components/facturation/HistoriqueDialog.tsx'
import { BudgetLinesManager } from '#/components/facturation/BudgetLinesManager.tsx'
import { InvoiceNotices } from '#/components/facturation/InvoiceNotices.tsx'
import { StampPreview } from '#/components/facturation/StampPreview.tsx'
import { GalaxyCard } from '#/components/facturation/GalaxyCard.tsx'
import {
  fetchEmplacements,
  fetchEmpreinteEmetteur,
  fetchEntreeApprise,
  fetchHashesConnus,
  fetchVersionParPdf,
  fetchVersions,
  fetchNumerosEmetteur,
} from '#/lib/facturation/cloudService.ts'
import {
  cleTampon,
  decisionEmplacement,
  type EmplacementTampon,
} from '#/lib/facturation/emplacementTampon.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'
import { fetchDepenses } from '#/lib/facturation/cloudService.ts'
import {
  LECTURES_ATELIER,
  emetteursTries,
  optionsSavoirEmetteur,
  optionsSavoirGlobal,
  useFacturationModel,
} from '#/components/facturation/useFacturationModel.ts'
import { canLearn, dateDeFacture } from '#/lib/facturation/detect.ts'
import { detectV2 } from '#/lib/facturation/detectV2.ts'
import { choisirEmpreinte } from '#/lib/facturation/empreinte.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import {
  connaissance,
  depuisV2,
  type SavoirEmetteur,
} from '#/lib/facturation/connaissance.ts'
import { log } from '#/lib/log.ts'
import { maturity } from '#/lib/facturation/wordpool.ts'
import {
  cleEmetteur,
  choisirSiren,
  emetteurDeFacture,
  nomChoisi,
  type Issuer,
} from '#/lib/facturation/issuers.ts'
import { extractSirens } from '#/lib/facturation/siret.ts'
import {
  preferredCompte,
  type IssuerMemory,
} from '#/lib/facturation/issuerMemory.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import {
  deniedCodes,
  type IssuerDenylist,
} from '#/lib/facturation/issuerDenylist.ts'
import { hashBytes, hashDocument } from '#/lib/facturation/hash.ts'
import { pistesMotsCles, type MotsCles } from '#/lib/facturation/motsCles.ts'
import { reviewQueue } from '#/lib/facturation/anomalies.ts'
import {
  budgetCategory,
  budgetLabel,
  fillComptes,
} from '#/lib/facturation/budgetRegistry.ts'
import {
  familyGuidanceReady,
  issuerFamilyPrior,
} from '#/lib/facturation/issuerFamilies.ts'
import { stampDataOf } from '#/lib/facturation/stampLayout.ts'
import {
  corrigerDesignation,
  dernierChoix,
  designationDe,
} from '#/lib/facturation/designations.ts'
import { fournisseurLivre } from '#/lib/facturation/fournisseursLivres.ts'
import { savoirGlobalVide } from '#/lib/facturation/motsPertinents.ts'
import type { SavoirGlobal } from '#/lib/facturation/motsPertinents.ts'
import { createLimiter } from '#/lib/facturation/limiter.ts'
import { miseAJourSeance } from '#/lib/facturation/seance.ts'
import type { NouvelleDetection } from '#/lib/facturation/seance.ts'
import {
  resteATamponner,
  suivanteATamponner,
} from '#/lib/facturation/atelier.ts'
import {
  basculerZone,
  couleurImputation,
  imputationActive,
  termeMontant,
} from '#/lib/facturation/zonesMontants.ts'
import { permisRangement, rangerLignes } from '#/lib/facturation/rangement.ts'
import { etatAppris } from '#/lib/facturation/correction.ts'
import { choixAffiches, zonePreRemplie } from '#/lib/facturation/imputations.ts'
import {
  addInvoices,
  clearFacturation,
  facturationStore,
  patchInvoice,
  removeInvoice,
  selectInvoice,
} from '#/lib/facturation/store.ts'
import type { Detection, InvoiceRecord } from '#/lib/facturation/types.ts'
import { cn } from '#/lib/utils.ts'

/*
 * Prototype « Facturation » — page réservée aux admins. Données serveur : les
 * « nuages de mots » d'imputation (facturation_wordpool, agrégés) et le dictionnaire
 * des émetteurs connus (facturation_issuers) — ni PDF ni texte de facture stockés.
 * Charpente calquée sur la page Affichage : trois panneaux en carte
 * TOUJOURS visibles (file des factures à gauche, grand aperçu au centre,
 * imputation à droite), sans barre d'en-tête.
 *
 * L'état (factures + sélection) vit dans un STORE module-level (facturationStore) :
 * il survit à la navigation (on peut quitter la page et revenir sans rien perdre).
 * En mémoire de session — un rechargement complet repart de zéro. Le bouton
 * « Tout effacer » clôt la session.
 *
 * On lit le PDF (texte natif pdf.js, ou OCR Tesseract si c'est un scan), on en
 * déduit les imputations (`detectV2`), puis on appose un tampon vectoriel (pdf-lib).
 * Le savoir est lu une fois (TanStack Query) ; l'apprentissage se fait au
 * tamponnage. Les libs lourdes sont chargées par import() dynamique.
 */

/** Ce que la détection lit du modèle (passé tel quel : `processInvoice` vit hors
 *  composant et ne lit pas le cache TanStack Query). */
interface Modele {
  issuers: Issuer[]
  issuerCodes: IssuerCodes
  issuerDenylist: IssuerDenylist
  /** Imputations fixées par fournisseur (la règle de la personne). */
  reglesEmetteur: IssuerDenylist
  /** Mots-clés écrits par imputation (pistes quand rien n'est proposé). */
  motsCles: MotsCles
  issuerMemory: IssuerMemory
  savoirs: Record<string, SavoirEmetteur>
  /** Mots courants et voix par fournisseur ; `null` = pas lu. */
  savoirGlobal: SavoirGlobal | null
  /** Fournisseurs, habitudes ou interdictions en échec de lecture. */
  lecturesManquantes: boolean
  /** SIREN de l'hôtel (vus chez au moins 3 fournisseurs) : jamais celui d'un émetteur. */
  sirensHotel?: ReadonlySet<string>
}

/** SIREN de l'émetteur parmi ceux lus sur la facture (étape 2 du plan
 *  facturation-seance-tampon) : jamais celui de l'hôtel. */
const sirenEmetteur = (
  text: string,
  m: Modele,
  /** SIREN du vendeur donné par le XML de la facture électronique : il fait
   *  foi (jamais celui de l'hôtel). */
  sirenXml?: string,
): string | undefined =>
  sirenXml && !m.sirensHotel?.has(sirenXml)
    ? sirenXml
    : choisirSiren(extractSirens(text), m.issuers, text, m.sirensHotel)

const SAVOIR_VIDE = savoirGlobalVide()

/** Ce que `detecter` lit d'une facture. Le fournisseur CHOISI à la main prime sur
 *  celui lu dans le texte. */
interface ALire {
  text: string
  siren?: string
  supplierName?: string
  emetteurSaisi?: boolean
  emetteurEmpreinte?: string
  /** Pages lues : leurs montants se rangent d'après la mémoire du fournisseur. */
  previews?: InvoiceRecord['previews']
}

/**
 * Détection d'une facture lue : le moteur (`detectV2`) avec le fournisseur de la
 * facture, plus le guidage par famille (section) de ce fournisseur, qui n'oriente que
 * l'affichage. Rend aussi la clé du fournisseur reconnu.
 */
function detecter(facture: ALire, m: Modele): NouvelleDetection {
  const known = emetteurDeFacture(facture, m.issuers)
  const emetteur = known?.name ?? null
  // Clé du fournisseur pour ses interdictions et sa règle : la sienne s'il est
  // connu, sinon celle qu'il aura au tampon (même clé que les gestes de la carte).
  const nomLu = facture.supplierName ?? ''
  const cle =
    emetteur ??
    (canLearn(nomLu, facture.siren)
      ? cleEmetteur(nomLu, facture.siren, m.issuers)
      : null)
  const deny = cle ? deniedCodes(m.issuerDenylist, cle) : undefined
  const regle = cle ? deniedCodes(m.reglesEmetteur, cle) : undefined
  const v2 = detectV2(
    {
      texte: facture.text,
      nomChoisi: nomChoisi(facture),
      emetteur,
      deny: deny?.size ? deny : undefined,
      regle: regle?.size ? [...regle].sort() : undefined,
    },
    connaissance(
      m.savoirGlobal ?? SAVOIR_VIDE,
      m.savoirs,
      m.issuerCodes,
      m.issuers,
    ),
  )
  const detection: Detection = depuisV2(
    v2,
    m.issuers.find((i) => i.name === emetteur)?.count ?? 0,
  )
  // Rien de proposé : les imputations dont un mot-clé est lu, en pistes.
  if (detection.codes.length === 0) {
    const pistes = pistesMotsCles(facture.text, m.motsCles, deny)
    if (pistes.length) detection.pistes = pistes
  }
  if (emetteur && familyGuidanceReady(m.issuerCodes, emetteur)) {
    detection.familyReady = true
    detection.familyPrior = issuerFamilyPrior(
      m.issuerCodes,
      emetteur,
      budgetCategory,
    )
  }
  // Une lecture manque : ni la proposition ni son absence ne sont fiables.
  const incomplet =
    m.lecturesManquantes ||
    !m.savoirGlobal ||
    (!!emetteur && !Object.hasOwn(m.savoirs, emetteur))
  // Facture à plusieurs imputations : ses lignes rangées comme la dernière fois
  // chez ce fournisseur (`rangement.ts`), comme autant de clics.
  // Mêmes limites que la détection : une interdiction, deux refus de suite, et
  // la règle de la personne (« Toujours pour ce fournisseur ») qui passe avant.
  const savoir = emetteur ? m.savoirs[emetteur] : undefined
  const rangement =
    savoir?.lignes && facture.previews
      ? rangerLignes(
          { previews: facture.previews },
          detection.codes,
          savoir.lignes,
          permisRangement({
            deny,
            refusDeSuite: savoir.refusDeSuite,
            regle,
          }),
        )
      : null
  // Ce que le rangement ajoute est PROPOSÉ : le retirer compte comme un refus.
  if (rangement) detection.codes = rangement.codes
  return {
    detection: incomplet ? { ...detection, incomplet } : detection,
    rangement,
    emetteur,
    // Jamais vu mais de la liste livrée : le mot lu sert de nom (« coriolis »).
    nom: known?.display ?? v2.livre?.motCle ?? null,
  }
}

/** Lecture d'un PDF puis mise à jour du store (continue même après démontage).
 *  Le modèle est passé explicitement : cette fonction vit hors composant et ne lit pas
 *  le cache TanStack Query. */
/** Une seule file pour la page : au plus 2 PDF traités en même temps, même
 * sur plusieurs dépôts successifs. */
const runInvoice = createLimiter(2)

async function processInvoice(
  record: InvoiceRecord,
  lireModele: () => Modele,
  chargerSavoir: (emetteur: string) => Promise<SavoirEmetteur>,
  chargerSavoirGlobal: () => Promise<SavoirGlobal>,
) {
  try {
    // Un PDF déjà tamponné par l'app redevient la facture d'origine : tampon et
    // surlignages retirés (`sansTampon.ts`), donc la même empreinte, reconnue
    // comme doublon et corrigeable. pdf-lib chargé seulement maintenant.
    let file = record.file
    const { nomSansTampon, retirerTampon } =
      await import('#/lib/facturation/sansTampon.ts')
    const octets = await file.arrayBuffer()
    // Un PDF tamponné par l'app est connu à son empreinte : la facture ET la
    // version qu'il porte (une facture scannée aussi, dont le texte ne suffit pas).
    const parPdf = await fetchVersionParPdf(await hashBytes(octets)).catch(
      (err: unknown) => {
        log.warn('facturation', err)
        return null
      },
    )
    // Facture électronique : son XML (numéro, date, totaux) fait foi.
    const { lireXmlPdf } = await import('#/lib/facturation/facturXPdf.ts')
    const xmlBrut = await lireXmlPdf(octets.slice(0))
    const factureXml = xmlBrut === null ? null : lireFactureXml(xmlBrut)
    const net = await retirerTampon(octets)
    if (net) {
      file = new File([new Uint8Array(net)], nomSansTampon(file.name), {
        type: 'application/pdf',
      })
      patchInvoice(record.id, {
        file,
        fileName: file.name,
        tamponRetire: true,
      })
    }
    // pdf.js (+ Tesseract au besoin) chargés seulement maintenant.
    const { extractPdf } = await import('#/lib/facturation/extract.ts')
    const res = await extractPdf(file)
    // Modèle lu APRÈS la lecture du PDF (plan facturation-seance-tampon,
    // étape 1) : une facture restée en file pendant qu'on en tamponnait
    // d'autres profite de ce qui vient d'être appris.
    let modele = lireModele()
    // Empreinte du document (natif → texte, OCR → octets) : identifie le PDF pour la détection
    // de doublon (déjà appris ?) et le journal d'apprentissage.
    const hash =
      parPdf?.hash ?? (await hashDocument(res.method, res.text, file))
    // Doublon : ce document est-il déjà au journal ? Une lecture ciblée sur
    // cette empreinte (jamais le journal complet). Une erreur de lecture rend
    // le fichier en erreur : un doublon non vérifié ne passe pas pour nouveau.
    const connus = await fetchHashesConnus([hash])
    // Déjà passée : ses versions (combien de fois, quand), sans bloquer.
    const versions =
      connus.has(hash) || parPdf
        ? await fetchVersions(hash)
            .then((vs) =>
              vs.map((v) => ({
                version: v.version,
                createdAt: v.createdAt,
                entete: v.entete,
              })),
            )
            .catch((err: unknown) => {
              log.warn('facturation', err)
              return undefined
            })
        : undefined
    // SIREN lu sur la facture (SIRET/SIREN validé Luhn) : identité émetteur fiable, calculée
    // UNE fois ici puis portée par le record → clé canonique cohérente pour reconnaître,
    // apprendre et curer. undefined si aucun numéro valide (repli nom).
    const sirenXml = factureXml?.vendeur.siren ?? undefined
    let siren = sirenEmetteur(res.text, modele, sirenXml)
    // Pré-remplissage de l'émetteur, par priorité : émetteur DÉJÀ appris (reconnu par SIREN
    // d'abord, sinon par son nom dans le texte) > fournisseur de la liste livrée > vide
    // (jamais deviné). Résolu AVANT la détection : son histoire décide.
    let known = emetteurDeFacture({ text: res.text, siren }, modele.issuers)
    // Ni nom ni SIREN lus (le fournisseur est dans le logo, une image) : son
    // EMPREINTE, les mots que seules ses factures portent (`empreinte.ts`).
    const emetteurEmpreinte =
      !known && !siren
        ? (choisirEmpreinte(
            await fetchEmpreinteEmetteur(Object.keys(countTokens(res.text))),
          ) ?? undefined)
        : undefined
    if (emetteurEmpreinte)
      known = emetteurDeFacture(
        { text: res.text, emetteurEmpreinte },
        modele.issuers,
      )
    // Savoir de cet émetteur lu AVANT de détecter (même clé que l'écran, en cache) :
    // la première proposition est déjà celle du moteur v2. Échec de lecture : v2
    // juge sans le nuage de l'émetteur (repli global), rien n'est bloqué.
    let savoirs = modele.savoirs
    if (known && !Object.hasOwn(savoirs, known.name)) {
      try {
        savoirs = { ...savoirs, [known.name]: await chargerSavoir(known.name) }
      } catch (err) {
        log.warn('facturation', err)
      }
    }
    // Mots courants et voix : lus eux aussi AVANT de détecter. En échec, la
    // détection se dit incomplète (`incomplet`), rien n'est bloqué.
    let savoirGlobal = modele.savoirGlobal
    if (!savoirGlobal) {
      try {
        savoirGlobal = await chargerSavoirGlobal()
      } catch (err) {
        log.warn('facturation', err)
      }
    }
    // Modèle RELU après ces attentes : ce qui a été lu ou appris entre-temps n'a
    // pas touché cette facture (encore « en lecture »), elle le manquerait.
    modele = lireModele()
    siren = sirenEmetteur(res.text, modele, sirenXml)
    known = emetteurDeFacture(
      { text: res.text, siren, emetteurEmpreinte },
      modele.issuers,
    )
    const { issuers, issuerMemory } = modele
    savoirs = { ...savoirs, ...modele.savoirs }
    savoirGlobal = modele.savoirGlobal ?? savoirGlobal
    const {
      detection: d,
      rangement,
      emetteur,
      nom,
    } = detecter(
      { text: res.text, siren, emetteurEmpreinte, previews: res.previews },
      { ...modele, savoirs, savoirGlobal },
    )
    const codes = rangement?.codes ?? d.codes
    const comptes = fillComptes(codes, {}, (code) =>
      preferredCompte(
        issuerMemory,
        cleEmetteur(known?.display ?? '', siren, issuers),
        code,
      ),
    )
    // Doublon : affiché tel qu'il a été appris (imputations, montants, lignes
    // surlignées, tampon rempli), pas tel que la détection le proposerait.
    const entreeApprise = connus.has(hash)
      ? await fetchEntreeApprise(hash).catch((err: unknown) => {
          log.warn('facturation', err)
          return null
        })
      : null
    const appris = entreeApprise
      ? etatAppris({ previews: res.previews, comptes }, entreeApprise)
      : null
    // Doublon : son fournisseur est celui appris avec lui, même si la page ne
    // le dit pas (nom dans un logo, comme Fruidis).
    const emetteurAppris = entreeApprise?.emetteur
      ? issuers.find((i) => i.name === entreeApprise.emetteur)
      : undefined
    patchInvoice(record.id, {
      status: 'ready',
      method: res.method,
      pageCount: res.pageCount,
      text: res.text,
      detection: d,
      emetteurDetecte: emetteur,
      previews: res.previews,
      codes,
      ...(rangement && {
        montants: rangement.montants,
        choixMontants: rangement.choixMontants,
        rangees: rangement.rangees,
        aTrancher: rangement.aTrancher,
      }),
      // Compte : compte HABITUEL de l'émetteur (mémoire) s'il existe pour ce code, sinon compte
      // unique du code, sinon à choisir (couple code+compte).
      comptes,
      ...appris,
      hash,
      siren,
      emetteurEmpreinte: emetteurAppris?.name ?? emetteurEmpreinte,
      ...(emetteurAppris && { emetteurDetecte: emetteurAppris.name }),
      duplicate: connus.has(hash),
      versions,
      versionDeposee: parPdf?.version,
      // Fournisseur déjà connu : son nom tel qu'il a été appris (sa clé ne
      // bouge pas) ; sinon le nom OFFICIEL donné par le XML.
      // Doublon : le fournisseur appris avec la facture passe avant tout.
      supplierName:
        emetteurAppris?.display ?? nom ?? factureXml?.vendeur.nom ?? '',
      sirenXml,
      // Le XML entier, gardé en base au tampon (`facturXDonnees.ts`).
      xmlFacture: factureXml && xmlBrut ? xmlAGarder(xmlBrut) : undefined,
      // En-tête : celui du dernier passage au tampon (doublon), sinon le XML
      // de la facture électronique, sinon ce qui est lu sur la page.
      ...enteteAuDepot(
        enteteActuel(versions ?? []),
        factureXml,
        enteteLu(res, dateDeFacture(res.text)),
      ),
    })
  } catch (e) {
    patchInvoice(record.id, {
      status: 'error',
      error: e instanceof Error ? e.message : 'Lecture impossible',
    })
  }
}

/** Ce qui s'affiche au centre selon l'état de la facture sélectionnée. */
function CenterPlaceholder({ record }: { record: InvoiceRecord | null }) {
  if (!record) {
    return (
      <div className="m-auto flex flex-col items-center gap-2 text-muted-foreground">
        <FileText className="size-8 opacity-60" />
        <p className="text-sm">Déposez une facture pour commencer.</p>
      </div>
    )
  }
  if (record.status === 'error') {
    return (
      <div className="m-auto flex flex-col items-center gap-2 text-destructive">
        <AlertTriangle className="size-8" />
        <p className="text-sm">{record.error}</p>
      </div>
    )
  }
  return (
    <div className="m-auto flex flex-col items-center gap-2 text-muted-foreground">
      <Loader2 className="size-8 animate-spin" />
      <p className="text-sm">Lecture de la facture…</p>
    </div>
  )
}

export function FacturationBoard() {
  // Facturation encore en dev : verrouillée en ADMIN-ONLY. Seul le niveau gestion
  // (= admin en pratique) peut agir ; tout autre niveau consulte en lecture seule.
  // La RLS (RPC facturation à `= gestion`) est le vrai rempart ; l'UI masque juste
  // l'entrée d'édition. Sans ajout de facture, InvoicePanel (stamp, référentiel,
  // revue, denylist) n'est jamais rendu → surface d'édition inaccessible.
  const { can, permsResolved } = useAuth()
  const canManage = can('facturation', 'gestion')
  const { records: enMemoire, selectedId } = useStore(facturationStore)
  // Poste partagé (audit du 2026-11-18) : les factures en mémoire ne sont
  // montrées qu'avec le droit de gestion. Un compte de niveau inférieur arrivé
  // après un admin n'en voit rien, et la mémoire est vidée dès que ses droits
  // sont connus.
  const records = canManage ? enMemoire : []
  useEffect(() => {
    if (permsResolved && !canManage) clearFacturation()
  }, [permsResolved, canManage])
  const [dragging, setDragging] = useState(false)
  const [histOpen, setHistOpen] = useState(false)
  const [biblioOpen, setBiblioOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { confirm, confirmDialog } = useConfirm()

  // Factures lues mais pas encore tamponnées : un rechargement de l'onglet les
  // perdrait (elles ne vivent qu'en mémoire). Le navigateur demande alors confirmation.
  const aTamponner = records.filter(resteATamponner).length
  useEffect(() => {
    if (aTamponner === 0) return
    const avant = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avant)
    return () => window.removeEventListener('beforeunload', avant)
  }, [aTamponner])

  async function toutEffacer() {
    if (aTamponner > 0) {
      const ok = await confirm({
        title: 'Retirer toutes les factures ?',
        description: `${aTamponner} facture${aTamponner > 1 ? 's ne sont' : " n'est"} pas encore tamponnée${aTamponner > 1 ? 's' : ''}. Elles seront retirées de la file.`,
        confirmLabel: 'Tout retirer',
        destructive: true,
      })
      if (!ok) return
    }
    clearFacturation()
  }

  // Lectures Supabase (nuages appris + émetteurs), en cache et dégradation gracieuse
  // (voir useFacturationModel).
  // Le journal d'apprentissage N'EST PAS lu ici : le doublon se vérifie fichier
  // par fichier (`processInvoice`, `fetchHashesConnus`). Lectures de l'écran
  // principal seulement (plan `prouver-allegement-lectures`, étape 7).
  // Savoir (apprentissage à la ligne) des SEULS émetteurs reconnus dans les
  // factures ouvertes : une lecture bornée par émetteur, en cache.
  const emetteursOuverts = useMemo(
    () => records.map((r) => r.emetteurDetecte).filter((e): e is string => !!e),
    [records],
  )
  const {
    serverPool,
    issuers,
    issuerCodes,
    issuerDenylist,
    reglesEmetteur,
    motsCles,
    issuerMemory,
    savoirs,
    sirensHotel: sirensHotelListe,
    savoirGlobal,
    lecturesManquantes,
    chargement,
  } = useFacturationModel({
    lire: LECTURES_ATELIER,
    emetteurs: emetteursOuverts,
  })
  const sirensHotelCle = sirensHotelListe.join(',')
  const sirensHotel = useMemo(
    () => new Set(sirensHotelCle ? sirensHotelCle.split(',') : []),
    [sirensHotelCle],
  )
  const queryClient = useQueryClient()
  // Modèle COURANT, lu par une facture à la fin de sa lecture (pas celui du
  // moment du dépôt).
  const modeleRef = useRef<Modele>({
    issuers,
    issuerCodes,
    issuerDenylist,
    reglesEmetteur,
    motsCles,
    issuerMemory,
    savoirs,
    savoirGlobal,
    lecturesManquantes,
    sirensHotel,
  })
  modeleRef.current = {
    issuers,
    issuerCodes,
    issuerDenylist,
    reglesEmetteur,
    motsCles,
    issuerMemory,
    savoirs,
    savoirGlobal,
    lecturesManquantes,
    sirensHotel,
  }
  const chargerSavoir = (emetteur: string) =>
    queryClient.ensureQueryData(optionsSavoirEmetteur(emetteur))
  const chargerSavoirGlobal = () =>
    queryClient.ensureQueryData(optionsSavoirGlobal())

  // Emplacement du tampon PAR FOURNISSEUR (plan facturation-seance-tampon,
  // étape 3) : une lecture bornée aux fournisseurs des factures ouvertes, sous
  // la même clé que l'apprentissage. Le tampon y est posé d'office tant qu'il
  // n'a pas été déplacé ou redimensionné à la main (`positionChoisie`).
  const emetteursTampon = useMemo(
    () =>
      emetteursTries(
        records
          .filter((r) => r.status === 'ready')
          .map((r) => cleTampon(r.supplierName, r.siren, issuers))
          // Seul un fournisseur déjà appris peut avoir un emplacement : pas de
          // lecture à chaque lettre tapée dans le champ Émetteur.
          .filter((cle) => issuers.some((i) => i.name === cle)),
      ),
    [records, issuers],
  )
  // Le bouton de la galaxie s'active dès qu'il y a des dépenses. Même lecture
  // que la page à son ouverture (« Tout ») : déjà en cache en y arrivant.
  const depensesQ = useQuery({
    queryKey: facturationKeys.depenses(null, null),
    queryFn: () => fetchDepenses(null, null),
  })
  const { data: emplacements } = useQuery({
    queryKey: facturationKeys.emplacements(emetteursTampon),
    queryFn: () => fetchEmplacements(emetteursTampon),
    enabled: emetteursTampon.length > 0,
    retry: false,
  })
  // Emplacement déjà posé sur chaque facture (même objet du cache) : rien n'est
  // repatché tant qu'il ne change pas (jamais de rendu en boucle).
  const emplacementsPoses = useRef(new Map<string, EmplacementTampon>())
  useEffect(() => {
    if (!emplacements) return
    for (const r of facturationStore.state.records) {
      const cle = cleTampon(r.supplierName, r.siren, issuers)
      const memoire = cle ? emplacements[cle] : undefined
      const d = decisionEmplacement(
        r,
        memoire,
        emplacementsPoses.current.get(r.id),
        () => stampDataOf(r),
      )
      if (d.geste === 'rien') continue
      if (d.geste === 'defaut') {
        emplacementsPoses.current.delete(r.id)
        patchInvoice(r.id, { position: null, stampScale: 1 })
      } else if (memoire) {
        emplacementsPoses.current.set(r.id, memoire)
        patchInvoice(r.id, { position: d.position, stampScale: d.stampScale })
      }
    }
  }, [records, emplacements, issuers])

  // Maturité du modèle APPRIS (serveur) : quand la base est vide/pauvre, on prévient
  // et on tempère la confiance affichée (les suggestions restent indicatives).
  const model = useMemo(() => maturity(serverPool), [serverPool])
  const immature = model.level !== 'ok'

  // Fournisseurs CHOISIS à la main et reconnus (déjà vus, ou de la liste livrée) : en
  // choisir un relance la détection de sa facture. Une lettre tapée qui ne désigne
  // personne ne change pas cette clé.
  // `emetteurDetecte` en fait partie : l'histoire demandée peut déjà être là, ou en
  // échec, et rien d'autre ne relancerait l'effet.
  const emetteursChoisis = records
    .filter((r) => r.emetteurSaisi && r.status === 'ready')
    .map((r) =>
      [
        r.id,
        emetteurDeFacture(r, issuers)?.name ??
          fournisseurLivre(r.supplierName)?.code,
        r.emetteurDetecte,
      ].join(':'),
    )
    .join('|')

  // Re-détection en séance : quand le modèle appris évolue (tamponnage, denylist ou
  // co-occurrence modifiées par la curation) ou qu'un fournisseur est choisi, on
  // ré-impute les factures ouvertes NON tamponnées et dont les imputations n'ont pas
  // été touchées, depuis leur texte déjà lu (pas de ré-extraction PDF). On ne patche
  // que si l'imputation change réellement → pas de rendu en boucle. Deps = modèle
  // appris et fournisseurs choisis (jamais `records`).
  useEffect(() => {
    for (const r of facturationStore.state.records) {
      if (
        r.status !== 'ready' ||
        r.stamped ||
        r.learned ||
        !r.text ||
        // Modifiée à la main : seule une détection incomplète est refaite.
        (r.userEdited && !r.detection?.incomplet)
      )
        continue
      const m: Modele = {
        issuers,
        issuerCodes,
        issuerDenylist,
        reglesEmetteur,
        motsCles,
        issuerMemory,
        savoirs,
        savoirGlobal,
        lecturesManquantes,
        sirensHotel,
      }
      // SIREN rechoisi : celui de l'hôtel, connu en cours de séance, est écarté.
      const siren = sirenEmetteur(r.text, m, r.sirenXml)
      // Histoire de ce fournisseur pas encore lue : la demander (`emetteurDetecte`)
      // et attendre, au lieu d'annoncer une lecture échouée.
      const cle = emetteurDeFacture({ ...r, siren }, issuers)?.name
      if (
        cle &&
        !Object.hasOwn(savoirs, cle) &&
        (cle !== r.emetteurDetecte || chargement.savoirs)
      ) {
        if (cle !== r.emetteurDetecte)
          patchInvoice(r.id, { emetteurDetecte: cle })
        continue
      }
      const nouvelle = detecter({ ...r, siren }, m)
      if (r.userEdited) {
        // Le message d'échec s'en va ; codes, comptes et nom saisis restent.
        if (!nouvelle.detection.incomplet)
          patchInvoice(r.id, { detection: nouvelle.detection })
        continue
      }
      const patch = miseAJourSeance(r, nouvelle, (nom, codes) =>
        fillComptes(codes, {}, (code) =>
          preferredCompte(issuerMemory, cleEmetteur(nom, siren, issuers), code),
        ),
      )
      if (siren !== r.siren) patchInvoice(r.id, { ...patch, siren })
      else if (patch) patchInvoice(r.id, patch)
    }
  }, [
    issuers,
    issuerCodes,
    issuerDenylist,
    reglesEmetteur,
    motsCles,
    issuerMemory,
    savoirs,
    savoirGlobal,
    lecturesManquantes,
    sirensHotel,
    emetteursChoisis,
    chargement.savoirs,
  ])

  function addFiles(files: FileList | File[]) {
    if (!canManage) return // lecture seule : pas d'ajout de facture (admin-only)
    const pdfs = Array.from(files).filter(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name),
    )
    if (!pdfs.length) return
    const created: InvoiceRecord[] = pdfs.map((file) => ({
      id: crypto.randomUUID(),
      file,
      fileName: file.name,
      status: 'processing',
      method: null,
      pageCount: 0,
      text: '',
      detection: null,
      previews: [],
      position: null,
      stampScale: 1,
      codes: [],
      comptes: {},
      supplierName: '',
      learned: false,
      invoiceDate: '',
      processedDate: toIsoDate(new Date()),
      error: null,
    }))
    addInvoices(created)
    // File de 2 fichiers à la fois (pdf.js + OCR) : les autres restent « en
    // cours » et partent dès qu'une place se libère.
    created.forEach(
      (r) =>
        void runInvoice(() =>
          processInvoice(
            r,
            () => modeleRef.current,
            chargerSavoir,
            chargerSavoirGlobal,
          ),
        ),
    )
  }

  const openPicker = () => inputRef.current?.click()

  // Dépôt : toute la colonne gauche est une cible (surlignée au survol).
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(true)
  }
  const onDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragging(false)
    }
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    addFiles(e.dataTransfer.files)
  }

  const selected = records.find((r) => r.id === selectedId) ?? null

  // Doublon par NUMÉRO (surcouche du doublon par empreinte) : même fournisseur
  // et même numéro qu'une facture déjà tamponnée, ou qu'une autre de la file.
  // Un avertissement, jamais un blocage.
  const cleSelection =
    selected && selected.status === 'ready' && !selected.duplicate
      ? cleEmetteur(selected.supplierName, selected.siren, issuers)
      : ''
  const numerosQ = useQuery({
    queryKey: facturationKeys.numeros(cleSelection),
    queryFn: () => fetchNumerosEmetteur(cleSelection),
    enabled:
      cleSelection !== '' && normaliserNumero(selected?.numeroFacture) !== '',
    staleTime: 60_000,
  })
  const doublonNumero = useMemo(() => {
    if (!selected || !cleSelection) return null
    const versFile = (r: InvoiceRecord) => ({
      id: r.id,
      hash: r.hash,
      issuer:
        r.status === 'ready'
          ? cleEmetteur(r.supplierName, r.siren, issuers)
          : '',
      numero: r.numeroFacture,
      nomFichier: r.fileName,
    })
    const d = doublonParNumero(
      versFile(selected),
      numerosQ.data ?? [],
      records.filter((r) => !r.duplicate).map(versFile),
    )
    return d
      ? phraseDoublonNumero(
          d,
          selected.numeroFacture ?? '',
          selected.supplierName,
        )
      : null
  }, [selected, cleSelection, numerosQ.data, records, issuers])

  // Anomalies de l'émetteur SÉLECTIONNÉ (outliers) → pastille orange sur l'engrenage.
  // Contextuel : le badge suit l'émetteur affiché, comme le modal de contrôle.
  const anomalyCount = useMemo(() => {
    const key = selected
      ? cleEmetteur(selected.supplierName, selected.siren, issuers)
      : ''
    if (!key) return 0
    return reviewQueue(serverPool, issuerCodes).filter(
      (a) => a.kind === 'issuer-outlier' && a.data.issuerKey === key,
    ).length
  }, [serverPool, issuerCodes, selected, issuers])

  // Données du tampon mémoïsées : identité stable tant que ces champs ne changent
  // pas, pour que les useMemo de StampPreview tiennent pendant un glisser.
  const stampData = useMemo(
    () => (selected ? stampDataOf(selected) : null),
    [
      selected?.codes,
      selected?.comptes,
      selected?.montants,
      selected?.invoiceDate,
      selected?.processedDate,
      selected?.stampScale,
      selected?.choixMontants,
      selected?.previews,
      // Montant pré-rempli (D2) et couleurs stables.
      selected?.detection,
      selected?.couleursCodes,
    ],
  )

  return (
    <PageContainer fillHeight>
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files)
            e.target.value = ''
          }}
        />

        {/* COLONNE GAUCHE : toute la carte est une cible de dépôt (surlignée au
            survol). À vide → grande invitation ; avec factures → les miniatures
            prennent le dessus et le dépôt reste dispo, discret. */}
        <aside
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={cn(
            'flex min-h-0 w-full shrink-0 flex-col gap-3 rounded-xl border bg-card p-3 transition-colors lg:max-h-full lg:w-80',
            dragging ? 'border-primary ring-1 ring-primary' : 'border-border',
          )}
        >
          {records.length === 0 ? (
            canManage ? (
              <button
                type="button"
                onClick={openPicker}
                className={cn(
                  'empty-canvas flex min-h-[240px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border p-6 text-center outline-none transition-colors lg:min-h-0',
                  'hover:border-primary/60 hover:bg-secondary/30 focus-visible:ring-2 focus-visible:ring-ring',
                )}
              >
                <div className="rounded-full bg-secondary p-4">
                  <FileUp className="size-8 text-muted-foreground" />
                </div>
                <div className="text-base font-medium">
                  Glissez vos factures PDF ici
                </div>
                <div className="text-sm text-muted-foreground">
                  un ou plusieurs .pdf — scan ou PDF natif, rien ne quitte votre
                  navigateur
                </div>
              </button>
            ) : (
              <div className="empty-canvas flex min-h-[240px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border p-6 text-center lg:min-h-0">
                <div className="rounded-full bg-secondary p-4">
                  <FileText className="size-8 text-muted-foreground" />
                </div>
                <div className="text-base font-medium">
                  Facturation en lecture seule
                </div>
                <div className="text-sm text-muted-foreground">
                  La saisie des factures est réservée à un administrateur.
                </div>
              </div>
            )
          ) : (
            <>
              <p className="shrink-0 px-1 text-xs text-muted-foreground">
                {aTamponner === 0
                  ? `${records.length} facture${records.length > 1 ? 's' : ''}, toutes tamponnées`
                  : `${aTamponner} à tamponner sur ${records.length}`}
              </p>
              <InvoiceList
                records={records}
                selectedId={selectedId}
                onSelect={selectInvoice}
                onRemove={removeInvoice}
                className="min-h-0 flex-1 flex-col overflow-y-auto"
              />
            </>
          )}

          {/* Actions groupées : « Ajouter » en bouton prioritaire, les fonctions secondaires en
              icônes seules (avec tooltip). À vide, seul l'historique a du sens (le grand dépôt
              ci-dessus sert déjà à ajouter). */}
          <TooltipProvider delayDuration={300}>
            {records.length === 0 ? (
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  onClick={() => setHistOpen(true)}
                  className="flex-1"
                >
                  <History className="size-4" />
                  Historique
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setBiblioOpen(true)}
                  className="flex-1"
                >
                  <BookOpen className="size-4" />
                  Bibliothèque
                </Button>
              </div>
            ) : (
              <div className="flex shrink-0 items-stretch gap-px overflow-hidden rounded-lg bg-border">
                <Button
                  variant="secondary"
                  onClick={openPicker}
                  className="flex-1 rounded-none hover:bg-slate-700"
                >
                  <Plus className="size-4" />
                  Ajouter des PDF
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      onClick={() => void toutEffacer()}
                      className="rounded-none hover:bg-slate-700"
                      aria-label="Vider la file"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Vider la file</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      onClick={() => setHistOpen(true)}
                      className="rounded-none hover:bg-slate-700"
                      aria-label="Historique"
                    >
                      <History className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Historique</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      onClick={() => setBiblioOpen(true)}
                      className="rounded-none hover:bg-slate-700"
                      aria-label="Bibliothèque des imputations"
                    >
                      <BookOpen className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Bibliothèque des imputations</TooltipContent>
                </Tooltip>
              </div>
            )}
          </TooltipProvider>
        </aside>

        {/* CENTRE : grand aperçu + zone d'informations sous le PDF. */}
        <section className="order-last flex min-h-[55vh] min-w-0 flex-1 flex-col gap-3 lg:order-none lg:min-h-0">
          <div className="flex min-h-0 flex-1 rounded-xl border border-border bg-muted/30 p-3">
            {selected &&
            selected.status === 'ready' &&
            selected.previews.length > 0 ? (
              <StampPreview
                key={selected.id}
                previews={selected.previews}
                file={selected.file}
                data={stampData!}
                position={selected.position}
                onPositionChange={(p) =>
                  patchInvoice(selected.id, {
                    position: p,
                    positionChoisie: true,
                  })
                }
                onScaleChange={(sc) =>
                  patchInvoice(selected.id, {
                    stampScale: sc,
                    positionChoisie: true,
                  })
                }
                zones={{
                  actif: imputationActive(selected),
                  // Le numéro attend un mot de la page, pas un montant.
                  onMot:
                    selected.cibleTotal === 'numeroFacture'
                      ? (texte) =>
                          patchInvoice(selected.id, {
                            numeroFacture: numeroDuMot(texte),
                            cibleTotal: null,
                          })
                      : undefined,
                  cible:
                    selected.cibleTotal === 'totalHt'
                      ? 'total HT'
                      : selected.cibleTotal === 'totalTtc'
                        ? 'total TTC'
                        : null,
                  // Le total HT pré-rempli (D2) se surligne comme un montant cliqué.
                  choix: choixAffiches(selected),
                  libelle: budgetLabel,
                  couleur: (code) =>
                    couleurImputation(
                      selected.codes,
                      code,
                      selected.couleursCodes,
                    ),
                  designation: (cle) => designationDe(selected, cle),
                  corrigeable: (() => {
                    const code = imputationActive(selected)
                    return code
                      ? dernierChoix(selected.choixMontants, code)
                      : null
                  })(),
                  onCorriger: (page, x, y) => {
                    const corr = corrigerDesignation(selected, page, x, y)
                    if (corr)
                      patchInvoice(selected.id, {
                        designationsCorrigees: corr,
                        // Un geste : la re-détection ne repasse plus dessus.
                        userEdited: true,
                      })
                  },
                  onZone: (cle, valeur) => {
                    // Un total de l'en-tête attend un montant : il le prend, sans
                    // surligner ni toucher aux imputations.
                    if (selected.cibleTotal) {
                      patchInvoice(selected.id, {
                        [selected.cibleTotal]: termeMontant(valeur),
                        cibleTotal: null,
                      })
                      return
                    }
                    const code = imputationActive(selected)
                    if (!code) return
                    // Clic sur le total pré-rempli : il est retiré (saisie vide),
                    // l'utilisateur choisit ses montants lui-même.
                    const pre = zonePreRemplie(selected)
                    if (pre && pre.cle === cle) {
                      patchInvoice(selected.id, {
                        montants: { ...selected.montants, [code]: '' },
                        userEdited: true,
                      })
                      return
                    }
                    const { montants, choix } = basculerZone(
                      {
                        montants: selected.montants ?? {},
                        choix: selected.choixMontants ?? {},
                      },
                      cle,
                      valeur,
                      code,
                    )
                    patchInvoice(selected.id, {
                      montants,
                      choixMontants: choix,
                      userEdited: true,
                    })
                  },
                }}
              />
            ) : (
              <CenterPlaceholder record={selected} />
            )}
          </div>
          {selected && (
            <InvoiceNotices record={selected} doublonNumero={doublonNumero} />
          )}
        </section>

        {/* COLONNE DROITE : galaxie (prévisualisation) au-dessus de l'imputation. */}
        <div className="flex min-h-0 w-full shrink-0 flex-col gap-3 lg:max-h-full lg:w-80">
          {/* La galaxie montre les dépenses tamponnées (montants HT). */}
          <GalaxyCard depenses={depensesQ.data} pending={depensesQ.isPending} />
          {/* Conteneur TRANSPARENT : l'imputation apporte ses PROPRES cards (émetteur+imputations,
              dates+tampon) — pas de card externe, sinon card-dans-card (double marge). */}
          <aside className="flex min-h-0 flex-1 flex-col gap-3">
            {selected ? (
              <InvoicePanel
                key={selected.id}
                record={selected}
                onPatch={(n) => patchInvoice(selected.id, n)}
                immature={immature}
                issuers={issuers}
                anomalyCount={anomalyCount}
                onStamped={() => {
                  const id = suivanteATamponner(
                    facturationStore.state.records,
                    selected.id,
                  )
                  if (id) selectInvoice(id)
                }}
              />
            ) : (
              <EmptyImputation />
            )}
          </aside>
        </div>
      </div>

      <HistoriqueDialog open={histOpen} onOpenChange={setHistOpen} />
      <BudgetLinesManager open={biblioOpen} onOpenChange={setBiblioOpen} />
      {confirmDialog}
    </PageContainer>
  )
}
