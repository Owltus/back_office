import { useCallback, useRef, useState } from 'react'

import {
  CONTENT_HEIGHT_MM,
  CONTENT_WIDTH_MM,
  mmToPx,
} from '#/lib/classeur/print/constants.ts'
import {
  assainirPages,
  chargerAssainisseur,
} from '#/lib/classeur/print/assainir.ts'
import { paginate } from '#/lib/classeur/print/paginate.ts'
import type { PageData } from '#/lib/classeur/print/paginate.ts'
import { log } from '#/lib/log.ts'

export type { PageData }

export interface PaginationResult {
  pages: PageData[]
  measuring: boolean
  /**
   * Vrai tant qu'une mesure est en vol, Y COMPRIS une re-pagination (où
   * `measuring` reste faux pour garder les anciennes pages à l'écran). Le
   * conteneur du document en tire le marqueur `data-pagination="en-cours"`
   * que l'impression attend (`printIframe.ts`).
   */
  enCours: boolean
  measureRef: (node: HTMLDivElement | null) => void
}

/*
 * Hook de pagination — porté de Registre (`src/lib/print/usePagination.ts`).
 *
 * @param contentKey  Clé qui identifie le contenu (ex : le markdown brut).
 *                    Un changement de clé force une re-mesure + re-pagination.
 *
 * Phase 1 : mesure dans un conteneur caché → découpage en pages via paginate().
 * Phase 2 : rendu du HTML extrait de chaque page dans un <A4Page>.
 *
 * Écart avec la source : la garde « ne pas re-mesurer si la clé n'a pas
 * changé » lisait `pages.length` dans la fermeture du callback, avec un
 * `eslint-disable` pour l'exclure des dépendances. `hasPaginated` (ref)
 * porte la même information sans directive.
 */
export function usePagination(
  contentKey?: string,
  /** Hauteur utile de la zone contenu, en mm (défaut : sans sous-titre). */
  contentHeightMm: number = CONTENT_HEIGHT_MM,
): PaginationResult {
  const [pages, setPages] = useState<PageData[]>([])
  const [measuring, setMeasuring] = useState(true)
  const [enCours, setEnCours] = useState(true)
  // Numéro de la dernière mesure lancée : une mesure périmée qui se
  // termine ne lève pas le marqueur d'une plus récente encore en vol.
  const generation = useRef(0)
  const lastKey = useRef<string | undefined>(undefined)
  const hasPaginated = useRef(false)

  const measureRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return
      // Ne re-mesurer que si la clé a changé (ou première mesure)
      // La hauteur utile fait partie de la clé : la changer re-pagine.
      const cle = `${contentKey ?? ''}|${String(contentHeightMm)}`
      if (lastKey.current === cle && hasPaginated.current) return
      lastKey.current = cle
      generation.current += 1
      const mienne = generation.current
      setEnCours(true)

      // Ne montrer le spinner que lors de la première pagination,
      // pas lors des re-paginations (pour éviter de détruire le DOM et le scroll)
      if (!hasPaginated.current) {
        setMeasuring(true)
      }

      // Attendre que le DOM ait fini de peindre, que les Mermaid soient
      // rendus ET que les images soient chargées (une image non chargée
      // mesure 0 px : la page déborderait à l'affichage).
      // DOMPurify (dernier filet, `assainir.ts`) se charge en même temps.
      requestAnimationFrame(() => {
        void Promise.all([
          chargerAssainisseur(),
          waitForMermaid(node),
          waitForImages(node),
        ]).then(([assainir]) => {
          const maxHeight = mmToPx(contentHeightMm)
          let pageData: PageData[]
          try {
            pageData = paginate(node, maxHeight)
          } catch (err) {
            // Une mesure qui lève ne laisse jamais le marqueur « en
            // cours » posé (impression bloquée sans fin, sans un mot) :
            // le document est rendu d'un seul bloc, et on le dit.
            log.error(
              'classeur',
              'Pagination impossible : document rendu d’un seul bloc.',
              err,
            )
            pageData = [{ html: node.innerHTML }]
          }
          // UN passage par pagination, jamais à chaque rendu.
          pageData = assainirPages(pageData, assainir)

          setPages(pageData)
          setMeasuring(false)
          hasPaginated.current = true
          if (mienne === generation.current) setEnCours(false)
        })
      })
    },
    [contentKey, contentHeightMm],
  )

  return { pages, measuring, enCours, measureRef }
}

