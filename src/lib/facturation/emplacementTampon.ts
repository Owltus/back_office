import { canLearn } from '#/lib/facturation/detect.ts'
import { cleEmetteur, type Issuer } from '#/lib/facturation/issuers.ts'
import {
  STAMP_BOX_W,
  STAMP_MAX_SCALE,
  STAMP_MIN_SCALE,
  clampStampPosition,
  defaultStampPosition,
} from '#/lib/facturation/stampLayout.ts'
import type {
  InvoiceRecord,
  StampData,
  StampPosition,
} from '#/lib/facturation/types.ts'

/*
 * Emplacement du tampon PAR FOURNISSEUR (plan facturation-seance-tampon,
 * étape 3) — logique PURE. La base garde, pour chaque fournisseur, où était le
 * tampon sur sa dernière facture tamponnée, en PROPORTION de la page : une
 * facture d'une autre taille de page le retrouve au même endroit relatif (D4).
 *
 * - `page` : même numéro de page, borné au nombre de pages de la facture ;
 * - `x`, `y` : coin haut-gauche du cartouche, en part de la largeur / hauteur ;
 * - `echelle` : largeur du cartouche en part de la largeur de la page.
 *
 * Les positions de l'atelier (StampPosition) sont en POINTS PDF, comme les
 * dimensions des aperçus (`PagePreview.width/height`).
 */

/** Emplacement retenu pour un fournisseur (colonnes de la table). */
export interface EmplacementTampon {
  page: number
  x: number
  y: number
  echelle: number
}

/** Dimensions d'une page, en points PDF. */
export interface DimensionsPage {
  width: number
  height: number
}

/**
 * Clé du fournisseur sous laquelle l'emplacement est lu et écrit : la MÊME que
 * pour l'apprentissage (`cleEmetteur`), '' quand l'émetteur est trop court pour
 * être appris (rien n'est alors ni lu ni retenu).
 */
export function cleTampon(
  supplierName: string,
  siren: string | undefined,
  issuers: Issuer[],
): string {
  if (!canLearn(supplierName, siren)) return ''
  const cle = cleEmetteur(supplierName, siren, issuers)
  return cle.length >= 4 ? cle : ''
}

const borne = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v))

/** Part dans [0, 1] (0 pour une valeur non finie ou un dénominateur nul). */
const part = (v: number, total: number): number =>
  total > 0 && Number.isFinite(v / total) ? borne(v / total, 0, 1) : 0

/** Index de page borné aux pages présentes (0 sans page). */
export function pageBornee(page: number, nbPages: number): number {
  if (nbPages <= 0 || !Number.isFinite(page)) return 0
  return borne(Math.trunc(page), 0, nbPages - 1)
}

/**
 * Position EFFECTIVE du tampon, celle que le PDF reçoit (même calcul que
 * `buildStampedPdf` et l'aperçu) : la position choisie, sinon le coin haut
 * droit de la 1re page ; page bornée ; cartouche entier dans la page.
 */
export function positionEffective(
  position: StampPosition | null,
  pages: readonly DimensionsPage[],
  data: StampData,
): StampPosition | null {
  if (pages.length === 0) return null
  const voulue = position ?? defaultStampPosition(pages[0].width, data)
  const page = pageBornee(voulue.page, pages.length)
  const dims = pages[page]
  return clampStampPosition(
    { page, x: voulue.x, y: voulue.y },
    dims.width,
    dims.height,
    data,
  )
}

/** Points → proportions de la page (ce qui est écrit en base). */
export function versEmplacement(
  position: StampPosition,
  stampScale: number,
  pages: readonly DimensionsPage[],
): EmplacementTampon | null {
  if (pages.length === 0) return null
  const page = pageBornee(position.page, pages.length)
  const { width, height } = pages[page]
  const echelle = part(STAMP_BOX_W * (stampScale || 1), width)
  if (echelle <= 0) return null
  return {
    page,
    x: part(position.x, width),
    y: part(position.y, height),
    echelle,
  }
}

/**
 * Proportions → points sur LA page de la facture (même numéro, borné), échelle
 * bornée comme au redimensionnement, cartouche gardé entier dans la page.
 */
export function depuisEmplacement(
  e: EmplacementTampon,
  pages: readonly DimensionsPage[],
  data: StampData,
): { position: StampPosition; stampScale: number } | null {
  if (pages.length === 0) return null
  if (![e.x, e.y, e.echelle].every(Number.isFinite)) return null
  const page = pageBornee(e.page, pages.length)
  const { width, height } = pages[page]
  const stampScale = borne(
    (e.echelle * width) / STAMP_BOX_W,
    STAMP_MIN_SCALE,
    STAMP_MAX_SCALE,
  )
  const position = clampStampPosition(
    { page, x: e.x * width, y: e.y * height },
    width,
    height,
    { ...data, scale: stampScale },
  )
  return { position, stampScale }
}

/** Ce que la mémoire du fournisseur fait du tampon d'une facture ouverte. */
export type DecisionEmplacement =
  | { geste: 'rien' }
  | { geste: 'defaut' }
  | { geste: 'poser'; position: StampPosition; stampScale: number }

/**
 * Décision pour UNE facture ouverte. `memoire` = emplacement du fournisseur
 * (cache), `pose` = celui déjà posé sur la facture (même objet tant que le
 * cache ne change pas). Jamais rien sur une facture tamponnée, pas encore lue,
 * ou dont le tampon a été déplacé ou redimensionné à la main. Un fournisseur
 * changé vers un fournisseur sans mémoire remet le tampon par défaut.
 */
export function decisionEmplacement(
  r: Pick<InvoiceRecord, 'status' | 'stamped' | 'positionChoisie' | 'previews'>,
  memoire: EmplacementTampon | undefined,
  pose: EmplacementTampon | undefined,
  data: () => StampData,
): DecisionEmplacement {
  if (
    r.status !== 'ready' ||
    r.stamped ||
    r.positionChoisie ||
    r.previews.length === 0 ||
    memoire === pose
  )
    return { geste: 'rien' }
  if (!memoire) return { geste: 'defaut' }
  const cible = depuisEmplacement(memoire, r.previews, data())
  return cible ? { geste: 'poser', ...cible } : { geste: 'rien' }
}