/** Délai au-delà duquel on pagine avec les schémas déjà rendus. */
export const MERMAID_ATTENTE_MAX_MS = 10000

/**
 * Attend que tous les diagrammes Mermaid soient rendus dans le conteneur.
 * Résout immédiatement si aucun diagramme n'est en attente, et au plus tard
 * après `maxMs` (audit du 2026-10-04 : sans borne, un schéma qui ne se
 * rendait jamais bloquait la pagination, donc l'impression, pour toujours)
 * — on pagine alors avec ce qui est rendu, et on le signale en console.
 */
export function waitForMermaid(
  container: HTMLElement,
  maxMs: number = MERMAID_ATTENTE_MAX_MS,
): Promise<void> {
  const pending = container.querySelectorAll('[data-mermaid-status="pending"]')
  if (pending.length === 0) return Promise.resolve()

  return new Promise((resolve) => {
    const minuteur = setTimeout(() => {
      observer.disconnect()
      log.warn(
        'classeur',
        `Schéma Mermaid toujours en cours de rendu après ${String(maxMs)} ms : pagination avec ce qui est rendu.`,
      )
      resolve()
    }, maxMs)
    const observer = new MutationObserver(() => {
      const still = container.querySelectorAll(
        '[data-mermaid-status="pending"]',
      )
      if (still.length === 0) {
        clearTimeout(minuteur)
        observer.disconnect()
        resolve()
      }
    })
    // `attributes` suffit quand React met à jour le même <div> (cas nominal) ;
    // `childList` couvre un remplacement de nœud.
    observer.observe(container, {
      attributes: true,
      childList: true,
      subtree: true,
    })
  })
}

/** Délai au-delà duquel on pagine sans attendre une image qui ne vient pas. */
const IMAGES_ATTENTE_MAX_MS = 8000

/**
 * Attend le chargement (ou l'échec) de toutes les `<img>` du conteneur —
 * ajout du 2026-09-26 avec les images des documents. Une image en erreur
 * ne bloque pas : elle est paginée avec sa hauteur (nulle).
 */
export function waitForImages(container: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const minuteur = setTimeout(resolve, IMAGES_ATTENTE_MAX_MS)
    const fini = () => {
      clearTimeout(minuteur)
      resolve()
    }
    // 1) Les images du bucket privé se téléchargent d'abord par l'API
    //    (`ImageDocument`, marqueur `data-image-status="pending"`) ;
    //    2) puis chaque `<img>` doit avoir décodé sa source.
    void attendreMarqueurs(container).then(() => {
      const images = Array.from(container.querySelectorAll('img')).filter(
        (img) => !img.complete,
      )
      if (images.length === 0) {
        fini()
        return
      }
      let restantes = images.length
      const une = () => {
        restantes -= 1
        if (restantes === 0) fini()
      }
      for (const img of images) {
        img.addEventListener('load', une, { once: true })
        img.addEventListener('error', une, { once: true })
      }
    })
  })
}

function attendreMarqueurs(container: HTMLElement): Promise<void> {
  const selecteur = '[data-image-status="pending"]'
  if (container.querySelectorAll(selecteur).length === 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (container.querySelectorAll(selecteur).length === 0) {
        observer.disconnect()
        resolve()
      }
    })
    observer.observe(container, {
      attributes: true,
      childList: true,
      subtree: true,
    })
  })
}

/**
 * Largeur de la zone contenu A4 en px (pour dimensionner le conteneur de
 * mesure).
 */
export function getContentWidthPx(): number {
  return mmToPx(CONTENT_WIDTH_MM)
}
